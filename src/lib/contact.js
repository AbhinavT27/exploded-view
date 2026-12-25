// 2D contact tests between polygons. The mechanisms use these to find where
// one part is stopped by another, instead of playing back a drawn animation.

export function inside(p, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

export function overlap(A, B) {
  for (let i = 0, j = A.length - 1; i < A.length; j = i++)
    for (let k = 0, l = B.length - 1; k < B.length; l = k++) {
      const p = A[j], q = A[i], r = B[l], s = B[k];
      if (side(p, q, r) * side(p, q, s) < 0 && side(r, s, p) * side(r, s, q) < 0) return true;
    }
  return inside(A[0], B) || inside(B[0], A);
}

export function place(poly, angle, x = 0, y = 0) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return poly.map(([a, b]) => [x + a * c - b * s, y + a * s + b * c]);
}
