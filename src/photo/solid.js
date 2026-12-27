// A part from the parts list -> distance field -> triangles. No imports from
// three.js, so the heavy work can run in a worker.
import { blend, box3, contour } from '../lib/field.js';
import { creaseNormals } from '../lib/crease.js';

const D = Math.PI / 180;

/** Rows of a rotation (about x, then y, then z) as a flat 3x3. */
export function rotation([x = 0, y = 0, z = 0] = []) {
  const a = Math.cos(x * D), b = Math.sin(x * D), c = Math.cos(y * D), d = Math.sin(y * D), e = Math.cos(z * D), f = Math.sin(z * D);
  return [e * c, e * d * b - f * a, e * d * a + f * b, f * c, f * d * b + e * a, f * d * a - e * b, -d, c * b, c * a];
}
export const apply = (m, t, p) => [
  m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + t[0], m[3] * p[0] + m[4] * p[1] + m[5] * p[2] + t[1], m[6] * p[0] + m[7] * p[1] + m[8] * p[2] + t[2]];

/** Signed distance to a polygon. Edges lying on x = 0 are ignored if `axis`. */
function polygon(pts, axis = false) {
  const n = pts.length, E = new Float64Array(n * 6);
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = pts[j], b = pts[i], ex = b[0] - a[0], ey = b[1] - a[1];
    E.set([a[0], a[1], ex, ey, 1 / (ex * ex + ey * ey || 1e-12), axis && Math.abs(a[0]) < 1e-6 && Math.abs(b[0]) < 1e-6 ? 0 : 1], i * 6);
  }
  const end = n * 6;
  return (x, y) => {
    let d = 1e18, s = 1;
    for (let i = 0; i < end; i += 6) {
      const wx = x - E[i], wy = y - E[i + 1], ex = E[i + 2], ey = E[i + 3];
      if (E[i + 5] === 1) {
        let t = (wx * ex + wy * ey) * E[i + 4];
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const bx = wx - ex * t, by = wy - ey * t, q = bx * bx + by * by;
        if (q < d) d = q;
      }
      const c1 = wy >= 0, c2 = wy < ey, c3 = ex * wy > ey * wx;
      if (c1 ? c2 && c3 : !c2 && !c3) s = -s;
    }
    return s * Math.sqrt(d);
  };
}

const hyp = (a, b) => Math.sqrt(a * a + b * b);
const slab = (d, h) => Math.min(Math.max(d, h), 0) + hyp(Math.max(d, 0), Math.max(h, 0));

/** Points along a centripetal Catmull-Rom path. */
export function smoothPath(p, per = 6) {
  if (p.length < 3) return p;
  const out = [];
  const g = (i) => p[Math.max(0, Math.min(p.length - 1, i))];
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b, c, d] = [g(i - 1), g(i), g(i + 1), g(i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      out.push([0, 1, 2].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3)));
    }
  }
  out.push(p[p.length - 1]);
  return out;
}

/**
 * Outlines arrive as a few points. Where the line only bends a little at a
 * point it is meant as a curve, so a smooth one is drawn through it; where it
 * turns sharply the corner stays.
 */
export function smoothOutline(pts, closed = true) {
  const n = pts.length;
  if (n < 5 || n > 90) return pts;
  const P = (i) => pts[(i + n) % n], T = [];
  for (let i = 0; i < n; i++) {
    const a = P(i - 1), b = P(i), c = P(i + 1), u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]];
    const lu = hyp(u[0], u[1]), lv = hyp(v[0], v[1]), cos = (u[0] * v[0] + u[1] * v[1]) / (lu * lv || 1);
    const end = !closed && (i === 0 || i === n - 1);
    const l = hyp(u[0] + v[0], u[1] + v[1]) || 1;
    T.push(end || cos < 0.76 || !(lu > 1e-6 && lv > 1e-6) ? null : [(u[0] + v[0]) / l, (u[1] + v[1]) / l]);
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = P(i), b = P(i + 1), ta = T[i], tb = T[(i + 1) % n];
    out.push(a);
    if ((!ta && !tb) || (!closed && i === n - 1)) continue;
    const d = [b[0] - a[0], b[1] - a[1]], l = hyp(d[0], d[1]), e = [d[0] / l, d[1] / l];
    // A corner at one end: aim the curve so that it leaves the corner naturally.
    const A = ta ?? mirror(tb, e), B = tb ?? mirror(ta, e);
    const bend = Math.acos(Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1]))), k = Math.min(16, Math.ceil(bend / 0.04));
    for (let j = 1; j < k; j++) {
      const t = j / k, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((q) => (2 * t3 - 3 * t2 + 1) * a[q] + (t3 - 2 * t2 + t) * l * A[q] + (3 * t2 - 2 * t3) * b[q] + (t3 - t2) * l * B[q]));
    }
  }
  return out;
}
const mirror = (t, e) => { const d = 2 * (t[0] * e[0] + t[1] * e[1]); return [d * e[0] - t[0], d * e[1] - t[1]]; };

export function gearOutline(teeth, outer) {
  const m = outer / (teeth + 2), r = (teeth * m) / 2, pts = [];
  for (let i = 0; i < teeth; i++) {
    const c = (i / teeth) * 2 * Math.PI, u = Math.PI / teeth;
    for (const [a, R] of [[-0.62, r - 1.2 * m], [-0.47, r], [-0.22, r + m], [0.22, r + m], [0.47, r], [0.62, r - 1.2 * m]]) pts.push([R * Math.cos(c + a * u), R * Math.sin(c + a * u)]);
  }
  return pts;
}

/** Monotone interpolation of loft sections: no overshoot between rows. */
function rows(points) {
  const R = points.map((p) => [p[0], p[1], p[2], p[3] ?? 0, p[4] ?? 0, p[5] ?? 0]);
  const n = R.length;
  const slope = R.map((_, i) => [1, 2, 3, 4, 5].map((k) => {
    if (i === 0 || i === n - 1) { const [a, b] = i ? [R[n - 2], R[n - 1]] : [R[0], R[1]]; return n > 1 ? (b[k] - a[k]) / (b[0] - a[0] || 1) : 0; }
    const s0 = (R[i][k] - R[i - 1][k]) / (R[i][0] - R[i - 1][0] || 1), s1 = (R[i + 1][k] - R[i][k]) / (R[i + 1][0] - R[i][0] || 1);
    return s0 * s1 <= 0 ? 0 : (2 * s0 * s1) / (s0 + s1);
  }));
  return (y) => {
    if (y <= R[0][0]) return R[0].slice(1);
    if (y >= R[n - 1][0]) return R[n - 1].slice(1);
    let i = 0; while (y > R[i + 1][0]) i++;
    const h = R[i + 1][0] - R[i][0], t = (y - R[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return [1, 2, 3, 4, 5].map((k, q) => (2 * t3 - 3 * t2 + 1) * R[i][k] + (t3 - 2 * t2 + t) * h * slope[i][q] + (3 * t2 - 2 * t3) * R[i + 1][k] + (t3 - t2) * h * slope[i + 1][q]);
  };
}

function latheOutline(s) {
  const P = s.points.map(([u, v]) => [Math.max(0, u), v]);
  return smoothOutline(P, P[0][0] > 1e-6 || P[P.length - 1][0] > 1e-6).map(([u, v]) => [Math.max(0, u), v]);
}

/** Distance function of one solid in its own axes. */
function shapeField(s) {
  const [a = 0, b = 0, c = 0] = s.size ?? [];
  const r = Math.max(0, s.round ?? 0);
  switch (s.shape) {
    case 'box': { const q = Math.min(r, a / 2, b / 2, c / 2) * 0.999; return (x, y, z) => box3(x, y, z, a / 2, b / 2, c / 2, q); }
    case 'cylinder': {
      const q = Math.min(r, b * 0.49, Math.max(a, c) * 0.24);
      const f = polygon([[0, -b / 2 + q], [Math.max(0, a / 2 - q), -b / 2 + q], [Math.max(0, c / 2 - q), b / 2 - q], [0, b / 2 - q]], true);
      return (x, y, z) => f(hyp(x, z) + 1e-7, y) - q;
    }
    case 'ellipsoid': {
      const A = a / 2, B = b / 2, C = c / 2, m = Math.min(A, B, C);
      return (x, y, z) => {
        const k0 = Math.hypot(x / A, y / B, z / C), k1 = Math.hypot(x / (A * A), y / (B * B), z / (C * C));
        return k1 < 1e-9 ? -m : (k0 * (k0 - 1)) / k1;
      };
    }
    case 'lathe': {
      const P = latheOutline(s);
      const f = polygon(P, true), n = Math.round(a), w = (2 * Math.PI) / n;
      if (n < 3) return (x, y, z) => f(hyp(x, z) + 1e-7, y);
      // Flat-sided: measure out to the nearest face, whose middle is at angle 0.
      return (x, y, z) => { const t = Math.atan2(z, x), k = Math.round(t / w) * w; return 0.97 * f(x * Math.cos(k) + z * Math.sin(k) + 1e-7, y); };
    }
    case 'extrude': {
      const f = polygon(smoothOutline(s.points)), q = Math.min(r, c * 0.49);
      return (x, y, z) => slab(f(x, y) + q, Math.abs(z) - c / 2 + q) - q;
    }
    case 'loft': {
      const at = rows(s.points), y0 = s.points[0][0], y1 = s.points[s.points.length - 1][0], q = Math.min(r, (y1 - y0) * 0.3);
      // Sections in a table, each with how fast the outline runs outwards there,
      // so that the distance stays honest on blunt ends.
      const N = 400, T = new Float64Array((N + 1) * 6), step = (y1 - y0) / N;
      for (let i = 0; i <= N; i++) {
        const v = at(y0 + i * step), a = at(y0 + Math.max(0, i - 1) * step), b = at(y0 + Math.min(N, i + 1) * step), h = (Math.min(N, i + 1) - Math.max(0, i - 1)) * step;
        const g = [0, 1].map((j) => Math.abs(b[j] - a[j]) / 2 + Math.abs(b[j + 3] - a[j + 3])).reduce((m, v) => Math.max(m, v / h), 0);
        T.set([...v, 0.92 / Math.sqrt(1 + g * g)], i * 6);
      }
      return (x, y, z) => {
        const t = Math.max(0, Math.min(N - 1e-6, (y - y0) / step)), i = Math.floor(t), f = t - i, o = i * 6;
        const w = T[o] + (T[o + 6] - T[o]) * f, d = T[o + 1] + (T[o + 7] - T[o + 1]) * f, k = T[o + 2] + (T[o + 8] - T[o + 2]) * f;
        const dx = T[o + 3] + (T[o + 9] - T[o + 3]) * f, dz = T[o + 4] + (T[o + 10] - T[o + 4]) * f, e = T[o + 5] + (T[o + 11] - T[o + 5]) * f;
        const kk = Math.max(0, Math.min(k, w / 2, d / 2));
        const ux = Math.abs(x - dx) - w / 2 + kk, uz = Math.abs(z - dz) - d / 2 + kk;
        const p = hyp(Math.max(ux, 0), Math.max(uz, 0)) + Math.min(Math.max(ux, uz), 0) - kk;
        const h = Math.max(y0 - y, y - y1);
        return q > 0 ? -blend(-(p * e), -h, q) : Math.max(p * e, h);
      };
    }
    case 'tube': {
      const P = smoothPath(s.points, s.points.length > 8 ? 3 : 6), R = a / 2;
      const S = [];
      for (let i = 1; i < P.length; i++) { const p = P[i - 1], q = P[i], v = [q[0] - p[0], q[1] - p[1], q[2] - p[2]]; S.push([...p, ...v, v[0] * v[0] + v[1] * v[1] + v[2] * v[2] || 1e-9]); }
      return (x, y, z) => {
        let d = 1e18;
        for (const [px, py, pz, vx, vy, vz, l] of S) {
          const wx = x - px, wy = y - py, wz = z - pz, t = Math.max(0, Math.min(1, (wx * vx + wy * vy + wz * vz) / l));
          const ex = wx - vx * t, ey = wy - vy * t, ez = wz - vz * t;
          d = Math.min(d, ex * ex + ey * ey + ez * ez);
        }
        return Math.sqrt(d) - R;
      };
    }
    case 'gear': {
      const f = polygon(gearOutline(Math.round(s.points[0][0]), a));
      return (x, y, z) => slab(Math.max(f(x, z), c / 2 - hyp(x, z)), Math.abs(y) - b / 2);
    }
    case 'spring': {
      // The wire itself, found by angle: exact enough for contact tests.
      const R = (a - c) / 2, n = s.points[0][0], pitch = (b - c) / n;
      return (x, y, z) => {
        const q = hyp(x, z) - R, t = Math.atan2(z, x) / (2 * Math.PI);
        const u = (y + (b - c) / 2) / pitch - t, k = Math.max(-t < 0 ? 0 : 0, Math.min(n - 1, Math.round(u)));
        return (Math.hypot(q, (u - k) * pitch) - c / 2) * 0.8;
      };
    }
    default: throw new Error(`unknown shape ${s.shape}`);
  }
}

/** Half-size of a solid in its own axes (before turning). */
export function extent(s) {
  const [a = 0, b = 0, c = 0] = s.size ?? [];
  const span = (k) => { const v = s.points.map((p) => p[k] ?? 0); return [Math.min(...v), Math.max(...v)]; };
  switch (s.shape) {
    case 'box': case 'ellipsoid': return [[-a / 2, -b / 2, -c / 2], [a / 2, b / 2, c / 2]];
    case 'cylinder': { const r = Math.max(a, c) / 2; return [[-r, -b / 2, -r], [r, b / 2, r]]; }
    case 'lathe': { const r = span(0)[1] / (Math.round(a) >= 3 ? Math.cos(Math.PI / Math.round(a)) : 1), y = span(1); return [[-r, y[0], -r], [r, y[1], r]]; }
    case 'extrude': { const x = span(0), y = span(1); return [[x[0], y[0], -c / 2], [x[1], y[1], c / 2]]; }
    case 'loft': {
      const y = span(0); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const p of s.points) { x0 = Math.min(x0, (p[4] ?? 0) - p[1] / 2); x1 = Math.max(x1, (p[4] ?? 0) + p[1] / 2); z0 = Math.min(z0, (p[5] ?? 0) - p[2] / 2); z1 = Math.max(z1, (p[5] ?? 0) + p[2] / 2); }
      return [[x0, y[0], z0], [x1, y[1], z1]];
    }
    case 'tube': { const x = span(0), y = span(1), z = span(2), r = a / 2; return [[x[0] - r, y[0] - r, z[0] - r], [x[1] + r, y[1] + r, z[1] + r]]; }
    default: return [[-a / 2, -b / 2, -a / 2], [a / 2, b / 2, a / 2]];
  }
}

function solidField(s) {
  const f = shapeField(s), m = rotation(s.turn), [tx = 0, ty = 0, tz = 0] = s.at ?? [], w = s.hollow > 0 ? s.hollow : 0;
  return (x, y, z) => {
    const a = x - tx, b = y - ty, c = z - tz;
    const d = f(m[0] * a + m[3] * b + m[6] * c, m[1] * a + m[4] * b + m[7] * c, m[2] * a + m[5] * b + m[8] * c);
    return w ? Math.max(d, -d - w) : d;
  };
}

/** A ball round a solid, in part coordinates. */
function ball(s) {
  const [p, q] = extent(s), c = apply(rotation(s.turn), s.at ?? [0, 0, 0], [0, 1, 2].map((k) => (p[k] + q[k]) / 2));
  return [...c, Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) / 2];
}

/** Bounds of a part's own shape (one copy), in part coordinates. */
export function bounds(part) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const s of part.solids) {
    if (s.op === 'cut') continue;
    const [p, q] = extent(s), m = rotation(s.turn);
    for (let i = 0; i < 8; i++) {
      const v = apply(m, s.at ?? [0, 0, 0], [i & 1 ? q[0] : p[0], i & 2 ? q[1] : p[1], i & 4 ? q[2] : p[2]]);
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); }
    }
  }
  return [lo, hi];
}

/**
 * Distance function of one copy of a part in part coordinates. `pockets` are
 * other fields to be carved out of it, each with a clearance.
 */
export function partField(part, pockets = []) {
  const list = part.solids.map((s) => ({ cut: s.op === 'cut', f: solidField(s), b: ball(s) }));
  const half = part.half; // { n, d }: keep the side where n.p < d
  return (x, y, z) => {
    let d = 1e9;
    for (const { cut, f, b } of list) {
      // Skip a solid that is too far away to change the answer.
      const u = x - b[0], v = y - b[1], w = z - b[2], far = Math.sqrt(u * u + v * v + w * w) - b[3];
      if (far > 0 && (cut ? -far <= d : far * 0.8 >= d)) continue;
      const q = f(x, y, z);
      d = cut ? Math.max(d, -q) : Math.min(d, q);
    }
    for (const p of pockets) d = Math.max(d, p.gap - p.field(x, y, z));
    if (half) d = Math.max(d, half.n[0] * x + half.n[1] * y + half.n[2] * z - half.d);
    return d;
  };
}

/** Field of a placed copy, in object coordinates. */
export function placedField(field, copy) {
  if (!copy) return field;
  const m = rotation(copy.slice(3)), [tx, ty, tz] = copy;
  return (x, y, z) => {
    const a = x - tx, b = y - ty, c = z - tz;
    return field(m[0] * a + m[3] * b + m[6] * c, m[1] * a + m[4] * b + m[7] * c, m[2] * a + m[5] * b + m[8] * c);
  };
}

/** Smallest feature that must survive meshing. */
function finest(part) {
  let t = Infinity;
  for (const s of part.solids) {
    if (s.hollow > 0) t = Math.min(t, s.hollow);
    const [p, q] = extent(s);
    t = Math.min(t, q[0] - p[0], q[1] - p[1], q[2] - p[2]);
  }
  return t;
}

/**
 * How thin the part gets: sends lines through it along the three axes, steps
 * along them by the distance field and measures every stretch of material.
 */
function thinnest(field, lo, hi, span) {
  const runs = [], N = 9;
  for (let ax = 0; ax < 3; ax++) {
    const u = (ax + 1) % 3, v = (ax + 2) % 3, p = [0, 0, 0];
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      p[u] = lo[u] + ((i + 0.5 + 0.13 * (j % 3)) / N) * (hi[u] - lo[u]); p[v] = lo[v] + ((j + 0.5 + 0.17 * (i % 3)) / N) * (hi[v] - lo[v]);
      let from = null;
      for (let t = lo[ax] - span * 1e-3, k = 0; t < hi[ax] + span * 2e-3 && k < 600; k++) {
        p[ax] = t;
        const d = field(p[0], p[1], p[2]);
        if (d < 0 && from === null) from = t;
        if (d >= 0 && from !== null) { runs.push(t - from); from = null; }
        t += Math.max(Math.abs(d) * 0.8, span * 9e-4);
      }
    }
  }
  if (runs.length < 12) return Infinity;
  runs.sort((x, y) => x - y);
  return runs[Math.floor(runs.length * 0.12)];
}

// Boxes and round pieces are drawn exactly instead of being sampled on a grid.
const EXACT = ['cylinder', 'lathe', 'tube', 'spring', 'box'];
const simple = (part) => !part.half && part.solids.every((s) => s.op === 'add' && EXACT.includes(s.shape) && !s.hollow && !(s.shape === 'lathe' && s.size[0] >= 3));

function turnedMesh(s) {
  const out = [], tri = (a, b, c) => out.push(...a, ...b, ...c), [a, b, c] = s.size;
  if (s.shape === 'box') {
    const h = [a / 2, b / 2, c / 2], q = Math.min(s.round, ...h) * 0.999, K = q > 1e-3 ? 5 : 0;
    // grid lines across one face: round edge, flat middle, round edge
    const line = (k) => (K ? [...Array(K + 1).keys()].map((i) => [-1, i / K - 1, k]).concat([...Array(K + 1).keys()].map((i) => [1, i / K, k])) : [[-1, 0, k], [1, 0, k]]);
    for (let ax = 0; ax < 3; ax++) for (const sg of [1, -1]) {
      const u = (ax + 1) % 3, v = (ax + 2) % 3, A = line(u), B = line(v);
      const at = (i, j) => {
        const n = [0, 0, 0], p = [0, 0, 0];
        n[ax] = sg; n[u] = Math.tan((A[i][1] * Math.PI) / 4); n[v] = Math.tan((B[j][1] * Math.PI) / 4);
        const l = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]);
        p[ax] = sg * (h[ax] - q); p[u] = A[i][0] * (h[u] - q); p[v] = B[j][0] * (h[v] - q);
        if (K) for (let k = 0; k < 3; k++) p[k] += (q * n[k]) / l;
        return p;
      };
      for (let i = 0; i + 1 < A.length; i++) for (let j = 0; j + 1 < B.length; j++) {
        const [w, x, y, z] = sg > 0 ? [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)] : [at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)];
        tri(w, x, y); tri(w, y, z);
      }
    }
    return out;
  }
  if (s.shape === 'cylinder' || s.shape === 'lathe') {
    let P;
    if (s.shape === 'lathe') P = latheOutline(s);
    else {
      const q = Math.min(s.round, b * 0.49, Math.max(a, c) * 0.24), arc = (cx, cy, from) => (q > 1e-4 ? [0, 1, 2, 3, 4, 5].map((i) => [cx + q * Math.cos(from + (i * Math.PI) / 10), cy + q * Math.sin(from + (i * Math.PI) / 10)]) : [[cx, cy]]);
      P = [[0, -b / 2], ...(a > 1e-6 ? arc(Math.max(0, a / 2 - q), -b / 2 + q, -Math.PI / 2) : []), ...(c > 1e-6 ? arc(Math.max(0, c / 2 - q), b / 2 - q, 0) : []), [0, b / 2]];
    }
    let area = 0;
    P.forEach((p, i) => { const q = P[(i + 1) % P.length]; area += p[0] * q[1] - q[0] * p[1]; });
    if (area < 0) P.reverse();
    const n = Math.max(24, Math.min(96, Math.round(Math.max(...P.map((p) => p[0])) * 2 + 40)));
    const at = (p, i) => { const t = (i / n) * 2 * Math.PI; return [p[0] * Math.cos(t), p[1], -p[0] * Math.sin(t)]; };
    for (let k = 0; k < P.length; k++) {
      const p = P[k], q = P[(k + 1) % P.length];
      if (p[0] < 1e-6 && q[0] < 1e-6) continue;
      for (let i = 0; i < n; i++) {
        const A = at(p, i), B = at(p, i + 1), C = at(q, i + 1), D = at(q, i);
        if (p[0] > 1e-6) tri(A, B, C);
        if (q[0] > 1e-6) tri(A, C, D);
      }
    }
    return out;
  }
  let P, r;
  if (s.shape === 'tube') { P = smoothPath(s.points, 8); r = a / 2; } else {
    const R = (a - c) / 2, n = s.points[0][0], N = Math.ceil(n * 26), len = b - c;
    r = c / 2; P = [];
    // the end coils lie flat, as they do on a real compression spring
    for (let i = 0; i <= N; i++) { const t = (i / N) * n, f = Math.min(1, t / 0.9), g = Math.min(1, (n - t) / 0.9); const y = (t / n) * len * f * g + (1 - g) * len; P.push([R * Math.cos(t * 2 * Math.PI), y - len / 2, R * Math.sin(t * 2 * Math.PI)]); }
  }
  const m = s.shape === 'tube' ? 18 : 9, S = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]], X = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const U = (u) => { const l = Math.sqrt(u[0] * u[0] + u[1] * u[1] + u[2] * u[2]) || 1; return [u[0] / l, u[1] / l, u[2] / l]; };
  let side = null; const rings = [];
  P.forEach((p, i) => {
    const t = U(S(P[Math.min(P.length - 1, i + 1)], P[Math.max(0, i - 1)]));
    if (!side) side = U(X(t, Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    const w = U(X(t, side)); side = U(X(w, t));
    rings.push(Array.from({ length: m }, (_, k) => { const h = (k / m) * 2 * Math.PI, x = r * Math.cos(h), y = r * Math.sin(h); return [0, 1, 2].map((q) => p[q] + side[q] * x + w[q] * y); }));
  });
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < m; k++) { const A = rings[i][k], B = rings[i][(k + 1) % m], C = rings[i + 1][(k + 1) % m], D = rings[i + 1][k]; tri(A, B, C); tri(A, C, D); }
  for (let k = 0; k < m; k++) { tri(P[0], rings[0][(k + 1) % m], rings[0][k]); const L = rings.length - 1; tri(P[L], rings[L][k], rings[L][(k + 1) % m]); }
  return out;
}

function exact(part) {
  const pos = [], groups = [];
  const names = [...new Set(part.solids.map((s) => s.finish || ''))];
  for (const name of names) {
    const start = pos.length;
    for (const s of part.solids) {
      if ((s.finish || '') !== name) continue;
      const q = turnedMesh(s), m = rotation(s.turn);
      for (let i = 0; i < q.length; i += 3) pos.push(...apply(m, s.at, [q[i], q[i + 1], q[i + 2]]));
    }
    groups.push({ finish: name, start, end: pos.length });
  }
  const P = new Float32Array(pos);
  return { pos: P, nor: creaseNormals(P, 27 * D, 4e4), groups };
}

/** Solids that no later cut touches. Those keep their exact, crisp surface. */
function sort(part, pockets) {
  const cuts = part.solids.map((s) => (s.op === 'cut' ? solidField(s) : null));
  const whole = part.solids.filter((s, i) => {
    if (s.op === 'cut' || !simple({ solids: [s] })) return false;
    const { pos } = exact({ solids: [s] }), after = cuts.slice(i + 1).filter(Boolean);
    // look at the corners, along the sides and in the middle of every triangle
    const gap = (x, y, z) => { let d = 1e9; for (const f of after) d = Math.min(d, f(x, y, z)); for (const p of pockets) d = Math.min(d, p.field(x, y, z) - p.gap); return d; };
    for (let o = 0; o < pos.length; o += 9) {
      for (let k = 0; k < 3; k++) { const a = o + k * 3, b = o + ((k + 1) % 3) * 3; const long = Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2]); if (gap(pos[a], pos[a + 1], pos[a + 2]) < 1e-3) return false; for (let n = Math.min(24, Math.ceil(long / 1.5)), q = 1; q < n; q++) { const t = q / n; if (gap(pos[a] + (pos[b] - pos[a]) * t, pos[a + 1] + (pos[b + 1] - pos[a + 1]) * t, pos[a + 2] + (pos[b + 2] - pos[a + 2]) * t) < 1e-3) return false; } }
      if (gap((pos[o] + pos[o + 3] + pos[o + 6]) / 3, (pos[o + 1] + pos[o + 4] + pos[o + 7]) / 3, (pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3) < 1e-3) return false;
    }
    return true;
  });
  return [whole, part.solids.filter((s) => !whole.includes(s))];
}

function join(a, b) {
  const pos = new Float32Array(a.pos.length + b.pos.length), nor = new Float32Array(pos.length), n = a.pos.length;
  pos.set(a.pos); pos.set(b.pos, n); nor.set(a.nor); nor.set(b.nor, n);
  const own = (m) => m.groups ?? [{ finish: '', start: 0, end: m.pos.length }];
  return { pos, nor, groups: [...own(a), ...own(b).map((g) => ({ ...g, start: g.start + n, end: g.end + n }))] };
}

/** Triangles for one copy of a part. */
export function meshPart(part, pockets = [], { detail = 1, split = false } = {}) {
  if (!pockets.length && simple(part)) return exact(part);
  if (split && !part.half && !/^clear|liquid/.test(part.material)) {
    // Solids with different finishes are drawn on their own too, so that the
    // line where they meet is as clean as the solids are.
    const [whole, rest] = sort(part, pockets), adds = rest.filter((s) => s.op !== 'cut');
    const names = [...new Set(adds.map((s) => s.finish || ''))];
    if (whole.length || names.length > 1) {
      const meshes = names.map((n) => meshPart({ ...part, solids: rest.filter((s) => s.op === 'cut' || (s.finish || '') === n) }, pockets, { detail }));
      return (whole.length ? [exact({ ...part, solids: whole }), ...meshes] : meshes).reduce(join);
    }
  }
  const [lo, hi] = bounds(part);
  const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-3);
  const field = partField(part, pockets);
  const thin = Math.min(finest(part), thinnest(field, lo, hi, span));
  let res = Math.min(span / (84 * detail), Math.max(thin / 1.8, span / (250 * detail)));
  const vol = (hi[0] - lo[0] + 4 * res) * (hi[1] - lo[1] + 4 * res) * (hi[2] - lo[2] + 4 * res);
  res = Math.max(res, Math.cbrt(vol / 1.1e7));
  // An edge rounding finer than the grid would come out as a ragged line of
  // specks, so it is drawn as a crisp edge instead.
  const fine = part.solids.map((s) => (s.round > 0 && s.round < 1.6 * res && s.shape !== 'loft' ? { ...s, round: 0 } : s));
  const drawn = fine.some((s, i) => s !== part.solids[i]) ? partField({ ...part, solids: fine }, pockets) : field;
  // An uneven offset keeps flat faces off the grid lines.
  const pad = [2.37, 2.41, 2.33].map((k) => k * res);
  const pos = contour(drawn, {
    min: lo.map((v, i) => v - pad[i]), max: hi.map((v, i) => v + pad[i]), res,
  });
  return paint(part, { pos, nor: creaseNormals(pos, 27 * D, 2e3 / Math.max(res, 1e-3)) });
}

/** Where a solid has a finish of its own, sort the triangles by finish. */
function paint(part, mesh) {
  if (!part.solids.some((s) => s.finish)) return mesh;
  const fields = part.solids.map(solidField), names = [...new Set(part.solids.map((s) => s.finish || ''))];
  const { pos, nor } = mesh, n = pos.length / 9, key = new Uint8Array(n), size = names.map(() => 0);
  for (let i = 0; i < n; i++) {
    const c = [0, 1, 2].map((k) => (pos[i * 9 + k] + pos[i * 9 + 3 + k] + pos[i * 9 + 6 + k]) / 3);
    let best = 1e9, at = 0;
    fields.forEach((f, j) => { const d = Math.abs(f(...c)); if (d < best + 1e-4) { best = Math.min(d, best); at = j; } });
    size[key[i] = names.indexOf(part.solids[at].finish || '')]++;
  }
  const p = new Float32Array(pos.length), q = new Float32Array(pos.length), next = [], groups = [];
  let o = 0;
  size.forEach((c, k) => { next[k] = o; if (c) groups.push({ finish: names[k], start: o * 9, end: (o + c) * 9 }); o += c; });
  for (let i = 0; i < n; i++) { const t = next[key[i]]++ * 9; p.set(pos.subarray(i * 9, i * 9 + 9), t); q.set(nor.subarray(i * 9, i * 9 + 9), t); }
  return { pos: p, nor: q, groups };
}
