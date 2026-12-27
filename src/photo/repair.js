// Checks a parts list the way a workshop would: does every part touch
// something, does anything run through anything else, and can it come apart
// without passing through its neighbours? What can be fixed is fixed, and
// everything that was found is written down, both for the visitor and for the
// second look Opus gets.
import { MATERIALS, MOTION, SHAPES } from './spec.js';
import { bounds, extent, meshPart, partField, placedField, rotation, apply } from './solid.js';

const fin = (v, d = 0) => (Number.isFinite(v) ? v : d);
const v3 = (a, d = [0, 0, 0]) => [0, 1, 2].map((i) => fin(a?.[i], d[i]));
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(...a); return l > 1e-9 ? mul(a, 1 / l) : [0, 0, 0]; };
const text = (s, n) => String(s ?? '').replace(/[<>]/g, '').slice(0, n);

/** "cast_metal #b9bcbc" -> itself if it names a known finish, else empty. */
const finish = (f) => { const [m, c] = String(f ?? '').trim().split(/\s+/); return MATERIALS.includes(m) && /^#[0-9a-f]{6}$/i.test(c) ? `${m} ${c}` : ''; };

// ---- 1. tidy up ------------------------------------------------------------

export function tidy(spec) {
  const notes = [];
  const parts = [];
  const ids = new Set();
  for (const raw of (Array.isArray(spec?.parts) ? spec.parts : []).slice(0, 48)) {
    const solids = [];
    for (const s of (Array.isArray(raw?.solids) ? raw.solids : []).slice(0, 60)) {
      if (!SHAPES.includes(s?.shape)) continue;
      const points = (Array.isArray(s.points) ? s.points : []).filter((p) => Array.isArray(p) && p.every(Number.isFinite)).slice(0, 160);
      const o = {
        op: s.op === 'cut' ? 'cut' : 'add', shape: s.shape, at: v3(s.at), turn: v3(s.turn),
        size: v3(s.size).map((v) => Math.min(Math.abs(v), 5000)), round: Math.max(0, fin(s.round)), hollow: Math.max(0, fin(s.hollow)), points, finish: finish(s.finish),
      };
      const need = { lathe: [3, 2], extrude: [3, 2], loft: [2, 3], tube: [2, 3], gear: [1, 1], spring: [1, 1] }[o.shape];
      if (need && (points.length < need[0] || points.some((p) => p.length < need[1]))) { notes.push(`left out a ${o.shape} with too few points`); continue; }
      if (o.shape === 'loft') { points.sort((a, b) => a[0] - b[0]); o.points = points.filter((p, i) => !i || p[0] - points[i - 1][0] > 1e-3).map((p) => [p[0], Math.max(0.01, p[1]), Math.max(0.01, p[2]), Math.max(0, p[3] ?? 0), p[4] ?? 0, p[5] ?? 0]); if (o.points.length < 2) continue; }
      if (o.shape === 'gear') { o.points = [[Math.max(5, Math.min(160, Math.round(points[0][0])))]]; if (!(o.size[2] < o.size[0] * 0.8)) o.size[2] = o.size[0] * 0.2; }
      if (o.shape === 'spring') { o.points = [[Math.max(1, Math.min(60, points[0][0]))]]; if (!(o.size[2] > 0)) o.size[2] = o.size[0] * 0.1; o.size[2] = Math.min(o.size[2], o.size[0] * 0.3); }
      const [p, q] = extent(o);
      if (![0, 1, 2].every((k) => q[k] - p[k] > 1e-3 && q[k] - p[k] < 6000)) { notes.push(`left out a ${o.shape} with no size`); continue; }
      solids.push(o);
    }
    if (!solids.some((s) => s.op === 'add')) { if (raw?.name) notes.push(`left out “${text(raw.name, 40)}”: it had no usable shape`); continue; }
    while (solids[0].op === 'cut') solids.shift();
    let id = text(raw.id || raw.name || 'part', 40).toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'part';
    while (ids.has(id)) id += '-2';
    ids.add(id);
    const m = raw.motion ?? {};
    parts.push({
      id, name: text(raw.name || id, 60), seen: raw.seen === true, sure: Math.max(0, Math.min(100, Math.round(fin(raw.sure, 50)))),
      does: text(raw.does, 320), without: text(raw.without, 200),
      material: MATERIALS.includes(raw.material) ? raw.material : 'matte_plastic',
      color: /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : '#9a9a9a',
      solids,
      copies: (Array.isArray(raw.copies) ? raw.copies : []).filter((c) => Array.isArray(c) && c.length >= 3 && c.every(Number.isFinite)).slice(0, 80).map((c) => [0, 1, 2, 3, 4, 5].map((i) => c[i] ?? 0)),
      out: norm(v3(raw.out)), stage: Math.max(1, Math.min(40, Math.round(fin(raw.stage, 1)))),
      motion: MOTION.includes(m.kind) && m.kind !== 'none' && fin(m.amount) !== 0 && Math.hypot(...v3(m.axis)) > 0.01
        ? { kind: m.kind, axis: norm(v3(m.axis)), through: v3(m.through), amount: Math.max(-720, Math.min(720, m.amount)), phase: fin(m.phase) }
        : { kind: 'none', axis: [0, 0, 0], through: [0, 0, 0], amount: 0, phase: 0 },
    });
  }
  return { parts, notes };
}

// ---- 2. measured pieces ------------------------------------------------------

function sample(pos, n) {
  const count = pos.length / 3, out = [];
  const step = Math.max(1, Math.floor(count / n));
  for (let i = 0; i < count; i += step) out.push([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]);
  return out;
}
const placePts = (pts, c) => { if (!c) return pts; const m = rotation(c.slice(3)); return pts.map((p) => apply(m, c, p)); };
const boxOf = (pts) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of pts) for (let k = 0; k < 3; k++) { if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; } return [lo, hi]; };
const apart = (A, B, s, pad = 0) => [0, 1, 2].some((k) => A[0][k] + s[k] > B[1][k] + pad || A[1][k] + s[k] < B[0][k] - pad);

function measure(part, pockets) {
  const { pos } = meshPart(part, pockets, { detail: 0.42 });
  if (pos.length < 36) return null;
  const pts = sample(pos, 420);
  const field = partField(part, pockets);
  const copies = part.copies.length ? part.copies : [null];
  const pieces = copies.map((c) => { const p = placePts(pts, c); return { pts: p, field: placedField(field, c), box: boxOf(p) }; });
  const all = pieces.reduce((b, q) => [b[0].map((v, k) => Math.min(v, q.box[0][k])), b[1].map((v, k) => Math.max(v, q.box[1][k]))], [[1e9, 1e9, 1e9], [-1e9, -1e9, -1e9]]);
  let vol = 0; // enclosed volume of one copy
  for (let i = 0; i < pos.length; i += 9) vol += pos[i] * (pos[i + 4] * pos[i + 8] - pos[i + 5] * pos[i + 7]) - pos[i + 1] * (pos[i + 3] * pos[i + 8] - pos[i + 5] * pos[i + 6]) + pos[i + 2] * (pos[i + 3] * pos[i + 7] - pos[i + 4] * pos[i + 6]);
  return { pieces, box: all, vol: Math.abs(vol / 6), pockets };
}

/** Deepest point of A (shifted by s) inside B, and how much of A is inside. */
function bite(A, B, s = [0, 0, 0]) {
  let deep = 0, n = 0, total = 0, where = null;
  for (const a of A.pieces) for (const b of B.pieces) {
    if (apart(a.box, b.box, s)) continue;
    for (const p of a.pts) {
      total++;
      const x = p[0] + s[0], y = p[1] + s[1], z = p[2] + s[2];
      const [lo, hi] = b.box;
      if (x < lo[0] || x > hi[0] || y < lo[1] || y > hi[1] || z < lo[2] || z > hi[2]) continue;
      const d = -b.field(x, y, z);
      if (d > 0) n++;
      if (d > deep) { deep = d; where = [x, y, z]; }
    }
  }
  return { deep, share: total ? n / total : 0, where };
}
const clash = (A, B, s = [0, 0, 0]) => { const p = bite(A, B, s), q = bite(B, A, mul(s, -1)); return p.deep >= q.deep ? p : { ...q, reverse: true }; };

/** Smallest gap between A and B, with the step that would close it. */
function gap(A, B) {
  let best = { d: 1e9, v: null };
  for (const [P, Q, sign] of [[A, B, 1], [B, A, -1]]) for (const a of P.pieces) for (const b of Q.pieces) for (const p of a.pts) {
    const d = b.field(...p);
    if (d < best.d) {
      const e = 0.05, g = norm([b.field(p[0] + e, p[1], p[2]) - d, b.field(p[0], p[1] + e, p[2]) - d, b.field(p[0], p[1], p[2] + e) - d]);
      best = { d, v: mul(g, -d * sign) };
    }
  }
  return best;
}

function shift(part, v) {
  if (part.copies.length) part.copies = part.copies.map((c) => [c[0] + v[0], c[1] + v[1], c[2] + v[2], c[3], c[4], c[5]]);
  else for (const s of part.solids) s.at = add(s.at, v);
  part.motion.through = add(part.motion.through, v);
}

// ---- 3. the whole check --------------------------------------------------------

export function repair(spec, { onStep = () => {} } = {}) {
  const { parts, notes } = tidy(spec);
  const issues = []; // for the second look, in plain words
  const fixes = []; // for the visitor
  notes.forEach((n) => issues.push(n));
  if (parts.length < 2) return { parts: [], issues, fixes, size: 0 };

  onStep('Measuring every part');
  let M = new Map();
  for (const p of parts.slice()) {
    const m = measure(p, []);
    if (m) M.set(p.id, m); else { parts.splice(parts.indexOf(p), 1); issues.push(`${p.id}: nothing was left of it after its cuts`); }
  }
  const whole = () => parts.reduce((b, p) => { const q = M.get(p.id).box; return [b[0].map((v, k) => Math.min(v, q[0][k])), b[1].map((v, k) => Math.max(v, q[1][k]))]; }, [[1e9, 1e9, 1e9], [-1e9, -1e9, -1e9]]);
  let W = whole();
  const size = Math.max(...sub(W[1], W[0]));
  const tol = Math.max(size * 0.0035, 0.02), clear = size * 0.0018;

  // -- nothing floats
  onStep('Checking that everything is held by something');
  for (let round = 0; round < 4; round++) {
    const group = new Map(parts.map((p) => [p.id, p.id]));
    const find = (i) => { while (group.get(i) !== i) i = group.get(i); return i; };
    const near = [];
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      const a = M.get(parts[i].id), b = M.get(parts[j].id);
      if (find(parts[i].id) === find(parts[j].id)) continue;
      if (!apart(a.box, b.box, [0, 0, 0], size * 0.012) && gap(a, b).d < size * 0.012) group.set(find(parts[i].id), find(parts[j].id));
    }
    const sets = new Map();
    for (const p of parts) { const r = find(p.id); sets.set(r, [...(sets.get(r) ?? []), p]); }
    if (sets.size === 1) break;
    const list = [...sets.values()].sort((a, b) => b.reduce((s, p) => s + M.get(p.id).vol, 0) - a.reduce((s, p) => s + M.get(p.id).vol, 0));
    const main = list[0];
    for (const loose of list.slice(1)) {
      let best = { d: 1e9 };
      for (const p of loose) for (const q of main) { const g = gap(M.get(p.id), M.get(q.id)); if (g.d < best.d) best = { ...g, to: q }; }
      if (!best.v || best.d > size * 0.6) continue;
      near.push(1);
      if (round === 0) { issues.push(`${loose.map((p) => p.id).join(', ')} floated ${best.d.toFixed(1)} mm away from ${best.to.id}; moved to touch it`); fixes.push(`Moved ${loose[0].name.toLowerCase()} so that it touches ${best.to.name.toLowerCase()}`); }
      for (const p of loose) { shift(p, best.v); M.set(p.id, measure(p, [])); }
    }
    if (!near.length) break;
  }

  // -- nothing runs through anything else: carve the bigger part to fit
  onStep('Carving housings to fit what is inside');
  const pockets = new Map(parts.map((p) => [p.id, []]));
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    const a = parts[i], b = parts[j], A = M.get(a.id), B = M.get(b.id);
    if (apart(A.box, B.box, [0, 0, 0])) continue;
    const c = clash(A, B);
    if (c.deep < tol) continue;
    let host = A.vol >= B.vol ? a : b, guest = host === a ? b : a;
    if (host.copies.length > 1 && guest.copies.length <= 1) [host, guest] = [guest, host];
    if (host.copies.length > 1) { issues.push(`${a.id} and ${b.id} overlap by ${c.deep.toFixed(1)} mm`); continue; }
    const G = M.get(guest.id), inv = host.copies[0];
    const list = G.pieces.map(({ field }) => ({ field: inv ? (x, y, z) => field(...apply(rotation(inv.slice(3)), inv, [x, y, z])) : field, gap: clear }));
    const next = [...pockets.get(host.id), ...list];
    const m = measure(host, next);
    if (!m || m.vol < M.get(host.id).vol * 0.12) { issues.push(`${guest.id} fills almost all of ${host.id}`); continue; }
    pockets.set(host.id, next); M.set(host.id, m);
    if (c.deep > size * 0.012) issues.push(`${a.id} ran ${c.deep.toFixed(1)} mm into ${b.id}; a space was cut in ${host.id}`);
    fixes.push(`Cut a space in ${host.name.toLowerCase()} for ${guest.name.toLowerCase()}`);
  }

  // -- it comes apart
  onStep('Working out how it comes apart');
  let plan = layout(parts, M, size, tol);
  for (let round = 0; round < 3 && plan.stuck.length; round++) {
    const before = plan.stuck.length;
    for (const [aId, bId] of plan.stuck.slice(0, 6)) {
      const a = parts.find((p) => p.id === aId), b = parts.find((p) => p.id === bId);
      if (!a || !b) continue;
      // The part that wraps round the other one is the one to open.
      const A = M.get(a.id), B = M.get(b.id);
      const wraps = (P, Q) => [0, 1, 2].every((k) => P.box[0][k] < Q.box[0][k] + tol && P.box[1][k] > Q.box[1][k] - tol);
      const outer = wraps(A, B) ? a : wraps(B, A) ? b : null;
      if (outer && outer.copies.length <= 1 && !outer.half) {
        const u = Math.hypot(...outer.out) > 0.5 ? outer.out : [0, 0, 1];
        const k = [0, 1, 2].reduce((m, i) => (Math.abs(u[i]) > Math.abs(u[m]) ? i : m), 0);
        const axis = [0, 0, 0]; axis[k] = 1;
        const inner = M.get(outer === a ? b.id : a.id), d = (inner.box[0][k] + inner.box[1][k]) / 2;
        const c = outer.copies[0];
        const local = c ? { n: apply(transpose(rotation(c.slice(3))), [0, 0, 0], axis), d: d - c[k] } : { n: axis, d };
        const words = [['left', 'right'], ['lower', 'upper'], ['back', 'front']][k];
        const lo = { ...outer, id: `${outer.id}-${words[0]}`, name: `${outer.name}, ${words[0]} half`, half: local, out: mul(axis, -1), stage: 1 };
        const hi = { ...outer, id: `${outer.id}-${words[1]}`, name: `${outer.name}, ${words[1]} half`, half: { n: mul(local.n, -1), d: -local.d }, out: axis, stage: 1 };
        const pk = pockets.get(outer.id), m1 = measure(lo, pk), m2 = measure(hi, pk);
        if (!m1 || !m2) continue;
        parts.splice(parts.indexOf(outer), 1, lo, hi);
        for (const [p, m] of [[lo, m1], [hi, m2]]) { M.set(p.id, m); pockets.set(p.id, pk); }
        fixes.push(`Split ${outer.name.toLowerCase()} into two halves so that it can open`);
        issues.push(`${outer.id} was one closed piece round ${outer === a ? b.id : a.id}; split in two`);
        break;
      }
      // Otherwise try every direction for the part that is nearer the outside.
      const mover = a.stage <= b.stage ? a : b;
      let best = { n: count(plan, mover.id), out: mover.out };
      for (const out of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const old = mover.out; mover.out = out;
        const n = count(layout(parts, M, size, tol), mover.id);
        if (n < best.n) best = { n, out };
        mover.out = old;
      }
      mover.out = best.out;
    }
    const next = layout(parts, M, size, tol);
    if (next.stuck.length >= before && parts.length === plan.count) { plan = next; break; }
    plan = next;
  }
  for (const [a, b, d] of plan.stuck) issues.push(`${a} passes through ${b} (by ${d.toFixed(1)} mm) while coming apart`);
  parts.forEach((p) => { p.moves = plan.moves.get(p.id); });
  W = whole();
  return { parts, pockets, issues, fixes, size, stuck: plan.stuck, axis: plan.axis, centre: mul(add(W[0], W[1]), 0.5) };
}

const transpose = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
const count = (plan, id) => plan.stuck.filter((s) => s[0] === id || s[1] === id).length;

/**
 * Where every part ends up. Parts leave in the direction Opus gave, spaced so
 * that nothing overlaps, and in an order that keeps outer parts ahead of inner
 * ones. The result is tried out at several moments on the way.
 */
export function layout(parts, M, size, tol) {
  // Air between two layers, by the smaller of the two: tiny gears stay close
  // together, and big covers still open wide. One gap for all would lose the
  // small parts of a large object in empty space.
  const wide = (p) => { const b = M.get(p.id).box, u = p.out, d = [0, 1, 2].map((k) => (b[1][k] - b[0][k]) * Math.sqrt(Math.max(0, 1 - u[k] * u[k]))); return Math.max(...d); };
  const gap = (p, q) => Math.min(size * 0.09, size * 0.014 + 0.35 * Math.min(wide(p), wide(q)));
  const off = new Map(), done = [];
  const reach = (box, u) => { // extent of a box along u
    let lo = 1e9, hi = -1e9;
    for (let i = 0; i < 8; i++) { const v = (i & 1 ? box[1][0] : box[0][0]) * u[0] + (i & 2 ? box[1][1] : box[0][1]) * u[1] + (i & 4 ? box[1][2] : box[0][2]) * u[2]; lo = Math.min(lo, v); hi = Math.max(hi, v); }
    return [lo, hi];
  };
  // next to each other, with enough air between them to share a level
  const beside = (a, b, u, air) => [0, 1, 2].some((k) => Math.abs(u[k]) < 0.7 && (a[0][k] > b[1][k] + air || a[1][k] < b[0][k] - air));
  const order = parts.slice().sort((a, b) => b.stage - a.stage || dot(centre(M.get(a.id).box), a.out) - dot(centre(M.get(b.id).box), b.out));
  for (const p of order) {
    const m = M.get(p.id), u = p.out;
    if (Math.hypot(...u) < 0.5) { off.set(p.id, [0, 0, 0]); done.push(p); continue; }
    const [lo] = reach(m.box, u);
    let d = 0;
    for (const q of done) {
      const space = gap(p, q);
      const o = off.get(q.id), b = M.get(q.id).box, moved = [add(b[0], o), add(b[1], o)];
      const [, hi] = reach(moved, u);
      const along = dot(o, u);
      if (beside(m.box, moved, u, p.stage === q.stage ? 0 : space * 0.7)) { if (dot(q.out, u) > 0.7) d = Math.max(d, along + space * 0.25); continue; }
      d = Math.max(d, hi - lo + space);
    }
    off.set(p.id, mul(u, Math.max(d, gap(p, p) * 0.8)));
    done.push(p);
  }
  const stages = [...new Set(order.map((p) => p.stage))].sort((a, b) => a - b);
  const timing = (kind, p) => {
    if (kind === 'together') return [0, 1];
    const k = stages.length > 1 ? stages.indexOf(p.stage) / (stages.length - 1) : 0;
    return [k * 0.5, 0.5 + k * 0.5];
  };
  const ease = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const test = (kind) => {
    const stuck = [];
    const when = new Map(parts.map((p) => [p.id, timing(kind, p)]));
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i], b = parts[j], A = M.get(a.id), B = M.get(b.id), oa = off.get(a.id), ob = off.get(b.id);
      let worst = 0;
      for (const e of [0.06, 0.14, 0.24, 0.36, 0.5, 0.7, 1]) {
        const ta = when.get(a.id), tb = when.get(b.id);
        const s = sub(mul(oa, ease((e - ta[0]) / (ta[1] - ta[0]))), mul(ob, ease((e - tb[0]) / (tb[1] - tb[0]))));
        if (apart(A.box, B.box, s)) continue;
        worst = Math.max(worst, clash(A, B, s).deep);
      }
      if (worst > tol * 2.2) stuck.push([a.id, b.id, worst]);
    }
    return { stuck: stuck.sort((x, y) => y[2] - x[2]), when };
  };
  let r = test('together');
  if (r.stuck.length) { const s = test('staged'); if (s.stuck.length < r.stuck.length) r = s; }
  const axis = [0, 0, 0];
  for (const o of off.values()) for (let k = 0; k < 3; k++) axis[k] += Math.abs(o[k]);
  return { stuck: r.stuck, count: parts.length, axis, moves: new Map(parts.map((p) => [p.id, [{ by: off.get(p.id), t: r.when.get(p.id) }]])) };
}
const centre = (b) => mul(add(b[0], b[1]), 0.5);
export { bounds };
