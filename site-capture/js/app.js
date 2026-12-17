// Site Capture: screens and flow. Everything is stored on the phone (IndexedDB) until exported.
import * as db from './db.js';
import { uid, h, toast, hhmm, niceDate, localStamp, minutesBetween, resizeImage, bytesLabel, SEVERITIES, SEV_COLOR, DEFAULT_TAGS } from './util.js';
import { makeLabels, makeGrid, parseGridRef, refToPoint, refLabel, describePoint } from './grid.js';
import { gpsSupported, readGps, gpsToSheet, metresBetween } from './geo.js';
import { speechSupported, listen } from './speech.js';
import { importPlanFile } from './plans.js';
import { PlanView } from './planview.js';
import { makeSummary, obsTitle, whereText, fixFirst, countBySeverity, DRAFT_MARK } from './draft.js';
import { loadVisit, logEvent, makeReport, exportVisitZip, shareOrDownload } from './export.js';
import { exportPackage, readPackage, findCopy, importPackage } from './transfer.js';
import * as onedrive from './onedrive.js';
import * as gdrive from './gdrive.js';

const root = document.getElementById('app');
let leaving = [];
function onLeave(fn) { leaving.push(fn); }
function urlFor(blob) {
  const u = URL.createObjectURL(blob);
  onLeave(() => URL.revokeObjectURL(u));
  return u;
}

const DEFAULTS = {
  name: 'e.town 1 office walk-through (demo)',
  site: 'e.town 1',
  address: '364 Cộng Hòa, Tân Bình, HCMC'
};

// ---------- small UI pieces ----------

function topbar(title, backHash, right) {
  return h('header', { class: 'topbar' },
    backHash ? h('a', { class: 'iconbtn', href: backHash, 'aria-label': 'Back' }, '‹') : h('span', { class: 'brand-dot', 'aria-hidden': 'true' }),
    h('h1', null, title),
    right || h('span', { class: 'iconbtn-space' }));
}

function busy(text) {
  let el = document.getElementById('busy');
  if (!el) { el = h('div', { id: 'busy', role: 'alert', 'aria-live': 'assertive' }, h('div', { class: 'spinner' }), h('p')); document.body.appendChild(el); }
  el.querySelector('p').textContent = text;
  el.classList.add('show');
  return { set: (t) => { el.querySelector('p').textContent = t; }, done: () => el.classList.remove('show') };
}

function sevChip(sev, small) {
  const c = SEV_COLOR[sev] || SEV_COLOR.Info;
  return h('span', { class: 'sev' + (small ? ' small' : ''), style: { background: c.bg, color: c.fg } }, h('i', { style: { background: c.dot } }), sev);
}

function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'label' }, label), input, hint ? h('span', { class: 'hint' }, hint) : null);
}

function debounce(fn, ms) {
  let t = null;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => { t = null; fn(...a); }, ms); };
  d.flush = () => { if (t) { clearTimeout(t); t = null; fn(); } };
  return d;
}

function httpsBanner() {
  if (window.isSecureContext) return null;
  return h('div', { class: 'banner warn' }, 'Opened without HTTPS: photos work, but GPS and voice typing are blocked by the browser. Open the HTTPS address to use them.');
}

async function settings() {
  return {
    preparedBy: await db.getSetting('preparedBy', ''),
    noteLang: await db.getSetting('noteLang', 'vi-VN'),
    gridLang: await db.getSetting('gridLang', 'en-US'),
    autoGps: await db.getSetting('autoGps', true)
  };
}

function mount(...children) {
  root.innerHTML = '';
  for (const c of children.flat()) if (c) root.appendChild(c);
  window.scrollTo(0, 0);
}

// ---------- router ----------

async function render() {
  for (const fn of leaving) { try { fn(); } catch (e) { /* ignore */ } }
  leaving = [];
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  try {
    if (!parts.length) return await screenHome();
    if (parts[0] === 'new') return await createVisit();
    if (parts[0] === 'settings') return await screenSettings();
    if (parts[0] === 'v' && parts[2] === 'setup') return await screenSetup(parts[1]);
    if (parts[0] === 'v' && parts[2] === 'report') return await screenReport(parts[1]);
    if (parts[0] === 'v') return await screenVisit(parts[1]);
    if (parts[0] === 'o') return await screenObs(parts[1]);
    if (parts[0] === 's' && parts[2] === 'grid') return await screenGrid(parts[1]);
    if (parts[0] === 's' && parts[2] === 'gps') return await screenGeo(parts[1]);
    location.hash = '#/';
  } catch (err) {
    console.error(err);
    mount(topbar('Something went wrong', '#/'), h('main', { class: 'page' }, h('p', null, String(err && err.message || err))));
  }
}

window.addEventListener('hashchange', render);

// ---------- Moving a visit between devices ----------

function visitHref(v) {
  return v.status === 'setup' ? `#/v/${v.id}/setup` : v.status === 'finished' ? `#/v/${v.id}/report` : `#/v/${v.id}`;
}

async function sendPackage(visitId, onDone) {
  const b = busy('Packing the visit…');
  try {
    const r = await exportPackage(visitId, b.set);
    b.done();
    const how = await shareOrDownload(r.blob, r.name);
    const msg = how === 'cancelled' ? 'Sharing cancelled. Press again to share or save it.'
      : `${r.name} (${bytesLabel(r.blob.size)}) ${how === 'shared' ? 'shared' : 'saved to Downloads'}. Open it on the other device with "Open visit package".`;
    if (onDone) onDone(msg); else toast(msg, 7000);
  } catch (e) {
    b.done();
    console.error(e);
    alert('Could not pack the visit: ' + (e.message || e));
  }
}

function packageInput() {
  const el = h('input', { type: 'file', accept: '.zip,application/zip,application/x-zip-compressed', class: 'visually-hidden', id: 'pkgfile' });
  el.addEventListener('change', async () => {
    const f = el.files[0];
    el.value = '';
    if (!f) return;
    const b = busy('Reading the package…');
    try {
      const pkg = await readPackage(f);
      const copy = await findCopy(pkg.m);
      b.done();
      let replaceId = null;
      if (copy) {
        replaceId = confirm(`"${copy.name || 'This visit'}" is already on this device.\n\nOK: replace it with the package (photos and notes on this device for that visit are removed).\nCancel: keep both.`) ? copy.id : null;
      }
      if (replaceId) { await onedrive.forgetVisit(replaceId, false); await gdrive.forgetVisit(replaceId, false); }
      const b2 = busy('Opening the visit…');
      const v = await importPackage(pkg, { replaceId, onProgress: b2.set });
      b2.done();
      toast(`Opened "${v.name || 'visit'}": ${pkg.m.sheets.length} plan sheet${pkg.m.sheets.length === 1 ? '' : 's'}, ${pkg.m.obs.length} photo${pkg.m.obs.length === 1 ? '' : 's'}.`);
      location.hash = visitHref(v);
    } catch (e) {
      b.done();
      console.error(e);
      alert(e.message || String(e));
    }
  });
  return el;
}

// ---------- Cloud sync (Google Drive or OneDrive) ----------

const CLOUDS = {
  gdrive: { mod: gdrive, name: 'Google Drive' },
  onedrive: { mod: onedrive, name: 'OneDrive' }
};
let providerNow = 'gdrive';
async function cloud() {
  providerNow = await db.getSetting('syncProvider', 'gdrive');
  const c = CLOUDS[providerNow];
  if (c && providerNow === 'gdrive' && await gdrive.isConfigured()) gdrive.preload().catch(() => { /* offline: try again on tap */ });
  return c ? { key: providerNow, ...c } : null;
}

function runSync() {
  // Google opens its sign-in window only if asked straight away in the tap.
  const early = providerNow === 'gdrive' ? gdrive.requestToken(true).catch((e) => e) : null;
  return doSync(early);
}

async function doSync(early) {
  const c = await cloud();
  if (!c || !(await c.mod.isConfigured())) { location.hash = '#/settings'; toast('Set up sync in Settings first.'); return; }
  const b = busy(`Connecting to ${c.name}…`);
  try {
    if (early) { const t = await early; if (t instanceof Error) throw t; }
    if (c.key === 'gdrive' && !(await gdrive.signedInAs())) await gdrive.signIn();
    const r = await c.mod.syncAll({
      onProgress: b.set,
      onConflict: async (name) => {
        b.done();
        let pick = 'skip';
        if (confirm(`"${name}" was changed on this device and in ${c.name} since the last sync.\n\nOK: keep this device's version (it replaces the ${c.name} copy).\nCancel: see other choices.`)) pick = 'local';
        else if (confirm(`Use the ${c.name} version of "${name}" instead? It replaces this device's copy.\n\nCancel: skip this visit for now.`)) pick = 'remote';
        busy('Syncing…');
        return pick;
      },
      onRemoteGone: async (name) => {
        b.done();
        const del = confirm(`"${name}" was removed from ${c.name}, probably on another device.\n\nOK: remove it from this device too.\nCancel: keep it here and upload it to ${c.name} again.`);
        busy('Syncing…');
        return del ? 'delete' : 'upload';
      }
    });
    b.done();
    if (r.redirecting) return;
    const parts = [];
    if (r.uploaded) parts.push(`${r.uploaded} sent`);
    if (r.downloaded) parts.push(`${r.downloaded} received`);
    if (r.removed) parts.push(`${r.removed} removed from ${c.name}`);
    if (r.removedHere) parts.push(`${r.removedHere} removed from this device`);
    if (r.skipped) parts.push(`${r.skipped} skipped`);
    toast(parts.length ? `${c.name} sync done: ${parts.join(', ')}.` : `${c.name} sync done: everything was up to date.`, 6000);
    render();
  } catch (e) {
    b.done();
    console.error(e);
    alert(e.message || String(e));
  }
}

async function syncCard() {
  const c = await cloud();
  if (!c || !(await c.mod.isConfigured())) return null;
  const who = await c.mod.signedInAs();
  const last = await db.getSetting(`${c.key === 'gdrive' ? 'gd' : 'od'}LastSync`, 0);
  return h('section', { class: 'card sync-card' },
    h('div', { class: 'row-between' },
      h('div', null, h('strong', null, c.name),
        h('div', { class: 'muted small' }, who ? `${who}${last ? ' · last sync ' + localStamp(last) : ''}` : 'Not signed in')),
      h('button', { class: 'btn small', onclick: runSync }, who ? 'Sync now' : 'Sign in and sync')));
}

// ---------- Home: visits ----------

async function screenHome() {
  const visits = (await db.all('visits')).sort((a, b) => b.createdAt - a.createdAt);
  const list = h('div', { class: 'list' });
  for (const v of visits) {
    const obs = await db.byVisit('obs', v.id);
    const sheets = await db.byVisit('sheets', v.id);
    const status = v.status === 'setup' ? 'Set up' : v.status === 'finished' ? 'Finished' : 'In progress';
    const href = visitHref(v);
    list.appendChild(h('a', { class: 'card visit-card', href },
      h('div', { class: 'row-between' }, h('strong', null, v.name || 'Visit'), h('span', { class: 'pill ' + v.status }, status)),
      h('div', { class: 'muted' }, `${v.site || ''} · ${niceDate(v.startedAt || v.createdAt)}`),
      h('div', { class: 'muted small' }, `${sheets.length} plan sheet${sheets.length === 1 ? '' : 's'} · ${obs.length} photo${obs.length === 1 ? '' : 's'}`)));
  }
  if (!visits.length) list.appendChild(h('div', { class: 'empty' }, h('p', null, 'No visits yet.'), h('p', { class: 'muted' }, 'Start a visit, upload the plan sheets you will walk, then take photos and pin them. Or set the visit up on the PC and open its package here.')));
  mount(
    topbar('Site Capture', null, h('a', { class: 'iconbtn', href: '#/settings', 'aria-label': 'Settings' }, '⚙')),
    h('main', { class: 'page' }, httpsBanner(), await syncCard(), list,
      packageInput(),
      h('label', { class: 'upload small', for: 'pkgfile' }, h('strong', null, 'Open visit package'),
        h('span', { class: 'muted small' }, 'A .sitecapture.zip made on another device, for example a visit set up on the PC.'))),
    h('div', { class: 'bottombar' }, h('a', { class: 'btn primary big', href: '#/new' }, '+ New visit'))
  );
}

async function createVisit() {
  const s = await settings();
  const v = {
    id: uid('v_'), ...DEFAULTS, preparedBy: s.preparedBy,
    createdAt: Date.now(), startedAt: null, finishedAt: null, reportAt: null, exportedAt: null,
    status: 'setup', templateKey: null, templateName: '', events: [{ at: Date.now(), type: 'visit_created', detail: '' }],
    summary: '', summaryEdited: false, nextNo: 1
  };
  await db.put('visits', v);
  db.askPersist();
  location.replace(`#/v/${v.id}/setup`);
}

// ---------- New visit / setup ----------

async function screenSetup(visitId) {
  const { visit, sheets } = await loadVisit(visitId);
  if (!visit) { location.hash = '#/'; return; }
  const save = debounce(() => db.put('visits', visit), 300);
  onLeave(() => save.flush());
  const inp = (key, placeholder) => {
    const el = h('input', { type: 'text', value: visit[key] || '', placeholder: placeholder || '' });
    el.addEventListener('input', () => { visit[key] = el.value; save(); });
    return el;
  };

  // plan upload
  const planInput = h('input', { type: 'file', accept: 'image/*,application/pdf,.pdf', multiple: true, class: 'visually-hidden', id: 'planfile' });
  planInput.addEventListener('change', async () => {
    const files = [...planInput.files];
    if (!files.length) return;
    const b = busy('Reading plans…');
    let order = sheets.length;
    const errors = [];
    for (const f of files) {
      try {
        const added = await importPlanFile(visit.id, f, order, b.set);
        order += added.length;
      } catch (e) { errors.push(e.message || String(e)); }
    }
    await logEvent(visit, 'plans_added', files.map((f) => f.name).join('; '));
    b.done();
    if (errors.length) alert(errors.join('\n'));
    render();
  });

  const sheetList = h('div', { class: 'sheet-list' });
  sheets.forEach((s, i) => sheetList.appendChild(sheetCard(s, i, sheets)));

  // template
  const tplInput = h('input', { type: 'file', accept: '.docx,.dotx,application/vnd.openxmlformats-officedocument.wordprocessingml.document', class: 'visually-hidden', id: 'tplfile' });
  tplInput.addEventListener('change', async () => {
    const f = tplInput.files[0];
    if (!f) return;
    if (!/\.(docx|dotx)$/i.test(f.name)) { alert('Use a Word file (.docx or .dotx).'); return; }
    const key = 'tpl_' + visit.id;
    await db.putBlob(key, f, { type: f.type, name: f.name });
    visit.templateKey = key; visit.templateName = f.name;
    await logEvent(visit, 'template_added', f.name);
    render();
  });
  const tplBox = visit.templateKey
    ? h('div', { class: 'card row-between' }, h('span', null, '📄 ', visit.templateName),
      h('button', { class: 'btn ghost small', onclick: async () => { await db.del('blobs', visit.templateKey); visit.templateKey = null; visit.templateName = ''; await db.put('visits', visit); render(); } }, 'Remove'))
    : h('label', { class: 'upload small', for: 'tplfile' }, h('strong', null, 'Add Word template'), h('span', { class: 'muted small' }, 'Optional. Without one, the app uses a plain layout.'));

  const canStart = sheets.length > 0;
  const startBtn = h('button', {
    class: 'btn primary big', disabled: !canStart,
    onclick: async () => {
      save.flush();
      if (visit.status === 'setup') {
        visit.status = 'active';
        visit.startedAt = Date.now();
        await logEvent(visit, 'visit_started', '');
      } else {
        await db.put('visits', visit);
      }
      location.hash = `#/v/${visit.id}`;
    }
  }, visit.status === 'setup' ? 'Start visit' : 'Back to visit');

  mount(
    topbar(visit.status === 'setup' ? 'New visit' : 'Visit setup', visit.status === 'setup' ? '#/' : `#/v/${visit.id}`),
    h('main', { class: 'page' },
      httpsBanner(),
      h('section', { class: 'section' },
        field('Visit name', inp('name')),
        field('Site', inp('site')),
        field('Address', inp('address')),
        field('Prepared by', inp('preparedBy', 'Your name'))),
      h('section', { class: 'section' },
        h('div', { class: 'row-between' }, h('h2', null, 'Plan set'), h('span', { class: 'pill required' }, 'Required')),
        h('p', { class: 'muted small' }, 'Upload the sheets you will walk: PDF pages or images. They stay on this phone. For each sheet you can set the structural grid (for "grid C-4") and, for outdoor sheets, two GPS points.'),
        sheetList,
        planInput,
        h('label', { class: 'upload', for: 'planfile' }, h('strong', null, sheets.length ? '+ Add more sheets' : '+ Upload plan set'), h('span', { class: 'muted small' }, 'PDF, PNG or JPG'))),
      h('section', { class: 'section' },
        h('h2', null, 'Report template'),
        h('p', { class: 'muted small' }, 'Put {{REPORT}} where the findings should go. {{SITE}}, {{ADDRESS}}, {{DATE}}, {{PREPARED_BY}} and {{VISIT_NAME}} are filled in.'),
        tplInput, tplBox),
      h('section', { class: 'section' },
        h('h2', null, 'Move to another device'),
        h('p', { class: 'muted small' }, 'Set the visit up on the PC, then pack it and open the file on the phone with "Open visit package". The file holds the plan sheets, so send it privately (cable, Zalo or mail to yourself, company OneDrive), not by a public link.'),
        h('button', { class: 'btn', disabled: !canStart, onclick: () => { save.flush(); sendPackage(visit.id); } }, 'Export visit package'))),
    h('div', { class: 'bottombar' }, !canStart ? h('p', { class: 'muted small center' }, 'Upload at least one plan sheet to start.') : null, startBtn)
  );
}

function sheetCard(s, i, sheets) {
  const thumb = h('img', { class: 'sheet-thumb', alt: '' });
  db.getBlob(s.imageKey).then((b) => { if (b) thumb.src = urlFor(b); });
  const saveSheet = debounce(() => db.put('sheets', s), 300);
  onLeave(() => saveSheet.flush());
  const name = h('input', { type: 'text', value: s.name, 'aria-label': 'Sheet name' });
  name.addEventListener('input', () => { s.name = name.value; saveSheet(); });
  const level = h('input', { type: 'text', value: s.level || '', placeholder: 'e.g. 5', class: 'narrow', 'aria-label': 'Level' });
  level.addEventListener('input', () => { s.level = level.value; saveSheet(); });
  const kind = h('select', { 'aria-label': 'Indoor or outdoor' }, h('option', { value: 'indoor' }, 'Indoor'), h('option', { value: 'outdoor' }, 'Outdoor'));
  kind.value = s.kind;
  kind.addEventListener('change', () => { s.kind = kind.value; db.put('sheets', s).then(render); });
  const gridText = s.grid ? `Grid ${s.grid.cols[0]}–${s.grid.cols[s.grid.cols.length - 1]} / ${s.grid.rows[0]}–${s.grid.rows[s.grid.rows.length - 1]}` : 'No grid yet';
  const geoText = s.kind === 'outdoor' ? (s.geo && s.geo.p1 && s.geo.p2 && s.geo.p1.lat != null && s.geo.p2.lat != null ? 'GPS points set' : 'No GPS points') : '';
  const move = async (d) => {
    const j = i + d;
    if (j < 0 || j >= sheets.length) return;
    const other = sheets[j];
    [s.order, other.order] = [other.order, s.order];
    await db.put('sheets', s); await db.put('sheets', other);
    render();
  };
  return h('div', { class: 'card sheet-card' },
    h('div', { class: 'sheet-top' }, thumb,
      h('div', { class: 'sheet-fields' }, name,
        h('div', { class: 'row' }, h('span', { class: 'muted small' }, 'Level'), level, kind))),
    h('div', { class: 'row wrap' },
      h('a', { class: 'btn small', href: `#/s/${s.id}/grid` }, s.grid ? '✓ ' + gridText : 'Set grid'),
      s.kind === 'outdoor' ? h('a', { class: 'btn small', href: `#/s/${s.id}/gps` }, geoText) : null,
      h('span', { class: 'spacer' }),
      h('button', { class: 'iconbtn small', 'aria-label': 'Move up', onclick: () => move(-1) }, '↑'),
      h('button', { class: 'iconbtn small', 'aria-label': 'Move down', onclick: () => move(1) }, '↓'),
      h('button', {
        class: 'iconbtn small danger', 'aria-label': 'Remove sheet', onclick: async () => {
          const used = (await db.byVisit('obs', s.visitId)).filter((o) => o.sheetId === s.id).length;
          if (!confirm(used ? `Remove ${s.name}? ${used} photo(s) are pinned on it and will lose their pin.` : `Remove ${s.name}?`)) return;
          for (const o of (await db.byVisit('obs', s.visitId)).filter((x) => x.sheetId === s.id)) { o.sheetId = null; o.pin = null; o.gridRef = ''; await db.put('obs', o); }
          await db.del('blobs', s.imageKey); await db.del('sheets', s.id);
          render();
        }
      }, '✕')));
}

// ---------- Grid setup ----------

async function screenGrid(sheetId) {
  const sheet = await db.get('sheets', sheetId);
  if (!sheet) { location.hash = '#/'; return; }
  const blob = await db.getBlob(sheet.imageKey);
  let grid = sheet.grid ? JSON.parse(JSON.stringify(sheet.grid)) : null;
  let mode = grid ? 'view' : 'first';
  let first = null;
  let adjust = null; // {axis:'col'|'row', i}

  const cols = h('input', { type: 'text', value: grid ? grid.cols.join(',') : 'A-G', class: 'narrow2' });
  const rows = h('input', { type: 'text', value: grid ? grid.rows.join(',') : '1-5', class: 'narrow2' });
  const help = h('p', { class: 'help' });
  const lineSelect = h('select', { 'aria-label': 'Grid line to move' });

  const pv = new PlanView({
    imageUrl: urlFor(blob), w: sheet.w, h: sheet.h, grid, label: sheet.name,
    onTap: (pt) => {
      if (mode === 'first') { first = pt; mode = 'last'; pv.setPins([{ x: pt.x, y: pt.y, label: '1', color: '#14212E' }]); }
      else if (mode === 'last') {
        const cl = makeLabels(cols.value), rl = makeLabels(rows.value);
        if (cl.length < 1 || rl.length < 1) { toast('Type the grid labels first.'); return; }
        grid = makeGrid(cols.value, rows.value, first, pt);
        mode = 'view';
        pv.setPins([]); pv.setGrid(grid);
      } else if (mode === 'adjust' && adjust) {
        if (adjust.axis === 'col') grid.colPos[adjust.i] = pt.x; else grid.rowPos[adjust.i] = pt.y;
        pv.setGrid(grid);
      }
      update();
    }
  });

  function update() {
    const cl = makeLabels(cols.value), rl = makeLabels(rows.value);
    if (mode === 'first') help.textContent = `Tap where grid lines ${cl[0] || '?'} and ${rl[0] || '?'} cross (first lines). Zoom in for accuracy.`;
    else if (mode === 'last') help.textContent = `Now tap where ${cl[cl.length - 1] || '?'} and ${rl[rl.length - 1] || '?'} cross (last lines).`;
    else if (mode === 'adjust') help.textContent = adjust ? `Tap the plan where line ${adjust.axis === 'col' ? grid.cols[adjust.i] : grid.rows[adjust.i]} should be.` : 'Pick a line, then tap where it should be.';
    else help.textContent = grid ? 'Check the dashed lines sit on the drawing\'s grid. If spacing is uneven, use "Move one line".' : '';
    lineSelect.innerHTML = '';
    if (grid) {
      grid.cols.forEach((c, i) => lineSelect.appendChild(h('option', { value: 'col:' + i }, 'Line ' + c + ' (left–right)')));
      grid.rows.forEach((r, i) => lineSelect.appendChild(h('option', { value: 'row:' + i }, 'Line ' + r + ' (top–bottom)')));
      if (adjust) lineSelect.value = adjust.axis + ':' + adjust.i;
    }
    adjustRow.style.display = mode === 'adjust' ? '' : 'none';
  }
  lineSelect.addEventListener('change', () => { const [a, i] = lineSelect.value.split(':'); adjust = { axis: a, i: +i }; update(); });
  const adjustRow = h('div', { class: 'row' }, lineSelect);
  const relabel = () => {
    if (!grid) { update(); return; }
    const cl = makeLabels(cols.value), rl = makeLabels(rows.value);
    if (cl.length === grid.cols.length && rl.length === grid.rows.length) { grid.cols = cl; grid.rows = rl; pv.setGrid(grid); }
    update();
  };
  cols.addEventListener('input', relabel);
  rows.addEventListener('input', relabel);

  mount(
    topbar('Grid: ' + sheet.name, `#/v/${sheet.visitId}/setup`),
    h('main', { class: 'page' },
      h('p', { class: 'muted small' }, 'Vertical lines (left to right) and horizontal lines (top to bottom). Use A-G, 1-5, 5-1 or a list like A,B,C.'),
      h('div', { class: 'row' }, field('Vertical lines', cols), field('Horizontal lines', rows)),
      help, adjustRow, pv.el,
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn small', onclick: () => { grid = null; first = null; mode = 'first'; adjust = null; pv.setGrid(null); pv.setPins([]); update(); } }, 'Start over'),
        h('button', { class: 'btn small', onclick: () => { if (!grid) { toast('Place the grid first.'); return; } mode = mode === 'adjust' ? 'view' : 'adjust'; adjust = null; update(); } }, 'Move one line'),
        h('button', { class: 'btn small ghost', onclick: async () => { if (!confirm('Remove the grid from this sheet?')) return; sheet.grid = null; await db.put('sheets', sheet); location.hash = `#/v/${sheet.visitId}/setup`; } }, 'Remove grid'))),
    h('div', { class: 'bottombar' }, h('button', {
      class: 'btn primary big', onclick: async () => {
        if (!grid) { toast('Tap the first and last grid crossings first.'); return; }
        sheet.grid = grid; await db.put('sheets', sheet);
        toast('Grid saved');
        location.hash = `#/v/${sheet.visitId}/setup`;
      }
    }, 'Save grid'))
  );
  update();
}

// ---------- GPS reference points for an outdoor sheet ----------

async function screenGeo(sheetId) {
  const sheet = await db.get('sheets', sheetId);
  if (!sheet) { location.hash = '#/'; return; }
  const blob = await db.getBlob(sheet.imageKey);
  const geo = sheet.geo ? JSON.parse(JSON.stringify(sheet.geo)) : { p1: null, p2: null };
  let active = geo.p1 && geo.p1.lat != null ? 'p2' : 'p1';
  let test = null;
  const status = h('div', { class: 'geo-status' });
  const pv = new PlanView({
    imageUrl: urlFor(blob), w: sheet.w, h: sheet.h, grid: sheet.grid, label: sheet.name,
    onTap: (pt) => { geo[active] = { ...(geo[active] || {}), x: pt.x, y: pt.y }; draw(); }
  });
  function pins() {
    const out = [];
    for (const k of ['p1', 'p2']) if (geo[k] && geo[k].x != null) out.push({ x: geo[k].x, y: geo[k].y, label: k === 'p1' ? '1' : '2', color: k === active ? '#1F5FA8' : '#4B5A68', active: k === active });
    if (test) out.push({ x: test.x, y: test.y, label: '●', color: '#2E8B57', ghost: true, aria: 'Your GPS position' });
    return out;
  }
  function draw() {
    pv.setPins(pins());
    status.innerHTML = '';
    for (const k of ['p1', 'p2']) {
      const p = geo[k];
      const txt = !p || p.x == null ? 'not placed' : p.lat == null ? 'placed on plan, GPS not read' : `GPS ±${p.acc} m`;
      status.appendChild(h('button', { class: 'chip' + (k === active ? ' on' : ''), onclick: () => { active = k; draw(); } }, `Point ${k === 'p1' ? 1 : 2}: ${txt}`));
    }
    if (geo.p1 && geo.p2 && geo.p1.lat != null && geo.p2.lat != null) {
      const d = metresBetween(geo.p1, geo.p2);
      status.appendChild(h('p', { class: 'small ' + (d < 15 ? 'warn-text' : 'muted') }, `Points are ${Math.round(d)} m apart.${d < 15 ? ' Pick points further apart (30 m or more) for a better fit.' : ''}`));
    }
  }
  const readBtn = h('button', {
    class: 'btn', onclick: async () => {
      const p = geo[active];
      if (!p || p.x == null) { toast('First tap the plan where you are standing.'); return; }
      const b = busy('Reading GPS… stand still for a few seconds.');
      try {
        const fix = await readGps(20000);
        Object.assign(p, { lat: fix.lat, lon: fix.lon, acc: fix.acc, at: fix.at });
        if (fix.acc > 15) toast(`GPS is only ±${fix.acc} m here. Wait in the open and read again for a better point.`, 5000);
        if (active === 'p1' && !(geo.p2 && geo.p2.lat != null)) active = 'p2';
      } catch (e) { alert(e.message); }
      b.done(); draw();
    }
  }, '📍 Read GPS here');
  const testBtn = h('button', {
    class: 'btn ghost', onclick: async () => {
      const b = busy('Reading GPS…');
      try {
        const fix = await readGps(15000);
        const pt = gpsToSheet(fix, geo, sheet.w, sheet.h);
        if (!pt) toast('Set both points first (at least a few metres apart).');
        else { test = pt; pv.centerOn(pt); toast(`You are here, ±${fix.acc} m.`); }
      } catch (e) { alert(e.message); }
      b.done(); draw();
    }
  }, 'Test my position');
  mount(
    topbar('GPS points: ' + sheet.name, `#/v/${sheet.visitId}/setup`),
    h('main', { class: 'page' },
      httpsBanner(),
      h('p', { class: 'help' }, 'Outdoors only. Stand at a spot you can find on the plan (a corner, a gate), tap that spot, then press "Read GPS here". Do the same at a second spot far from the first.'),
      status, h('div', { class: 'row wrap' }, readBtn, testBtn), pv.el),
    h('div', { class: 'bottombar' }, h('button', {
      class: 'btn primary big', onclick: async () => {
        sheet.geo = geo; await db.put('sheets', sheet); toast('GPS points saved');
        location.hash = `#/v/${sheet.visitId}/setup`;
      }
    }, 'Save GPS points'))
  );
  draw();
}

// ---------- Visit: plan with pins, photo list, take photo ----------

function photoInput(visit, sheetIdFn) {
  const input = h('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'visually-hidden', id: 'cam' });
  input.addEventListener('change', async () => {
    const f = input.files[0];
    if (!f) return;
    const b = busy('Saving photo…');
    try {
      const id = await addPhoto(visit, f, sheetIdFn());
      b.done();
      location.hash = `#/o/${id}`;
    } catch (e) { b.done(); alert('Could not save the photo: ' + (e.message || e)); }
  });
  return input;
}

async function addPhoto(visit, file, sheetId) {
  const fresh = await db.get('visits', visit.id); // the number counter may have moved
  const id = uid('ob_');
  const no = fresh.nextNo || 1;
  fresh.nextNo = no + 1;
  const photoKey = 'photo_' + id, thumbKey = 'thumb_' + id;
  await db.putBlob(photoKey, file, { type: file.type, name: file.name });
  try {
    const t = await resizeImage(file, 360, 'image/jpeg', 0.7);
    await db.putBlob(thumbKey, t.blob, { type: 'image/jpeg' });
  } catch (e) { /* no thumbnail: list shows a placeholder */ }
  const o = {
    id, visitId: visit.id, no, photoKey, thumbKey, photoName: file.name || '', capturedAt: Date.now(), savedAt: null,
    sheetId: sheetId || null, pin: null, gridRef: '', locSource: 'none', gps: null, gpsTried: false,
    severity: 'Info', tags: [], note: '', noteAi: '', title: '', action: '', owner: '', due: '', elementId: ''
  };
  await db.put('obs', o);
  fresh.events = fresh.events || [];
  fresh.events.push({ at: o.capturedAt, type: 'photo_added', detail: 'no ' + no });
  await db.put('visits', fresh);
  Object.assign(visit, fresh);
  return id;
}

async function screenVisit(visitId) {
  const { visit, sheets, obs } = await loadVisit(visitId);
  if (!visit) { location.hash = '#/'; return; }
  if (visit.status === 'setup') { location.replace(`#/v/${visit.id}/setup`); return; }
  const key = 'sheet_' + visit.id;
  let current = sessionStorage.getItem(key);
  if (!sheets.some((s) => s.id === current)) current = sheets[0] && sheets[0].id;
  const sheet = sheets.find((s) => s.id === current);

  const elapsed = h('span', null);
  const tick = () => {
    const end = visit.finishedAt || Date.now();
    const m = Math.max(0, Math.round((end - visit.startedAt) / 60000));
    elapsed.textContent = `Started ${hhmm(visit.startedAt)} · ${m} min${visit.finishedAt ? ' (finished ' + hhmm(visit.finishedAt) + ')' : ''}`;
  };
  tick();
  const timer = setInterval(tick, 30000);
  onLeave(() => clearInterval(timer));

  const switcher = h('div', { class: 'chips scroll', role: 'tablist', 'aria-label': 'Plan sheets' });
  for (const s of sheets) {
    const n = obs.filter((o) => o.sheetId === s.id).length;
    switcher.appendChild(h('button', {
      class: 'chip' + (s.id === current ? ' on' : ''), role: 'tab', 'aria-selected': s.id === current ? 'true' : 'false',
      onclick: () => { sessionStorage.setItem(key, s.id); render(); }
    }, s.name, n ? h('b', { class: 'count' }, String(n)) : null));
  }

  let planEl = h('div', { class: 'empty' }, 'No plan sheets.');
  if (sheet) {
    const blob = await db.getBlob(sheet.imageKey);
    const pv = new PlanView({
      imageUrl: urlFor(blob), w: sheet.w, h: sheet.h, grid: sheet.grid, label: sheet.name,
      pins: obs.filter((o) => o.sheetId === sheet.id && o.pin).map((o) => ({ id: o.id, x: o.pin.x, y: o.pin.y, label: o.no, color: SEV_COLOR[o.severity].dot, aria: `Photo ${o.no}, ${o.severity}` })),
      onPinClick: (id) => { location.hash = `#/o/${id}`; }
    });
    planEl = pv.el;
  }

  const c = countBySeverity(obs);
  const counts = h('div', { class: 'row wrap' }, ...SEVERITIES.slice().reverse().filter((s) => c[s]).map((s) => h('span', { class: 'row tight' }, sevChip(s, true), h('b', null, String(c[s])))));

  const list = h('div', { class: 'obs-list' });
  const sheetsById = Object.fromEntries(sheets.map((s) => [s.id, s]));
  for (const o of [...obs].reverse()) list.appendChild(obsRow(o, sheetsById));
  if (!obs.length) list.appendChild(h('p', { class: 'muted center' }, 'No photos yet. Tap "Take photo" to start.'));

  const finished = visit.status === 'finished';
  const cam = photoInput(visit, () => current);
  const actions = finished
    ? [h('a', { class: 'btn primary big', href: `#/v/${visit.id}/report` }, 'Report'),
      h('button', { class: 'btn big', onclick: () => reopen(visit) }, 'Add more photos')]
    : [h('label', { class: 'btn primary big cam', for: 'cam' }, '📷 Take photo'),
      h('button', { class: 'btn big', onclick: () => finishVisit(visit, obs) }, 'Finish visit')];

  mount(
    topbar(visit.name || 'Visit', '#/', h('a', { class: 'iconbtn', href: `#/v/${visit.id}/setup`, 'aria-label': 'Visit setup' }, '✎')),
    h('main', { class: 'page' },
      httpsBanner(),
      h('div', { class: 'row-between muted small' }, elapsed, counts),
      finished ? h('div', { class: 'banner ok' }, `Visit finished at ${hhmm(visit.finishedAt)}.`) : null,
      switcher, planEl,
      h('h2', null, `Photos (${obs.length})`),
      list),
    cam,
    h('div', { class: 'bottombar two' }, ...actions)
  );
}

function obsRow(o, sheetsById) {
  const img = h('img', { class: 'thumb', alt: '' });
  if (o.thumbKey) db.getBlob(o.thumbKey).then((b) => { if (b) img.src = urlFor(b); });
  const noLoc = !o.pin;
  return h('a', { class: 'obs-row', href: `#/o/${o.id}` },
    h('div', { class: 'thumb-wrap' }, img, h('span', { class: 'num', style: { background: SEV_COLOR[o.severity].dot } }, String(o.no))),
    h('div', { class: 'obs-text' },
      h('div', { class: 'row-between' }, h('strong', null, obsTitle(o)), sevChip(o.severity, true)),
      h('div', { class: 'muted small' + (noLoc ? ' warn-text' : '') }, noLoc ? 'Not pinned yet' : whereText(o, sheetsById)),
      h('div', { class: 'muted small' }, hhmm(o.capturedAt) + (o.action ? ' · action' : '') + (o.savedAt ? '' : ' · draft'))));
}

async function finishVisit(visit, obs) {
  if (!obs.length && !confirm('No photos yet. Finish the visit anyway?')) return;
  const unpinned = obs.filter((o) => !o.pin).length;
  if (unpinned && !confirm(`${unpinned} photo(s) have no pin on a plan. Finish anyway? You can still pin them later.`)) return;
  visit.status = 'finished';
  visit.finishedAt = Date.now();
  await logEvent(visit, 'visit_finished', `${obs.length} photos`);
  location.hash = `#/v/${visit.id}/report`;
}

async function reopen(visit) {
  if (!confirm('Add more photos? The visit end time and report time will be measured again when you finish.')) return;
  visit.status = 'active';
  await logEvent(visit, 'visit_reopened', `previous end ${localStamp(visit.finishedAt)}, report ${localStamp(visit.reportAt)}`);
  visit.finishedAt = null; visit.reportAt = null; visit.exportedAt = null;
  await db.put('visits', visit);
  location.hash = `#/v/${visit.id}`;
}

// ---------- Observation editor ----------

async function screenObs(obsId) {
  const o = await db.get('obs', obsId);
  if (!o) { location.hash = '#/'; return; }
  const { visit, sheets, obs } = await loadVisit(o.visitId);
  const st = await settings();
  const save = debounce(() => db.put('obs', o), 300);
  onLeave(() => save.flush());
  const patch = (f) => { Object.assign(o, f); save(); };
  let stopNote = null, stopGrid = null;
  onLeave(() => { stopNote && stopNote(); stopGrid && stopGrid(); });

  const photo = h('img', { class: 'photo', alt: `Photo ${o.no}` });
  db.getBlob(o.photoKey).then((b) => { if (b) photo.src = urlFor(b); });

  // ----- location -----
  let sheet = sheets.find((s) => s.id === o.sheetId) || null;
  const locBox = h('div', { class: 'loc-box' });
  const locLine = h('div', { class: 'loc-line' });
  const gpsLine = h('div', { class: 'muted small' });
  const gridInput = h('input', { type: 'text', placeholder: 'grid C-4', 'aria-label': 'Grid reference', class: 'grid-input', autocapitalize: 'characters' });
  let pv = null;

  const sheetSelect = h('select', { 'aria-label': 'Plan sheet' }, h('option', { value: '' }, 'No plan sheet'), ...sheets.map((s) => h('option', { value: s.id }, s.name)));
  sheetSelect.value = o.sheetId || '';
  sheetSelect.addEventListener('change', () => {
    sheet = sheets.find((s) => s.id === sheetSelect.value) || null;
    patch({ sheetId: sheet ? sheet.id : null, pin: null, gridRef: '', locSource: 'none' });
    if (sheet) sessionStorage.setItem('sheet_' + visit.id, sheet.id);
    drawPlan();
  });

  function setPin(pt, source) {
    const gridRef = sheet && sheet.grid ? describePoint(pt, sheet.grid) : '';
    patch({ pin: { x: pt.x, y: pt.y }, locSource: source, gridRef });
    if (pv) pv.setPins(pinsFor());
    showLoc();
  }

  function pinsFor() {
    const others = obs.filter((x) => x.id !== o.id && x.sheetId === o.sheetId && x.pin)
      .map((x) => ({ id: x.id, x: x.pin.x, y: x.pin.y, label: x.no, color: '#9AA6B2', ghost: true }));
    if (o.pin) others.push({ id: o.id, x: o.pin.x, y: o.pin.y, label: o.no, color: SEV_COLOR[o.severity].dot, active: true, draggable: true, aria: 'This photo; drag to adjust' });
    return others;
  }

  const SRC = { tap: 'tapped on plan', drag: 'adjusted by drag', gps: 'from GPS', voice: 'from voice', typed: 'typed grid', none: '' };
  function showLoc() {
    if (!sheet) locLine.textContent = 'Pick the plan sheet for this photo.';
    else if (!o.pin) locLine.textContent = 'Tap the spot on the plan, or let GPS (or your voice: "grid C-4") place the pin.';
    else locLine.textContent = `📍 ${o.gridRef || 'Pinned'}${SRC[o.locSource] ? ' · ' + SRC[o.locSource] : ''}. Drag the pin to adjust.`;
    gpsLine.textContent = o.gps ? `GPS ${o.gps.lat.toFixed(6)}, ${o.gps.lon.toFixed(6)} · ±${o.gps.acc} m${o.gps.acc > 20 ? ' (weak: indoors, use the plan)' : ''}` : (o.gpsTried ? 'No GPS reading.' : '');
    gridInput.disabled = !(sheet && sheet.grid);
    gridInput.placeholder = sheet && sheet.grid ? `grid ${sheet.grid.cols[2] || sheet.grid.cols[0]}-${sheet.grid.rows[3] || sheet.grid.rows[0]}` : 'No grid on this sheet';
  }

  async function drawPlan() {
    locBox.innerHTML = '';
    pv = null;
    if (sheet) {
      const blob = await db.getBlob(sheet.imageKey);
      pv = new PlanView({
        imageUrl: urlFor(blob), w: sheet.w, h: sheet.h, grid: sheet.grid, label: sheet.name, pins: pinsFor(),
        onTap: (pt) => setPin(pt, 'tap'),
        onPinMove: (id, pt) => { if (id === o.id) setPin(pt, 'drag'); }
      });
      locBox.appendChild(pv.el);
      if (o.pin) { pv.setZoom(2); pv.centerOn(o.pin); }
    }
    showLoc();
  }

  const applyGrid = (text, source) => {
    if (!sheet || !sheet.grid) { toast('This sheet has no grid. Set it in visit setup.'); return; }
    const ref = parseGridRef(text, sheet.grid);
    if (!ref) { toast(`Could not read a grid reference in "${text}". Try "C 4".`); return; }
    const pt = refToPoint(ref, sheet.grid);
    patch({ pin: pt, gridRef: refLabel(ref), locSource: source });
    if (pv) { pv.setPins(pinsFor()); pv.centerOn(pt); }
    gridInput.value = refLabel(ref);
    showLoc();
  };
  gridInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applyGrid(gridInput.value, 'typed'); } });
  const gridGo = h('button', { class: 'btn small', onclick: () => applyGrid(gridInput.value, 'typed') }, 'Place');
  const gridMic = h('button', {
    class: 'iconbtn mic', 'aria-label': 'Say the grid reference', onclick: () => {
      if (stopGrid) { stopGrid(); return; }
      if (!sheet || !sheet.grid) { toast('This sheet has no grid. Set it in visit setup.'); return; }
      gridMic.classList.add('on');
      gridInput.value = '';
      stopGrid = listen({
        lang: st.gridLang, continuous: false,
        onText: (fin, interim) => { gridInput.value = fin || interim; },
        onEnd: (fin) => { gridMic.classList.remove('on'); stopGrid = null; if (fin) applyGrid(fin, 'voice'); },
        onError: (e) => { gridMic.classList.remove('on'); stopGrid = null; toast(e.message, 4000); }
      });
    }
  }, '🎤');

  async function useGps(quiet) {
    const b = quiet ? null : busy('Reading GPS…');
    try {
      const fix = await readGps(quiet ? 12000 : 20000);
      patch({ gps: fix, gpsTried: true });
      if (sheet && sheet.kind === 'outdoor' && sheet.geo) {
        const pt = gpsToSheet(fix, sheet.geo, sheet.w, sheet.h);
        if (pt && pt.x >= 0 && pt.x <= 1 && pt.y >= 0 && pt.y <= 1 && (!quiet || !o.pin)) {
          setPin(pt, 'gps');
          if (pv) pv.centerOn(pt);
          if (!quiet) toast(`Pinned from GPS, ±${fix.acc} m. Drag to adjust.`);
        } else if (!quiet) toast('GPS position is outside this sheet.');
      } else if (!quiet) {
        toast(sheet && sheet.kind === 'outdoor' ? 'GPS saved. Set two GPS points on this sheet to place pins from GPS.' : `GPS saved (±${fix.acc} m). Indoors, tap the plan for the pin.`, 4500);
      }
    } catch (e) {
      patch({ gpsTried: true });
      if (!quiet) alert(e.message);
    }
    b && b.done();
    showLoc();
  }
  const gpsBtn = h('button', { class: 'btn small', onclick: () => useGps(false) }, '📍 GPS');

  // ----- note, severity, tags, action -----
  const note = h('textarea', { rows: 4, placeholder: 'What is the issue? Type or press the mic and speak.', 'aria-label': 'Note' });
  note.value = o.note || '';
  note.addEventListener('input', () => patch({ note: note.value }));
  const noteMic = h('button', {
    class: 'iconbtn mic', 'aria-label': 'Dictate the note', onclick: () => {
      if (stopNote) { stopNote(); return; }
      const base = note.value.trim();
      noteMic.classList.add('on');
      stopNote = listen({
        lang: st.noteLang, continuous: true,
        onText: (fin, interim) => { note.value = [base, fin, interim].filter(Boolean).join(' '); patch({ note: [base, fin].filter(Boolean).join(' ') }); },
        onEnd: () => { noteMic.classList.remove('on'); stopNote = null; patch({ note: note.value.trim() }); },
        onError: (e) => { noteMic.classList.remove('on'); stopNote = null; toast(e.message, 4000); }
      });
    }
  }, '🎤');

  const sevRow = h('div', { class: 'chips wrap', role: 'radiogroup', 'aria-label': 'Severity' });
  const drawSev = () => {
    sevRow.innerHTML = '';
    for (const s of SEVERITIES) {
      const c = SEV_COLOR[s];
      const on = o.severity === s;
      sevRow.appendChild(h('button', {
        class: 'chip sevchip' + (on ? ' on' : ''), role: 'radio', 'aria-checked': on ? 'true' : 'false',
        style: on ? { background: c.bg, color: c.fg, borderColor: c.dot } : {},
        onclick: () => { patch({ severity: s }); drawSev(); if (pv) pv.setPins(pinsFor()); }
      }, h('i', { style: { background: c.dot } }), s));
    }
  };
  drawSev();

  const customTags = await db.getSetting('customTags', []);
  const tagRow = h('div', { class: 'chips wrap' });
  const drawTags = () => {
    tagRow.innerHTML = '';
    const all = [...new Set([...DEFAULT_TAGS, ...customTags, ...(o.tags || [])])];
    for (const t of all) {
      const on = (o.tags || []).includes(t);
      tagRow.appendChild(h('button', { class: 'chip' + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false', onclick: () => { patch({ tags: on ? o.tags.filter((x) => x !== t) : [...(o.tags || []), t] }); drawTags(); } }, t));
    }
    tagRow.appendChild(h('button', {
      class: 'chip add', onclick: async () => {
        const t = (prompt('New tag') || '').trim();
        if (!t) return;
        if (!customTags.includes(t) && !DEFAULT_TAGS.includes(t)) { customTags.push(t); await db.setSetting('customTags', customTags); }
        patch({ tags: [...new Set([...(o.tags || []), t])] }); drawTags();
      }
    }, '+ Tag'));
  };
  drawTags();

  const text = (key, attrs = {}) => {
    const el = h('input', { type: 'text', value: o[key] || '', ...attrs });
    el.addEventListener('input', () => patch({ [key]: el.value }));
    return el;
  };

  const doneBtn = h('button', {
    class: 'btn primary big', onclick: async () => {
      stopNote && stopNote(); stopGrid && stopGrid();
      const first = !o.savedAt;
      o.savedAt = o.savedAt || Date.now();
      save.flush();
      await db.put('obs', o);
      if (first) await logEvent(visit, 'photo_saved', 'no ' + o.no);
      location.hash = `#/v/${visit.id}`;
    }
  }, 'Save');
  const delBtn = h('button', {
    class: 'btn danger', onclick: async () => {
      if (!confirm(`Delete photo ${o.no} and its notes?`)) return;
      save.flush();
      await db.del('blobs', o.photoKey); if (o.thumbKey) await db.del('blobs', o.thumbKey);
      await db.del('obs', o.id);
      await logEvent(visit, 'photo_deleted', 'no ' + o.no);
      location.hash = `#/v/${visit.id}`;
    }
  }, 'Delete');

  mount(
    topbar(`Photo ${o.no}`, `#/v/${visit.id}`),
    h('main', { class: 'page' },
      httpsBanner(),
      photo,
      h('section', { class: 'section' },
        h('h2', null, 'Location'),
        h('div', { class: 'row' }, sheetSelect),
        locLine, locBox,
        h('div', { class: 'row wrap' }, gpsBtn, h('span', { class: 'row tight grow' }, gridInput, gridMic, gridGo)),
        gpsLine),
      h('section', { class: 'section' },
        h('div', { class: 'row-between' }, h('h2', null, 'Note'), noteMic),
        note,
        !speechSupported() ? h('p', { class: 'muted small' }, 'Voice typing here needs HTTPS and Chrome or Safari. The microphone key on the phone keyboard also works.') : null),
      h('section', { class: 'section' }, h('h2', null, 'Severity'), sevRow),
      h('section', { class: 'section' }, h('h2', null, 'Tags'), tagRow),
      h('section', { class: 'section' },
        h('h2', null, 'Action item'),
        field('Action', text('action', { placeholder: 'e.g. Replace cracked tile' })),
        h('div', { class: 'row' }, field('Owner', text('owner', { placeholder: 'Who' })), field('Due', text('due', { type: 'date' })))),
      h('section', { class: 'section' },
        field('Title (optional)', text('title', { placeholder: 'Short title for the report' }), 'Left empty, the report uses the first sentence of the note.'),
        h('p', { class: 'muted small' }, `Taken ${localStamp(o.capturedAt)}${o.photoName ? ' · ' + o.photoName : ''}`))),
    h('div', { class: 'bottombar two' }, delBtn, doneBtn)
  );
  await drawPlan();

  // first time: read GPS quietly so every photo carries a position and its accuracy
  if (!o.gps && !o.gpsTried && st.autoGps && gpsSupported() && window.isSecureContext) useGps(true);
}

// ---------- Report ----------

async function screenReport(visitId) {
  const { visit, sheets, obs } = await loadVisit(visitId);
  if (!visit) { location.hash = '#/'; return; }
  if (!visit.summary) { visit.summary = makeSummary(visit, obs, sheets); await db.put('visits', visit); }
  const finished = visit.status === 'finished';

  const timingBox = h('div', { class: 'card timing' });
  const drawTiming = () => {
    timingBox.innerHTML = '';
    const rows = [
      ['Visit started', localStamp(visit.startedAt)],
      ['Visit finished', visit.finishedAt ? localStamp(visit.finishedAt) : 'not yet'],
      ['First Word report', visit.reportAt ? `${localStamp(visit.reportAt)} (${minutesBetween(visit.finishedAt, visit.reportAt)} min after finish)` : 'not made yet'],
      ['Folder exported', visit.exportedAt ? `${localStamp(visit.exportedAt)} (${minutesBetween(visit.finishedAt, visit.exportedAt)} min after finish)` : 'not yet']
    ];
    timingBox.appendChild(h('h2', null, 'Timing (evidence)'));
    for (const [k, v] of rows) timingBox.appendChild(h('div', { class: 'row-between small' }, h('span', { class: 'muted' }, k), h('span', null, v)));
    if (visit.finishedAt && !visit.reportAt) {
      const live = h('p', { class: 'small accent' });
      const t = () => { live.textContent = `${Math.round((Date.now() - visit.finishedAt) / 60000)} min since the visit ended.`; };
      t(); const id = setInterval(t, 20000); onLeave(() => clearInterval(id));
      timingBox.appendChild(live);
    }
  };
  drawTiming();

  const draftBadge = h('span', { class: 'pill draft' }, 'Auto-draft (rules, no AI yet)');
  const summary = h('textarea', { rows: 7, 'aria-label': 'Summary' });
  summary.value = visit.summary;
  const saveV = debounce(() => db.put('visits', visit), 300);
  onLeave(() => saveV.flush());
  summary.addEventListener('input', () => { visit.summary = summary.value; visit.summaryEdited = true; draftBadge.style.display = 'none'; saveV(); });
  if (visit.summaryEdited) draftBadge.style.display = 'none';

  const first = fixFirst(obs);
  const sheetsById = Object.fromEntries(sheets.map((s) => [s.id, s]));
  const fixList = h('div', { class: 'obs-list' }, ...(first.length ? first.map((o) => obsRow(o, sheetsById)) : [h('p', { class: 'muted' }, 'No Safety, Critical or Major items.')]));

  const result = h('p', { class: 'small muted' });
  const run = async (fn, label) => {
    saveV.flush();
    const b = busy(label);
    try {
      const r = await fn(visit.id, b.set);
      b.done();
      const how = await shareOrDownload(r.blob, r.name);
      result.textContent = how === 'cancelled' ? 'Sharing cancelled. The file is ready; press again to share or save it.' : `${r.name} (${bytesLabel(r.blob.size)}) ${how === 'shared' ? 'shared' : 'downloaded'}.`;
      Object.assign(visit, await db.get('visits', visit.id));
      drawTiming();
    } catch (e) {
      b.done();
      console.error(e);
      alert('Could not make the file: ' + (e.message || e));
    }
  };

  mount(
    topbar('Report', `#/v/${visit.id}`),
    h('main', { class: 'page' },
      !finished ? h('div', { class: 'banner warn' }, 'The visit is still open. Finish it so the time from visit end to report is measured.',
        h('button', { class: 'btn small', onclick: () => finishVisit(visit, obs) }, 'Finish visit now')) : null,
      timingBox,
      h('section', { class: 'section' },
        h('div', { class: 'row-between' }, h('h2', null, 'Summary'), draftBadge),
        h('p', { class: 'muted small' }, DRAFT_MARK),
        summary,
        h('button', {
          class: 'btn small ghost', onclick: async () => {
            if (visit.summaryEdited && !confirm('Replace your edited summary with a new draft?')) return;
            visit.summary = makeSummary(visit, obs, sheets); visit.summaryEdited = false;
            summary.value = visit.summary; draftBadge.style.display = ''; await db.put('visits', visit);
          }
        }, 'Rewrite draft from photos')),
      h('section', { class: 'section' }, h('h2', null, `Fix first (${first.length})`), fixList),
      h('section', { class: 'section' },
        h('h2', null, 'Export'),
        h('p', { class: 'muted small' }, `Layout: ${visit.templateName ? "your template " + visit.templateName : "built-in"}. ${obs.length} photo${obs.length === 1 ? "" : "s"}, ${sheets.length} plan sheet${sheets.length === 1 ? "" : "s"}.`),
        h('div', { class: 'stack' },
          h('button', { class: 'btn primary big', onclick: () => run(makeReport, 'Making the Word report…') }, 'Make Word report'),
          h('button', { class: 'btn big', onclick: () => run(exportVisitZip, 'Packing the visit folder…') }, 'Export visit folder (.zip)')),
        h('p', { class: 'muted small' }, 'The folder holds photos/, observations.csv, report.docx, plans_with_pins/, timing.csv and visit.json.'),
        result),
      h('section', { class: 'section' },
        h('h2', null, 'Open on the PC'),
        h('p', { class: 'muted small' }, 'Pack the whole visit (plans, photos, pins, notes) and open it in Site Capture on the PC to finish the report there. Send the file privately.'),
        h('button', { class: 'btn', onclick: () => { saveV.flush(); sendPackage(visit.id, (m) => { result.textContent = m; }); } }, 'Export visit package')),
      finished ? h('button', { class: 'btn ghost', onclick: () => reopen(visit) }, 'Add more photos') : null)
  );
}

// ---------- Settings ----------

async function screenSettings() {
  const st = await settings();
  const preparedBy = h('input', { type: 'text', value: st.preparedBy, placeholder: 'Your name' });
  preparedBy.addEventListener('input', () => db.setSetting('preparedBy', preparedBy.value));
  const langSel = (key, value) => {
    const el = h('select', null,
      h('option', { value: 'vi-VN' }, 'Vietnamese'), h('option', { value: 'en-US' }, 'English (US)'), h('option', { value: 'en-GB' }, 'English (UK)'));
    el.value = value;
    el.addEventListener('change', () => db.setSetting(key, el.value));
    return el;
  };
  const autoGps = h('input', { type: 'checkbox' });
  autoGps.checked = !!st.autoGps;
  autoGps.addEventListener('change', () => db.setSetting('autoGps', autoGps.checked));
  const storage = h('p', { class: 'muted small' });
  if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then((e) => { storage.textContent = `Using ${bytesLabel(e.usage || 0)} on this phone.`; });
  mount(
    topbar('Settings', '#/'),
    h('main', { class: 'page' },
      h('section', { class: 'section' },
        field('Prepared by (default for new visits)', preparedBy),
        field('Voice language for notes', langSel('noteLang', st.noteLang)),
        field('Voice language for grid references', langSel('gridLang', st.gridLang)),
        h('label', { class: 'row' }, autoGps, h('span', null, 'Read GPS for each new photo (needs HTTPS)'))),
      await syncSettings(),
      h('section', { class: 'section' },
        h('h2', null, 'Data on this phone'), storage,
        h('p', { class: 'muted small' }, 'Visits, plans and photos stay in this browser until you export or sync them. Clearing the browser data removes them.'),
        h('button', {
          class: 'btn danger', onclick: async () => {
            if (!confirm('Delete all visits, plans and photos from this phone? This cannot be undone.')) return;
            await db.wipeAll(); location.hash = '#/'; location.reload();
          }
        }, 'Delete all data')),
      h('p', { class: 'muted small center' }, 'Site Capture demo · own code · idea credit: SiteScribe'))
  );
}

async function syncSettings() {
  const c = await cloud();
  const provider = h('select', null,
    h('option', { value: 'off' }, 'Off (this device only)'),
    h('option', { value: 'gdrive' }, 'Google Drive (your account)'),
    h('option', { value: 'onedrive' }, 'OneDrive (work account)'));
  provider.value = c ? c.key : 'off';
  provider.addEventListener('change', async () => { await db.setSetting('syncProvider', provider.value); render(); });
  const body = !c ? [] : c.key === 'gdrive' ? await gdriveFields() : await onedriveFields();
  return h('section', { class: 'section' },
    h('h2', null, 'Sync between devices'),
    h('p', { class: 'muted small' }, 'Keep visits, plans and photos in your own cloud storage, so the PC and the phone see the same visits. Nothing is sent until you sign in and tap Sync. Plan sheets can be confidential: store them only where your company allows.'),
    field('Sync with', provider), ...body);
}

function syncButtons(mod, who, last) {
  return h('div', { class: 'row-between' },
    h('span', { class: 'muted small' }, who ? `Signed in as ${who}${last ? ' · last sync ' + localStamp(last) : ''}` : 'Not signed in'),
    who
      ? h('span', null,
        h('button', { class: 'btn small', onclick: runSync }, 'Sync now'), ' ',
        h('button', { class: 'btn ghost small', onclick: async () => { await mod.signOut(); toast('Signed out on this device.'); render(); } }, 'Sign out'))
      : h('button', { class: 'btn small', onclick: runSync }, 'Sign in and sync'));
}

function hiddenButton(mod, hidden) {
  return hidden ? h('button', { class: 'btn ghost small', onclick: async () => { await mod.showHiddenAgain(); toast('Hidden visits will come back on the next sync.'); render(); } }, `Bring back ${hidden} hidden visit${hidden === 1 ? '' : 's'}`) : null;
}

async function gdriveFields() {
  const cfg = await gdrive.config();
  const clientId = h('input', { type: 'text', value: cfg.clientId, placeholder: '1234567890-abc….apps.googleusercontent.com', autocomplete: 'off', spellcheck: 'false' });
  clientId.addEventListener('change', async () => {
    const id = clientId.value.trim();
    if (id && !/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/i.test(id)) { toast('The client ID looks wrong: it should end with .apps.googleusercontent.com'); return; }
    if (id !== cfg.clientId && await gdrive.signedInAs()) await gdrive.signOut();
    await db.setSetting('gdClientId', id);
    gdrive.reset();
    render();
  });
  const originBox = h('input', { type: 'text', value: gdrive.origin(), readonly: true });
  originBox.addEventListener('focus', () => originBox.select());
  const who = cfg.clientId ? await gdrive.signedInAs() : null;
  return [
    field('OAuth client ID (Google Cloud)', clientId),
    field('Authorised JavaScript origin for the OAuth client', originBox, 'Add this exact address to the client in Google Cloud.'),
    h('p', { class: 'muted small' }, 'Files go to a folder "Site Capture" in your My Drive. The app can see only the files it made there.'),
    cfg.clientId ? syncButtons(gdrive, who, await db.getSetting('gdLastSync', 0)) : null,
    hiddenButton(gdrive, await gdrive.hiddenCount())
  ];
}

async function onedriveFields() {
  const cfg = await onedrive.config();
  const clientId = h('input', { type: 'text', value: cfg.clientId, placeholder: '00000000-0000-0000-0000-000000000000', autocomplete: 'off', spellcheck: 'false' });
  const tenant = h('input', { type: 'text', value: cfg.tenant === 'organizations' ? '' : cfg.tenant, placeholder: 'Directory (tenant) ID, or leave empty', autocomplete: 'off', spellcheck: 'false' });
  const mode = h('select', null,
    h('option', { value: 'appfolder' }, 'App folder: OneDrive > Apps (least access)'),
    h('option', { value: 'myfiles' }, 'Folder "Site Capture" in My files'));
  mode.value = cfg.mode;
  const saveCfg = async () => {
    const id = clientId.value.trim();
    if (id && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) { toast('The client ID looks wrong: it should be a GUID like 1a2b3c4d-....'); return; }
    await db.setSetting('odClientId', id);
    await db.setSetting('odTenant', tenant.value.trim());
    await db.setSetting('odMode', mode.value);
    onedrive.reset();
    render();
  };
  clientId.addEventListener('change', saveCfg);
  tenant.addEventListener('change', saveCfg);
  mode.addEventListener('change', async () => {
    if (await onedrive.signedInAs()) await onedrive.signOut();
    await saveCfg();
    toast('Folder changed. Sign in again to sync with it.');
  });
  const redirect = h('input', { type: 'text', value: onedrive.redirectUri(), readonly: true });
  redirect.addEventListener('focus', () => redirect.select());
  const who = cfg.clientId ? await onedrive.signedInAs() : null;
  return [
    field('Application (client) ID', clientId),
    field('Directory (tenant) ID', tenant, 'Leave empty to sign in with any work account.'),
    field('Where to keep the data', mode),
    field('Redirect URI for the app registration', redirect, 'Register this exact address as a Single-page application redirect URI.'),
    cfg.clientId ? syncButtons(onedrive, who, await db.getSetting('odLastSync', 0)) : null,
    hiddenButton(onedrive, await onedrive.hiddenCount())
  ];
}

// ---------- start ----------

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* offline cache is optional */ });
}
// Finish a Microsoft sign-in first, so its ?code=... answer never reaches the router.
(async () => {
  if (onedrive.isAuthResponse()) {
    try { await onedrive.init(); } catch (e) { console.error(e); toast('OneDrive sign-in did not finish: ' + (e.message || e), 6000); }
    if (onedrive.isAuthResponse()) history.replaceState(null, '', location.pathname + location.hash);
  }
  render();
})();
