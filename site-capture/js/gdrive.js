// Sync visits with the user's own Google Drive.
// Nothing happens until the user enters an OAuth client ID in Settings and signs in.
// Scope drive.file: the app sees only the files it made itself, kept in a folder
// "Site Capture" in My Drive. Files are never shared by the app.
import * as db from './db.js';
import * as engine from './sync.js';

const API = 'https://www.googleapis.com/drive/v3';
const UP = 'https://www.googleapis.com/upload/drive/v3';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GIS_SRC = 'https://accounts.google.com/gsi/client';
const FOLDER = 'application/vnd.google-apps.folder';
const ROOT_NAME = 'Site Capture';
const SIMPLE_MAX = 5 * 1024 * 1024;

let client = null;
let clientFor = '';
let gisReady = null;
let tok = null; // { token, exp }
let waiting = null; // { resolve, reject } while the Google window is open

// ---------- settings ----------
export async function config() { return { clientId: (await db.getSetting('gdClientId', '')).trim() }; }
export async function isConfigured() { return !!(await config()).clientId; }
export function origin() { return location.origin; }

// ---------- Google sign-in (Google Identity Services, token model) ----------
function loadGis() {
  if (globalThis.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
  if (gisReady) return gisReady;
  gisReady = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GIS_SRC; s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { gisReady = null; reject(new Error('Could not load Google sign-in. Check the connection.')); };
    document.head.appendChild(s);
  });
  return gisReady;
}

// Load Google's script and set up the sign-in early, so a tap can open the Google window
// straight away (browsers block windows that open long after the tap).
export async function preload() {
  const { clientId } = await config();
  if (!clientId) return false;
  await loadGis();
  if (!client || clientFor !== clientId) {
    client = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (resp) => {
        const w = waiting; waiting = null;
        if (!w) return;
        if (resp.error) return w.reject(new Error(`Google sign-in failed (${resp.error}).`));
        if (google.accounts.oauth2.hasGrantedAllScopes && !google.accounts.oauth2.hasGrantedAllScopes(resp, SCOPE)) {
          return w.reject(new Error('Google Drive access was not allowed. Sign in again and tick the Drive permission.'));
        }
        tok = { token: resp.access_token, exp: Date.now() + (Number(resp.expires_in) || 3600) * 1000 - 60000 };
        try { sessionStorage.setItem('gdTok', JSON.stringify(tok)); } catch (e) { /* ignore */ }
        w.resolve(tok.token);
      },
      error_callback: (err) => {
        const w = waiting; waiting = null;
        if (!w) return;
        const t = err && err.type;
        w.reject(new Error(t === 'popup_failed_to_open' ? 'The browser blocked the Google sign-in window. Tap the button again, or allow pop-ups for this site.'
          : t === 'popup_closed' ? 'The Google sign-in window was closed before signing in.' : 'Google sign-in did not finish.'));
      }
    });
    clientFor = clientId;
  }
  return true;
}

function cachedToken() {
  if (!tok) { try { tok = JSON.parse(sessionStorage.getItem('gdTok') || 'null'); } catch (e) { tok = null; } }
  return tok && tok.exp > Date.now() ? tok.token : null;
}

// Call this first thing inside a tap handler: it opens the Google window at once if needed.
export function requestToken(interactive = true) {
  const t = cachedToken();
  if (t) return Promise.resolve(t);
  if (!client) return preload().then((ok) => { if (!ok) throw new Error('Enter the Google OAuth client ID in Settings first.'); return requestToken(interactive); });
  if (!interactive) return Promise.resolve(null);
  if (waiting) return new Promise((resolve, reject) => { const w = waiting; waiting = { resolve: (x) => { w.resolve(x); resolve(x); }, reject: (e) => { w.reject(e); reject(e); } }; });
  return new Promise((resolve, reject) => {
    waiting = { resolve, reject };
    let hint;
    try { hint = localStorage.getItem('gdUserEmail') || undefined; } catch (e) { hint = undefined; }
    client.requestAccessToken({ prompt: hint ? '' : 'select_account', login_hint: hint });
  });
}

export async function signedInAs() { return (await db.getSetting('gdUser', '')) || null; }

export async function signIn() {
  await requestToken(true);
  const about = await gfetch('GET', `${API}/about?fields=user(displayName,emailAddress)`);
  const who = (about.user && (about.user.emailAddress || about.user.displayName)) || 'signed in';
  await db.setSetting('gdUser', who);
  try { if (about.user && about.user.emailAddress) localStorage.setItem('gdUserEmail', about.user.emailAddress); } catch (e) { /* ignore */ }
  return who;
}

export async function signOut() {
  const t = cachedToken();
  tok = null;
  try { sessionStorage.removeItem('gdTok'); localStorage.removeItem('gdUserEmail'); } catch (e) { /* ignore */ }
  if (t && globalThis.google && google.accounts && google.accounts.oauth2) {
    await new Promise((r) => { try { google.accounts.oauth2.revoke(t, () => r()); } catch (e) { r(); } });
  }
  await db.setSetting('gdUser', '');
  await engine.resetState('gd');
}

export function reset() { client = null; clientFor = ''; tok = null; try { sessionStorage.removeItem('gdTok'); } catch (e) { /* ignore */ } }

// ---------- Drive REST ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function friendly(status, body) {
  const reason = body && body.error && ((body.error.errors && body.error.errors[0] && body.error.errors[0].reason) || body.error.status);
  if (status === 401) return 'Google did not accept the sign-in. Sign out and sign in again.';
  if (status === 403 && /storageQuotaExceeded/.test(reason || '')) return 'Your Google Drive is full.';
  if (status === 403) return `Google Drive refused access (${reason || 'forbidden'}). Check that the Drive API is turned on in your Google Cloud project.`;
  return `Google Drive error ${status}${reason ? ` (${reason})` : ''}.`;
}

async function gfetch(method, url, { body, headers = {}, raw = false, allow404 = false } = {}) {
  let renewed = false;
  for (let attempt = 0; ; attempt++) {
    const t = await requestToken(true);
    const res = await fetch(url, { method, body, headers: { Authorization: `Bearer ${t}`, ...headers } });
    if (res.status === 404 && allow404) return null;
    if (res.status === 401 && !renewed) { renewed = true; tok = null; try { sessionStorage.removeItem('gdTok'); } catch (e) { /* ignore */ } continue; }
    if ((res.status === 429 || res.status >= 500 || res.status === 403 && /rateLimit/i.test(res.headers.get('x-reason') || '')) && attempt < 4) {
      await sleep(Math.min(Number(res.headers.get('Retry-After')) || 2 ** attempt, 30) * 1000);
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

const qs = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

async function findChild(parentId, name, folder) {
  const q = `${qs(parentId)} in parents and name = ${qs(name)} and trashed = false` + (folder === undefined ? '' : folder ? ` and mimeType = '${FOLDER}'` : ` and mimeType != '${FOLDER}'`);
  const r = await gfetch('GET', `${API}/files?q=${encodeURIComponent(q)}&spaces=drive&pageSize=10&fields=files(id,name,version,mimeType)`);
  return (r.files || [])[0] || null;
}

async function createFolder(name, parentId) {
  return gfetch('POST', `${API}/files?fields=id`, {
    body: JSON.stringify({ name, mimeType: FOLDER, ...(parentId ? { parents: [parentId] } : {}) }),
    headers: { 'Content-Type': 'application/json' }
  });
}

async function ensureFolder(parentId, name) {
  const f = await findChild(parentId, name, true);
  return f ? f.id : (await createFolder(name, parentId)).id;
}

// Per-sync caches of folder and file ids.
let rootId = null, visitsId = null;
const visitFolders = new Map();
const filesFolders = new Map();

async function begin() {
  visitFolders.clear(); filesFolders.clear();
  rootId = await db.getSetting('gdRootId', '');
  if (rootId) {
    const f = await gfetch('GET', `${API}/files/${encodeURIComponent(rootId)}?fields=id,trashed`, { allow404: true });
    if (!f || f.trashed) rootId = '';
  }
  if (!rootId) {
    const found = await findChild('root', ROOT_NAME, true);
    rootId = found ? found.id : (await createFolder(ROOT_NAME)).id;
    await db.setSetting('gdRootId', rootId);
  }
  visitsId = await ensureFolder(rootId, 'visits');
  let page = '';
  do {
    const q = `${qs(visitsId)} in parents and mimeType = '${FOLDER}' and trashed = false`;
    const r = await gfetch('GET', `${API}/files?q=${encodeURIComponent(q)}&spaces=drive&pageSize=1000&fields=nextPageToken,files(id,name)${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
    for (const f of r.files || []) if (engine.safeVisitId(f.name) && !visitFolders.has(f.name)) visitFolders.set(f.name, f.id);
    page = r.nextPageToken || '';
  } while (page);
}

async function visitFolder(id, create) {
  if (visitFolders.has(id)) return visitFolders.get(id);
  if (!create) return null;
  const fid = (await createFolder(id, visitsId)).id;
  visitFolders.set(id, fid);
  return fid;
}

async function parentFor(id, rel, create) {
  const vf = await visitFolder(id, create);
  if (!vf) return null;
  if (!rel.startsWith('files/')) return vf;
  if (filesFolders.has(id)) return filesFolders.get(id);
  const f = create ? await ensureFolder(vf, 'files') : ((await findChild(vf, 'files', true)) || {}).id;
  if (f) filesFolders.set(id, f);
  return f || null;
}
const baseName = (rel) => rel.split('/').pop();

async function uploadMultipart(meta, blob, type) {
  const b = 'sc' + Math.random().toString(36).slice(2);
  const body = new Blob([
    `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${type}\r\n\r\n`,
    blob, `\r\n--${b}--`
  ]);
  return gfetch('POST', `${UP}/files?uploadType=multipart&fields=id,version`, { body, headers: { 'Content-Type': `multipart/related; boundary=${b}` } });
}

async function uploadResumable(fileId, meta, blob, type) {
  const url = fileId ? `${UP}/files/${encodeURIComponent(fileId)}?uploadType=resumable&fields=id,version` : `${UP}/files?uploadType=resumable&fields=id,version`;
  const res = await gfetch(fileId ? 'PATCH' : 'POST', url, {
    body: JSON.stringify(meta), raw: true,
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': type, 'X-Upload-Content-Length': String(blob.size) }
  });
  const session = res.headers.get('Location');
  if (!session) throw new Error('Google Drive did not start the upload of a large file.');
  for (let attempt = 0; ; attempt++) {
    const up = await fetch(session, { method: 'PUT', body: blob, headers: { 'Content-Type': type } });
    if (up.ok) return up.json();
    if (attempt >= 3 || ![429, 500, 502, 503, 504].includes(up.status)) throw new Error(friendly(up.status, null));
    await sleep(2 ** attempt * 1000);
  }
}

const store = {
  prefix: 'gd',
  begin,
  async list() { return [...visitFolders.keys()]; },
  async stat(id) {
    const p = await parentFor(id, 'visit.json', false);
    const f = p && await findChild(p, 'visit.json', false);
    return f ? { tag: String(f.version) } : null;
  },
  async read(id, rel) {
    const p = await parentFor(id, rel, false);
    const f = p && await findChild(p, baseName(rel), false);
    if (!f) return null;
    const res = await gfetch('GET', `${API}/files/${encodeURIComponent(f.id)}?alt=media`, { raw: true });
    return res.blob();
  },
  async write(id, rel, blob, type) {
    type = type || 'application/octet-stream';
    const parent = await parentFor(id, rel, true);
    const name = baseName(rel);
    const existing = await findChild(parent, name, false);
    let r;
    if (blob.size > SIMPLE_MAX) r = await uploadResumable(existing && existing.id, existing ? {} : { name, parents: [parent] }, blob, type);
    else if (existing) r = await gfetch('PATCH', `${UP}/files/${encodeURIComponent(existing.id)}?uploadType=media&fields=id,version`, { body: blob, headers: { 'Content-Type': type } });
    else r = await uploadMultipart({ name, parents: [parent], mimeType: type }, blob, type);
    return r && String(r.version);
  },
  async remove(id) {
    const fid = await visitFolder(id, false);
    if (fid) await gfetch('PATCH', `${API}/files/${encodeURIComponent(fid)}`, { body: JSON.stringify({ trashed: true }), headers: { 'Content-Type': 'application/json' } });
  }
};

export const syncAll = (opts) => engine.syncAll(store, opts);
export const forgetVisit = (id, alsoRemote) => engine.forgetVisit('gd', id, alsoRemote);
export const hiddenCount = () => engine.hiddenCount('gd');
export const showHiddenAgain = () => engine.showHiddenAgain('gd');
