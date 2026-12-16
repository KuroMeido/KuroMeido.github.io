// Plan viewer: shows a sheet image with zoom, grid overlay and pins.
// Tap to place, drag a pin to adjust. Coordinates are fractions (0..1) of the sheet.
import { h } from './util.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const ZOOMS = [1, 1.5, 2, 3, 4, 6];

export class PlanView {
  constructor({ imageUrl, w, h: height, grid = null, pins = [], onTap = null, onPinMove = null, onPinClick = null, startZoom = 1, label = 'Plan' }) {
    this.w = w; this.h = height;
    this.grid = grid;
    this.pins = pins;
    this.onTap = onTap; this.onPinMove = onPinMove; this.onPinClick = onPinClick;
    this.zoomIndex = Math.max(0, ZOOMS.indexOf(startZoom));
    this.justDragged = false;

    this.img = h('img', { src: imageUrl, alt: label, draggable: 'false', class: 'pv-img' });
    this.svg = document.createElementNS(SVGNS, 'svg');
    this.svg.setAttribute('class', 'pv-svg');
    this.svg.setAttribute('viewBox', `0 0 ${w} ${height}`);
    this.svg.setAttribute('preserveAspectRatio', 'none');
    this.svg.setAttribute('aria-hidden', 'true');
    this.pinLayer = h('div', { class: 'pv-pins' });
    this.stage = h('div', { class: 'pv-stage', style: { aspectRatio: `${w} / ${height}` } }, this.img, this.svg, this.pinLayer);
    this.scroller = h('div', { class: 'pv-scroll' }, this.stage);
    this.zoomLabel = h('span', { class: 'pv-zoom-label' }, '1×');
    const zoomBar = h('div', { class: 'pv-zoom' },
      h('button', { type: 'button', class: 'pv-zbtn', 'aria-label': 'Zoom out', onclick: () => this.zoomBy(-1) }, '−'),
      this.zoomLabel,
      h('button', { type: 'button', class: 'pv-zbtn', 'aria-label': 'Zoom in', onclick: () => this.zoomBy(1) }, '+'));
    this.el = h('div', { class: 'pv' }, this.scroller, zoomBar);

    this.stage.addEventListener('click', (e) => {
      if (this.justDragged) { this.justDragged = false; return; }
      if (!this.onTap) return;
      const pt = this.eventPoint(e);
      if (pt) this.onTap(pt);
    });
    this.applyZoom(false);
    this.drawGrid();
    this.drawPins();
  }

  eventPoint(e) {
    const r = this.stage.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    return { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
  }

  zoomBy(step) {
    const next = Math.min(ZOOMS.length - 1, Math.max(0, this.zoomIndex + step));
    if (next === this.zoomIndex) return;
    // keep the middle of the view in place
    const sc = this.scroller;
    const cx = (sc.scrollLeft + sc.clientWidth / 2) / Math.max(1, sc.scrollWidth);
    const cy = (sc.scrollTop + sc.clientHeight / 2) / Math.max(1, sc.scrollHeight);
    this.zoomIndex = next;
    this.applyZoom(false);
    sc.scrollLeft = cx * sc.scrollWidth - sc.clientWidth / 2;
    sc.scrollTop = cy * sc.scrollHeight - sc.clientHeight / 2;
  }

  applyZoom() {
    const z = ZOOMS[this.zoomIndex];
    this.stage.style.width = z * 100 + '%';
    this.zoomLabel.textContent = (z % 1 ? z.toFixed(1) : z) + '×';
    this.el.classList.toggle('zoomed', z > 1);
  }

  setZoom(z) {
    const i = ZOOMS.indexOf(z);
    if (i >= 0) { this.zoomIndex = i; this.applyZoom(); }
  }

  centerOn(pt) {
    const sc = this.scroller;
    requestAnimationFrame(() => {
      sc.scrollLeft = pt.x * sc.scrollWidth - sc.clientWidth / 2;
      sc.scrollTop = pt.y * sc.scrollHeight - sc.clientHeight / 2;
    });
  }

  setGrid(grid) { this.grid = grid; this.drawGrid(); }

  drawGrid() {
    while (this.svg.firstChild) this.svg.removeChild(this.svg.firstChild);
    const g = this.grid;
    if (!g || !g.cols || !g.cols.length) return;
    const W = this.w, H = this.h;
    const sw = Math.max(1.5, Math.max(W, H) / 900);
    const xs = g.colPos.map((v) => v * W), ys = g.rowPos.map((v) => v * H);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const ext = Math.max(W, H) * 0.03;
    const line = (x1, y1, x2, y2) => {
      const l = document.createElementNS(SVGNS, 'line');
      l.setAttribute('x1', x1); l.setAttribute('y1', y1); l.setAttribute('x2', x2); l.setAttribute('y2', y2);
      l.setAttribute('stroke', '#1F5FA8'); l.setAttribute('stroke-width', sw); l.setAttribute('stroke-dasharray', `${sw * 6} ${sw * 4}`);
      l.setAttribute('opacity', '0.75');
      this.svg.appendChild(l);
    };
    const bubble = (x, y, text) => {
      const r = Math.max(W, H) / 70;
      const c = document.createElementNS(SVGNS, 'circle');
      c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('r', r);
      c.setAttribute('fill', '#1F5FA8');
      const t = document.createElementNS(SVGNS, 'text');
      t.setAttribute('x', x); t.setAttribute('y', y); t.setAttribute('fill', '#fff');
      t.setAttribute('font-size', r * 1.1); t.setAttribute('font-family', 'Inter, system-ui, sans-serif');
      t.setAttribute('font-weight', '700'); t.setAttribute('text-anchor', 'middle'); t.setAttribute('dominant-baseline', 'central');
      t.textContent = text;
      this.svg.appendChild(c); this.svg.appendChild(t);
    };
    xs.forEach((x, i) => { line(x, minY - ext, x, maxY + ext); bubble(x, minY - ext * 1.6, g.cols[i]); });
    ys.forEach((y, i) => { line(minX - ext, y, maxX + ext, y); bubble(minX - ext * 1.6, y, g.rows[i]); });
  }

  setPins(pins) { this.pins = pins; this.drawPins(); }

  drawPins() {
    this.pinLayer.innerHTML = '';
    for (const p of this.pins) {
      if (!p || p.x == null) continue;
      const el = h('button', {
        type: 'button',
        class: 'pv-pin' + (p.active ? ' active' : '') + (p.draggable ? ' draggable' : '') + (p.ghost ? ' ghost' : ''),
        style: { left: p.x * 100 + '%', top: p.y * 100 + '%', background: p.color || '#1F5FA8' },
        'aria-label': p.aria || ('Pin ' + (p.label || ''))
      }, p.label != null ? String(p.label) : '');
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.justDragged) { this.justDragged = false; return; }
        if (this.onPinClick && p.id) this.onPinClick(p.id);
      });
      if (p.draggable) this.makeDraggable(el, p);
      this.pinLayer.appendChild(el);
    }
  }

  makeDraggable(el, pin) {
    let dragging = false, startX = 0, startY = 0, moved = false;
    el.addEventListener('pointerdown', (e) => {
      dragging = true; moved = false; startX = e.clientX; startY = e.clientY;
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      if (!moved && Math.hypot(e.clientX - startX, e.clientY - startY) < 4) return;
      moved = true;
      const pt = this.eventPoint(e);
      if (!pt) return;
      el.style.left = pt.x * 100 + '%';
      el.style.top = pt.y * 100 + '%';
      pin.x = pt.x; pin.y = pt.y;
      el.classList.add('dragging');
    });
    const end = (e) => {
      if (!dragging) return;
      dragging = false;
      el.classList.remove('dragging');
      if (moved) {
        this.justDragged = true;
        setTimeout(() => { this.justDragged = false; }, 350);
        if (this.onPinMove) this.onPinMove(pin.id, { x: pin.x, y: pin.y });
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
}
