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
import * as engine from './sync.js';

const GRAPH = 'https://graph.microsoft.com/v1.0';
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
  await engine.resetState('od');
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

// ---------- store adapter ----------
const store = {
  prefix: 'od',
  list: listVisitFolders,
  async stat(id) { const m = await meta(`visits/${id}/visit.json`); return m ? { tag: m.eTag } : null; },
  async read(id, rel) { const got = await download(`visits/${id}/${rel}`); return got ? got.blob : null; },
  async write(id, rel, blob, type) { const item = await uploadFile(`visits/${id}/${rel}`, blob, type); return item && item.eTag; },
  async remove(id) { await graph('DELETE', await itemPath(`visits/${id}`), { allow404: true }); }
};

export const syncAll = (opts) => engine.syncAll(store, opts);
export const forgetVisit = (id, alsoRemote) => engine.forgetVisit('od', id, alsoRemote);
export const hiddenCount = () => engine.hiddenCount('od');
export const showHiddenAgain = () => engine.showHiddenAgain('od');
