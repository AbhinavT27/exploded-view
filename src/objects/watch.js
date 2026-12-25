// A hand-wound mechanical watch with small seconds. Millimetres. The dial faces
// +z; the movement sits behind the mainplate at negative z.
//
// The going train is counted the textbook way: 80/10 x 75/10 = 60 between the
// minute wheel (centre) and the seconds wheel (fourth), and 70/7 = 10 on to the
// 15-tooth escape wheel, which gives 18,000 beats an hour.
import * as THREE from 'three';
import { Assembly } from '../lib/assembly.js';
import { MAT } from '../lib/materials.js';
import {
  arc, at, box, circle, cyl, deg, flipX, merge, plate, rect, revolve, round, screw, slot, spin, sweep, tube,
} from '../lib/geo.js';
import { crossings, meshed, pinionOutline, wheelOutline } from '../lib/gears.js';
import * as ESC from './escapement.js';

const TAU = Math.PI * 2;
const dirTo = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

// ---- plan view ----------------------------------------------------------
const RP = 18.3; // mainplate radius
const C = [0, 0];
const T = [4.92, -5.256];
const F = [0, -8.6];
const E = [-4.8, -10.0];
const RE = 3.4; // escape wheel, locking radius
const U = Math.SQRT1_2;
const P = [E[0] - U * ESC.D * RE, E[1] + U * ESC.D * RE];
const BAL = [-12, -2.8];
const B = [9 * Math.cos(deg(68)), 9 * Math.sin(deg(68))];
const MIN = [3.4 * Math.cos(deg(24)), 3.4 * Math.sin(deg(24))];
const KDIR = Math.atan2(-4.44, 8.63);
const K = [B[0] + 9.68 * Math.cos(KDIR), B[1] + 9.68 * Math.sin(KDIR)];
const STEM = 5.0; // depth of the winding stem behind the dial side of the plate

export const TRAIN = {
  barrel: 78, centrePinion: 12, centre: 80, thirdPinion: 10, third: 75, fourthPinion: 10,
  fourth: 70, escapePinion: 7, escape: 15, cannon: 12, minute: 36, minutePinion: 10, hour: 40,
  ratchet: 56, crownWheel: 32, windingPinion: 28,
};
export const BEATS = 5; // per second = 18,000 an hour
const N = TRAIN;
const M = {
  barrel: dist(B, C) / ((N.barrel + N.centrePinion) / 2),
  centre: dist(C, T) / ((N.centre + N.thirdPinion) / 2),
  third: dist(T, F) / ((N.third + N.fourthPinion) / 2),
  fourth: dist(F, E) / ((N.fourth + N.escapePinion) / 2),
  cannon: dist(C, MIN) / ((N.cannon + N.minute) / 2),
  hour: dist(C, MIN) / ((N.minutePinion + N.hour) / 2),
  ratchet: 9.68 / ((N.ratchet + N.crownWheel) / 2),
};
export const PLAN = { C, T, F, E, P, BAL, B, MIN, K, M, RE };

// ---- small helpers ------------------------------------------------------
const Z = (w0, w1) => ({ z: -w1, h: w1 - w0 }); // slab between two depths
const wheel = (Zt, m, zp, w0, w1, { spokes = 5, hub = 1, arm = 0.5, rim = 0.7, bore = 0.2, phase = 0 } = {}) => {
  const r = (Zt * m) / 2;
  return plate(spin(wheelOutline(Zt, m, zp), phase), {
    ...Z(w0, w1), bevel: 0.03, steps: 1,
    holes: [circle(bore, 20), ...crossings({ spokes, rim: r - 1.55 * m - rim, hub, arm }).map((h) => spin(h, phase))],
  });
};
const pinion = (z, m, w0, w1, phase = 0) => plate(spin(pinionOutline(z, m), phase), { ...Z(w0, w1), bevel: 0.03, steps: 1 });
/** Turned arbor: list of [depth, radius] steps. */
const arbor = (steps, seg = 24) => {
  const p = [[0, -steps[0][0]]];
  for (let i = 0; i < steps.length; i++) {
    const [w, r] = steps[i];
    const next = steps[i + 1];
    p.push([r, -w]);
    if (next) p.push([r, -next[0]]);
  }
  p.push([0, -steps[steps.length - 1][0]]);
  return revolve(p, { seg });
};
const jewel = ([x, y], w0, w1, r = 0.8, bore = 0.17) => at(
  revolve([[bore, -w0], [bore + 0.22, -w0], [r - 0.06, -w0], [r, -w0 - 0.06], [r, -w1 + 0.06], [r - 0.06, -w1], [bore + 0.3, -w1], [bore, -w1 + 0.14]], { seg: 32 }), x, y);

/** Flat spiral strip whose inner end can be turned; rebuilt in place. */
class Spiral {
  constructor({ r0, r1, turns, thick, w0, w1, end, hand = 1, per = 44, law = null }) {
    Object.assign(this, { r0, r1, turns, thick, z0: -w1, z1: -w0, end, hand, law });
    this.n = Math.round(turns * per);
    const count = this.n * 24 + 12;
    this.geometry = new THREE.BufferGeometry();
    this.pos = new Float32Array(count * 3);
    this.nor = new Float32Array(count * 3);
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3));
    this.set(0);
    this.geometry.computeBoundingSphere();
    this.geometry.boundingSphere.radius *= 1.1;
  }

  set(theta) {
    const { n, r0, r1, turns, thick, z0, z1, end, hand, law, pos, nor } = this;
    const X = new Float32Array(n + 1), Y = new Float32Array(n + 1), CX = new Float32Array(n + 1), CY = new Float32Array(n + 1);
    for (let i = 0; i <= n; i++) {
      const s = i / n;
      const r = law ? law(s) : r0 + (r1 - r0) * s;
      const a = end + (hand * turns * TAU + theta) * (1 - s);
      CX[i] = Math.cos(a); CY[i] = Math.sin(a);
      X[i] = r * CX[i]; Y[i] = r * CY[i];
    }
    const h = thick / 2;
    let o = 0;
    const v = (x, y, z, nx, ny, nz) => { pos[o] = x; pos[o + 1] = y; pos[o + 2] = z; nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz; o += 3; };
    const flip = hand > 0;
    const quad = (a, b, c, d) => {
      if (flip) { v(...a); v(...c); v(...b); v(...a); v(...d); v(...c); } else { v(...a); v(...b); v(...c); v(...a); v(...c); v(...d); }
    };
    for (let i = 0; i < n; i++) {
      const j = i + 1, a = CX[i], b = CY[i], c = CX[j], d = CY[j];
      const ox = X[i] + a * h, oy = Y[i] + b * h, px = X[j] + c * h, py = Y[j] + d * h;
      const ix = X[i] - a * h, iy = Y[i] - b * h, jx = X[j] - c * h, jy = Y[j] - d * h;
      quad([ox, oy, z0, a, b, 0], [px, py, z0, c, d, 0], [px, py, z1, c, d, 0], [ox, oy, z1, a, b, 0]);
      quad([jx, jy, z0, -c, -d, 0], [ix, iy, z0, -a, -b, 0], [ix, iy, z1, -a, -b, 0], [jx, jy, z1, -c, -d, 0]);
      quad([ox, oy, z1, 0, 0, 1], [px, py, z1, 0, 0, 1], [jx, jy, z1, 0, 0, 1], [ix, iy, z1, 0, 0, 1]);
      quad([px, py, z0, 0, 0, -1], [ox, oy, z0, 0, 0, -1], [ix, iy, z0, 0, 0, -1], [jx, jy, z0, 0, 0, -1]);
    }
    for (const [i, s] of [[0, 1], [n, -1]]) {
      const a = CX[i], b = CY[i], nx = -b * s * (flip ? 1 : -1), ny = a * s * (flip ? 1 : -1);
      const q = [[X[i] + a * h, Y[i] + b * h, z0], [X[i] + a * h, Y[i] + b * h, z1], [X[i] - a * h, Y[i] - b * h, z1], [X[i] - a * h, Y[i] - b * h, z0]].map((p) => [...p, nx, ny, 0]);
      if (s > 0) quad(q[0], q[1], q[2], q[3]); else quad(q[3], q[2], q[1], q[0]);
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.normal.needsUpdate = true;
  }
}

// Local escapement frame -> front view of the watch (mirrored, turned 135 deg)
const esc = ([x, y]) => [(-x - y) * U * RE, (-x + y) * U * RE];
const escAbs = (p) => { const q = esc(p); return [q[0] + E[0] - P[0], q[1] + E[1] - P[1]]; };

// ---- escapement and balance motion --------------------------------------
const PB = dist(P, BAL);
const LIFT = deg(26); // the impulse pin leaves the fork this far from centre
const RPIN = (() => { const t = Math.tan(ESC.BANK); return (t * PB) / (Math.sin(LIFT) + t * Math.cos(LIFT)); })();
const AMP = deg(280);

/** Everything the regulating organ is doing at time t (seconds). */
export function regulate(t) {
  const phase = t * BEATS;
  const balance = -AMP * Math.sin(Math.PI * phase);
  const n = Math.round(phase); // nearest pass through the centre
  const dirn = n % 2 === 0 ? 1 : -1;
  let fork;
  if (Math.abs(balance) < LIFT) fork = Math.max(-ESC.BANK, Math.min(ESC.BANK, -Math.atan2(RPIN * Math.sin(balance), PB - RPIN * Math.cos(balance))));
  else fork = (phase > n ? 1 : -1) * dirn * ESC.BANK;
  return { balance, fork, escape: ESC.wheelAngle(n, fork) };
}

// Angles of every wheel for a given escape wheel angle, meshed tooth to gap.
const phases = (() => {
  const c0 = 0;
  const t0 = meshed(c0, dirTo(C, T), N.centre, N.thirdPinion);
  const f0 = meshed(t0, dirTo(T, F), N.third, N.fourthPinion);
  const e0 = meshed(f0, dirTo(F, E), N.fourth, N.escapePinion);
  const b0 = meshed(c0, dirTo(C, B), N.centrePinion, N.barrel);
  const m0 = meshed(0, dirTo(C, MIN), N.cannon, N.minute);
  const h0 = meshed(m0, dirTo(MIN, C), N.minutePinion, N.hour);
  return { t0, f0, e0, b0, m0, h0 };
})();

export function train(escape) {
  const f = (-escape * N.escapePinion) / N.fourth;
  const t = (-f * N.fourthPinion) / N.third;
  const c = (-t * N.thirdPinion) / N.centre;
  const b = (-c * N.centrePinion) / N.barrel;
  return { escape, fourth: f, third: t, centre: c, barrel: b };
}
/** Motion work: minute-hand angle in, hour-hand angle out. */
export const motionWork = (minute) => {
  const w = (-minute * N.cannon) / N.minute;
  return { minuteWheel: w, hour: (-w * N.minutePinion) / N.hour };
};

// ---- build --------------------------------------------------------------
export function build() {
  const a = new Assembly({
    id: 'watch',
    name: 'Mechanical watch',
    look: { top: '#1d4a40', low: '#0b231f', glow: '#ffb14a', section: '#d8613a', ink: '#f3efe4', scale: 40 },
    views: {
      wide: { together: [-0.42, 0.2], apart: [-0.96, 0.34, 0.1] },
      tall: { together: [-0.3, 0.3], apart: [-0.32, 0.92] },
    },
    cutPlane: null,
  });
  const CLOSER = 0.8; // how far apart everything goes, against the first layout
  const g = (z, t = [0, 1]) => [{ by: [0, 0, z], t }];

  // ---------------------------------------------------------------- frame
  const feet = [
    [16.3, deg(-36)], [16.3, deg(-72)], [16.3, deg(-108)], // train bridge
    [16.5, deg(24)], [16.5, deg(110)], // barrel bridge
    [15.6, deg(152)], // balance cock
  ].map(([r, t]) => [r * Math.cos(t), r * Math.sin(t)]);
  const [t1, t2, t3, b1, b2, k1] = feet;
  const PBR = [[P[0] - 1.9, P[1] - 1.5], [P[0] + 1.3, P[1] + 2.0]]; // pallet bridge screws

  a.add('mainplate', {
    name: 'Mainplate', group: 'Frame', made: 'Brass, rhodium plated, ground with overlapping spots',
    does: 'The floor of the watch. Every wheel stands in a hole in this plate, and every bridge is screwed down to it.',
    without: 'nothing would hold the wheels the right distance apart, so no two teeth would meet.',
    solids: [[MAT.plateMetal(1.9), plate(circle(RP, 160), {
      ...Z(0, 2), bevel: 0.12,
      holes: [
        circle(0.62, 32), ...[T, E, P, BAL].map(([x, y]) => circle(0.8, 32, x, y)), circle(0.8, 32, ...F),
        circle(0.62, 32, ...B), circle(0.3, 20, ...MIN),
        ...feet.map(([x, y]) => circle(0.5, 20, x, y)), ...PBR.map(([x, y]) => circle(0.32, 20, x, y)),
        circle(0.45, 20, 15.2 * Math.cos(deg(75)), 15.2 * Math.sin(deg(75))), circle(0.45, 20, 15.2 * Math.cos(deg(-90)) + 9, -13.4),
      ],
    })]],
  });
  a.add('plate-jewels', {
    name: 'Jewel bearings', label: 2, group: 'Frame', copies: 5, made: 'Synthetic ruby', moves: g(-5),
    does: 'Hard, slippery rings pressed into the plate. The thin steel ends of each wheel turn inside them, so they barely wear.',
    without: 'the steel pivots would grind the soft brass holes oval and the watch would slow down.',
    solids: [[MAT.ruby(), merge([T, F, E, P, BAL].map((c) => jewel(c, 0.7, 1.9, 0.8, c === F ? 0.32 : 0.17)))]],
  });

  // ---------------------------------------------------------------- power
  const drum = 7.2, RB = (N.barrel * M.barrel) / 2;
  a.add('barrel-lid', {
    name: 'Barrel lid', label: 0, group: 'Power', made: 'Brass', moves: g(-10),
    does: 'Snaps into the open side of the barrel and keeps the mainspring and its grease inside.',
    solids: [[MAT.gilt(), at(plate(circle(drum - 0.42, 72), { ...Z(2.3, 2.5), bevel: 0.05, holes: [circle(0.72, 32)] }), ...B)]],
  });
  a.add('barrel-arbor', {
    name: 'Barrel arbor', label: 0, group: 'Power', made: 'Steel', moves: g(-16),
    does: 'The axle the mainspring is hooked to. Winding turns this axle and wraps the spring round it.',
    solids: [[MAT.steel(), merge(
      arbor([[1.2, 0.5], [2.26, 0.66], [2.62, 1.05], [4.4, 0.66], [6.4, 0.6], [7.8, 0.6]]),
      plate(rect(0.78, 0.78, 0, 0, 0.08), { ...Z(7.7, 8.42), bevel: 0.03 }))]],
  }).home = B;
  const mainspring = new Spiral({
    r0: 1.16, r1: drum - 0.42, turns: 11.5, thick: 0.15, w0: 2.75, w1: 4.2, end: 0.6, hand: 1, per: 56,
    // Part wound: a tight pack on the arbor, a tight pack on the wall.
    law: (s) => { const p = 0.24; const u = s < 0.42 ? s / 0.42 : s > 0.58 ? (s - 0.58) / 0.42 : 0; const A = 1.16 + 4.7 * p * 0.98; const O = drum - 0.42 - 4.7 * p * 0.98;
      if (s < 0.42) return 1.16 + (A - 1.16) * u; if (s > 0.58) return O + (drum - 0.42 - O) * u;
      const k = (s - 0.42) / 0.16; return A + (O - A) * (k * k * (3 - 2 * k)); },
  });
  a.add('mainspring', {
    name: 'Mainspring', label: 3, group: 'Power', made: 'Springy steel alloy strip', moves: g(-21),
    does: 'The battery. Winding the crown coils this strip tight, and as it uncoils it turns the barrel and drives everything else.',
    without: 'there would be nothing to push the hands round.',
    solids: [[MAT.spring(), mainspring.geometry]],
  }).home = B;
  a.add('barrel', {
    name: 'Barrel', label: 3, group: 'Power', made: 'Brass, 78 teeth', moves: g(-28),
    does: 'A drum with teeth round its edge. The mainspring inside pushes its wall round, about once every six and a half hours.',
    without: 'the spring would have no way to pass its push to the wheels.',
    rate: (s) => s.barrel,
    solids: [[MAT.gilt(), merge(
      plate(wheelOutline(N.barrel, M.barrel, N.centrePinion), { ...Z(4.5, 5.0), bevel: 0.05, steps: 1, holes: [circle(0.72, 32)] }),
      revolve([[drum - 0.3, -2.3], [drum, -2.3], [drum, -4.52], [drum - 0.3, -4.52]], { seg: 96 }))]],
  }).home = B;

  // ---------------------------------------------------------------- train
  a.add('centre-wheel', {
    name: 'Centre wheel', label: 3, group: 'Gear train', made: 'Gilt brass, 80 teeth; steel pinion, 12 leaves', moves: g(-42),
    does: 'Turns once an hour. Its long axle reaches through the plate and carries the minute hand.',
    without: 'the minute hand would have no driver.',
    rate: (s) => s.centre,
    solids: [
      [MAT.gilt(), wheel(N.centre, M.centre, N.thirdPinion, 5.45, 5.75, { hub: 1.55, arm: 0.62, rim: 0.75, bore: 0.5 })],
      [MAT.steel(), merge(pinion(N.centrePinion, M.barrel, 4.35, 5.2),
        arbor([[-2.62, 0.3], [0.0, 0.42], [2.05, 0.6], [5.18, 0.95], [5.9, 0.6], [6.75, 0.17], [7.5, 0.17]]))],
    ],
  }).home = C;
  a.add('third-wheel', {
    name: 'Third wheel', label: 3, group: 'Gear train', made: 'Gilt brass, 75 teeth; steel pinion, 10 leaves', moves: g(-34),
    does: 'A middleman. It turns eight times an hour so the seconds wheel can reach once a minute with small, sturdy gears.',
    without: 'one pair of gears would have to do a 60 to 1 step, and the big one would be wider than the watch.',
    rate: (s) => s.third,
    solids: [
      [MAT.gilt(), wheel(N.third, M.third, N.fourthPinion, 3.45, 3.7, { hub: 1.05, arm: 0.5, rim: 0.6, bore: 0.3 })],
      [MAT.steel(), merge(pinion(N.thirdPinion, M.centre, 4.8, 6.1), arbor([[0.95, 0.15], [2.1, 0.42], [3.4, 0.62], [3.85, 0.42], [4.75, 0.5], [6.15, 0.42], [6.7, 0.15], [7.5, 0.15]]))],
    ],
  }).home = T;
  a.add('fourth-wheel', {
    name: 'Fourth wheel', label: 3, group: 'Gear train', made: 'Gilt brass, 70 teeth; steel pinion, 10 leaves', moves: g(-15),
    does: 'Turns once a minute. Its axle pokes out through the dial and carries the small seconds hand.',
    without: 'there would be no seconds hand, and nothing to spin the escape wheel.',
    rate: (s) => s.fourth,
    solids: [
      [MAT.gilt(), wheel(N.fourth, M.fourth, N.escapePinion, 2.35, 2.6, { hub: 0.95, arm: 0.46, rim: 0.52, bore: 0.3 })],
      [MAT.steel(), merge(pinion(N.fourthPinion, M.third, 3.05, 4.1), arbor([[-2.42, 0.2], [0.0, 0.3], [2.08, 0.42], [2.62, 0.6], [2.95, 0.42], [3.0, 0.5], [4.15, 0.42], [6.7, 0.15], [7.5, 0.15]]))],
    ],
  }).home = F;

  // ---------------------------------------------------------------- escapement
  const tooth = flipX(ESC.wheelOutline({ base: 0.76 }).map(([x, y]) => [x * RE, y * RE]));
  const escOut = spin(tooth, deg(45)); // local "up" (90 deg) -> 135 deg
  a.add('escape-wheel', {
    name: 'Escape wheel', label: 3, group: 'Escapement', made: 'Polished steel, 15 club-shaped teeth', moves: g(-22),
    does: 'Tries to spin, but is caught and let go one tooth at a time. Each release is a tick.',
    without: 'the gears would whirr round and the spring would run flat in seconds.',
    rate: (s) => s.escape,
    solids: [
      [MAT.steel(), plate(escOut, { ...Z(3.4, 3.75), bevel: 0.03, steps: 1, holes: [circle(0.28, 20), ...crossings({ spokes: 4, rim: 0.76 * RE - 0.42, hub: 0.8, arm: 0.42 })] })],
      [MAT.steel(), merge(plate(spin(pinionOutline(N.escapePinion, M.fourth), phases.e0), { ...Z(2.15, 3.0), bevel: 0.02, steps: 1 }),
        arbor([[0.95, 0.14], [2.08, 0.2], [3.02, 0.55], [3.9, 0.3], [6.7, 0.14], [7.5, 0.14]]))],
    ],
  }).home = E;

  const stones = [ESC.STONES.entry, ESC.STONES.exit].map((s) => s.map(escAbs).reverse());
  const L = Math.hypot(PB - RPIN * Math.cos(LIFT), RPIN * Math.sin(LIFT));
  // Lever drawn pointing along +x from the pallet centre, then turned to 135 deg.
  const pinW = 0.34, gap = pinW + 0.035;
  const lever = round([
    [0.2, -0.3, 0.3], [L - 1.6, -0.22, 0.3], [L - 0.95, -0.78, 0.35], [L + 0.12, -0.86, 0.1], [L + 0.02, -gap / 2 - 0.02, 0.04], [L - 0.62, -gap / 2, 0.03],
    [L - 0.62, gap / 2, 0.03], [L + 0.02, gap / 2 + 0.02, 0.04], [L + 0.12, 0.86, 0.1], [L - 0.95, 0.78, 0.35], [L - 1.6, 0.22, 0.3], [0.2, 0.3, 0.3], [-0.35, 0.2, 0.2], [-0.35, -0.2, 0.2],
  ], 0.2);
  // Arms reach from the pivot to hold the outer part of each stone.
  const arm = (kind) => {
    const s = ESC.STONES[kind], sgn = kind === 'entry' ? -1 : 1;
    const mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    const [lock, rel, farRel, farLock] = s;
    const o = 0.075;
    const out = (p, q, d) => { const v = [q[0] - p[0], q[1] - p[1]], l = Math.hypot(...v); return [p[0] - (v[0] / l) * d, p[1] - (v[1] / l) * d]; };
    const i0 = mix(lock, farLock, 0.42), i1 = mix(lock, farLock, 0.93), e0 = mix(rel, farRel, 0.42), e1 = mix(rel, farRel, 0.93);
    const li = out(i0, e0, o), lo = out(i1, e1, o), ri = out(e0, i0, o), ro = out(e1, i1, o);
    const hub = [[sgn * 0.06, ESC.D - 0.085], [sgn * 0.06, ESC.D + 0.085]];
    const inner = kind === 'entry' ? [ri, ro] : [li, lo], outer = kind === 'entry' ? [li, lo] : [ri, ro];
    const poly = [hub[0], inner[0], outer[0], outer[1], inner[1], hub[1]];
    return poly;
  };
  const armGeo = (kind) => {
    const pts = arm(kind).map(escAbs);
    let area = 0;
    pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; area += p[0] * q[1] - q[0] * p[1]; });
    const r = [0.1, 0.12, 0.1, 0.18, 0.18, 0.1];
    const ordered = area > 0 ? pts : pts.slice().reverse();
    const hole = stones[kind === 'entry' ? 0 : 1];
    return plate(round(ordered, area > 0 ? r : r.slice().reverse()), { ...Z(3.42, 3.73), bevel: 0.025, steps: 1, holes: [shrink(hole, 0.42)] });
  };
  // Portion of the stone inside the arm, as a pocket (kept inside the outline).
  function shrink(s, t) {
    const [far1, far2, rel, lock] = s; // reversed order from escAbs
    const m = (p, q, k) => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
    return [m(lock, far1, t + 0.06), m(lock, far1, 0.86), m(rel, far2, 0.86), m(rel, far2, t + 0.06)].reverse();
  }
  a.add('pallet-fork', {
    name: 'Pallet fork', label: 3, group: 'Escapement', made: 'Steel lever', moves: g(-27),
    does: 'The gatekeeper. It rocks side to side, blocking one tooth, then letting it slip past and nudge the balance on.',
    without: 'nothing would tell the escape wheel when to stop.',
    solids: [[MAT.polished(), merge(
      at(plate(lever, { ...Z(3.42, 3.73), bevel: 0.03, steps: 1 }), 0, 0, 0, 0, 0, deg(135)),
      armGeo('entry'), armGeo('exit'),
      cyl(0.42, 0.5, { z: -3.82, bevel: 0.04, seg: 28 }),
      arbor([[0.95, 0.14], [2.1, 0.2], [4.3, 0.14], [4.8, 0.14]]))]],
  }).home = P;
  a.add('pallet-stones', {
    name: 'Pallet stones', label: 3, group: 'Escapement', copies: 2, made: 'Synthetic ruby', moves: g(-31),
    does: 'The two ruby blocks that catch the teeth. Their slanted tips turn each escaping tooth into a small push.',
    without: 'steel would slide on steel, and the watch would need oil every few weeks.',
    solids: [[MAT.ruby(), merge(stones.map((s) => plate(s, { ...Z(3.3, 3.86), bevel: 0.02, steps: 1 })))]],
  }).home = P;
  a.add('pallet-bridge', {
    name: 'Pallet bridge', label: 0, group: 'Escapement', made: 'Rhodium-plated brass', moves: g(-36),
    does: 'Holds the top pivot of the pallet fork.',
    solids: [[MAT.rhodium(1.1, 0.8), (() => {
      const [p, q] = PBR.map(([x, y]) => [x - P[0], y - P[1]]);
      const d = Math.atan2(q[1] - p[1], q[0] - p[0]);
      const outline = [...arc(0.75, d + Math.PI / 2, d + 1.5 * Math.PI, 14, ...p), ...arc(1.0, d - Math.PI / 2 - 0.6, d - Math.PI / 2 + 0.6, 8), ...arc(0.75, d - Math.PI / 2, d + Math.PI / 2, 14, ...q), ...arc(1.0, d + Math.PI / 2 - 0.6, d + Math.PI / 2 + 0.6, 8)];
      return at(merge(
        plate(outline, { ...Z(4.15, 4.85), bevel: 0.06, holes: [circle(0.45, 24), circle(0.3, 16, ...p), circle(0.3, 16, ...q)] }),
        ...[p, q].map((c) => plate(circle(0.74, 24, ...c), { ...Z(2.0, 4.2), holes: [circle(0.3, 16, ...c)] }))), ...P);
    })()], [MAT.ruby(), jewel(P, 4.2, 4.8, 0.45, 0.16)]],
  });

  // ---------------------------------------------------------------- balance
  const RIM = 5.2, pinDir = deg(-45);
  const weights = Array.from({ length: 10 }, (_, i) => {
    const t = (i / 10) * TAU + 0.314;
    return at(screw({ head: 0.3, headH: 0.34, shank: 0.14, len: 0.3, slotW: 0.08, slotD: 0.1, bevel: 0.03, seg: 18 }), Math.cos(t) * (RIM + 0.32), Math.sin(t) * (RIM + 0.32), -5.6, 0, Math.PI / 2, t);
  });
  a.add('balance', {
    name: 'Balance wheel', label: 3, group: 'Escapement', made: 'Brass-coloured alloy rim with timing screws', moves: g(-47),
    does: 'The heartbeat. It swings back and forth five times a second, and each swing unlocks the pallet fork once.',
    without: 'the watch would have no sense of time at all.',
    solids: [
      [MAT.brass(), merge(
        plate(circle(RIM, 120), { ...Z(5.2, 6.0), bevel: 0.08, holes: [circle(RIM - 0.62, 120)] }),
        plate(round([[-RIM + 0.4, -0.38, 0], [-0.95, -0.3, 0.4], [0, -0.95, 0.9], [0.95, -0.3, 0.4], [RIM - 0.4, -0.38, 0], [RIM - 0.4, 0.38, 0], [0.95, 0.3, 0.4], [0, 0.95, 0.9], [-0.95, 0.3, 0.4], [-RIM + 0.4, 0.38, 0]], 0), { ...Z(5.42, 5.74), bevel: 0.04, holes: [circle(0.38, 24)] }))],
      [MAT.blued(), merge(weights)],
      [MAT.steel(), merge(arbor([[0.95, 0.12], [2.2, 0.26], [4.0, 0.42], [5.3, 0.6], [5.9, 0.42], [6.95, 0.26], [7.5, 0.12], [8.1, 0.12]]),
        plate(circle(RPIN + 0.42, 56), { ...Z(4.02, 4.26), bevel: 0.03, holes: [circle(0.36, 20)] }))],
    ],
  }).home = BAL;
  a.add('impulse-pin', {
    name: 'Impulse pin', label: 2, group: 'Escapement', made: 'Synthetic ruby', moves: g(-42),
    does: 'A ruby peg under the balance. It dips into the fork, flicks it over, and takes a push back in return.',
    without: 'the balance and the escapement would never touch, and the swinging would die out in under a minute.',
    solids: [[MAT.ruby(), (() => { const h = pinW / 2;
      const d = [...arc(h, Math.PI * 0.32, Math.PI * 1.68, 18)];
      return at(plate(d.map(([x, y]) => [x + 0.0, y]), { ...Z(3.3, 4.02), bevel: 0.02, steps: 1 }), RPIN * Math.cos(pinDir), RPIN * Math.sin(pinDir), 0, 0, 0, pinDir + Math.PI); })()]],
  }).home = BAL;
  const STUD = deg(98), RH = 3.25;
  const hairspring = new Spiral({ r0: 0.62, r1: RH, turns: 11, thick: 0.055, w0: 6.42, w1: 6.78, end: STUD, hand: -1, per: 48 });
  a.add('hairspring', {
    name: 'Hairspring', label: 3, group: 'Escapement', made: 'Alloy ribbon thinner than a hair', moves: g(-53),
    does: 'Pulls the balance back to the middle, like gravity does for a pendulum. Its stiffness sets the rate.',
    without: 'the balance would spin once and never come back.',
    solids: [[MAT.blued(), hairspring.geometry], [MAT.brass(), cyl(0.62, 0.4, { z: -6.8, bore: 0.3, bevel: 0.04, seg: 28 })]],
  }).home = BAL;

  // ---------------------------------------------------------------- bridges
  const pocket = (c, r) => circle(r, 32, ...c);
  const footRing = (r0, r1, d0, d1, holes) => plate([...arc(r1, deg(d0), deg(d1), 20), ...arc(r0, deg(d1), deg(d0), 20)], { ...Z(2.0, 6.55), holes });
  const trainOutline = round([
    ...arc(17.6, deg(-119), deg(-20), 40).map((p) => [...p, 0]),
    [16.4, -4.1, 0.6], [9.9, -4.1, 1.4], [5.0, -1.5, 1.6], [2.5, 1.7, 1.4], [0.2, 2.5, 1.6], [-2.3, 1.7, 1.4], [-2.6, -2.6, 2.4], [-5.2, -6.9, 2.4], [-9.0, -11.4, 1.6],
  ], 0);
  a.add('train-bridge', {
    name: 'Train bridge', label: 3, group: 'Frame', made: 'Rhodium-plated brass with Geneva stripes', moves: g(-62),
    does: 'The ceiling over the gears. It holds the top end of the centre, third, fourth and escape wheels.',
    without: 'the wheels would lean over and jam.',
    solids: [[MAT.rhodium(2.6, 0.62), merge(
      plate(trainOutline, { ...Z(6.5, 7.7), bevel: 0.16, steps: 3, holes: [pocket(C, 0.8), pocket(T, 0.8), pocket(F, 0.8), pocket(E, 0.8), ...[t1, t2, t3].map((c) => circle(0.5, 24, ...c))] }),
      footRing(14.9, 17.55, -50, -22, [circle(0.5, 20, ...t1)]),
      footRing(15.0, 17.55, -117, -62, [circle(0.5, 20, ...t2), circle(0.5, 20, ...t3)]))]],
  });
  a.add('bridge-jewels', {
    name: 'Jewel bearings', label: 0, group: 'Frame', copies: 4, made: 'Synthetic ruby', moves: g(-67),
    does: 'The matching rings for the top ends of the wheels. They hold a tiny drop of oil in place.',
    solids: [[MAT.ruby(), merge([C, T, F, E].map((c) => jewel(c, 6.75, 7.6, 0.8, c === C ? 0.19 : 0.17)))]],
  });
  const barrelOutline = round([
    ...arc(17.6, deg(-11.5), deg(122), 60).map((p) => [...p, 0]),
    [-6.4, 11.6, 1.6], [-4.7, 8.4, 1.6], [-4.4, 4.2, 1.6], [-2.6, 2.75, 1.0], [0.3, 3.05, 1.6], [3.0, 2.1, 1.4], [5.4, -1.05, 1.6], [10.1, -3.65, 1.4],
  ], 0);
  const cutout = rect(2.4, 6.4, K[0] + 0.02, 0, 0.3);
  const CLICK = [6.35, 0.75];
  a.add('barrel-bridge', {
    name: 'Barrel bridge', label: 3, group: 'Frame', made: 'Rhodium-plated brass with Geneva stripes', moves: g(-62),
    does: 'Holds down the barrel, which is always trying to twist itself free, and carries the winding wheels on top.',
    without: 'the wound spring would lever the barrel out of the watch.',
    solids: [[MAT.rhodium(2.6, 0.62), merge(
      plate(barrelOutline, { ...Z(6.5, 7.7), bevel: 0.16, steps: 3, holes: [circle(0.72, 32, ...B), circle(0.4, 20, ...K), circle(0.36, 20, ...CLICK), cutout, ...[b1, b2].map((c) => circle(0.5, 24, ...c))] }),
      footRing(15.4, 17.55, 12, 38, [circle(0.5, 20, ...b1)]), footRing(15.4, 17.55, 98, 121, [circle(0.5, 20, ...b2)]))]],
  });
  const S = (c, w, o = {}) => at(screw({ head: 0.95, headH: 0.5, shank: 0.42, len: 4.6, slotW: 0.2, slotD: 0.22, bevel: 0.08, ...o }), c[0], c[1], -w, Math.PI, 0, o.turn ?? 0);
  a.add('bridge-screws', {
    name: 'Bridge screws', label: 2, group: 'Frame', copies: 5, made: 'Steel, blued by heat', moves: g(-76),
    does: 'Clamp the bridges to the mainplate. Heating polished steel to about 300 °C turns it this blue.',
    without: 'the bridges would lift and the gears would drift apart.',
    solids: [[MAT.blued(), merge([t1, t2, t3, b1, b2].map((c, i) => S(c, 8.2, { turn: i * 1.3 })))]],
  });
  a.add('cock', {
    name: 'Balance cock', label: 3, group: 'Frame', made: 'Rhodium-plated brass', moves: g(-62),
    does: 'A bridge with only one foot. It reaches over the balance, holds its top pivot, and anchors the outer end of the hairspring.',
    without: 'the balance would fall over.',
    solids: [[MAT.rhodium(1.5, -0.4), (() => {
      const head = BAL, f = deg(152);
      const outline = round([
        ...arc(17.55, deg(139), deg(165), 14).map((p) => [...p, 0]),
        [-13.6, 3.3, 1.2], [head[0] - 2.3, head[1] + 1.2, 1.8], [head[0] - 1.7, head[1] - 2.0, 1.7], [head[0] + 1.7, head[1] - 2.0, 1.7], [head[0] + 2.3, head[1] + 1.2, 1.8], [-10.2, 4.6, 1.2], [-9.4, 8.2, 1.2],
      ], 0);
      const st = [BAL[0] + RH * Math.cos(STUD), BAL[1] + RH * Math.sin(STUD)];
      return merge(
        plate(outline, { ...Z(7.25, 8.35), bevel: 0.14, steps: 3, holes: [circle(0.7, 32, ...head), circle(0.5, 24, ...k1)] }),
        plate([...arc(17.5, deg(140), deg(164), 12), ...arc(12.9, deg(164), deg(140), 12)], { ...Z(2.0, 7.3), holes: [circle(0.5, 20, ...k1)] }),
        at(cyl(0.3, 0.5, { z: -7.32, seg: 20, bevel: 0.03 }), ...st));
    })()], [MAT.ruby(), jewel(BAL, 7.35, 8.2, 0.7, 0.14)]],
  });
  a.add('cock-screw', {
    name: 'Cock screw', label: 0, group: 'Frame', made: 'Steel, blued by heat', moves: g(-76),
    does: 'One screw holds the whole balance cock, so a watchmaker can lift the balance out in seconds.',
    solids: [[MAT.blued(), S(k1, 8.85, { len: 5.2, turn: 0.5 })]],
  });

  // ---------------------------------------------------------------- winding
  const saw = (Zt, r, d) => { // ratchet teeth: steep face, sloping back
    const pts = [];
    for (let i = 0; i < Zt; i++) { const c = (i / Zt) * TAU, s = TAU / Zt; const A = (R, t) => pts.push([R * Math.cos(c + t * s), R * Math.sin(c + t * s)]); A(r - d, -0.32); A(r - 0.1 * d, -0.16); A(r, 0); A(r - 0.1 * d, 0.16); A(r - d, 0.32); }
    return pts;
  };
  const rr = (N.ratchet * M.ratchet) / 2, rk = (N.crownWheel * M.ratchet) / 2;
  a.add('ratchet-wheel', {
    name: 'Ratchet wheel', label: 3, group: 'Winding', made: 'Steel, 56 teeth, sunburst finish', moves: g(-72),
    does: 'Sits on the square end of the barrel arbor. Winding turns it, and it turns the arbor.',
    without: 'turning the crown would do nothing.',
    solids: [[MAT.steel(), plate(saw(N.ratchet, rr + 0.1, 0.34), { ...Z(7.86, 8.32), bevel: 0.05, steps: 2, holes: [rect(0.84, 0.84)] })]],
  }).home = B;
  a.add('crown-wheel', {
    name: 'Crown wheel', label: 3, group: 'Winding', made: 'Steel, 32 teeth', moves: g(-72),
    does: 'Turns the corner. The crown spins on its side, and this wheel passes that spin to the flat ratchet wheel.',
    without: 'the winding stem and the barrel would be at right angles with no way to connect.',
    solids: [[MAT.steel(), merge(
      plate(saw(N.crownWheel, rk + 0.1, 0.34), { ...Z(8.12, 8.5), bevel: 0.05, steps: 2, holes: [circle(0.62, 28)] }),
      ...Array.from({ length: N.crownWheel }, (_, i) => { const t = (i / N.crownWheel) * TAU, h = (TAU / N.crownWheel) * 0.21;
        return plate([...arc(rk - 0.32, t - h, t + h, 2), ...arc(rk - 0.86, t + h, t - h, 2)], { ...Z(7.8, 8.16) }); }))]],
  }).home = K;
  a.add('winding-screws', {
    name: 'Winding wheel screws', label: 0, group: 'Winding', copies: 3, made: 'Steel, blued by heat', moves: g(-82),
    does: 'Hold the ratchet wheel, the crown wheel and the click in place.',
    solids: [[MAT.blued(), merge(S(B, 8.92, { head: 1.5, headH: 0.55, shank: 0.3, len: 0.4, turn: 0.4 }), S(K, 9.05, { head: 1.15, shank: 0.38, len: 1.8, turn: 1.1 }), S(CLICK, 8.75, { head: 0.62, headH: 0.4, shank: 0.3, len: 1.5, turn: 2 }))]],
  });
  // Click: a pawl pivoted at CLICK whose beak rests between two ratchet teeth.
  const toB = dirTo(CLICK, B);
  a.add('click', {
    name: 'Click', label: 3, group: 'Winding', made: 'Steel', moves: g(-72),
    does: 'A pawl that lets the ratchet wheel turn one way only. It is the clicking you feel when you wind a watch.',
    without: 'the spring would unwind through the crown the moment you let go.',
    solids: [[MAT.blued(), at(plate(round([
      [-0.75, -0.55, 0.5], [0.55, -0.75, 0.5], [0.8, 0.3, 0.4], [0.42, 1.2, 0.3], [0.13, 1.93, 0.05], [-0.13, 1.93, 0.05], [-0.5, 1.2, 0.3], [-0.85, 0.4, 0.4],
    ], 0), { ...Z(7.86, 8.24), bevel: 0.05, holes: [circle(0.36, 20)] }), 0, 0, 0, 0, 0, toB - Math.PI / 2)]],
  }).home = CLICK;
  a.add('winding-pinion', {
    name: 'Winding pinion', label: 2, group: 'Winding', made: 'Steel, 28 teeth', moves: [{ by: [0, 0, -24], t: [0.24, 1] }],
    does: 'Rides on the winding stem and meshes with the crown wheel above it.',
    without: 'the stem would spin freely.',
    solids: [[MAT.steel(), at(plate(pinionOutline(N.windingPinion, 0.2, { thick: 0.95, add: 0.55, root: 0.9 }), { z: -0.62, h: 1.24, bevel: 0.05, steps: 1, holes: [rect(0.86, 0.86)] }), 0, 0, 0, 0, Math.PI / 2, 0)]],
  }).home = [K[0], 0, -STEM];
  const crownPts = Array.from({ length: 36 * 4 }, (_, i) => { const t = (i / 144) * TAU; const r = 3.1 + 0.16 * Math.max(-0.4, Math.cos(t * 36)); return [r * Math.cos(t), r * Math.sin(t)]; });
  a.add('crown', {
    name: 'Crown and stem', label: 3, group: 'Winding', made: 'Steel', moves: [{ by: [17, 0, 0], t: [0, 0.24] }],
    does: 'The knob you turn. The stem carries your fingers’ energy through the case into the mainspring.',
    without: 'there would be no way to wind the watch.',
    solids: [
      [MAT.steel(), at(merge(plate(crownPts, { z: 22.1, h: 3.3, bevel: 0.3, steps: 3 }), cyl(1.9, 0.9, { z: 21.3, seg: 48, bevel: 0.05 }), cyl(2.5, 0.3, { z: 25.3, bevel: 0.14 })), 0, 0, 0, 0, Math.PI / 2, 0)],
      [MAT.brushedSteel([1, 0, 0]), at(merge(cyl(0.55, 8.3, { z: 13.1, seg: 28 }), plate(rect(0.76, 0.76), { z: 10.9, h: 2.4 })), 0, 0, 0, 0, Math.PI / 2, 0)],
    ],
  }).home = [0, 0, -STEM];

  // ---------------------------------------------------------------- dial side
  const mm = M.cannon, mh = M.hour;
  a.add('cannon-pinion', {
    name: 'Cannon pinion', label: 2, group: 'Dial side', made: 'Steel, 12 leaves', moves: g(9),
    does: 'A tube gripped by friction on the centre axle. It carries the minute hand, and slips when you set the time.',
    without: 'setting the time would strip the gears.',
    solids: [[MAT.steel(), merge(
      plate(pinionOutline(N.cannon, mm), { z: 0.22, h: 0.72, bevel: 0.02, steps: 1, holes: [circle(0.46, 24)] }),
      cyl(0.68, 2.28, { z: 0.9, bore: 0.46, seg: 32 }), cyl(0.56, 0.42, { z: 3.1, bore: 0.46, seg: 32 }))]],
  }).home = C;
  a.add('minute-wheel', {
    name: 'Minute wheel', label: 2, group: 'Dial side', made: 'Gilt brass, 36 teeth; pinion of 10', moves: g(13),
    does: 'Steps the minute hand’s speed down twelve times, in two stages, for the hour hand.',
    without: 'the hour hand would not move.',
    solids: [[MAT.gilt(), wheel(N.minute, mm, N.cannon, -0.56, -0.32, { spokes: 4, hub: 0.95, arm: 0.42, rim: 0.42, bore: 0.3 })],
      [MAT.steel(), merge(plate(pinionOutline(N.minutePinion, mh), { z: 0.54, h: 0.84, bevel: 0.02, steps: 1 }), cyl(0.26, 1.2, { z: -0.6, seg: 20 }), cyl(0.5, 0.26, { z: 0.3, seg: 20 }))]],
  }).home = MIN;
  a.add('hour-wheel', {
    name: 'Hour wheel', label: 3, group: 'Dial side', made: 'Gilt brass, 40 teeth', moves: g(18),
    does: 'Rides loose on the cannon pinion and turns once every twelve hours, carrying the hour hand.',
    without: 'you would know the minute but not the hour.',
    rate: (s) => s.hour,
    solids: [[MAT.gilt(), merge(
      plate(wheelOutline(N.hour, mh, N.minutePinion), { z: 1.05, h: 0.24, bevel: 0.02, steps: 1, holes: [circle(0.74, 32)] }),
      cyl(1.02, 1.62, { z: 1.27, bore: 0.74, seg: 36 }))]],
  }).home = C;

  // Dial: brushed outwards from the centre, applied markers, sunk seconds.
  const SUB = 4.3;
  const marks = [], lume = [];
  for (let i = 0; i < 12; i++) {
    const t = Math.PI / 2 - (i / 12) * TAU, L0 = i === 6 ? 14.9 : 13.1, L1 = 16.5;
    const bar = (off, w) => at(plate(rect(L1 - L0, w, (L0 + L1) / 2, off, 0.08, 2), { z: 2.0, h: 0.42, bevel: 0.12, steps: 1 }), 0, 0, 0, 0, 0, t);
    if (i === 0) marks.push(bar(0.62, 0.72), bar(-0.62, 0.72)); else marks.push(bar(0, i % 3 === 0 ? 1.0 : 0.7));
  }
  for (let i = 0; i < 60; i++) {
    const t = (i / 60) * TAU;
    lume.push(at(plate(rect(i % 5 ? 0.45 : 0.75, i % 5 ? 0.1 : 0.2, 17.25), { z: 2.0, h: 0.02 }), 0, 0, 0, 0, 0, t));
    const L1 = SUB - 0.35;
    if (i % 5 === 0 || i % 1 === 0) lume.push(at(plate(rect(i % 5 ? 0.28 : i % 15 ? 0.6 : 0.9, i % 5 ? 0.05 : 0.11, L1 - (i % 5 ? 0.14 : i % 15 ? 0.3 : 0.45)), { z: 1.8, h: 0.02 }), F[0], F[1], 0, 0, 0, t));
  }
  a.add('dial', {
    name: 'Dial', label: 3, group: 'Dial side', made: 'Brass disc, brushed outwards from the centre', moves: g(28),
    does: 'The face. Two holes let the hour, minute and seconds axles through from the movement behind.',
    without: 'the watch would still run, but you could not read it.',
    solids: [
      [MAT.sunray('#efe7d3'), merge(
        plate(circle(18.1, 160), { z: 1.6, h: 0.4, bevel: 0.05, holes: [circle(1.25, 48), circle(SUB, 96, ...F)] }))],
      [MAT.sunray('#e4dac2'), at(plate(circle(SUB + 0.02, 96), { z: 1.6, h: 0.2, holes: [circle(0.34, 28)] }), ...F)],
      [MAT.gilt(), merge(marks, at(revolve([[SUB - 0.08, 1.8], [SUB + 0.14, 1.99], [SUB + 0.14, 2.06], [SUB - 0.02, 2.06], [SUB - 0.08, 2.0]], { seg: 96 }), ...F))],
      [MAT.black(), merge(lume)],
    ],
  });
  const leaf = (len, tail, w, hole, z, h) => {
    const p = [];
    const nn = 18;
    for (let i = 0; i <= nn; i++) { const u = i / nn; const y = hole + 0.35 + (len - hole - 0.35) * u; p.push([(w / 2) * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.62)), 0.9) * (1 - 0.12 * u) + 0.1 * (1 - u), y]); }
    const right = [...arc(hole + 0.42, -Math.PI / 2 + 0.2, Math.PI / 2 - 0.35, 12), ...p.slice(0, -1), [0.035, len]];
    const left = right.map(([x, y]) => [-x, y]).reverse();
    const tl = tail > 0 ? [[-0.16, -hole - 0.4], [-0.3, -tail], [0.3, -tail], [0.16, -hole - 0.4]] : [];
    return plate([...right, ...left, ...tl], { z, h, bevel: Math.min(0.09, h * 0.45), steps: 2, holes: [circle(hole, 28)] });
  };
  a.add('seconds-hand', {
    name: 'Seconds hand', label: 3, group: 'Dial side', made: 'Steel, blued by heat', moves: g(36),
    does: 'Goes round once a minute in five tiny jumps a second, one for every tick.',
    solids: [[MAT.blued(), leaf(3.7, 1.3, 0.34, 0.21, 2.16, 0.16)]],
  }).home = F;
  a.add('hour-hand', {
    name: 'Hour hand', label: 3, group: 'Dial side', made: 'Steel, blued by heat', moves: g(43),
    does: 'Goes round once every twelve hours, too slowly for you to see it move.',
    solids: [[MAT.blued(), leaf(9.6, 0, 1.75, 0.72, 2.62, 0.24)]],
  }).home = C;
  a.add('minute-hand', {
    name: 'Minute hand', label: 3, group: 'Dial side', made: 'Steel, blued by heat', moves: g(50),
    does: 'Goes round once an hour, turned directly by the centre wheel.',
    solids: [[MAT.blued(), leaf(15.4, 0, 1.45, 0.57, 3.12, 0.24)]],
  }).home = C;

  // ---------------------------------------------------------------- case
  const ring = (r0, r1, w0, w1, opt = {}) => revolve([[r0, -w0], [r1, -w0], [r1, -w1], [r0, -w1]], { seg: 128, ...opt });
  const lugs = [];
  for (const s of [1, -1]) for (const x of [-10.4, 10.4]) {
    // profile lives in (y, z): build it as a plate in x-y then stand it up
    const pts = round([[17.2, -1.4, 0], [21.6, -1.4, 1.6], [26.4, -7.4, 1.8], [25.6, -9.6, 0.9], [22.6, -9.0, 1.6], [20.2, -7.4, 1.6], [17.2, -7.4, 0]], 0);
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, s, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(s, 0, 0));
    const solid = plate(pts.slice().reverse(), { h: 2.8, z: -1.4, bevel: 0.35, steps: 3 }).applyMatrix4(m);
    solid.translate(x, 0, 0);
    lugs.push(solid);
  }
  const gapA = 0.8 / 20;
  a.add('case', {
    name: 'Case', label: 3, group: 'Case', made: 'Brushed steel', moves: [{ by: [0, 0, 66], t: [0.24, 1] }],
    does: 'The ring that everything sits in. The four lugs hold the strap, and a hole at three o’clock lets the stem in.',
    without: 'dust and sweat would stop the watch within days.',
    solids: [[MAT.brushedSteel([0, 0, 1]), merge(
      revolve([[18.9, 2.6], [20.9, 2.6], [21.4, 2.1], [21.4, -8.4], [20.9, -9.0], [18.9, -9.0]], { seg: 124, start: gapA, sweepAngle: TAU - 2 * gapA }),
      revolve([[18.9, 2.6], [20.9, 2.6], [21.4, 2.1], [21.4, -4.2], [18.9, -4.2]], { seg: 4, start: -gapA, sweepAngle: 2 * gapA }),
      revolve([[18.9, -5.8], [21.4, -5.8], [21.4, -8.4], [20.9, -9.0], [18.9, -9.0]], { seg: 4, start: -gapA, sweepAngle: 2 * gapA }),
      lugs)]],
  });
  a.add('bezel', {
    name: 'Bezel', label: 2, group: 'Case', made: 'Polished steel', moves: [{ by: [0, 0, 78], t: [0.12, 1] }],
    does: 'The polished rim that holds the glass and closes the front of the case.',
    solids: [[MAT.polished(), revolve([[17.3, 2.66], [20.8, 2.66], [21.0, 2.9], [20.6, 4.2], [19.6, 5.0], [18.05, 5.1], [18.05, 3.9], [17.3, 3.9]], { seg: 160, smooth: 24 })]],
  });
  a.add('glass', {
    name: 'Crystal', label: 3, group: 'Case', made: 'Synthetic sapphire', moves: g(90),
    does: 'The clear front. Sapphire is so hard that hardly anything you brush against can scratch it.',
    without: 'the hands would snag on your sleeve.',
    solids: [[MAT.crystal(), revolve([[0, 4.55], [17.9, 3.95], [17.98, 4.0], [17.98, 4.9], [17.7, 5.15], [12, 5.6], [6, 5.8], [0, 5.88]], { seg: 128, smooth: 40 })]],
  });
  a.add('caseback', {
    name: 'Case back', label: 3, group: 'Case', made: 'Brushed steel with a glass window', moves: g(-98),
    does: 'Closes the back. The window is there for one reason: to show off the balance.',
    without: 'your wrist would stop the balance wheel.',
    solids: [
      [MAT.brushedSteel([0, 0, 1]), revolve([[15.6, -9.5], [20.7, -9.1], [20.9, -9.4], [20.4, -10.6], [17.4, -11.3], [16.2, -11.3], [15.6, -11.0]], { seg: 128 })],
      [MAT.crystal(), revolve([[0, -9.7], [15.5, -9.7], [15.5, -10.7], [0, -10.9]], { seg: 96 })],
    ],
  });

  // ------------------------------------------------------------- placement
  for (const p of a.parts) for (const m of p.moves) m.by.multiplyScalar(CLOSER);
  for (const p of a.parts) {
    if (!p.home) continue;
    p.inner.position.set(p.home[0], p.home[1], p.home[2] ?? 0);
    p.homeMatrix = new THREE.Matrix4().setPosition(p.inner.position);
  }

  // ---------------------------------------------------------------- motion
  const rot = (id, z) => { a.get(id).inner.rotation.z = z; };
  a.live = {};
  /**
   * s.t: seconds the movement has been running. s.hand: minute-hand angle to
   * show at t = 0 (set by turning the crown), s.sec: seconds-hand offset,
   * s.wind: turns of the crown.
   */
  a.pose = (s = {}) => {
    const t = s.t ?? 0;
    const R = regulate(t);
    const w = train(R.escape);
    rot('balance', R.balance); rot('impulse-pin', R.balance); rot('hairspring', 0);
    a.get('hairspring').meshes[1].rotation.z = R.balance;
    hairspring.set(R.balance);
    rot('pallet-fork', R.fork); rot('pallet-stones', R.fork);
    rot('escape-wheel', R.escape);
    rot("fourth-wheel", phases.f0 + w.fourth);
    rot('third-wheel', phases.t0 + w.third);
    rot('centre-wheel', w.centre);
    rot('barrel', phases.b0 + w.barrel);
    const minute = (s.hand ?? 0) + w.centre;
    const mw = motionWork(minute);
    rot('cannon-pinion', minute); rot('minute-hand', minute);
    rot('minute-wheel', phases.m0 + mw.minuteWheel);
    rot('hour-wheel', phases.h0 + mw.hour);
    rot('hour-hand', s.hourOffset !== undefined ? s.hourOffset + mw.hour : mw.hour);
    rot('seconds-hand', (s.sec ?? 0) + w.fourth);
    // winding: crown -> winding pinion -> crown wheel -> ratchet -> arbor
    const turn = (s.wind ?? 0) * TAU;
    a.get('crown').inner.rotation.x = turn; a.get('winding-pinion').inner.rotation.x = turn;
    const kw = (turn * N.windingPinion) / N.crownWheel;
    const rw = (-kw * N.crownWheel) / N.ratchet;
    rot('crown-wheel', kw + phases.k0);
    rot('ratchet-wheel', rw + phases.r0); rot('barrel-arbor', rw + phases.r0);
    const u = ((((rw * N.ratchet) / TAU) % 1) + 1) % 1; // position between teeth
    rot('click', -0.16 * Math.sin(Math.PI * u) ** 2);
    rot('mainspring', 0);
    mainspring.set(0);
    Object.assign(a.live, R, w, { minute, hour: mw.hour });
  };

  // Phase of the winding wheels: a gap of the ratchet faces the click, and a
  // tooth of the crown wheel faces a gap of the ratchet.
  phases.r0 = dirTo(B, CLICK) + Math.PI / N.ratchet;
  phases.k0 = meshed(phases.r0, dirTo(B, K), N.ratchet, N.crownWheel);

  a.state = { t: 0.0, hand: -deg(60), sec: 0, wind: 0 };
  return a;
}
