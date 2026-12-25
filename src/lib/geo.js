// Solid-geometry helpers. Every function returns a closed, non-indexed
// BufferGeometry with only position and normal attributes, so any of them can
// be merged, sliced for the cutaway view and tested for collisions.
import * as THREE from 'three';
import { creaseNormals } from './crease.js';

const TAU = Math.PI * 2;
export const deg = (d) => (d * Math.PI) / 180;

// ---------------------------------------------------------------- normals

/** Non-indexed copy with normals smoothed across edges flatter than `angle`. */
export function crease(geometry, angle = deg(32)) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  return solidFrom(new Float32Array(g.attributes.position.array), angle);
}

/** BufferGeometry from a flat array of triangle corners. */
export function solidFrom(pos, angle = deg(32), normals = null) {
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals ?? creaseNormals(pos, angle), 3));
  return out;
}

export function merge(...list) {
  const geos = list.flat(Infinity).filter(Boolean).map((g) => (g.index ? g.toNonIndexed() : g));
  if (geos.length === 1) return geos[0];
  let n = 0;
  for (const g of geos) n += g.attributes.position.array.length;
  const p = new Float32Array(n), q = new Float32Array(n);
  let o = 0;
  for (const g of geos) {
    p.set(g.attributes.position.array, o);
    q.set(g.attributes.normal.array, o);
    o += g.attributes.position.array.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(p, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(q, 3));
  return out;
}

/** Move/rotate a geometry: at(g, x, y, z, rx, ry, rz). */
export function at(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'ZYX'));
  m.setPosition(x, y, z);
  return g.clone().applyMatrix4(m);
}

export function mirror(g, axis = 'x') {
  const m = new THREE.Matrix4().makeScale(axis === 'x' ? -1 : 1, axis === 'y' ? -1 : 1, axis === 'z' ? -1 : 1);
  const c = g.clone().applyMatrix4(m);
  for (const name of ['position', 'normal']) {
    const a = c.attributes[name].array;
    for (let i = 0; i < a.length; i += 9)
      for (let k = 0; k < 3; k++) {
        const t = a[i + 3 + k]; a[i + 3 + k] = a[i + 6 + k]; a[i + 6 + k] = t;
      }
  }
  return c;
}

// ---------------------------------------------------------------- outlines

/** Points on a circle, [x, y] pairs. */
export function circle(r, n = 48, cx = 0, cy = 0, phase = 0) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * TAU;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
}

export function arc(r, a0, a1, n = 16, cx = 0, cy = 0) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
}

export function rect(w, h, cx = 0, cy = 0, r = 0, n = 6) {
  if (r <= 0)
    return [[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]];
  const q = [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]];
  return q.flatMap(([sx, sy, k]) =>
    arc(r, (k * Math.PI) / 2, ((k + 1) * Math.PI) / 2, n, cx + sx * (w / 2 - r), cy + sy * (h / 2 - r)));
}

/** Straight slot (stadium) from (x0,y0) to (x1,y1). */
export function slot(x0, y0, x1, y1, r, n = 10) {
  const a = Math.atan2(y1 - y0, x1 - x0);
  return [...arc(r, a - Math.PI / 2, a + Math.PI / 2, n, x1, y1), ...arc(r, a + Math.PI / 2, a + 1.5 * Math.PI, n, x0, y0)];
}

/** Round every corner of a polygon. radii: a number or one per corner. */
export function round(pts, radii, n = 6) {
  const out = [];
  const N = pts.length;
  for (let i = 0; i < N; i++) {
    const p = pts[i], a = pts[(i + N - 1) % N], b = pts[(i + 1) % N];
    const R = Array.isArray(radii) ? radii[i] : (p[2] ?? radii);
    const ua = [a[0] - p[0], a[1] - p[1]], ub = [b[0] - p[0], b[1] - p[1]];
    const la = Math.hypot(...ua), lb = Math.hypot(...ub);
    ua[0] /= la; ua[1] /= la; ub[0] /= lb; ub[1] /= lb;
    const c = ua[0] * ub[0] + ua[1] * ub[1];
    const half = Math.acos(Math.max(-1, Math.min(1, c))) / 2;
    if (!R || half > Math.PI / 2 - 0.02) { out.push([p[0], p[1]]); continue; }
    const cut = Math.min(R / Math.tan(half), la * 0.49, lb * 0.49);
    const r = cut * Math.tan(half);
    const s = [p[0] + ua[0] * cut, p[1] + ua[1] * cut], e = [p[0] + ub[0] * cut, p[1] + ub[1] * cut];
    const bis = [ua[0] + ub[0], ua[1] + ub[1]];
    const lbis = Math.hypot(...bis), d = r / Math.sin(half);
    const cx = p[0] + (bis[0] / lbis) * d, cy = p[1] + (bis[1] / lbis) * d;
    let a0 = Math.atan2(s[1] - cy, s[0] - cx), a1 = Math.atan2(e[1] - cy, e[0] - cx);
    let da = a1 - a0;
    while (da > Math.PI) da -= TAU;
    while (da < -Math.PI) da += TAU;
    for (let k = 0; k <= n; k++) {
      const t = a0 + (da * k) / n;
      out.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
    }
  }
  return out;
}

export const move = (pts, dx, dy) => pts.map(([x, y]) => [x + dx, y + dy]);
export const spin = (pts, a, cx = 0, cy = 0) => {
  const c = Math.cos(a), s = Math.sin(a);
  return pts.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
};
export const flipX = (pts) => pts.map(([x, y]) => [-x, y]).reverse();

function dedupe(pts) {
  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-5) out.push(p);
  }
  if (out.length > 1) {
    const a = out[0], b = out[out.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-5) out.pop();
  }
  return out;
}

// ---------------------------------------------------------------- solids

/** Plate: outline with holes, from z to z + h, with small bevels on both rims. */
export function plate(outline, { h = 1, z = 0, holes = [], bevel = 0, steps = 2, smooth = 32 } = {}) {
  const v = (pts) => dedupe(pts).map(([x, y]) => new THREE.Vector2(x, y));
  const shape = new THREE.Shape(v(outline));
  for (const hole of holes) shape.holes.push(new THREE.Path(v(hole)));
  const b = Math.min(bevel, h * 0.49);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: h - 2 * b, steps: 1, curveSegments: 1,
    bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: steps,
  });
  g.translate(0, 0, z + b);
  g.deleteAttribute('uv');
  return crease(g, deg(smooth));
}

/**
 * Solid of revolution about +z. `profile` is a closed loop of [r, z] points,
 * in either direction. Corners sharper than `smooth` degrees stay crisp.
 */
export function revolve(profile, { seg = 64, smooth = 30, start = 0, sweepAngle = TAU } = {}) {
  let P = dedupe(profile).map(([r, z]) => [Math.max(0, r), z]);
  let area = 0;
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  if (area < 0) P = P.slice().reverse(); // counter-clockwise in (r, z)
  const N = P.length;
  const en = []; // outward edge normals in (r, z)
  for (let i = 0; i < N; i++) {
    const a = P[i], b = P[(i + 1) % N];
    const dr = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dr, dz) || 1;
    en.push([dz / l, -dr / l]);
  }
  const cos = Math.cos(deg(smooth));
  const blend = (i, j) => {
    // normal at the corner shared by edges i and j, as seen from edge i
    const c = en[i][0] * en[j][0] + en[i][1] * en[j][1];
    if (c < cos) return en[i];
    const x = en[i][0] + en[j][0], y = en[i][1] + en[j][1], l = Math.hypot(x, y) || 1;
    return [x / l, y / l];
  };
  const pos = [], nor = [];
  const push = (r, z, n, c, s) => { pos.push(r * c, r * s, z); nor.push(n[0] * c, n[0] * s, n[1]); };
  const cs = [];
  const full = Math.abs(sweepAngle - TAU) < 1e-9;
  for (let k = 0; k <= seg; k++) {
    const a = start + (full && k === seg ? 0 : (k / seg) * sweepAngle);
    cs.push([Math.cos(a), Math.sin(a)]);
  }
  for (let i = 0; i < N; i++) {
    const a = P[i], b = P[(i + 1) % N];
    if (a[0] < 1e-9 && b[0] < 1e-9) continue;
    const na = blend(i, (i + N - 1) % N), nb = blend(i, (i + 1) % N);
    for (let k = 0; k < seg; k++) {
      const [c0, s0] = cs[k], [c1, s1] = cs[k + 1];
      if (a[0] > 1e-9) {
        push(a[0], a[1], na, c0, s0); push(a[0], a[1], na, c1, s1); push(b[0], b[1], nb, c1, s1);
      }
      if (b[0] > 1e-9) {
        push(a[0], a[1], na, c0, s0); push(b[0], b[1], nb, c1, s1); push(b[0], b[1], nb, c0, s0);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  if (!full) {
    const caps = [];
    for (const [ang, flip] of [[start, false], [start + sweepAngle, true]]) {
      const s = plate(P, { h: 1e-4 });
      // map (x=r, y=z) plate into the half-plane at angle `ang`
      const m = new THREE.Matrix4().makeBasis(
        new THREE.Vector3(Math.cos(ang), Math.sin(ang), 0), new THREE.Vector3(0, 0, 1),
        new THREE.Vector3(Math.sin(ang), -Math.cos(ang), 0));
      const c = s.applyMatrix4(m);
      if (flip) c.translate(-Math.sin(ang) * -1e-4, Math.cos(ang) * -1e-4, 0);
      caps.push(c);
    }
    return merge(g, caps);
  }
  return g;
}

/** Cylinder or tube along z from z to z + h, with chamfered rims. */
export function cyl(r, h, { z = 0, bore = 0, bevel = 0.0, seg = 48 } = {}) {
  const b = Math.min(bevel, h * 0.45, (r - bore) * 0.45);
  const p = b > 0
    ? [[bore, z], [r - b, z], [r, z + b], [r, z + h - b], [r - b, z + h], [bore, z + h]]
    : [[bore, z], [r, z], [r, z + h], [bore, z + h]];
  return revolve(p, { seg });
}

export function box(w, d, h, { x = 0, y = 0, z = 0, r = 0, bevel = 0 } = {}) {
  return plate(rect(w, d, x, y, r), { h, z, bevel });
}

/**
 * Sweep a closed section along a path. `section` is [[u, v]...] in the local
 * frame; `frame(i)` returns {p, u, v} vectors for path point i.
 */
export function sweep(section, count, frame, { closed = false, smooth = 40, normals = true } = {}) {
  const S = section.length;
  const rings = [];
  for (let i = 0; i < count; i++) {
    const { p, u, v } = frame(i);
    rings.push(section.map(([a, b]) => [p[0] + u[0] * a + v[0] * b, p[1] + u[1] * a + v[1] * b, p[2] + u[2] * a + v[2] * b]));
  }
  const pos = [];
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  const last = closed ? count : count - 1;
  for (let i = 0; i < last; i++) {
    const A = rings[i], B = rings[(i + 1) % count];
    for (let k = 0; k < S; k++) {
      const k2 = (k + 1) % S;
      tri(A[k], A[k2], B[k2]); tri(A[k], B[k2], B[k]);
    }
  }
  if (!closed) {
    for (let k = 1; k < S - 1; k++) {
      tri(rings[0][0], rings[0][k + 1], rings[0][k]);
      const E = rings[count - 1];
      tri(E[0], E[k], E[k + 1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  if (signedVolume(g) < 0) {
    const a = g.attributes.position.array;
    for (let i = 0; i < a.length; i += 9)
      for (let k = 0; k < 3; k++) { const t = a[i + 3 + k]; a[i + 3 + k] = a[i + 6 + k]; a[i + 6 + k] = t; }
  }
  return normals ? crease(g, deg(smooth)) : g;
}

/** Compression coil spring standing on z = 0, with closed (flat) end coils. */
export function coil({ r, wire, turns, h, seg = 22, side = 8, dead = 0.9 }) {
  const n = Math.round((turns + 2 * dead) * seg);
  const total = turns + 2 * dead;
  const zAt = (t) => {
    const lo = wire * dead, hi = h - wire * dead - wire;
    if (t < dead) return wire * t;
    if (t > total - dead) return hi + wire * (t - (total - dead));
    const u = (t - dead) / turns;
    return lo + (hi - lo) * u;
  };
  return sweep(circle(wire / 2, side), n + 1, (i) => {
    const t = (i / n) * total, a = t * TAU;
    return {
      p: [r * Math.cos(a), r * Math.sin(a), zAt(t) + wire / 2],
      u: [Math.cos(a), Math.sin(a), 0], v: [0, 0, 1],
    };
  }, { smooth: 60 });
}

/** Tube through a list of 3D points (Catmull-Rom). */
export function tube(points, r, { n = 48, side = 12, section = null, up = [0, 0, 1] } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
  const U = new THREE.Vector3(...up);
  return sweep(section ?? circle(r, side), n + 1, (i) => {
    const p = curve.getPoint(i / n), t = curve.getTangent(i / n);
    const a = new THREE.Vector3().crossVectors(U, t).normalize();
    const b = new THREE.Vector3().crossVectors(t, a).normalize();
    return { p: p.toArray(), u: a.toArray(), v: b.toArray() };
  }, { smooth: 50 });
}

/**
 * Tubular solid between two radii whose two end faces follow height functions
 * of angle: top(theta) and bottom(theta). Used for sleeves with cut teeth.
 */
export function sleeve({ rIn, rOut, top, bottom, seg = 256, angles = null }) {
  const th = angles ?? Array.from({ length: seg }, (_, i) => (i / seg) * TAU);
  const n = th.length;
  const pos = [];
  const v = (r, i, z) => [r * Math.cos(th[i]), r * Math.sin(th[i]), z];
  const quad = (a, b, c, d) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const t0 = top(th[i], 1), t1 = top(th[j], -1), b0 = bottom(th[i], 1), b1 = bottom(th[j], -1);
    if (t0 - b0 < 1e-6 && t1 - b1 < 1e-6) continue;
    quad(v(rOut, i, b0), v(rOut, j, b1), v(rOut, j, t1), v(rOut, i, t0));
    if (rIn > 0) {
      quad(v(rIn, j, b1), v(rIn, i, b0), v(rIn, i, t0), v(rIn, j, t1));
      quad(v(rIn, i, t0), v(rOut, i, t0), v(rOut, j, t1), v(rIn, j, t1));
      quad(v(rIn, j, b1), v(rOut, j, b1), v(rOut, i, b0), v(rIn, i, b0));
    } else {
      pos.push(0, 0, t0, ...v(rOut, i, t0), ...v(rOut, j, t1));
      pos.push(0, 0, b0, ...v(rOut, j, b1), ...v(rOut, i, b0));
    }
    // vertical step faces where the profile jumps at an angle sample
    const t0m = top(th[i], -1), b0m = bottom(th[i], -1);
    if (Math.abs(t0m - t0) > 1e-6) {
      const lo = Math.min(t0, t0m), hi = Math.max(t0, t0m);
      const q = [v(rIn, i, lo), v(rOut, i, lo), v(rOut, i, hi), v(rIn, i, hi)];
      if (t0 > t0m) quad(...q); else quad(q[1], q[0], q[3], q[2]);
    }
    if (Math.abs(b0m - b0) > 1e-6) {
      const lo = Math.min(b0, b0m), hi = Math.max(b0, b0m);
      const q = [v(rIn, i, lo), v(rOut, i, lo), v(rOut, i, hi), v(rIn, i, hi)];
      if (b0 < b0m) quad(...q); else quad(q[1], q[0], q[3], q[2]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  return crease(g, deg(24));
}

// ---------------------------------------------------------------- checks

export function signedVolume(g) {
  const p = (g.index ? g.toNonIndexed() : g).attributes.position.array;
  let v = 0;
  for (let i = 0; i < p.length; i += 9) {
    v += p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7])
      - p[i + 1] * (p[i + 3] * p[i + 8] - p[i + 5] * p[i + 6])
      + p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6]);
  }
  return v / 6;
}

// ---------------------------------------------------------------- hardware

/** Slotted cheese-head screw: head top at z = 0, shank going to -z. */
export function screw({ head = 1, headH = 0.5, shank = 0.5, len = 2, slotW = 0.18, slotD = 0.22, bevel = 0.05, seg = 32, thread = 0 }) {
  // The head is two half-discs either side of the slot plus a web under it.
  const half = (s) => {
    const x = slotW / 2, a = Math.asin(x / head);
    const pts = s > 0 ? arc(head, -Math.PI / 2 + a, Math.PI / 2 - a, seg / 2) : arc(head, Math.PI / 2 + a, 1.5 * Math.PI - a, seg / 2);
    return plate(pts, { z: -slotD, h: slotD, bevel: Math.min(bevel, slotD * 0.4) });
  };
  const body = [[0, -slotD], [head, -slotD], [head, -headH + bevel * 0.6], [head - bevel * 0.6, -headH], [shank, -headH]];
  if (thread > 0) {
    const n = Math.floor((len - headH * 0.4) / thread);
    let z = -headH - (len - n * thread);
    body.push([shank, z]);
    for (let i = 0; i < n; i++) {
      body.push([shank - thread * 0.45, z - thread / 2], [shank, z - thread]);
      z -= thread;
    }
    body.push([shank * 0.7, z - shank * 0.3], [0, z - shank * 0.3]);
  } else body.push([shank, -headH - len + shank * 0.3], [shank * 0.7, -headH - len], [0, -headH - len]);
  return merge(half(1), half(-1), revolve(body, { seg, smooth: 20 }));
}
