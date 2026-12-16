// Shared helpers: ids, dates, DOM building, images.

export function uid(prefix = '') {
  const r = Math.random().toString(36).slice(2, 8);
  return prefix + Date.now().toString(36) + r;
}

export function pad(n, w = 2) { return String(n).padStart(w, '0'); }

// Local ISO-like string "2026-12-16 09:14:05" (phone time zone).
export function localStamp(t) {
  if (!t) return '';
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function hhmm(t) {
  if (!t) return '';
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function niceDate(t) {
  if (!t) return '';
  const d = new Date(t);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function dateKey(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function minutesBetween(a, b) {
  if (!a || !b) return null;
  return Math.round(((b - a) / 60000) * 10) / 10;
}

export function slug(s) {
  return String(s || 'visit')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'visit';
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Tiny element builder: h('div', {class: 'x', onclick: fn}, child, 'text', ...)
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'html') el.innerHTML = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

let toastTimer = null;
export function toast(msg, ms = 2600) {
  let t = document.getElementById('toast');
  if (!t) { t = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

export function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    const timer = setTimeout(() => { URL.revokeObjectURL(url); reject(new Error('Image took too long to open')); }, 30000);
    img.onload = () => { clearTimeout(timer); resolve({ img, url }); };
    img.onerror = () => { clearTimeout(timer); URL.revokeObjectURL(url); reject(new Error('Could not read image')); };
    img.src = url;
  });
}

export function canvasToBlob(canvas, type = 'image/jpeg', quality = 0.85) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

// Downscale an image blob so its long side is at most maxSide. Returns {blob, w, h}.
export async function resizeImage(blob, maxSide = 1600, type = 'image/jpeg', quality = 0.82) {
  const { img, url } = await loadImage(blob);
  try {
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const hgt = Math.max(1, Math.round(img.naturalHeight * scale));
    const c = document.createElement('canvas');
    c.width = w; c.height = hgt;
    const ctx = c.getContext('2d');
    if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, hgt); }
    ctx.drawImage(img, 0, 0, w, hgt);
    return { blob: await canvasToBlob(c, type, quality), w, h: hgt };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename, style: { display: 'none' } });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
}

// File name of an observation's photo in the exported folder and the report.
export function photoFileName(o) {
  return `IMG_${pad(o.no, 3)}.jpg`;
}

export function bytesLabel(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}

export const SEVERITIES = ['Info', 'Minor', 'Major', 'Critical', 'Safety'];
export const SEV_COLOR = {
  Info: { bg: '#E6EEF6', fg: '#1E4A75', dot: '#5B8DB8' },
  Minor: { bg: '#FFF4D1', fg: '#6B4B00', dot: '#C99A00' },
  Major: { bg: '#FFE4CC', fg: '#8A3B00', dot: '#E0700F' },
  Critical: { bg: '#FCDADA', fg: '#9B1C1C', dot: '#D93636' },
  Safety: { bg: '#EDE2FB', fg: '#5B2A9A', dot: '#8B55D6' }
};
// Order used for "fix first" lists.
export const SEV_RANK = { Safety: 0, Critical: 1, Major: 2, Minor: 3, Info: 4 };

export const DEFAULT_TAGS = ['Wall', 'Ceiling', 'Floor', 'Door/Window', 'Finishes', 'MEP', 'Electrical', 'Plumbing', 'Fire safety', 'Facade', 'Structure', 'Housekeeping', 'Signage'];
