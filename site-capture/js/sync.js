// Sync engine shared by the cloud stores (OneDrive, Google Drive).
// A store is an adapter with:
//   prefix                      settings key prefix ('od', 'gd')
//   begin()                     optional, called once per sync (find or create folders)
//   list()                      ids of visit folders in the cloud
//   stat(id)                    { tag } for visits/<id>/visit.json, or null
//   read(id, rel)               Blob of visits/<id>/<rel>, or null
//   write(id, rel, blob, type)  upload; returns the new tag (used for visit.json)
//   remove(id)                  move the visit folder to the cloud recycle bin / trash
// Layout: visits/<visitId>/visit.json and visits/<visitId>/files/<key>.<ext>.
// Ids stay the same on every device, so the PC and the phone work on the same visit.
import * as db from './db.js';

const SYNC_FORMAT = 'site-capture-sync';
const SYNC_VERSION = 1;

function stable(x) {
  if (Array.isArray(x)) return `[${x.map(stable).join(',')}]`;
  if (x && typeof x === 'object') return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${stable(x[k])}`).join(',')}}`;
  return JSON.stringify(x === undefined ? null : x);
}
export async function sha(data) {
  const buf = typeof data === 'string' ? new TextEncoder().encode(data) : await data.arrayBuffer();
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

async function snapshot(visitId) {
  const visit = await db.get('visits', visitId);
  if (!visit) return null;
  const sheets = (await db.byVisit('sheets', visitId)).sort(byId);
  const obs = (await db.byVisit('obs', visitId)).sort(byId);
  const hash = await sha(stable({ visit, sheets, obs }));
  return { visit, sheets, obs, hash };
}

function blobKeys({ visit, sheets, obs }) {
  const keys = [];
  for (const s of sheets) if (s.imageKey) keys.push(s.imageKey);
  for (const o of obs) { if (o.photoKey) keys.push(o.photoKey); if (o.thumbKey) keys.push(o.thumbKey); }
  if (visit.templateKey) keys.push(visit.templateKey);
  return [...new Set(keys)];
}

// Hash a stored file once and keep the hash on its record (a replaced file loses it).
async function blobSha(key) {
  const rec = await db.get('blobs', key);
  if (!rec || !rec.blob) return null;
  if (!rec.sha) { rec.sha = await sha(rec.blob); await db.put('blobs', rec); }
  return rec;
}

function ext(type, name) {
  const m = /\.([a-z0-9]{2,5})$/i.exec(name || '');
  if (m) return m[1].toLowerCase();
  if (/png/.test(type)) return 'png';
  if (/jpe?g/.test(type)) return 'jpg';
  if (/webp/.test(type)) return 'webp';
  if (/pdf/.test(type)) return 'pdf';
  if (/wordprocessingml/.test(type)) return 'docx';
  return 'bin';
}
const safeKey = (k) => typeof k === 'string' && /^[a-z]+_[A-Za-z0-9_-]+$/.test(k);
export const safeVisitId = (id) => /^v_[A-Za-z0-9_-]+$/.test(id);

async function readRemoteManifest(store, visitId) {
  const st = await store.stat(visitId);
  const blob = st && await store.read(visitId, 'visit.json');
  if (!blob) return null;
  let m;
  try { m = JSON.parse(await blob.text()); } catch (e) { throw new Error(`The cloud copy of a visit is damaged (${visitId}).`); }
  if (!m || m.format !== SYNC_FORMAT || !m.visit || m.visit.id !== visitId || !Array.isArray(m.sheets) || !Array.isArray(m.obs) || !Array.isArray(m.blobs)) {
    throw new Error(`The cloud copy of a visit is not in the expected format (${visitId}).`);
  }
  if (m.version > SYNC_VERSION) throw new Error('The cloud holds data from a newer version of the app. Reload the app.');
  return { m, tag: st.tag };
}

async function push(store, snap, remote, progress) {
  const id = snap.visit.id;
  const have = new Map((remote ? remote.m.blobs : []).map((b) => [b.key, b]));
  const blobs = [];
  const keys = blobKeys(snap);
  let i = 0;
  for (const key of keys) {
    i++;
    const rec = await blobSha(key);
    if (!rec) continue;
    const type = rec.type || rec.blob.type || '';
    const file = `files/${key}.${ext(type, rec.name)}`;
    const entry = { key, file, type, name: rec.name || '', size: rec.blob.size, sha: rec.sha };
    const old = have.get(key);
    if (!old || old.sha !== rec.sha || old.file !== file) {
      progress(`Uploading file ${i} of ${keys.length}…`);
      await store.write(id, file, rec.blob, type);
    }
    blobs.push(entry);
  }
  // The description goes last, so another device never sees it point at a missing file.
  const manifest = { format: SYNC_FORMAT, version: SYNC_VERSION, savedAt: Date.now(), visit: snap.visit, sheets: snap.sheets, obs: snap.obs, blobs };
  return store.write(id, 'visit.json', new Blob([JSON.stringify(manifest)], { type: 'application/json' }), 'application/json');
}

async function pull(store, visitId, remote, progress) {
  const { m } = remote;
  const keep = new Set();
  let i = 0;
  for (const b of m.blobs) {
    i++;
    if (!b || !safeKey(b.key) || typeof b.file !== 'string' || !/^files\/[A-Za-z0-9_.-]+$/.test(b.file)) continue;
    keep.add(b.key);
    const local = await blobSha(b.key);
    if (local && local.sha === b.sha) continue;
    progress(`Downloading file ${i} of ${m.blobs.length}…`);
    const got = await store.read(visitId, b.file);
    if (!got) continue;
    const type = typeof b.type === 'string' ? b.type : '';
    const blob = new Blob([got], { type });
    await db.put('blobs', { key: b.key, blob, type, name: typeof b.name === 'string' ? b.name : '', sha: await sha(blob) });
  }
  // Replace this device's records for the visit with the cloud copy.
  const oldSheets = await db.byVisit('sheets', visitId);
  const oldObs = await db.byVisit('obs', visitId);
  const oldVisit = await db.get('visits', visitId);
  const newSheetIds = new Set(m.sheets.map((s) => s && s.id));
  const newObsIds = new Set(m.obs.map((o) => o && o.id));
  for (const s of oldSheets) if (!newSheetIds.has(s.id)) await db.del('sheets', s.id);
  for (const o of oldObs) if (!newObsIds.has(o.id)) await db.del('obs', o.id);
  for (const s of m.sheets) if (s && typeof s.id === 'string') await db.put('sheets', { ...s, visitId });
  for (const o of m.obs) if (o && typeof o.id === 'string') await db.put('obs', { ...o, visitId });
  await db.put('visits', { ...m.visit, id: visitId });
  const oldKeys = oldVisit ? blobKeys({ visit: oldVisit, sheets: oldSheets, obs: oldObs }) : [];
  for (const k of oldKeys) if (!keep.has(k)) await db.del('blobs', k);
  db.askPersist();
}

// ---------- bookkeeping per store ----------
export async function forgetVisit(prefix, visitId, alsoRemote) {
  const state = await db.getSetting(`${prefix}Sync`, {});
  const wasSynced = !!state[visitId];
  delete state[visitId];
  await db.setSetting(`${prefix}Sync`, state);
  if (!wasSynced) return;
  const key = alsoRemote ? `${prefix}PendingDelete` : `${prefix}Ignore`;
  const list = await db.getSetting(key, []);
  if (!list.includes(visitId)) list.push(visitId);
  await db.setSetting(key, list);
}
export async function hiddenCount(prefix) { return (await db.getSetting(`${prefix}Ignore`, [])).length; }
export async function showHiddenAgain(prefix) { await db.setSetting(`${prefix}Ignore`, []); }
export async function resetState(prefix) { await db.setSetting(`${prefix}Sync`, {}); }

// onConflict(visitName) resolves to 'local', 'remote' or 'skip'.
// onRemoteGone(visitName) resolves to 'delete' (remove here too) or 'upload' (send it back).
export async function syncAll(store, { onProgress = () => {}, onConflict = async () => 'skip', onRemoteGone = async () => 'upload' } = {}) {
  const P = store.prefix;
  const summary = { uploaded: 0, downloaded: 0, removed: 0, removedHere: 0, skipped: 0, same: 0 };
  try {
    onProgress('Connecting…');
    if (store.begin) await store.begin();
    const state = await db.getSetting(`${P}Sync`, {});
    const ignore = new Set(await db.getSetting(`${P}Ignore`, []));
    const pending = await db.getSetting(`${P}PendingDelete`, []);

    const left = [];
    for (const id of pending) {
      try { await store.remove(id); summary.removed++; } catch (e) { if (e.redirecting) throw e; left.push(id); }
    }
    await db.setSetting(`${P}PendingDelete`, left);
    const gone = new Set(pending);

    const remoteIds = (await store.list()).filter((id) => safeVisitId(id) && !ignore.has(id) && !gone.has(id));
    const localVisits = await db.all('visits');
    const ids = [...new Set([...localVisits.map((v) => v.id), ...remoteIds])];
    let n = 0;
    for (const id of ids) {
      n++;
      const prog = (msg) => onProgress(`Visit ${n} of ${ids.length}: ${msg}`);
      const snap = await snapshot(id);
      const rec = state[id] || null;
      const remoteStat = remoteIds.includes(id) ? await store.stat(id) : null;

      if (snap && !remoteStat && rec && (await onRemoteGone(snap.visit.name || snap.visit.site || id)) === 'delete') {
        await db.deleteVisit(id);
        delete state[id];
        summary.removedHere++;
      } else if (snap && !remoteStat) {
        prog('uploading…');
        const tag = await push(store, snap, null, prog);
        state[id] = { localHash: snap.hash, tag, at: Date.now() };
        summary.uploaded++;
      } else if (!snap && remoteStat) {
        prog('downloading…');
        const remote = await readRemoteManifest(store, id);
        if (remote) {
          await pull(store, id, remote, prog);
          state[id] = { localHash: (await snapshot(id)).hash, tag: remote.tag, at: Date.now() };
          summary.downloaded++;
        }
      } else if (snap && remoteStat) {
        const localChanged = !rec || rec.localHash !== snap.hash;
        const remoteChanged = !rec || rec.tag !== remoteStat.tag;
        let action = 'same';
        let remote = null;
        if (!rec) {
          remote = await readRemoteManifest(store, id);
          const rh = remote && await sha(stable({ visit: remote.m.visit, sheets: [...remote.m.sheets].sort(byId), obs: [...remote.m.obs].sort(byId) }));
          action = rh === snap.hash ? 'record' : 'conflict';
        } else if (localChanged && remoteChanged) action = 'conflict';
        else if (localChanged) action = 'push';
        else if (remoteChanged) action = 'pull';
        if (action === 'conflict') action = { local: 'push', remote: 'pull' }[await onConflict(snap.visit.name || snap.visit.site || id)] || 'skip';

        if (action === 'push') {
          prog('uploading changes…');
          remote = remote || await readRemoteManifest(store, id);
          const tag = await push(store, snap, remote, prog);
          state[id] = { localHash: snap.hash, tag, at: Date.now() };
          summary.uploaded++;
        } else if (action === 'pull') {
          prog('downloading changes…');
          remote = remote || await readRemoteManifest(store, id);
          await pull(store, id, remote, prog);
          state[id] = { localHash: (await snapshot(id)).hash, tag: remote.tag, at: Date.now() };
          summary.downloaded++;
        } else if (action === 'record') {
          state[id] = { localHash: snap.hash, tag: remote.tag, at: Date.now() };
          summary.same++;
        } else if (action === 'skip') summary.skipped++;
        else summary.same++;
      }
      await db.setSetting(`${P}Sync`, state);
    }
    await db.setSetting(`${P}LastSync`, Date.now());
    return summary;
  } catch (e) {
    if (e && e.redirecting) return { redirecting: true };
    throw e;
  }
}
