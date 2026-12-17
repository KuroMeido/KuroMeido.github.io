// Exports: CSV, JSON and a Word report (docx writer reused from the site capture prototype).
import { buildDocx } from './docx.js';

const COLS = ['n', 'status', 'type', 'elementName', 'elementId', 'category', 'level', 'deviationCm', 'note', 'createdAt', 'posModel'];

function save(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function stamp() { const d = new Date(); return d.toISOString().slice(0, 16).replace(/[-:T]/g, ''); }
function baseName(store) { return (store.meta.sessionName || 'siteoverlay').replace(/[^\w\-]+/g, '_').slice(0, 40) + '_' + stamp(); }

export function toCsv(store) {
  const esc = (v) => { const s = v == null ? '' : Array.isArray(v) ? v.join(' ') : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const rows = store.issues.map((it) => COLS.map((c) => esc(c === 'createdAt' ? new Date(it[c]).toISOString() : it[c])).join(','));
  return '\uFEFF' + [COLS.join(','), ...rows].join('\r\n');
}
export function downloadCsv(store) { save(new Blob([toCsv(store)], { type: 'text/csv' }), baseName(store) + '.csv'); }
export function downloadJson(store) {
  const data = { app: 'SiteOverlay AR prototype', exportedAt: new Date().toISOString(), meta: store.meta, evidence: store.evidence(), log: store.log_, issues: store.issues };
  save(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), baseName(store) + '.json');
}

function dataUrlToBytes(u) { const b = atob(u.split(',')[1]); const a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
function imgSize(u) { return new Promise((r) => { const i = new Image(); i.onload = () => r({ w: i.width, h: i.height }); i.onerror = () => r({ w: 4, h: 3 }); i.src = u; }); }

export async function buildReportBlocks(store, sizeOf = imgSize) {
  const ev = store.evidence();
  const fmt = (t) => (t ? new Date(t).toLocaleString() : '-');
  const blocks = [
    { type: 'title', text: 'Site check report: model vs built' },
    { type: 'table', labelCol: true, widths: [0.35, 0.65], rows: [
      ['Session', ev.sessionName || '-'], ['Model', ev.modelName || '-'], ['Mode', ev.mode], ['Started', fmt(ev.startedAt)],
      ['Alignment', ev.alignment ? `${ev.alignment.method}${ev.alignment.scaleErrorCm != null ? `, A–B gap ${ev.alignment.scaleErrorCm} cm` : ''}` : 'not aligned'],
      ['Time to align', ev.secondsToAlign != null ? `${ev.secondsToAlign} s (measured)` : '-'],
      ['Elements checked', String(ev.checks)], ['Issues (not OK)', String(ev.issuesOpen)],
      ['Median time between checks', ev.medianSecondsBetweenChecks != null ? `${ev.medianSecondsBetweenChecks} s (measured)` : '-'],
    ] },
    { type: 'note', text: 'Deviation values come from the phone AR tracking (ARCore) and are indicative, not survey grade. Confirm critical items with a tape or total station.' },
    { type: 'h1', text: 'Checks and issues' },
  ];
  const rows = [['#', 'Status', 'Element', 'Category', 'Δ cm', 'Note']];
  for (const it of store.issues) rows.push([String(it.n), it.status, it.elementName, it.category || (it.type === 'reality' ? 'real point' : ''), it.deviationCm ?? '', it.note || '']);
  blocks.push(store.issues.length ? { type: 'table', header: true, widths: [0.06, 0.13, 0.25, 0.18, 0.08, 0.30], rows } : { type: 'p', text: 'No checks recorded.' });
  const images = {};
  const withPhotos = store.issues.filter((x) => x.photo);
  if (withPhotos.length) {
    blocks.push({ type: 'h1', text: 'Photos' });
    for (const it of withPhotos) {
      const id = 'p' + it.n; const sz = await sizeOf(it.photo);
      images[id] = { data: dataUrlToBytes(it.photo), ext: 'jpeg', w: sz.w, h: sz.h };
      blocks.push({ type: 'h2', text: `#${it.n} ${it.elementName} (${it.status})` }, { type: 'image', imageId: id, widthCm: 12 });
      if (it.note) blocks.push({ type: 'p', text: it.note });
    }
  }
  return { blocks, images };
}

export async function downloadDocx(store) {
  const { blocks, images } = await buildReportBlocks(store);
  const data = await buildDocx({ JSZip: window.JSZip, blocks, images, title: store.meta.sessionName || 'Site check report' });
  save(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), baseName(store) + '.docx');
}
