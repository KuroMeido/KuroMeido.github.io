// Move a visit between devices as one file: set it up on the PC, open it on the phone,
// and send the finished visit back to the PC the same way. The file goes only where
// the user sends it (cable, Zalo, mail, company OneDrive); nothing is uploaded by the app.
import * as db from './db.js';
import { uid, dateKey, slug } from './util.js';
import { loadJSZip, loadVisit } from './export.js';

const FORMAT = 'site-capture-package';
const VERSION = 1;
const MANIFEST = 'sitecapture.json';
const MAX_FILES = 2000;

function extFor(type, name) {
  const m = /\.([a-z0-9]{2,5})$/i.exec(name || '');
  if (m) return m[1].toLowerCase();
  if (/png/.test(type)) return 'png';
  if (/jpe?g/.test(type)) return 'jpg';
  if (/webp/.test(type)) return 'webp';
  if (/wordprocessingml/.test(type)) return 'docx';
  return 'bin';
}

export function packageName(visit) {
  return `${dateKey(visit.startedAt || visit.createdAt)}_${slug(visit.name || visit.site)}.sitecapture.zip`;
}

// Everything the app keeps for one visit: the visit, its sheets (with grid and GPS points),
// its photos and notes, and the Word template if there is one.
export async function exportPackage(visitId, onProgress = () => {}) {
  const JSZip = await loadJSZip();
  const { visit, sheets, obs } = await loadVisit(visitId);
  if (!visit) throw new Error('Visit not found.');
  const zip = new JSZip();
  const blobs = [];
  const keys = [];
  for (const s of sheets) if (s.imageKey) keys.push(s.imageKey);
  for (const o of obs) { if (o.photoKey) keys.push(o.photoKey); if (o.thumbKey) keys.push(o.thumbKey); }
  if (visit.templateKey) keys.push(visit.templateKey);
  let i = 0;
  for (const key of keys) {
    i++;
    onProgress(`Packing file ${i} of ${keys.length}…`);
    const rec = await db.get('blobs', key);
    if (!rec || !rec.blob) continue;
    const type = rec.type || rec.blob.type || '';
    const file = `files/${String(i).padStart(4, '0')}.${extFor(type, rec.name)}`;
    zip.file(file, await rec.blob.arrayBuffer());
    blobs.push({ key, file, type, name: rec.name || '' });
  }
  const manifest = {
    format: FORMAT, version: VERSION, exportedAt: Date.now(),
    note: 'Site Capture visit package. Open it in Site Capture with "Open visit package". Keep it private: it holds the plan sheets.',
    visit, sheets, obs, blobs
  };
  zip.file(MANIFEST, JSON.stringify(manifest));
  onProgress('Compressing…');
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
  return { blob, name: packageName(visit) };
}

function isObj(x) { return x && typeof x === 'object' && !Array.isArray(x); }

// Read a package and say what it holds, without saving anything yet.
export async function readPackage(file) {
  const JSZip = await loadJSZip();
  let zip;
  try { zip = await JSZip.loadAsync(await file.arrayBuffer()); } catch (e) { throw new Error('This is not a Site Capture visit package (could not open the zip).'); }
  const entry = zip.file(MANIFEST);
  if (!entry) throw new Error('This zip is not a Site Capture visit package. Use the file made with "Export visit package", not the report folder.');
  let m;
  try { m = JSON.parse(await entry.async('string')); } catch (e) { throw new Error('The package description is damaged.'); }
  if (!isObj(m) || m.format !== FORMAT) throw new Error('This is not a Site Capture visit package.');
  if (m.version > VERSION) throw new Error('This package was made by a newer version of the app. Reload the app and try again.');
  if (!isObj(m.visit) || !Array.isArray(m.sheets) || !Array.isArray(m.obs) || !Array.isArray(m.blobs)) throw new Error('The package is incomplete.');
  if (m.blobs.length > MAX_FILES) throw new Error('The package holds too many files.');
  return { zip, m };
}

// Find a visit on this device that came from the same original visit.
export async function findCopy(m) {
  const origin = m.visit.originId || m.visit.id;
  const visits = await db.all('visits');
  return visits.find((v) => v.id === origin || (v.originId || v.id) === origin) || null;
}

// Save the package as a visit on this device. Every id and file key is new, so a package
// never overwrites anything by accident; pass replaceId to remove an older copy first.
export async function importPackage({ zip, m }, { replaceId = null, onProgress = () => {} } = {}) {
  if (replaceId) await db.deleteVisit(replaceId);
  const keyMap = new Map();
  let i = 0;
  for (const b of m.blobs) {
    i++;
    onProgress(`Unpacking file ${i} of ${m.blobs.length}…`);
    if (!isObj(b) || typeof b.key !== 'string' || typeof b.file !== 'string') continue;
    const entry = zip.file(b.file);
    if (!entry) continue;
    const type = typeof b.type === 'string' ? b.type : '';
    const data = await entry.async('blob');
    const blob = new Blob([data], { type });
    const prefix = (/^([a-z]+)_/.exec(b.key) || [, 'file'])[1];
    const newKey = `${prefix}_${uid('')}`;
    await db.putBlob(newKey, blob, { type, name: typeof b.name === 'string' ? b.name : '' });
    keyMap.set(b.key, newKey);
  }
  const mapKey = (k) => (k && keyMap.get(k)) || null;
  const v = { ...m.visit };
  const visitId = uid('v_');
  v.originId = m.visit.originId || m.visit.id;
  v.id = visitId;
  v.templateKey = mapKey(m.visit.templateKey);
  if (!v.templateKey) v.templateName = '';
  v.events = Array.isArray(v.events) ? v.events.slice() : [];
  v.events.push({ at: Date.now(), type: 'package_imported', detail: `from package made ${new Date(m.exportedAt || Date.now()).toISOString()}` });
  const sheetMap = new Map();
  for (const s of m.sheets) {
    if (!isObj(s)) continue;
    const imageKey = mapKey(s.imageKey);
    if (!imageKey) continue;
    const id = uid('sh_');
    sheetMap.set(s.id, id);
    await db.put('sheets', { ...s, id, visitId, imageKey });
  }
  for (const o of m.obs) {
    if (!isObj(o)) continue;
    await db.put('obs', {
      ...o, id: uid('ob_'), visitId,
      sheetId: sheetMap.get(o.sheetId) || null,
      photoKey: mapKey(o.photoKey), thumbKey: mapKey(o.thumbKey)
    });
  }
  await db.put('visits', v);
  db.askPersist();
  return v;
}
