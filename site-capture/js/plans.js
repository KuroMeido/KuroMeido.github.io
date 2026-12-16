// Turn uploaded plan files (images or PDF pages) into plan sheets stored on the phone.
import { uid, loadImage, resizeImage, canvasToBlob } from './util.js';
import * as db from './db.js';

const MAX_SIDE = 4096;     // largest plan image kept, in pixels
const PDF_TARGET = 3200;   // long side when rendering a PDF page

let pdfReady = null;
function loadPdfJs() {
  if (pdfReady) return pdfReady;
  pdfReady = new Promise((resolve, reject) => {
    if (window.pdfjsLib) { resolve(window.pdfjsLib); return; }
    const s = document.createElement('script');
    s.src = 'lib/pdf.min.js';
    s.onload = () => {
      const lib = window.pdfjsLib || window['pdfjs-dist/build/pdf'];
      if (!lib) { reject(new Error('PDF reader did not load.')); return; }
      lib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
      resolve(lib);
    };
    s.onerror = () => { pdfReady = null; reject(new Error('PDF reader did not load.')); };
    document.head.appendChild(s);
  });
  return pdfReady;
}

export function guessLevel(name) {
  const n = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  let m = n.match(/(\d+)\s*(st|nd|rd|th)?\s*(floor|fl\b|level)/) || n.match(/(?:tang|level|floor|lvl|l)\s*[-_ ]?(\d+)/);
  if (m) return m[1];
  if (/ground|tret|\bgf\b/.test(n)) return 'G';
  if (/basement|ham|\bb1\b/.test(n)) return 'B1';
  if (/site|outdoor|ngoai|exterior|tong mat bang/.test(n)) return 'Site';
  return '';
}

export function guessKind(name) {
  const n = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  return /site|outdoor|ngoai|exterior|tong mat bang|car ?park/.test(n) ? 'outdoor' : 'indoor';
}

function niceName(fileName, page, pages) {
  const base = fileName.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();
  return pages > 1 ? `${base} p${page}` : base;
}

async function saveSheet(visitId, blob, w, h, name, source, order) {
  const id = uid('sh_');
  const imageKey = 'plan_' + id;
  await db.putBlob(imageKey, blob, { type: blob.type });
  const level = guessLevel(name);
  const sheet = {
    id, visitId, imageKey, w, h, order,
    name: name || 'Sheet',
    level,
    kind: guessKind(name),
    source,
    grid: null,
    geo: null,
    addedAt: Date.now()
  };
  await db.put('sheets', sheet);
  return sheet;
}

// Import one File. onProgress(text) reports what is happening. Returns the new sheets.
export async function importPlanFile(visitId, file, startOrder, onProgress = () => {}) {
  const out = [];
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (isPdf) {
    onProgress(`Reading ${file.name}…`);
    const pdfjs = await loadPdfJs();
    const data = new Uint8Array(await file.arrayBuffer());
    const pdf = await pdfjs.getDocument({ data }).promise;
    for (let p = 1; p <= pdf.numPages; p++) {
      onProgress(`Rendering ${file.name}, page ${p} of ${pdf.numPages}…`);
      const page = await pdf.getPage(p);
      const v1 = page.getViewport({ scale: 1 });
      const scale = Math.min(6, PDF_TARGET / Math.max(v1.width, v1.height));
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const blob = await canvasToBlob(c, 'image/png');
      out.push(await saveSheet(visitId, blob, c.width, c.height, niceName(file.name, p, pdf.numPages), `${file.name} p${p}`, startOrder + out.length));
      c.width = c.height = 0;
      page.cleanup();
    }
    pdf.destroy();
  } else if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)) {
    onProgress(`Reading ${file.name}…`);
    const { img, url } = await loadImage(file);
    let w = img.naturalWidth, h = img.naturalHeight, blob = file;
    URL.revokeObjectURL(url);
    if (Math.max(w, h) > MAX_SIDE) {
      const r = await resizeImage(file, MAX_SIDE, 'image/png');
      blob = r.blob; w = r.w; h = r.h;
    }
    out.push(await saveSheet(visitId, blob, w, h, niceName(file.name, 1, 1), file.name, startOrder));
  } else {
    throw new Error(`${file.name}: use a PDF or an image (PNG, JPG).`);
  }
  return out;
}

export function sheetLabel(sheet) {
  if (!sheet) return '';
  return sheet.name || 'Sheet';
}
