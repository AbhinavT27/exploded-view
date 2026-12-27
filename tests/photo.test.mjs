// The photo pipeline: reading the answer, tidying it, checking the fit.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { onPart } from '../src/lib/assembly.js';
import { partsReader, revise } from '../src/photo/ask.js';
import { repair, tidy } from '../src/photo/repair.js';
import { meshPart, smoothOutline } from '../src/photo/solid.js';
import { MATERIALS, REVIEW_SCHEMA, SCHEMA, SHAPES } from '../src/photo/spec.js';

const still = { kind: 'none', axis: [0, 0, 0], through: [0, 0, 0], amount: 0, phase: 0 };
const solid = (shape, at, size, o = {}) => ({ op: 'add', shape, at, size, turn: [0, 0, 0], round: 0, hollow: 0, points: [], finish: '', ...o });
const part = (id, solids, o = {}) => ({ id, name: id, seen: true, sure: 90, does: 'x', without: 'y', material: 'matte_plastic', color: '#808080', solids, copies: [], out: [0, 1, 0], stage: 1, motion: still, ...o });
const volume = (pos) => { let v = 0; for (let i = 0; i < pos.length; i += 9) v += pos[i] * (pos[i + 4] * pos[i + 8] - pos[i + 5] * pos[i + 7]) - pos[i + 1] * (pos[i + 3] * pos[i + 8] - pos[i + 5] * pos[i + 6]) + pos[i + 2] * (pos[i + 3] * pos[i + 7] - pos[i + 4] * pos[i + 6]); return v / 6; };
const near = (a, b, tol) => assert.ok(Math.abs(a / b - 1) < tol, `${a} is not within ${tol * 100}% of ${b}`);

test('every shape comes out with the right volume, facing outwards', () => {
  const V = (s) => volume(meshPart(tidy({ parts: [part('a', [s])] }).parts[0]).pos);
  near(V(solid('box', [0, 0, 0], [10, 20, 30])), 6000, 0.001);
  near(V(solid('box', [0, 0, 0], [10, 20, 30], { round: 1 })), 5949, 0.01);
  near(V(solid('cylinder', [0, 0, 0], [10, 20, 10])), Math.PI * 25 * 20, 0.01);
  near(V(solid('cylinder', [0, 0, 0], [10, 20, 0])), (Math.PI * 25 * 20) / 3, 0.01);
  near(V(solid('ellipsoid', [0, 0, 0], [10, 20, 30])), (Math.PI * 10 * 20 * 30) / 6, 0.02);
  near(V(solid('lathe', [0, 0, 0], [0, 0, 0], { points: [[4, 0], [5, 0], [5, 10], [4, 10]] })), Math.PI * 9 * 10, 0.01);
  near(V(solid('lathe', [0, 0, 0], [6, 0, 0], { points: [[0, 0], [5, 0], [5, 10], [0, 10]] })), 6 * 25 * Math.tan(Math.PI / 6) * 10, 0.02);
  near(V(solid('extrude', [0, 0, 0], [0, 0, 5], { points: [[0, 0], [10, 0], [10, 10], [0, 10]] })), 500, 0.02);
  near(V(solid('loft', [0, 0, 0], [0, 0, 0], { points: [[0, 10, 20, 0, 0, 0], [30, 10, 20, 0, 0, 0]] })), 6000, 0.03);
  near(V(solid('tube', [0, 0, 0], [4, 0, 0], { points: [[0, 0, 0], [0, 30, 0]] })), Math.PI * 4 * 30, 0.03);
  assert.ok(V(solid('spring', [0, 0, 0], [10, 30, 1], { points: [[8]] })) > 0);
  assert.ok(V(solid('gear', [0, 0, 0], [30, 5, 6], { points: [[20]] })) > 0);
});

test('a cut leaves a hole and a hollow leaves a wall', () => {
  const drilled = meshPart(tidy({ parts: [part('a', [solid('box', [0, 0, 0], [20, 10, 20]), solid('cylinder', [0, 0, 0], [8, 30, 8], { op: 'cut' })])] }).parts[0]);
  near(volume(drilled.pos), 4000 - Math.PI * 16 * 10, 0.02);
  const shell = meshPart(tidy({ parts: [part('a', [solid('box', [0, 0, 0], [40, 40, 40], { hollow: 3 })])] }).parts[0]);
  near(volume(shell.pos), 40 ** 3 - 34 ** 3, 0.04);
});

test('meshes are closed: every edge is shared by two triangles', () => {
  for (const s of [[solid('box', [0, 0, 0], [20, 10, 20], { round: 2 })], [solid('box', [0, 0, 0], [20, 10, 20]), solid('cylinder', [3, 0, 0], [8, 30, 8], { op: 'cut' })]]) {
    const { pos } = meshPart(tidy({ parts: [part('a', s)] }).parts[0]), edges = new Map();
    const key = (i) => [0, 1, 2].map((k) => Math.round(pos[i * 3 + k] * 1e4)).join();
    for (let t = 0; t < pos.length / 9; t++) for (let k = 0; k < 3; k++) { const a = key(t * 3 + k), b = key(t * 3 + ((k + 1) % 3)); if (a !== b) edges.set(`${a}|${b}`, (edges.get(`${a}|${b}`) ?? 0) + 1); }
    let open = 0; for (const [e, n] of edges) { const [a, b] = e.split('|'); if ((edges.get(`${b}|${a}`) ?? 0) !== n) open++; }
    assert.equal(open, 0);
  }
});

test('nonsense in the answer is dropped, not drawn', () => {
  const { parts, notes } = tidy({ parts: [null, { name: 'empty' }, part('bad', [solid('teapot', [0, 0, 0], [1, 1, 1])]), part('nan', [solid('box', [NaN, 0, 0], [5, 5, 5])]), part('nan', [solid('box', [0, 0, 0], [5, 5, 5], { finish: 'gold <b>' })], { color: 'red;', name: '<img onerror=x>', material: 'plutonium', motion: { kind: 'spin', axis: [0, 0, 0], amount: 1 } })] });
  assert.deepEqual(parts.map((p) => p.id), ['nan', 'nan-2']);
  assert.ok(notes.length);
  const p = parts[1];
  assert.equal(p.color, '#9a9a9a'); assert.equal(p.material, 'matte_plastic'); assert.equal(p.motion.kind, 'none'); assert.equal(p.solids[0].finish, ''); assert.ok(!/[<>]/.test(p.name));
  assert.deepEqual(tidy({}).parts, []); assert.deepEqual(tidy(null).parts, []);
});

test('a floating part is brought into contact', () => {
  const r = repair({ parts: [part('base', [solid('box', [0, 0, 0], [40, 10, 40])], { stage: 2, out: [0, 0, 0] }), part('knob', [solid('cylinder', [0, 20, 0], [10, 10, 10])])] });
  const knob = r.parts.find((p) => p.id === 'knob');
  assert.ok(Math.abs(knob.solids[0].at[1] - 10) < 0.6, `knob ended at ${knob.solids[0].at[1]}`);
  assert.ok(r.issues.some((i) => i.includes('floated')));
});

test('a housing is carved for what sits inside it', () => {
  const r = repair({ parts: [part('body', [solid('box', [0, 0, 0], [40, 40, 40])], { stage: 2, out: [0, 0, 0] }), part('pin', [solid('cylinder', [0, 15, 0], [8, 30, 8])])] });
  assert.equal(r.pockets.get('body').length, 1);
  assert.ok(r.fixes.some((f) => f.startsWith('Cut a space')));
  assert.equal(r.stuck.length, 0);
});

test('a sealed case round a part is split so that it opens', () => {
  const r = repair({ parts: [part('case', [solid('box', [0, 0, 0], [40, 40, 40], { hollow: 3 })], { stage: 1 }), part('cell', [solid('box', [0, 0, 0], [33.8, 20, 20])], { stage: 2, out: [0, 0, 0] })] });
  assert.ok(r.parts.length === 3 && r.parts.some((p) => /half$/.test(p.name)), r.parts.map((p) => p.name).join());
  assert.equal(r.stuck.length, 0);
});

test('parts are read one at a time while the answer streams in', () => {
  const answer = JSON.stringify({ status: 'ok', object: 'a "parts":[ trap', parts: [{ id: 'a', name: 'brace } and \\" quote' }, { id: 'b', solids: [{ x: { y: 1 } }] }, { id: 'c' }] });
  for (const size of [1, 7, 1000]) {
    const got = [], feed = partsReader((p) => got.push(p.id));
    for (let i = 0; i < answer.length; i += size) feed(answer.slice(i, i + size));
    assert.deepEqual(got, ['a', 'b', 'c']);
  }
});

test('the second look replaces, adds and removes parts', () => {
  const { spec, changed } = revise({ camera: { yaw: 1, pitch: 2 }, parts: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }, { camera: { yaw: 9, pitch: 9 }, remove: ['b', 'zz'], replace: [{ id: 'a', v: 2 }, { id: 'n' }] });
  assert.deepEqual(spec.parts, [{ id: 'a', v: 2 }, { id: 'c' }, { id: 'n' }]); assert.equal(changed, 3); assert.equal(spec.camera.yaw, 9);
});

test('the schema meets the rules for structured output', () => {
  const walk = (s) => { if (s.type === 'object') { assert.equal(s.additionalProperties, false); assert.deepEqual(s.required, Object.keys(s.properties)); Object.values(s.properties).forEach(walk); } else if (s.type === 'array') walk(s.items); };
  walk(SCHEMA); walk(REVIEW_SCHEMA);
});

for (const f of readdirSync(new URL('../examples/', import.meta.url)).filter((x) => x.endsWith('.json'))) {
  test(`example ${f}: follows the schema, fits together and comes apart`, () => {
    const spec = JSON.parse(readFileSync(new URL(`../examples/${f}`, import.meta.url)));
    const check = (s, v, at) => {
      if (s.type === 'object') { assert.deepEqual(Object.keys(v).sort(), Object.keys(s.properties).sort(), at); for (const k in s.properties) check(s.properties[k], v[k], `${at}.${k}`); }
      else if (s.type === 'array') { assert.ok(Array.isArray(v), at); v.forEach((x, i) => check(s.items, x, `${at}[${i}]`)); }
      else if (s.type === 'integer') assert.ok(Number.isInteger(v), at); else assert.equal(typeof v, s.type, at);
      if (s.enum) assert.ok(s.enum.includes(v), `${at} ${v}`);
    };
    check(SCHEMA, spec, f);
    assert.ok(spec.parts.every((p) => MATERIALS.includes(p.material) && p.solids.every((s) => SHAPES.includes(s.shape))));
    const r = repair(spec);
    assert.equal(r.parts.length, spec.parts.length);
    assert.deepEqual(r.stuck, []);
    assert.deepEqual(r.issues.filter((i) => /floated|overlap|fills/.test(i)), []);
  });
}

test('small parts of a large object stay close together when it comes apart', () => {
  const disc = (id, r, z, stage) => ({ id, name: id, seen: true, sure: 90, does: '', without: '', material: 'painted', color: '#888888', copies: [], out: [0, 0, 1], stage, motion: { kind: 'none', axis: [0, 0, 0], through: [0, 0, 0], amount: 0, phase: 0 }, solids: [{ op: 'add', shape: 'cylinder', at: [0, 0, z], turn: [90, 0, 0], size: [r * 2, 4, r * 2], round: 0, hollow: 0, points: [], finish: '' }] });
  const parts = [disc('back', 200, 0, 9), ...[0, 1, 2, 3, 4, 5].map((i) => disc(`gear${i}`, 8, 4 + i * 4, 8 - i)), disc('front', 200, 28, 1)];
  parts[0].out = [0, 0, 0];
  const r = repair({ object: 'x', parts }), at = (id) => r.parts.find((p) => p.id === id).moves[0].by[2];
  for (let i = 1; i < 6; i++) { const air = at(`gear${i}`) - at(`gear${i - 1}`); assert.ok(air > 5 && air < 16, `${air}`); } // one gap for all made this 36
  assert.ok(at('front') - at('gear5') > 5); assert.deepEqual(r.stuck, []);
});

test('a curved outline is drawn smooth, and a tiny rounding does not leave specks', () => {
  const ring = [...Array(24).keys()].map((i) => [100 * Math.cos((i * Math.PI) / 12), 100 * Math.sin((i * Math.PI) / 12)]), P = smoothOutline(ring);
  P.forEach((b, i) => { const a = P.at(i - 1), c = P[(i + 1) % P.length]; let t = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]); if (t < -3) t += 2 * Math.PI; assert.ok(t < 0.06, `a corner of ${t}`); });
  const s = { at: [0, 0, 0], turn: [0, 0, 0], round: 0, hollow: 0, finish: '' };
  const { nor } = meshPart({ id: 'p', material: 'painted', solids: [{ ...s, op: 'add', shape: 'extrude', size: [0, 0, 20], points: ring, round: 1 }, { ...s, op: 'cut', shape: 'cylinder', turn: [90, 0, 0], size: [40, 60, 40], points: [] }] });
  let slanted = 0; for (let i = 2; i < nor.length; i += 3) { const z = Math.abs(nor[i]); if (z > 0.2 && z < 0.98) slanted++; }
  assert.ok(slanted < nor.length / 3 / 200, `${slanted} of ${nor.length / 3}`);
});

test('a name points at the part, not at the air inside a ring or between screws', () => {
  const mesh = (...s) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(meshPart(part('p', s)).pos, 3)); return new THREE.Mesh(g); };
  const O = new THREE.Vector3(0.1, 0.07, 0.13);
  assert.ok(onPart([mesh(solid('box', [0, 0, 0], [10, 10, 10]))], O).equals(O));
  const ring = onPart([mesh(solid('lathe', [0, 0, 0], [0, 0, 0], { points: [[40, -5], [50, -5], [50, 5], [40, 5]] }))], O);
  assert.ok(Math.abs(Math.hypot(ring.x, ring.z) - 40) < 1, `${ring.toArray()}`);
  const pin = onPart([mesh(solid('cylinder', [-30, 0, 0], [4, 10, 4]), solid('cylinder', [30, 0, 0], [4, 10, 4]))], O);
  assert.ok(Math.abs(Math.abs(pin.x) - 30) < 2.1 && Math.abs(pin.y) < 5);
});
