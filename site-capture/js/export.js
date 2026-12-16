// Export: Word report, CSV, plans with pins and the per-visit folder (zip).
import * as db from './db.js';
import { loadImage, resizeImage, canvasToBlob, dateKey, slug, localStamp, SEV_COLOR, download, photoFileName } from './util.js';
export { photoFileName };
import { buildDocx } from './docx.js';
import { reportBlocks, reportFields, timing } from './report.js';

let zipReady = null;
export function loadJSZip() {
  if (zipReady) return zipReady;
  zipReady = new Promise((resolve, reject) => {
    if (window.JSZip) { resolve(window.JSZip); return; }
    const s = document.createElement('script');
    s.src = 'lib/jszip.min.js';
    s.onload = () => (window.JSZip ? resolve(window.JSZip) : reject(new Error('Zip library did not load.')));
    s.onerror = () => { zipReady = null; reject(new Error('Zip library did not load.')); };
    document.head.appendChild(s);
  });
  return zipReady;
}

export async function loadVisit(visitId) {
  const visit = await db.get('visits', visitId);
  const sheets = (await db.byVisit('sheets', visitId)).sort((a, b) => a.order - b.order);
  const obs = (await db.byVisit('obs', visitId)).sort((a, b) => a.no - b.no);
  return { visit, sheets, obs };
}

export async function logEvent(visit, type, detail = '') {
  visit.events = visit.events || [];
  visit.events.push({ at: Date.now(), type, detail });
  await db.put('visits', visit);
}

export function folderName(visit) {
  return `${dateKey(visit.startedAt || visit.createdAt)}_${slug(visit.name || visit.site)}`;
}

// Draw a sheet with numbered pins (and a light grid), long side at most maxSide.
export async function renderPlanWithPins(sheet, obs, maxSide = 2400) {
  const blob = await db.getBlob(sheet.imageKey);
  const { img, url } = await loadImage(blob);
  try {
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale), hgt = Math.round(img.naturalHeight * scale);
    const c = document.createElement('canvas');
    c.width = w; c.height = hgt;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, hgt);
    ctx.drawImage(img, 0, 0, w, hgt);
    const r = Math.max(14, Math.round(Math.max(w, hgt) / 75));
    for (const o of obs.filter((x) => x.sheetId === sheet.id && x.pin)) {
      const x = o.pin.x * w, y = o.pin.y * hgt;
      ctx.beginPath(); ctx.arc(x, y, r + 3, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = (SEV_COLOR[o.severity] || SEV_COLOR.Info).dot; ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = `700 ${Math.round(r * 1.1)}px Inter, Arial, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(o.no), x, y + 1);
    }
    return { blob: await canvasToBlob(c, 'image/jpeg', 0.86), w, h: hgt };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function bytes(blob) { return new Uint8Array(await blob.arrayBuffer()); }

export async function makeReport(visitId, onProgress = () => {}) {
  const JSZip = await loadJSZip();
  const { visit, sheets, obs } = await loadVisit(visitId);
  if (!visit.reportAt) {
    visit.reportAt = Date.now();
    await logEvent(visit, 'report_made', 'first Word report');
  } else {
    await logEvent(visit, 'report_remade', '');
  }
  const images = {};
  const planImages = new Set(), photoImages = new Set();
  for (const s of sheets) {
    if (!obs.some((o) => o.sheetId === s.id && o.pin)) continue;
    onProgress(`Drawing pins on ${s.name}…`);
    const r = await renderPlanWithPins(s, obs, 2200);
    images['plan_' + s.id] = { data: await bytes(r.blob), ext: 'jpeg', w: r.w, h: r.h };
    planImages.add(s.id);
  }
  let i = 0;
  for (const o of obs) {
    i++;
    const pb = o.photoKey && await db.getBlob(o.photoKey);
    if (!pb) continue;
    onProgress(`Adding photo ${i} of ${obs.length}…`);
    try {
      const r = await resizeImage(pb, 1280, 'image/jpeg', 0.8);
      images['photo_' + o.id] = { data: await bytes(r.blob), ext: 'jpeg', w: r.w, h: r.h };
      photoImages.add(o.id);
    } catch (e) { /* unreadable photo: leave it out of the report, it stays in the folder */ }
  }
  let template = null;
  if (visit.templateKey) {
    const tb = await db.getBlob(visit.templateKey);
    if (tb) template = await tb.arrayBuffer();
  }
  onProgress('Writing the Word file…');
  const blocks = reportBlocks(visit, sheets, obs, { planImages, photoImages, includeTitle: !template });
  const data = await buildDocx({ JSZip, template, fields: reportFields(visit), blocks, images, title: visit.name, author: visit.preparedBy || '' });
  return {
    blob: new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
    name: `${folderName(visit)}_report.docx`,
    visit, sheets, obs, planImages
  };
}

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function observationsCsv(visit, sheets, obs) {
  const byId = Object.fromEntries(sheets.map((s) => [s.id, s]));
  const head = ['photo_id', 'taken_at', 'building', 'level', 'sheet_id', 'sheet_name', 'pin_x', 'pin_y', 'grid_ref', 'lat', 'lon', 'gps_accuracy_m', 'location_source', 'element_id', 'severity', 'tags', 'note_raw', 'note_ai', 'action', 'action_owner', 'action_due'];
  const rows = obs.map((o) => {
    const s = byId[o.sheetId];
    return [
      photoFileName(o), localStamp(o.capturedAt), visit.site || '', s ? s.level : '', s ? s.id : '', s ? s.name : '',
      o.pin ? o.pin.x.toFixed(4) : '', o.pin ? o.pin.y.toFixed(4) : '', o.gridRef || '',
      o.gps ? o.gps.lat.toFixed(7) : '', o.gps ? o.gps.lon.toFixed(7) : '', o.gps ? o.gps.acc : '',
      o.locSource || '', o.elementId || '', o.severity, (o.tags || []).join('; '), o.note || '', o.noteAi || '',
      o.action || '', o.owner || '', o.due || ''
    ];
  });
  return '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function timingCsv(visit, obs) {
  const data = [];
  for (const e of visit.events || []) if (e.type !== 'photo_added') data.push([localStamp(e.at), e.type, e.detail || '']);
  for (const o of obs) data.push([localStamp(o.capturedAt), 'photo_taken', photoFileName(o)]);
  data.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const rows = [['at', 'event', 'detail'], ...data];
  const t = timing(visit);
  rows.push([]);
  rows.push(['summary', 'minutes_visit_end_to_report', t.toReport ?? '']);
  rows.push(['summary', 'minutes_visit_end_to_export', t.toExport ?? '']);
  return '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

// Full visit folder, as one zip.
export async function exportVisitZip(visitId, onProgress = () => {}) {
  const JSZip = await loadJSZip();
  const rep = await makeReport(visitId, onProgress);
  const { visit, sheets, obs } = rep;
  if (!visit.exportedAt) visit.exportedAt = Date.now();
  await logEvent(visit, 'exported', 'zip folder');
  const folder = folderName(visit);
  const zip = new JSZip();
  const root = zip.folder(folder);
  const photos = root.folder('photos');
  let i = 0;
  for (const o of obs) {
    i++;
    onProgress(`Packing photo ${i} of ${obs.length}…`);
    const b = o.photoKey && await db.getBlob(o.photoKey);
    if (!b) continue;
    let jpg = b;
    if (!/jpe?g/i.test(b.type || '')) {
      try { jpg = (await resizeImage(b, 8000, 'image/jpeg', 0.92)).blob; } catch (e) { /* keep the original bytes */ }
    }
    photos.file(photoFileName(o), await bytes(jpg));
  }
  const plans = root.folder('plans_with_pins');
  for (const s of sheets) {
    if (!rep.planImages.has(s.id)) continue;
    onProgress(`Drawing pins on ${s.name}…`);
    const r = await renderPlanWithPins(s, obs, 3200);
    plans.file(`${slug(s.name)}.jpg`, await bytes(r.blob));
  }
  root.file('report.docx', await bytes(rep.blob));
  root.file('observations.csv', observationsCsv(visit, sheets, obs));
  root.file('timing.csv', timingCsv(visit, obs));
  const meta = {
    app: 'Site Capture (demo)', exported_at: localStamp(visit.exportedAt),
    visit: { name: visit.name, site: visit.site, address: visit.address, prepared_by: visit.preparedBy, started_at: localStamp(visit.startedAt), finished_at: localStamp(visit.finishedAt), report_at: localStamp(visit.reportAt) },
    sheets: sheets.map((s) => ({ id: s.id, name: s.name, level: s.level, kind: s.kind, width_px: s.w, height_px: s.h, source_file: s.source, grid: s.grid, gps_reference_points: s.geo })),
    observations: obs.map((o) => ({ photo: photoFileName(o), no: o.no, sheet_id: o.sheetId, pin: o.pin, grid_ref: o.gridRef, gps: o.gps, location_source: o.locSource, severity: o.severity, tags: o.tags, note: o.note, action: o.action, owner: o.owner, due: o.due, taken_at: localStamp(o.capturedAt) })),
    note: 'Pin x and y are fractions (0 to 1) of the plan image width and height, measured from the top left.'
  };
  root.file('visit.json', JSON.stringify(meta, null, 2));
  onProgress('Compressing…');
  const data = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
  return { blob: data, name: `${folder}.zip` };
}

// Share sheet on the phone when it can take files, else a normal download.
export async function shareOrDownload(blob, name) {
  const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return 'shared';
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled';
    }
  }
  download(blob, name);
  return 'downloaded';
}
