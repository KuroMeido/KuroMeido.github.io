// Structural grid per plan sheet, and turning "grid C-4" (typed or spoken) into a spot on the plan.
// A grid is { cols: ['A',...], rows: ['1',...], colPos: [x...], rowPos: [y...] } where x, y are
// fractions (0..1) of the sheet image width and height.

export function makeLabels(spec) {
  // "A-G" -> A..G, "1-5" -> 1..5, "A,B,C" -> list
  const s = String(spec || '').trim();
  let m = s.match(/^([A-Za-z])\s*[-–]\s*([A-Za-z])$/);
  if (m) {
    const a = m[1].toUpperCase().charCodeAt(0), b = m[2].toUpperCase().charCodeAt(0);
    const out = [];
    for (let c = a; a <= b ? c <= b : c >= b; c += a <= b ? 1 : -1) {
      const ch = String.fromCharCode(c);
      if (ch !== 'I' && ch !== 'O') out.push(ch); // grids usually skip I and O
    }
    return out;
  }
  m = s.match(/^(\d+)\s*[-–]\s*(\d+)$/);
  if (m) {
    const a = +m[1], b = +m[2], out = [];
    for (let n = a; a <= b ? n <= b : n >= b; n += a <= b ? 1 : -1) out.push(String(n));
    return out;
  }
  return s.split(/[,\s;]+/).map((x) => x.trim()).filter(Boolean);
}

export function evenPositions(count, first, last) {
  if (count <= 1) return [first];
  const out = [];
  for (let i = 0; i < count; i++) out.push(first + ((last - first) * i) / (count - 1));
  return out;
}

export function makeGrid(colSpec, rowSpec, a, b) {
  // a = position of first col / first row intersection, b = last col / last row
  const cols = makeLabels(colSpec);
  const rows = makeLabels(rowSpec);
  return {
    cols, rows,
    colPos: evenPositions(cols.length, a.x, b.x),
    rowPos: evenPositions(rows.length, a.y, b.y)
  };
}

const NUM_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, for: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12,
  khong: 0, mot: 1, hai: 2, ba: 3, bon: 4, tu: 4, nam: 5, lam: 5, sau: 6, bay: 7, tam: 8, chin: 9, muoi: 10
};
const LETTER_WORDS = {
  ay: 'A', eh: 'A', bee: 'B', be: 'B', bo: 'B', see: 'C', sea: 'C', xe: 'C', dee: 'D', de: 'D', di: 'D',
  ee: 'E', ef: 'F', eff: 'F', ep: 'F', gee: 'G', ge: 'G', gie: 'G', aitch: 'H', hat: 'H', jay: 'J', kay: 'K',
  el: 'L', em: 'M', en: 'N', pee: 'P', cue: 'Q', ar: 'R', ess: 'S', tee: 'T', you: 'U', vee: 'V', ex: 'X', why: 'Y', zed: 'Z', zee: 'Z'
};
const FILLER = new Set(['grid', 'gird', 'axis', 'truc', 'luoi', 'cot', 'hang', 'at', 'near', 'gan', 'o', 'tai', 'and', 'va', 'to', 'den', 'between', 'giua', 'line', 'so', 'chu', 'number']);

function normalise(text) {
  return String(text || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase();
}

function tokens(text) {
  const raw = normalise(text).split(/[^a-z0-9]+/).filter(Boolean);
  const out = [];
  for (const t of raw) {
    // split "c4" -> c, 4 and "4c" -> 4, c
    const parts = t.match(/[a-z]+|\d+/g) || [];
    for (const p of parts) out.push(p);
  }
  return out;
}

// Parse a typed or spoken grid reference. Returns {cols:[...], rows:[...]} with 1 or 2 labels each, or null.
export function parseGridRef(text, grid) {
  if (!grid) return null;
  const colSet = new Map(grid.cols.map((c) => [normalise(c), c]));
  const rowSet = new Map(grid.rows.map((r) => [normalise(r), r]));
  const cols = [], rows = [];
  for (let t of tokens(text)) {
    if (FILLER.has(t) && !colSet.has(t) && !rowSet.has(t)) continue;
    let cand = t;
    if (!colSet.has(cand) && !rowSet.has(cand)) {
      if (NUM_WORDS[t] !== undefined) cand = String(NUM_WORDS[t]);
      else if (LETTER_WORDS[t]) cand = LETTER_WORDS[t].toLowerCase();
    }
    const isCol = colSet.has(cand), isRow = rowSet.has(cand);
    let asCol = isCol && !isRow;
    if (isCol && isRow) asCol = cols.length === 0; // labels shared by both axes: first is the column
    if (asCol) { if (cols.length < 2) cols.push(colSet.get(cand)); }
    else if (isRow) { if (rows.length < 2) rows.push(rowSet.get(cand)); }
  }
  if (!cols.length || !rows.length) return null;
  return { cols, rows };
}

export function refToPoint(ref, grid) {
  const xs = ref.cols.map((c) => grid.colPos[grid.cols.indexOf(c)]);
  const ys = ref.rows.map((r) => grid.rowPos[grid.rows.indexOf(r)]);
  const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  return { x: avg(xs), y: avg(ys) };
}

export function refLabel(ref) {
  // letters first, as people say it: "C-4" even when the letter lines run across the sheet
  let a = ref.cols, b = ref.rows;
  if (/^[A-Za-z]/.test(b[0] || '') && !/^[A-Za-z]/.test(a[0] || '')) { a = ref.rows; b = ref.cols; }
  const c = a.join('–'), r = b.join('–');
  return a.length > 1 || b.length > 1 ? `${c} / ${r}` : `${c}-${r}`;
}

// Describe where a point sits on the grid: "C-4" when close to an intersection, else the bay "C–D / 3–4".
export function describePoint(pt, grid) {
  if (!grid || !grid.cols.length || !grid.rows.length) return '';
  const axis = (pos, labels, v) => {
    let best = 0;
    for (let i = 1; i < pos.length; i++) if (Math.abs(pos[i] - v) < Math.abs(pos[best] - v)) best = i;
    const spacing = pos.length > 1 ? Math.abs(pos[pos.length - 1] - pos[0]) / (pos.length - 1) : 1;
    const close = Math.abs(pos[best] - v) <= spacing * 0.2;
    if (close) return [labels[best]];
    // find the bay that contains v
    const order = pos.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]);
    for (let k = 0; k < order.length - 1; k++) {
      if (v >= order[k][0] && v <= order[k + 1][0]) {
        const i1 = Math.min(order[k][1], order[k + 1][1]), i2 = Math.max(order[k][1], order[k + 1][1]);
        return [labels[i1], labels[i2]];
      }
    }
    return [labels[best]]; // outside the grid: nearest line
  };
  const cols = axis(grid.colPos, grid.cols, pt.x);
  const rows = axis(grid.rowPos, grid.rows, pt.y);
  const outside = pt.x < Math.min(...grid.colPos) - 0.02 || pt.x > Math.max(...grid.colPos) + 0.02 ||
    pt.y < Math.min(...grid.rowPos) - 0.02 || pt.y > Math.max(...grid.rowPos) + 0.02;
  return (outside ? 'near ' : '') + refLabel({ cols, rows });
}
