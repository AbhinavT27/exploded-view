// Cast and forged parts are described as signed distance fields: add a boss,
// carve a port, round the join. This file turns such a field into triangles by
// dual contouring, which keeps machined edges sharp. It has no imports so it
// can also run inside a worker.

// ---- primitives (all return a distance, negative inside) -----------------
export const len = Math.hypot;
export const sphere = (x, y, z, r) => Math.sqrt(x * x + y * y + z * z) - r;
export const box3 = (x, y, z, a, b, c, r = 0) => {
  const qx = Math.abs(x) - a + r, qy = Math.abs(y) - b + r, qz = Math.abs(z) - c + r;
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
  return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - r;
};
/** Cylinder of radius r; `d` is the distance off its axis, `h` along it. */
export const rod = (d, h, r, half, round = 0) => {
  const a = d - r + round, b = Math.abs(h) - half + round;
  const oa = Math.max(a, 0), ob = Math.max(b, 0);
  return Math.sqrt(oa * oa + ob * ob) + Math.min(Math.max(a, b), 0) - round;
};
export const capsule = (x, y, z, ax, ay, az, bx, by, bz, r0, r1 = r0) => {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz)));
  return Math.hypot(x - ax - dx * t, y - ay - dy * t, z - az - dz * t) - (r0 + (r1 - r0) * t);
};
export const union = Math.min;
export const cut = (a, b) => Math.max(a, -b);
export const both = Math.max;
/** Union with a fillet of radius k. */
export const blend = (a, b, k) => {
  const u = Math.max(k - a, 0), v = Math.max(k - b, 0);
  return Math.max(k, Math.min(a, b)) - Math.sqrt(u * u + v * v);
};
/** Subtraction with a rounded lip of radius k. */
export const carve = (a, b, k) => -blend(-a, b, k);

// ---- mesher ---------------------------------------------------------------

/**
 * f(x, y, z) -> distance. Returns a Float32Array of triangle corner positions.
 */
export function contour(f, { min, max, res }) {
  const B = 8;
  const n = [0, 1, 2].map((i) => Math.ceil((max[i] - min[i]) / res / B) * B);
  const [nx, ny, nz] = n;
  const sx = nx + 1, sy = ny + 1, sz = nz + 1;
  const val = new Float32Array(sx * sy * sz);
  const id = (i, j, k) => i + sx * (j + sy * k);
  const X = (i) => min[0] + i * res, Y = (j) => min[1] + j * res, W = (k) => min[2] + k * res;
  const blocks = [];
  const reach = (Math.sqrt(3) * B * res) / 2 + res;
  val.fill(NaN);
  for (let bk = 0; bk < nz; bk += B) for (let bj = 0; bj < ny; bj += B) for (let bi = 0; bi < nx; bi += B) {
    const d = f(X(bi + B / 2), Y(bj + B / 2), W(bk + B / 2));
    if (Math.abs(d) > reach * 1.15) continue;
    blocks.push([bi, bj, bk]);
    for (let k = bk; k <= bk + B; k++) for (let j = bj; j <= bj + B; j++) for (let i = bi; i <= bi + B; i++) {
      const q = id(i, j, k);
      if (Number.isNaN(val[q])) { const v = f(X(i), Y(j), W(k)); val[q] = v === 0 ? 1e-7 : v; }
    }
  }
  const e = res * 0.02;
  const grad = (x, y, z) => {
    const gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e);
    const l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
    return [gx / l, gy / l, gz / l];
  };
  // Crossing point and surface normal on every grid edge that changes sign.
  const cross = new Map();
  const edge = (i, j, k, axis) => {
    const key = id(i, j, k) * 3 + axis;
    let c = cross.get(key);
    if (c) return c;
    let a = val[id(i, j, k)];
    let b = val[id(i + (axis === 0), j + (axis === 1), k + (axis === 2))];
    let t0 = 0, t1 = 1, t = a / (a - b);
    const p = [X(i), Y(j), W(k)];
    for (let r = 0; r < 3; r++) {
      const v = f(axis === 0 ? p[0] + t * res : p[0], axis === 1 ? p[1] + t * res : p[1], axis === 2 ? p[2] + t * res : p[2]);
      if (Math.abs(v) < res * 1e-3) break;
      if (v < 0 === a < 0) { t0 = t; a = v; } else { t1 = t; b = v; }
      t = t0 + ((t1 - t0) * a) / (a - b);
    }
    p[axis] += t * res;
    c = { p, n: grad(p[0], p[1], p[2]) };
    cross.set(key, c);
    return c;
  };
  const cells = new Map();
  const EDGES = [];
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const o = [0, 0, 0]; o[u] = a; o[v] = b; EDGES.push([...o, axis]); }
  }
  const vertex = (i, j, k) => {
    const key = id(i, j, k);
    let v = cells.get(key);
    if (v) return v;
    const list = [];
    for (const [a, b, c, axis] of EDGES) {
      const p = val[id(i + a, j + b, k + c)], q = val[id(i + a + (axis === 0), j + b + (axis === 1), k + c + (axis === 2))];
      if (p < 0 !== q < 0) list.push(edge(i + a, j + b, k + c, axis));
    }
    // The point closest to every tangent plane, pulled very lightly towards
    // the average crossing so that flat and rounded places stay put.
    let mx = 0, my = 0, mz = 0;
    const m = list.length || 1;
    for (const { p } of list) { mx += p[0]; my += p[1]; mz += p[2]; }
    mx /= m; my /= m; mz /= m;
    let a00 = 0.003 * m, a01 = 0, a02 = 0, a11 = a00, a12 = 0, a22 = a00, b0 = 0, b1 = 0, b2 = 0;
    for (const { p, n: g } of list) {
      const d = g[0] * (p[0] - mx) + g[1] * (p[1] - my) + g[2] * (p[2] - mz);
      a00 += g[0] * g[0]; a01 += g[0] * g[1]; a02 += g[0] * g[2]; a11 += g[1] * g[1]; a12 += g[1] * g[2]; a22 += g[2] * g[2];
      b0 += g[0] * d; b1 += g[1] * d; b2 += g[2] * d;
    }
    const c00 = a11 * a22 - a12 * a12, c01 = a02 * a12 - a01 * a22, c02 = a01 * a12 - a02 * a11;
    const c11 = a00 * a22 - a02 * a02, c12 = a01 * a02 - a00 * a12, c22 = a00 * a11 - a01 * a01, det = a00 * c00 + a01 * c01 + a02 * c02;
    const x0 = X(i), y0 = Y(j), z0 = W(k), s = res * 0.08;
    const x = Math.max(x0 - s, Math.min(x0 + res + s, mx + (c00 * b0 + c01 * b1 + c02 * b2) / det));
    const y = Math.max(y0 - s, Math.min(y0 + res + s, my + (c01 * b0 + c11 * b1 + c12 * b2) / det));
    const z = Math.max(z0 - s, Math.min(z0 + res + s, mz + (c02 * b0 + c12 * b1 + c22 * b2) / det));
    v = [x, y, z];
    cells.set(key, v);
    return v;
  };
  const out = [];
  const seen = new Set();
  const quad = (a, b, c, d, flip) => {
    // split along the shorter diagonal
    const ac = Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]), bd = Math.hypot(b[0] - d[0], b[1] - d[1], b[2] - d[2]);
    const t = ac <= bd ? [a, b, c, a, c, d] : [a, b, d, b, c, d];
    if (flip) for (let i = 0; i < 6; i += 3) out.push(...t[i], ...t[i + 2], ...t[i + 1]);
    else for (const p of t) out.push(p[0], p[1], p[2]);
  };
  for (const [bi, bj, bk] of blocks) for (let k = bk; k <= bk + B; k++) for (let j = bj; j <= bj + B; j++) for (let i = bi; i <= bi + B; i++) {
    const a = val[id(i, j, k)] < 0;
    for (let axis = 0; axis < 3; axis++) {
      const i2 = i + (axis === 0), j2 = j + (axis === 1), k2 = k + (axis === 2);
      if (i2 > nx || j2 > ny || k2 > nz) continue;
      const w = val[id(i2, j2, k2)];
      if (Number.isNaN(w) || w < 0 === a) continue;
      if (axis !== 0 && i === 0) continue; if (axis !== 1 && j === 0) continue; if (axis !== 2 && k === 0) continue;
      const key = id(i, j, k) * 3 + axis;
      if (seen.has(key)) continue;
      seen.add(key);
      if (axis === 0) quad(vertex(i, j - 1, k - 1), vertex(i, j, k - 1), vertex(i, j, k), vertex(i, j - 1, k), !a);
      if (axis === 1) quad(vertex(i - 1, j, k - 1), vertex(i - 1, j, k), vertex(i, j, k), vertex(i, j, k - 1), !a);
      if (axis === 2) quad(vertex(i - 1, j - 1, k), vertex(i, j - 1, k), vertex(i, j, k), vertex(i - 1, j, k), !a);
    }
  }
  return new Float32Array(out);
}
