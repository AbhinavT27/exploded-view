// Splits normals at sharp edges and smooths them everywhere else.
// Works on a flat array of triangle corners; no imports, so workers can use it.
export function creaseNormals(pos, angle, scale = 2e4) {
  const nTri = pos.length / 9;
  const face = new Float32Array(nTri * 3);
  const area = new Float32Array(nTri);
  // Corners are matched by position through an open-addressing hash table.
  const n = nTri * 3;
  let size = 1; while (size < n * 2) size <<= 1;
  const table = new Int32Array(size).fill(-1);
  const rep = new Int32Array(n); // first corner seen at this position
  const next = new Int32Array(n).fill(-1); // linked list of corners per position
  const last = new Int32Array(n);
  for (let c = 0; c < n; c++) {
    const x = Math.round(pos[c * 3] * scale), y = Math.round(pos[c * 3 + 1] * scale), z = Math.round(pos[c * 3 + 2] * scale);
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (size - 1);
    for (;;) {
      const k = table[h];
      if (k < 0) { table[h] = c; rep[c] = c; last[c] = c; break; }
      if (Math.round(pos[k * 3] * scale) === x && Math.round(pos[k * 3 + 1] * scale) === y && Math.round(pos[k * 3 + 2] * scale) === z) {
        rep[c] = k; next[last[k]] = c; last[k] = c; break;
      }
      h = (h + 1) & (size - 1);
    }
  }
  for (let t = 0; t < nTri; t++) {
    const o = t * 9;
    const ax = pos[o + 3] - pos[o], ay = pos[o + 4] - pos[o + 1], az = pos[o + 5] - pos[o + 2];
    const bx = pos[o + 6] - pos[o], by = pos[o + 7] - pos[o + 1], bz = pos[o + 8] - pos[o + 2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    face[t * 3] = nx / l; face[t * 3 + 1] = ny / l; face[t * 3 + 2] = nz / l;
    area[t] = l;
  }
  const cos = Math.cos(angle);
  const normal = new Float32Array(pos.length);
  for (let c = 0; c < n; c++) {
    const t = (c / 3) | 0;
    const fx = face[t * 3], fy = face[t * 3 + 1], fz = face[t * 3 + 2];
    let x = 0, y = 0, z = 0;
    for (let k = rep[c]; k >= 0; k = next[k]) {
      const u = (k / 3) | 0;
      const gx = face[u * 3], gy = face[u * 3 + 1], gz = face[u * 3 + 2];
      if (fx * gx + fy * gy + fz * gz >= cos) { x += gx * area[u]; y += gy * area[u]; z += gz * area[u]; }
    }
    const l = Math.sqrt(x * x + y * y + z * z);
    if (l > 1e-12) { normal[c * 3] = x / l; normal[c * 3 + 1] = y / l; normal[c * 3 + 2] = z / l; } else { normal[c * 3] = fx; normal[c * 3 + 1] = fy; normal[c * 3 + 2] = fz; }
  }
  return normal;
}
