// Part names round the object: text in rails outside the parts, a thin line to
// each one, never on top of each other.
import * as THREE from 'three';
import { hull, reach } from '../viewer/frame.js';

const P = new THREE.Vector3();

export class Labels {
  constructor(layer, lines, viewer, onPick) {
    Object.assign(this, { layer, lines, viewer, onPick });
    this.items = new Map(); this.shown = 0; this.on = true; this.wait = 0;
  }

  reset(obj) {
    this.layer.replaceChildren(); this.items.clear(); this.obj = obj; this.wait = 0;
    for (const p of obj?.parts ?? []) {
      const el = document.createElement('button');
      el.type = 'button'; el.className = 'label'; el.tabIndex = -1;
      el.textContent = p.copies > 1 ? `${p.name} ×${p.copies}` : p.name;
      if (p.seen === false) el.dataset.guess = '';
      el.addEventListener('click', () => this.onPick(p));
      el.addEventListener('pointerenter', () => { this.viewer.lit = p; this.viewer.dirty = true; });
      el.addEventListener('pointerleave', () => { if (this.viewer.lit === p) { this.viewer.lit = null; this.viewer.dirty = true; } });
      this.layer.append(el);
      this.items.set(p, { el, size: p.box.getSize(P).length(), w: 0, x: 0, y: 0, on: false, a: 0 });
    }
    requestAnimationFrame(() => { for (const it of this.items.values()) it.w = it.el.offsetWidth; });
  }

  /** Middle of a part on screen. */
  anchor(p) { return this.viewer.project(p.middle(P)); }

  /** Chooses a side and a row for every label that fits. */
  arrange() {
    const { viewer: v } = this, { l, r, t, b } = v.pad, W = v.w, H = v.h;
    const only = v.focus ? new Set(v.focus) : null;
    const list = [];
    // outlines of everything, to keep the text clear of them
    const shapes = this.obj.parts.map((p) => hull(p.rim.map((c) => v.project(P.copy(c).add(p.outer.position)))));
    const extent = (k, from, to) => shapes.reduce((m, h) => { const [lo, hi] = reach(h, k, from, to); return [Math.min(m[0], lo), Math.max(m[1], hi)]; }, [Infinity, -Infinity]);
    for (const [p, it] of this.items) {
      const [x, y] = this.anchor(p);
      it.on = false;
      if (!it.w) it.w = it.el.offsetWidth;
      if (only && !only.has(p)) continue;
      if (x < l * 0.5 || x > W - r * 0.5 || y < t * 0.3 || y > H - b * 0.3) continue;
      list.push({ p, it, x, y });
    }
    const span = (k) => { const a = list.map((q) => q[k]); return Math.max(...a) - Math.min(...a); };
    if (!list.length) return;
    if (W < 600 && list.length > 15) { // a phone has room for the ones that matter most
      list.sort((a, b) => b.p.label - a.p.label || b.it.size - a.it.size).length = 15;
    }
    const flat = span('x') * 1.1 >= span('y');
    const rowH = 21;
    if (flat) {
      const used = [];
      const free = (x0, y0, x1, y1) => used.every((u) => x1 < u[0] - 8 || x0 > u[2] + 8 || y1 < u[1] || y0 > u[3]);
      list.sort((a, b) => b.p.label - a.p.label || a.x - b.x);
      for (const q of list) {
        let best = null;
        const w = q.it.w;
        for (const s of [-1, 1]) for (let row = 0; row < 5; row++) for (const dx of [0, -0.32, 0.32]) {
          const cx = Math.max(l + w / 2, Math.min(W - r - w / 2, q.x + dx * w)), x0 = cx - w / 2, x1 = cx + w / 2;
          const edge = extent(1, x0 - 6, x1 + 6)[s < 0 ? 0 : 1];
          if (!Number.isFinite(edge)) continue;
          const y = s < 0 ? edge - 22 - row * rowH - 18 : edge + 22 + row * rowH;
          if (y < t * 0.45 || y + 18 > H - b + 6 || !free(x0, y, x1, y + 18)) continue;
          const cost = Math.abs(y + 9 - q.y) + Math.abs(dx) * 14 + (q.it.s === s ? -26 : 0);
          if (!best || cost < best.cost) best = { cost, x: x0, y, s, w };
        }
        if (!best) continue;
        used.push([best.x, best.y, best.x + best.w, best.y + 18]);
        Object.assign(q.it, { on: true, tx: best.x, ty: best.y, s: best.s, side: 0 });
      }
    } else {
      // tall stack: rails left and right
      list.sort((a, b) => a.y - b.y);
      const rail = [[], []];
      list.forEach((q, i) => {
        const [x0, x1] = extent(0, q.y - 11, q.y + 11), fitsL = x0 - 14 - q.it.w > l * 0.5, fitsR = x1 + 14 + q.it.w < W - r * 0.5;
        const s = fitsR && (!fitsL || (q.it.s ? q.it.s > 0 : i % 2 === 0)) ? 1 : fitsL ? -1 : 0;
        if (s) { q.it.s = s; rail[s > 0 ? 1 : 0].push(q); }
      });
      for (const [i, side] of rail.entries()) {
        let y = t * 0.5;
        const room = H - b - t * 0.5, keep = side.slice().sort((a, b) => b.p.label - a.p.label).slice(0, Math.floor(room / rowH));
        for (const q of side.filter((q) => keep.includes(q))) { q.ty = Math.max(y, q.y - 9); y = q.ty + rowH; }
        const over = y - (H - b); if (over > 0) { let lim = H - b; for (const q of side.filter((q) => keep.includes(q)).reverse()) { q.ty = Math.min(q.ty, lim - rowH); lim = q.ty; } }
        for (const q of side) if (keep.includes(q)) { const [x0, x1] = extent(0, q.ty - 3, q.ty + 21); if (Number.isFinite(x0)) Object.assign(q.it, { on: true, ty: q.ty, tx: i ? Math.min(x1 + 14, W - r * 0.5 - q.it.w) : Math.max(x0 - 14 - q.it.w, l * 0.5), side: i ? 1 : -1 }); }
      }
    }
  }

  frame(dt) {
    const { viewer: v, lines } = this, g = lines.getContext('2d');
    const k = Math.min(2, window.devicePixelRatio || 1);
    if (lines.width !== Math.round(v.w * k) || lines.height !== Math.round(v.h * k)) { lines.width = Math.round(v.w * k); lines.height = Math.round(v.h * k); this.wait = 0; }
    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, v.w, v.h);
    if (!this.obj || this.obj !== v.obj) return;
    const want = this.on && (v.e > 0.5 || v.focus) && !v.ease;
    this.wait -= dt;
    if (want && this.wait <= 0) { this.arrange(); this.wait = 0.22; }
    let busy = false;
    for (const [p, it] of this.items) {
      const to = want && it.on ? 1 : 0;
      it.a += (to - it.a) * Math.min(1, dt * (to ? 7 : 16));
      if (Math.abs(to - it.a) > 0.01) busy = true; else it.a = to;
      if (it.a < 0.02) { if (it.vis !== false) { it.el.style.visibility = 'hidden'; it.vis = false; } continue; }
      const jump = it.vis === false || it.vis === undefined;
      if (jump) { it.x = it.tx; it.y = it.ty; it.el.style.visibility = ''; it.vis = true; }
      const s = Math.min(1, dt * 10); it.x += (it.tx - it.x) * s; it.y += (it.ty - it.y) * s;
      if (Math.abs(it.tx - it.x) + Math.abs(it.ty - it.y) > 0.3) busy = true;
      it.el.style.transform = `translate(${it.x.toFixed(1)}px,${it.y.toFixed(1)}px)`; it.el.style.opacity = it.a.toFixed(2);
      const [ax, ay] = this.anchor(p), lit = v.lit === p;
      const ex = it.side ? (it.side > 0 ? it.x - 5 : it.x + it.w + 5) : Math.max(it.x + 4, Math.min(it.x + it.w - 4, ax)), ey = it.side ? it.y + 9 : it.s < 0 ? it.y + 19 : it.y - 1;
      g.globalAlpha = it.a * (lit ? 1 : 0.62); g.strokeStyle = lit ? this.obj.look.glow : '#fff'; g.fillStyle = g.strokeStyle; g.lineWidth = lit ? 1.6 : 0.9;
      g.beginPath(); g.moveTo(ex, ey); g.lineTo(ax, ay); g.stroke();
      g.beginPath(); g.arc(ax, ay, lit ? 3.4 : 2.1, 0, 7); g.fill();
      it.el.classList.toggle('lit', lit);
    }
    g.globalAlpha = 1;
    if (busy) v.dirty = true;
  }
}
