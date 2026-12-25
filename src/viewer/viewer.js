// The live view: camera, dragging, taking apart, picking and the frame loop.
import * as THREE from 'three';
import { Stage } from './stage.js';
import { angles, setCut } from './view.js';
import { basis, corners, direction, frame } from './frame.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const V = (...a) => new THREE.Vector3(...a);

export class Viewer {
  constructor(canvas, { still = false } = {}) {
    this.canvas = canvas;
    this.still = still; // the visitor asked for less motion
    this.ratio = Math.min(2, window.devicePixelRatio || 1);
    this.stage = new Stage(canvas, { pixelRatio: this.ratio });
    this.pad = { l: 24, r: 24, t: 24, b: 24 };
    this.obj = null;
    this.e = 0; this.eTo = 0; this.eRate = 1;
    this.turn = { yaw: 0, pitch: 0, vy: 0, vp: 0 }; // added to the object's own angle
    this.zoom = 1; this.zoomTo = 1; this.pan = [0, 0];
    this.cut = 0; this.cutTo = 0;
    this.focus = null; this.lit = null;
    this.speed = 1; this.running = true;
    this.cam = null;
    this.ray = new THREE.Raycaster();
    this.dirty = true; this.slow = []; this.last = 0;
    this.onFrame = () => {}; this.onPick = () => {}; this.onHover = () => {}; this.onExplode = () => {};
    this.listen();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.resize();
    requestAnimationFrame((t) => this.tick(t));
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement;
    if (!w || !h) return;
    this.w = w; this.h = h;
    this.stage.setSize(w, h);
    this.cam = null; this.dirty = true;
  }

  show(obj, { e = 0 } = {}) {
    const old = this.obj;
    if (old) this.stage.scene.remove(old.root);
    this.obj = obj;
    this.stage.scene.add(obj.root);
    this.stage.setLook(obj.look);
    this.e = this.eTo = e;
    Object.assign(this.turn, { yaw: 0, pitch: 0, vy: 0, vp: 0 });
    this.zoom = this.zoomTo = 1; this.pan = [0, 0];
    this.cut = this.cutTo = 0; this.focus = this.lit = null; this.speed = 1; this.running = true;
    this.cam = null; this.dirty = true;
    this.fresh = 6; // the first frames compile shaders; do not judge speed by them
    return old;
  }

  explode(to, seconds = 1.6) {
    this.eTo = clamp(to, 0, 1);
    if (this.still || !seconds) { this.e = this.eTo; this.onExplode(this.e); }
    this.eRate = Math.max(0.2, Math.abs(this.eTo - this.e)) / Math.max(0.05, seconds);
    this.ease = { from: this.e, to: this.eTo, t: 0, d: Math.max(0.05, seconds) };
    this.dirty = true;
  }

  setExplode(e) { this.e = this.eTo = clamp(e, 0, 1); this.ease = null; this.dirty = true; this.onExplode(this.e); }

  look(parts) { this.focus = parts?.length ? parts : null; this.pan = [0, 0]; this.zoomTo = 1; this.dirty = true; }
  recentre() { Object.assign(this.turn, { yaw: 0, pitch: 0, vy: 0, vp: 0 }); this.zoomTo = 1; this.pan = [0, 0]; this.dirty = true; }

  /** Where the camera should be for the current state. */
  goal(e = this.e) {
    const { obj, w, h, pad } = this;
    const a = angles(obj, e, (w - pad.l - pad.r) / Math.max(1, h - pad.t - pad.b));
    const yaw = a.yaw + this.turn.yaw, pitch = clamp(a.pitch + this.turn.pitch, -1.45, 1.55);
    const dir = direction(yaw, pitch);
    let pts = corners(this.focus ?? obj.parts, e);
    const P = { l: pad.l / w, r: pad.r / w, t: pad.t / h, b: pad.b / h };
    const f = frame(pts, dir, this.stage.camera.fov, w / h, P, a.roll);
    if (this.focus) { // never closer than makes sense for a tiny part
      const all = frame(corners(obj.parts, e), dir, this.stage.camera.fov, w / h, P, a.roll);
      f.distance = Math.max(f.distance * 1.5, all.distance * 0.1);
    }
    return { dir, roll: a.roll, ...f };
  }

  tick(now) {
    requestAnimationFrame((t) => this.tick(t));
    const dt = Math.min(0.05, (now - this.last) / 1000 || 0.016);
    const took = now - this.last; this.last = now;
    const { obj } = this;
    if (!obj || document.hidden) return;
    const moving = obj.runs !== false && this.running;
    const k = (rate) => 1 - Math.exp(-dt * rate);

    if (this.ease) {
      const s = this.ease; s.t = Math.min(1, s.t + dt / s.d);
      this.e = s.from + (s.to - s.from) * (s.t < 0.5 ? 4 * s.t ** 3 : 1 - (-2 * s.t + 2) ** 3 / 2);
      if (s.t >= 1) this.ease = null;
      this.onExplode(this.e); this.dirty = true;
    }
    const t = this.turn;
    if (!this.held && Math.abs(t.vy) + Math.abs(t.vp) > 1e-4) { t.yaw += t.vy * dt; t.pitch += t.vp * dt; const f = Math.exp(-dt * 4); t.vy *= f; t.vp *= f; this.dirty = true; }
    if (Math.abs(this.zoomTo - this.zoom) > 1e-3) { this.zoom += (this.zoomTo - this.zoom) * k(12); this.dirty = true; }
    if (Math.abs(this.cutTo - this.cut) > 1e-3) { this.cut += (this.cutTo - this.cut) * k(5); this.dirty = true; } else this.cut = this.cutTo;
    for (const p of obj.parts) {
      const dim = this.focus && !this.focus.includes(p) ? 0.88 : 0, hi = p === this.lit && !this.focus ? 1 : 0;
      if (Math.abs(p.dim - dim) > 0.004) { p.dim += (dim - p.dim) * k(9); this.dirty = true; } else p.dim = dim;
      if (Math.abs(p.hi - hi) > 0.004) { p.hi += (hi - p.hi) * k(14); this.dirty = true; } else p.hi = hi;
    }
    if (moving) {
      if (obj.state.cycle !== undefined) obj.state.cycle += (dt * this.speed) / 3; else obj.state.t += dt * this.speed;
      this.dirty = true;
    }

    // camera
    const g = this.goal(), c = this.cam;
    if (!c) { this.cam = g; this.dirty = true; } else {
      const s = this.ease || this.held ? k(16) : k(7);
      const far = c.target.distanceTo(g.target) / g.distance + Math.abs(c.distance - g.distance) / g.distance + c.dir.distanceTo(g.dir) + Math.abs(c.roll - g.roll);
      if (far > 1e-4) {
        c.target.lerp(g.target, s); c.distance *= (g.distance / c.distance) ** s;
        c.dir.lerp(g.dir, this.held ? 1 : s).normalize(); c.roll += (g.roll - c.roll) * s;
        this.dirty = true;
      }
    }
    if (!this.dirty) return;
    this.dirty = false;
    this.render();
    this.onFrame(dt);
    this.adapt(took);
  }

  render() {
    const { stage, obj, cam: c } = this, camera = stage.camera;
    obj.setExplode(this.e);
    obj.pose(obj.state);
    setCut(obj, this.cut);
    const b = basis(c.dir, c.roll), d = c.distance / this.zoom;
    const target = c.target.clone().addScaledVector(b.right, this.pan[0] * d).addScaledVector(b.up, this.pan[1] * d);
    camera.up.copy(b.up);
    camera.position.copy(target).addScaledVector(c.dir, d);
    camera.near = Math.max(d * 0.02, d - obj.look.scale * 12); camera.far = d + obj.look.scale * 16;
    camera.lookAt(target);
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    obj.root.updateMatrixWorld(true);
    const s = new THREE.Box3().setFromPoints(corners(obj.parts, this.e)).getBoundingSphere(new THREE.Sphere());
    stage.light(s.center, s.radius * 1.02);
    stage.draw(obj.root);
  }

  /** Drops detail on slow machines instead of dropping frames. */
  adapt(ms) {
    if (this.fresh > 0) { this.fresh--; return; }
    if (ms > 400) return;
    this.slow.push(ms);
    if (this.slow.length < 24) return;
    const mid = this.slow.sort((a, b) => a - b)[12];
    this.slow = [];
    if (mid < 30) return;
    if (this.ratio > 1) this.ratio = Math.max(1, this.ratio - 0.5);
    else if (this.stage.quality !== 'low') this.stage.quality = 'low';
    else if (this.ratio > 0.7) this.ratio -= 0.15;
    else return;
    this.stage.renderer.setPixelRatio(this.ratio);
    this.stage.setSize(this.w, this.h);
    this.fresh = 4;
  }

  /** Object-space point -> pixels in the window. */
  project(v) {
    const p = v.clone().project(this.stage.camera);
    return [(p.x * 0.5 + 0.5) * this.w, (0.5 - p.y * 0.5) * this.h];
  }

  /** Pixel bounds of the given parts right now. */
  bounds(parts = this.obj.parts) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const p of corners(parts, this.e)) { const [x, y] = this.project(p); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return { x0, y0, x1, y1 };
  }

  pick(x, y) {
    if (!this.obj) return null;
    this.ray.setFromCamera(new THREE.Vector2((x / this.w) * 2 - 1, 1 - (y / this.h) * 2), this.stage.camera);
    const hits = this.ray.intersectObjects(this.obj.parts.filter((p) => p.dim < 0.5).map((p) => p.outer), true);
    const c = this.obj.cutPlane;
    let clear = null;
    for (const h of hits) {
      const p = h.object.userData.part;
      if (!p) continue;
      if (c && this.cut > 0.01 && p.cut && V(...c.n).dot(h.point.clone().sub(p.outer.position)) > c.from + (c.to - c.from) * this.cut) continue;
      if (h.object.material.transparent) { clear ??= p; continue; } // see through glass
      return p;
    }
    return clear;
  }

  listen() {
    const el = this.canvas, touches = new Map();
    let moved = 0, pinch = null, hoverAt = 0;
    const local = (ev) => { const r = el.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
    el.addEventListener('pointerdown', (ev) => {
      if (ev.button === 2) ev.preventDefault();
      el.setPointerCapture(ev.pointerId);
      touches.set(ev.pointerId, local(ev)); moved = 0; this.held = true; this.turn.vy = this.turn.vp = 0; pinch = null;
    });
    el.addEventListener('pointermove', (ev) => {
      const p = local(ev), was = touches.get(ev.pointerId);
      if (!was) {
        if (ev.pointerType === 'mouse' && performance.now() - hoverAt > 70) { hoverAt = performance.now(); this.onHover(this.pick(...p), p); }
        return;
      }
      touches.set(ev.pointerId, p);
      const dx = p[0] - was[0], dy = p[1] - was[1];
      if (touches.size === 1) {
        moved += Math.abs(dx) + Math.abs(dy);
        if (moved < 4) return;
        if (ev.buttons === 2 || ev.shiftKey) { this.shift(dx, dy); return; }
        const s = 5.2 / Math.min(this.w, this.h), dt = 1 / 60;
        // the picture may be rolled: turn the drag back into the object's axes
        const r = this.cam?.roll ?? 0, X = dx * Math.cos(r) - dy * Math.sin(r), Y = dx * Math.sin(r) + dy * Math.cos(r);
        this.turn.yaw -= X * s; this.turn.pitch += Y * s;
        this.turn.vy = this.turn.vy * 0.6 - ((X * s) / dt) * 0.4 * 0.5; this.turn.vp = this.turn.vp * 0.6 + ((Y * s) / dt) * 0.4 * 0.5;
        this.dirty = true;
      } else {
        const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        moved = 99;
        if (pinch) this.zoomTo = this.zoom = clamp(this.zoom * (d / pinch), 0.6, 9);
        pinch = d; this.shift(dx / 2, dy / 2);
      }
    });
    const up = (ev) => {
      if (!touches.delete(ev.pointerId)) return;
      pinch = null;
      if (touches.size) return;
      this.held = false;
      if (this.still) this.turn.vy = this.turn.vp = 0;
      if (moved < 4 && ev.type === 'pointerup') this.onPick(this.pick(...local(ev)));
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => this.onHover(null));
    el.addEventListener('contextmenu', (ev) => ev.preventDefault());
    el.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const [x, y] = local(ev), z = clamp(this.zoomTo * Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0014)), 0.6, 9), k = 1 / this.zoomTo - 1 / z;
      const f = Math.tan((this.stage.camera.fov * Math.PI) / 360);
      // zoom towards the pointer; pan is measured in camera distances
      this.pan[0] = clamp((this.pan[0] / this.zoomTo + ((x / this.w) * 2 - 1) * f * (this.w / this.h) * k) * z, -0.5, 0.5);
      this.pan[1] = clamp((this.pan[1] / this.zoomTo + (1 - (y / this.h) * 2) * f * k) * z, -0.5, 0.5);
      this.zoomTo = z; if (z <= 1.001) this.pan = [0, 0];
      this.dirty = true;
    }, { passive: false });
    el.addEventListener('dblclick', () => this.recentre());
  }

  shift(dx, dy) {
    const f = (2 * Math.tan((this.stage.camera.fov * Math.PI) / 360)) / this.h;
    this.pan[0] = clamp(this.pan[0] - dx * f, -0.5, 0.5); this.pan[1] = clamp(this.pan[1] + dy * f, -0.5, 0.5);
    this.dirty = true;
  }
}
