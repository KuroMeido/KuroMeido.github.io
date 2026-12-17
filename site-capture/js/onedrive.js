// Sync visits with the user's own OneDrive (work account) through Microsoft Graph.
// Nothing happens until the user enters an app registration (client ID) in Settings and
// signs in. Data goes only to that user's OneDrive: either the app folder
// (OneDrive > Apps > <app name>, scope Files.ReadWrite.AppFolder) or a "Site Capture"
// folder in My files (scope Files.ReadWrite).
//
// Layout in OneDrive:
//   visits/<visitId>/visit.json        visit, sheets, observations, list of files
//   visits/<visitId>/files/<key>.<ext> plan images, photos, thumbnails, Word template
// Ids stay the same on every device, so the PC and the phone work on the same visit.
import * as db from './db.js';

const GRAPH = 'https://graph.microsoft.com/v1.0';
const SYNC_FORMAT = 'site-capture-sync';
const SYNC_VERSION = 1;
const SMALL_UPLOAD = 4 * 1024 * 1024;
const CHUNK = 320 * 1024 * 10; // multiple of 320 KiB, as Graph requires
const MSAL_SRC = 'lib/msal-browser.min.js';

let pca = null;
let account = null;
let msalReady = null;

// ---------- settings ----------
export async function config() {
  return {
    clientId: (await db.getSetting('odClientId', '')).trim(),
    tenant: (await db.getSetting('odTenant', '')).trim() || 'organizations',
    mode: await db.getSetting('odMode', 'appfolder')
  };
}
export async function isConfigured() { return !!(await config()).clientId; }
function scopesFor(mode) { return mode === 'myfiles' ? ['Files.ReadWrite'] : ['Files.ReadWrite.AppFolder']; }
export function redirectUri() { return new URL('./', location.href).href.split('?')[0].split('#')[0]; }

// The sign-in comes back as ?code=...&state=... (query, so the app's #/ routes stay intact).
export function isAuthResponse() {
  const q = new URLSearchParams(location.search);
  return q.has('state') && (q.has('code') || q.has('error'));
}

// ---------- MSAL ----------
function loadScript(src) {
  if (globalThis.msal) return Promise.resolve(globalThis.msal);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => (globalThis.msal ? resolve(globalThis.msal) : reject(new Error('Sign-in library did not load.')));
    s.onerror = () => reject(new Error('Could not load the sign-in library. Check the connection.'));
    document.head.appendChild(s);
  });
}

// Start MSAL once per page. Safe to call at startup even when not configured.
export function init() {
  if (msalReady) return msalReady;
  msalReady = (async () => {
    const cfg = await config();
    if (!cfg.clientId) return null;
    const msal = await loadScript(MSAL_SRC);
    pca = new msal.PublicClientApplication({
      auth: {
        clientId: cfg.clientId,
        authority: `https://login.microsoftonline.com/${encodeURIComponent(cfg.tenant)}`,
        redirectUri: redirectUri(),
        navigateToLoginRequestUrl: true,
        OIDCOptions: { serverResponseType: 'query' }
      },
      cache: { cacheLocation: 'localStorage' }
    });
    await pca.initialize();
    const res = await pca.handleRedirectPromise();
    account = (res && res.account) || pca.getActiveAccount() || pca.getAllAccounts()[0] || null;
    if (account) pca.setActiveAccount(account);
    return pca;
  })().catch((e) => { msalReady = null; throw e; });
  return msalReady;
}

// After the user changes the client ID or tenant.
export function reset() { pca = null; account = null; msalReady = null; }

export async function signedInAs() {
  try { await init(); } catch (e) { return null; }
  return account ? (account.username || account.name || 'signed in') : null;
}

export async function signIn() {
  const cfg = await config();
  if (!cfg.clientId) throw new Error('Enter the Application (client) ID in Settings first.');
  await init();
  await pca.loginRedirect({ scopes: scopesFor(cfg.mode), redirectStartPage: location.href, prompt: 'select_account' });
}

export async function signOut() {
  await init();
  if (!pca) return;
  const acc = account;
  account = null;
  // Clear this app's sign-in on this device only; the Microsoft session in the browser stays.
  if (acc) await pca.clearCache({ account: acc });
  await db.setSetting('odSync', {});
}

// Returns a token, or null when the page is leaving for a Microsoft sign-in.
async function token() {
  const cfg = await config();
  await init();
  if (!account) { await signIn(); return null; }
  const req = { scopes: scopesFor(cfg.mode), account };
  try {
    return (await pca.acquireTokenSilent(req)).accessToken;
  } catch (e) {
    if (e && (e.name === 'InteractionRequiredAuthError' || /interaction_required|login_required|consent_required/.test(e.errorCode || ''))) {
      await pca.acquireTokenRedirect({ ...req, redirectStartPage: location.href });
      return null;
    }
    throw e;
  }
}

// ---------- Graph ----------
class Redirecting extends Error { constructor() { super('Signing in…'); this.redirecting = true; } }

function friendly(status, body) {
  const code = body && body.error && body.error.code;
  if (status === 401) return 'OneDrive did not accept the sign-in. Sign out and sign in again.';
  if (status === 403) return `OneDrive refused access (${code || 'accessDenied'}). Your company may need to approve the app, or switch the folder option in Settings.`;
  if (status === 507 || code === 'quotaLimitReached') return 'Your OneDrive is full.';
  return `OneDrive error ${status}${code ? ` (${code})` : ''}.`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function graph(method, path, { body, headers = {}, raw = false, allow404 = false } = {}) {
  for (let attempt = 0; ; attempt++) {
    const t = await token();
    if (!t) throw new Redirecting();
    const res = await fetch(path.startsWith('http') ? path : GRAPH + path, {
      method, body, headers: { Authorization: `Bearer ${t}`, ...headers }
    });
    if (res.status === 404 && allow404) return null;
    if ((res.status === 429 || res.status === 503 || res.status === 504) && attempt < 4) {
      const wait = Number(res.headers.get('Retry-After')) || 2 ** attempt;
      await sleep(Math.min(wait, 30) * 1000);
      continue;
    }
    if (!res.ok) {
      let b = null;
      try { b = await res.json(); } catch (e) { /* ignore */ }
      const err = new Error(friendly(res.status, b));
      err.status = res.status;
      throw err;
    }
    if (raw) return res;
    if (res.status === 204) return null;
    return res.json();
  }
}

function enc(p) { return p.split('/').map(encodeURIComponent).join('/'); }
async function itemPath(rel) {
  const { mode } = await config();
  const base = mode === 'myfiles' ? `/me/drive/root:/${enc('Site Capture')}` : '/me/drive/special/approot:';
  return `${base}/${enc(rel)}:`;
}

async function uploadFile(rel, blob, type) {
  const p = await itemPath(rel);
  if (blob.size < SMALL_UPLOAD) {
    return graph('PUT', `${p}/content?@microsoft.graph.conflictBehavior=replace`, {
      body: blob, headers: { 'Content-Type': type || 'application/octet-stream' }
    });
  }
  const session = await graph('POST', `${p}/createUploadSession`, {
    body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'replace' } }),
    headers: { 'Content-Type': 'application/json' }
  });
  let result = null;
  for (let start = 0; start < blob.size; start += CHUNK) {
    const end = Math.min(start + CHUNK, blob.size);
    let res;
    for (let attempt = 0; ; attempt++) {
      // The upload URL is pre-authorised: no bearer token on these requests.
      res = await fetch(session.uploadUrl, {
        method: 'PUT', body: blob.slice(start, end),
        headers: { 'Content-Range': `bytes ${start}-${end - 1}/${blob.size}` }
      });
      if (res.ok || attempt >= 3 || ![429, 500, 502, 503, 504].includes(res.status)) break;
      await sleep(2 ** attempt * 1000);
    }
    if (!res.ok) throw new Error(friendly(res.status, null));
    if (res.status === 200 || res.status === 201) result = await res.json();
  }
  return result;
}

async function meta(rel) {
  return graph('GET', `${await itemPath(rel)}?$select=id,name,eTag,size,lastModifiedDateTime,@microsoft.graph.downloadUrl`, { allow404: true });
}

async function download(rel) {
  const m = await meta(rel);
  if (!m) return null;
  const url = m['@microsoft.graph.downloadUrl'];
  const res = url ? await fetch(url) : await graph('GET', `${await itemPath(rel)}/content`, { raw: true });
  if (!res.ok) throw new Error(friendly(res.status, null));
  return { blob: await res.blob(), meta: m };
}

async function listVisitFolders() {
  const ids = [];
  let next = `${await itemPath('visits')}/children?$select=name,folder&$top=200`;
  while (next) {
    const page = await graph('GET', next, { allow404: true });
    if (!page) break;
    for (const it of page.value || []) if (it.folder && /^v_[A-Za-z0-9_-]+$/.test(it.name)) ids.push(it.name);
    next = page['@odata.nextLink'] || null;
  }
  return ids;
}

// ---------- hashing ----------
function stable(x) {
  if (Array.isArray(x)) return `[${x.map(stable).join(',')}]`;
  if (x && typeof x === 'object') return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${stable(x[k])}`).join(',')}}`;
  return JSON.stringify(x === undefined ? null : x);
}
async function sha(data) {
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

// ---------- push / pull ----------
async function readRemoteManifest(visitId) {
  const got = await download(`visits/${visitId}/visit.json`);
  if (!got) return null;
  let m;
  try { m = JSON.parse(await got.blob.text()); } catch (e) { throw new Error(`The OneDrive copy of a visit is damaged (${visitId}).`); }
  if (!m || m.format !== SYNC_FORMAT || !m.visit || m.visit.id !== visitId || !Array.isArray(m.sheets) || !Array.isArray(m.obs) || !Array.isArray(m.blobs)) {
    throw new Error(`The OneDrive copy of a visit is not in the expected format (${visitId}).`);
  }
  if (m.version > SYNC_VERSION) throw new Error('OneDrive holds data from a newer version of the app. Reload the app.');
  return { m, eTag: got.meta.eTag };
}

async function push(snap, remote, progress) {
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
      await uploadFile(`visits/${id}/${file}`, rec.blob, type);
    }
    blobs.push(entry);
  }
  // The description goes last, so another device never sees it point at a missing file.
  const manifest = { format: SYNC_FORMAT, version: SYNC_VERSION, savedAt: Date.now(), visit: snap.visit, sheets: snap.sheets, obs: snap.obs, blobs };
  const item = await uploadFile(`visits/${id}/visit.json`, new Blob([JSON.stringify(manifest)], { type: 'application/json' }), 'application/json');
  return item && item.eTag;
}

async function pull(visitId, remote, progress) {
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
    const got = await download(`visits/${visitId}/${b.file}`);
    if (!got) continue;
    const type = typeof b.type === 'string' ? b.type : '';
    const blob = new Blob([got.blob], { type });
    await db.put('blobs', { key: b.key, blob, type, name: typeof b.name === 'string' ? b.name : '', sha: await sha(blob) });
  }
  // Replace this device's records for the visit with the OneDrive copy.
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
  // Drop files the visit no longer uses.
  const oldKeys = oldVisit ? blobKeys({ visit: oldVisit, sheets: oldSheets, obs: oldObs }) : [];
  for (const k of oldKeys) if (!keep.has(k)) await db.del('blobs', k);
  db.askPersist();
}

// ---------- deletes ----------
// Call when the user deletes a visit on this device.
export async function forgetVisit(visitId, alsoRemote) {
  const state = await db.getSetting('odSync', {});
  const wasSynced = !!state[visitId];
  delete state[visitId];
  await db.setSetting('odSync', state);
  if (!wasSynced) return;
  const key = alsoRemote ? 'odPendingDelete' : 'odIgnore';
  const list = await db.getSetting(key, []);
  if (!list.includes(visitId)) list.push(visitId);
  await db.setSetting(key, list);
}
export async function wasSynced(visitId) { return !!(await db.getSetting('odSync', {}))[visitId]; }
export async function hiddenCount() { return (await db.getSetting('odIgnore', [])).length; }
export async function showHiddenAgain() { await db.setSetting('odIgnore', []); }

// ---------- sync ----------
// onConflict(visitName) resolves to 'local', 'remote' or 'skip'.
// onRemoteGone(visitName) resolves to 'delete' (remove here too) or 'upload' (send it back).
export async function syncAll({ onProgress = () => {}, onConflict = async () => 'skip', onRemoteGone = async () => 'upload' } = {}) {
  const summary = { uploaded: 0, downloaded: 0, removed: 0, removedHere: 0, skipped: 0, same: 0 };
  try {
    onProgress('Connecting to OneDrive…');
    const state = await db.getSetting('odSync', {});
    const ignore = new Set(await db.getSetting('odIgnore', []));
    const pending = await db.getSetting('odPendingDelete', []);

    // Deletes the user asked for: the folder goes to the OneDrive recycle bin.
    const left = [];
    for (const id of pending) {
      try {
        await graph('DELETE', await itemPath(`visits/${id}`), { allow404: true });
        summary.removed++;
      } catch (e) { if (e.redirecting) throw e; left.push(id); }
    }
    await db.setSetting('odPendingDelete', left);
    const gone = new Set(pending);

    const remoteIds = (await listVisitFolders()).filter((id) => !ignore.has(id) && !gone.has(id));
    const localVisits = await db.all('visits');
    const ids = [...new Set([...localVisits.map((v) => v.id), ...remoteIds])];
    let n = 0;
    for (const id of ids) {
      n++;
      const prog = (msg) => onProgress(`Visit ${n} of ${ids.length}: ${msg}`);
      const snap = await snapshot(id);
      const rec = state[id] || null;
      const remoteMeta = remoteIds.includes(id) ? await meta(`visits/${id}/visit.json`) : null;

      if (snap && !remoteMeta && rec && (await onRemoteGone(snap.visit.name || snap.visit.site || id)) === 'delete') {
        // Removed from OneDrive elsewhere, and the user chose to remove it here too.
        await db.deleteVisit(id);
        delete state[id];
        summary.removedHere++;
      } else if (snap && !remoteMeta) {
        prog('uploading…');
        const eTag = await push(snap, null, prog);
        state[id] = { localHash: snap.hash, eTag, at: Date.now() };
        summary.uploaded++;
      } else if (!snap && remoteMeta) {
        prog('downloading…');
        const remote = await readRemoteManifest(id);
        await pull(id, remote, prog);
        state[id] = { localHash: (await snapshot(id)).hash, eTag: remote.eTag, at: Date.now() };
        summary.downloaded++;
      } else if (snap && remoteMeta) {
        const localChanged = !rec || rec.localHash !== snap.hash;
        const remoteChanged = !rec || rec.eTag !== remoteMeta.eTag;
        let action = 'same';
        let remote = null;
        if (!rec) {
          remote = await readRemoteManifest(id);
          const rh = await sha(stable({ visit: remote.m.visit, sheets: [...remote.m.sheets].sort(byId), obs: [...remote.m.obs].sort(byId) }));
          action = rh === snap.hash ? 'record' : 'conflict';
        } else if (localChanged && remoteChanged) action = 'conflict';
        else if (localChanged) action = 'push';
        else if (remoteChanged) action = 'pull';
        if (action === 'conflict') action = { local: 'push', remote: 'pull' }[await onConflict(snap.visit.name || snap.visit.site || id)] || 'skip';

        if (action === 'push') {
          prog('uploading changes…');
          remote = remote || await readRemoteManifest(id);
          const eTag = await push(snap, remote, prog);
          state[id] = { localHash: snap.hash, eTag, at: Date.now() };
          summary.uploaded++;
        } else if (action === 'pull') {
          prog('downloading changes…');
          remote = remote || await readRemoteManifest(id);
          await pull(id, remote, prog);
          state[id] = { localHash: (await snapshot(id)).hash, eTag: remote.eTag, at: Date.now() };
          summary.downloaded++;
        } else if (action === 'record') {
          state[id] = { localHash: snap.hash, eTag: remote.eTag, at: Date.now() };
          summary.same++;
        } else if (action === 'skip') summary.skipped++;
        else summary.same++;
      }
      await db.setSetting('odSync', state);
    }
    await db.setSetting('odLastSync', Date.now());
    return summary;
  } catch (e) {
    if (e && e.redirecting) return { redirecting: true };
    throw e;
  }
}
