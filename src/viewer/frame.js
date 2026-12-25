// Where to put the camera so that a set of points fits the window.
import * as THREE from 'three';

const V = (...a) => new THREE.Vector3(...a);

/** World-space outline points of the given parts at explode amount e. */
export function corners(parts, e) {
  const out = [], o = V();
  for (const p of parts) {
    p.offset(e, o);
    for (const q of p.rim) out.push(q.clone().add(o));
  }
  return out;
}

/** Unit vector from target to camera. Yaw turns round y, pitch lifts. */
export const direction = (yaw, pitch) =>
  V(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));

/** Screen axes for a view direction, with the camera rolled about it. */
export function basis(dir, roll = 0) {
  const r = V().crossVectors(V(0, 1, 0), dir).normalize(), u = V().crossVectors(dir, r);
  const c = Math.cos(roll), s = Math.sin(roll);
  return { right: r.clone().multiplyScalar(c).addScaledVector(u, s), up: u.multiplyScalar(c).addScaledVector(r, -s) };
}

/**
 * Camera distance and target so that all points fit inside the frame, leaving
 * `pad` = {l, r, t, b} (fractions of the frame) clear for the interface.
 */
export function frame(points, dir, fov, aspect, pad = {}, roll = 0) {
  const { l = 0.05, r = 0.05, t = 0.08, b = 0.08 } = pad;
  const { right, up } = basis(dir, roll);
  const P = points.map((p) => [p.dot(right), p.dot(up), p.dot(dir)]);
  const ty = Math.tan((fov * Math.PI) / 360), tx = ty * aspect;
  // half-angles available on each side of the optical axis
  const L = tx * (1 - 2 * l), R = tx * (1 - 2 * r), T = ty * (1 - 2 * t), B = ty * (1 - 2 * b);
  let cx = 0, cy = 0, d = 0;
  const zs = P.map((p) => p[2]);
  const zmid = (Math.min(...zs) + Math.max(...zs)) / 2;
  let lo = 1e-3, hi = 1e6;
  const fits = (dist) => {
    let x0 = -Infinity, x1 = Infinity, y0 = -Infinity, y1 = Infinity;
    for (const [x, y, z] of P) {
      const k = dist - (z - zmid);
      if (k <= 0) return null;
      x1 = Math.min(x1, x + L * k); x0 = Math.max(x0, x - R * k);
      y1 = Math.min(y1, y + B * k); y0 = Math.max(y0, y - T * k);
    }
    return x0 <= x1 && y0 <= y1 ? [(x0 + x1) / 2, (y0 + y1) / 2] : null;
  };
  for (let i = 0; i < 60; i++) {
    const mid = Math.sqrt(lo * hi);
    if (fits(mid)) hi = mid; else lo = mid;
  }
  d = hi; [cx, cy] = fits(d);
  const target = V().addScaledVector(right, cx).addScaledVector(up, cy).addScaledVector(dir, zmid);
  return { target, distance: d };
}

/** Outline of a set of 2D points, counter-clockwise. */
export function hull(pts) {
  const P = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (list) => {
    const h = [];
    for (const p of list) {
      while (h.length > 1) { const a = h[h.length - 2], b = h[h.length - 1]; if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break; h.pop(); }
      h.push(p);
    }
    h.pop(); return h;
  };
  return P.length < 3 ? P : [...half(P), ...half(P.reverse())];
}
export const within = (h, x, y) => h.every((a, i) => { const b = h[(i + 1) % h.length]; return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0; });

/** Lowest and highest value of axis k over the outline between two values of the other axis. */
export function reach(h, k, from, to) {
  const o = 1 - k; let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length], u = Math.min(a[o], b[o]), v = Math.max(a[o], b[o]);
    if (v < from || u > to) continue;
    for (const c of [Math.max(u, from), Math.min(v, to)]) { const t = b[o] === a[o] ? 0 : (c - a[o]) / (b[o] - a[o]), y = a[k] + (b[k] - a[k]) * t; lo = Math.min(lo, y); hi = Math.max(hi, y); }
  }
  return [lo, hi];
}
