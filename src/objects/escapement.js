// Swiss lever escapement, drawn from the angles in "An Analysis of the Lever
// Escapement" (H. R. Playtner, 1895, Project Gutenberg #21978) for a 15-tooth
// club-tooth wheel, then *solved*: the wheel is pushed forward until one of its
// teeth touches a pallet stone, for every position of the lever. Lock, recoil,
// impulse and drop all come out of the shapes.
//
// Local frame: wheel centre at (0, 0), pallet centre at (0, D), wheel turning
// clockwise. Lengths are in units of the wheel's locking radius.
import { overlap, place } from '../lib/contact.js';

const rad = (d) => (d * Math.PI) / 180;

export const TEETH = 15;
export const D = 1 / Math.cos(rad(30)); // tangents at +-30 degrees meet here
export const ANGLES = {
  pitch: 24, tooth: 4.5, pallet: 6, drop: 1.5,
  lock: 1.75, liftPallet: 5.5, liftTooth: 3, draw: 12, undercut: 24,
};
/** Half of the lever's swing between its two banking positions. */
export const BANK = rad((ANGLES.lock + ANGLES.liftPallet + ANGLES.liftTooth) / 2);

const P = [0, D];
const onWheel = (deg, r = 1) => [r * Math.sin(rad(deg)), r * Math.cos(rad(deg))]; // clockwise from top
const about = ([x, y], a) => {
  // rotate about the pallet centre, clockwise positive
  const c = Math.cos(-a), s = Math.sin(-a);
  return [P[0] + (x - P[0]) * c - (y - P[1]) * s, P[1] + (x - P[0]) * s + (y - P[1]) * c];
};

// ---- escape wheel -------------------------------------------------------

const heel = (() => {
  // The heel sits where the entry stone's release corner has been carried
  // after the tooth's own 3 degrees of lift.
  const c = about(onWheel(-30 + ANGLES.pallet), rad(ANGLES.liftTooth));
  return Math.hypot(c[0], c[1]);
})();

/** One club tooth as a closed polygon, locking corner at 12 o'clock. */
export function toothOutline({ base = 0.74 } = {}) {
  const toe = onWheel(0);
  const h = onWheel(-ANGLES.tooth, heel);
  // Front face is undercut so that only the toe rides on the locking face.
  const f = (len) => {
    const a = rad(ANGLES.undercut);
    return [toe[0] - Math.sin(a) * len, toe[1] - Math.cos(a) * len];
  };
  const neck = onWheel(-ANGLES.tooth - 1.2, heel - 0.055);
  return [onWheel(-7.4, base), f(0.17), toe, h, neck, onWheel(-10.5, 0.86), onWheel(-14.5, base)];
}

/** Whole wheel outline: 15 teeth joined by the rim. */
export function wheelOutline(opts) {
  const pts = [];
  const t = toothOutline(opts);
  for (let i = 0; i < TEETH; i++) for (const p of t) pts.push(place([p], (i * 2 * Math.PI) / TEETH)[0]);
  return pts;
}

// ---- pallet stones ------------------------------------------------------

const REST = (ANGLES.liftPallet + ANGLES.liftTooth - ANGLES.lock) / 2; // degrees

function stone(kind, length = 0.62) {
  const entry = kind === 'entry';
  const start = entry ? -30 : 30;
  const lift = rad(ANGLES.liftPallet) * (entry ? -1 : 1); // lowering the stone
  const lock = onWheel(start);
  const release = about(onWheel(start + ANGLES.pallet), lift);
  // Locking face leans forward by the draw angle, so tooth pressure pulls the
  // stone deeper into the wheel and holds the lever against its banking.
  const a = rad(start + ANGLES.draw);
  const up = [Math.sin(a), Math.cos(a)];
  const far = (p) => [p[0] + up[0] * length, p[1] + up[1] * length];
  const drawn = [lock, release, far(release), far(lock)];
  // The points above are drawn with the locking corner on the wheel circle;
  // turn them back to the lever's middle position.
  const turn = rad(REST) * (entry ? 1 : -1);
  return drawn.map((p) => about(p, turn));
}

export const STONES = { entry: stone('entry'), exit: stone('exit') };

export const stoneAt = (poly, fork) => poly.map((p) => about(p, fork));

// ---- solve --------------------------------------------------------------

const TOOTH = toothOutline();

/** Does the wheel, turned clockwise by w, cut into either stone? */
export function blocked(w, fork) {
  const stones = [stoneAt(STONES.entry, fork), stoneAt(STONES.exit, fork)];
  const step = (2 * Math.PI) / TEETH;
  for (let i = 0; i < TEETH; i++) {
    let a = (w + i * step) % (2 * Math.PI);
    if (a > Math.PI) a -= 2 * Math.PI;
    if (a < rad(-50) || a > rad(62)) continue;
    const t = place(TOOTH, -a);
    if (overlap(t, stones[0]) || overlap(t, stones[1])) return true;
  }
  return false;
}

/**
 * Push the wheel clockwise against the stones while the lever swings over and
 * back. Returns two lookup tables of wheel angle against lever angle.
 */
export function solve(steps = 240) {
  const fine = rad(0.02);
  const advance = (w, fork) => {
    let k = 0;
    if (blocked(w, fork)) while (blocked(w, fork) && k++ < 400) w -= fine; // recoil
    else {
      while (!blocked(w + fine, fork) && k++ < 1500) w += fine;
    }
    return w;
  };
  let w = 0;
  const lap = (from, to, out) => {
    for (let i = 0; i <= steps; i++) {
      const f = from + ((to - from) * i) / steps;
      w = advance(w, f);
      out?.push(w);
    }
  };
  w = advance(rad(-1), -BANK);
  lap(-BANK, BANK); lap(BANK, -BANK); // settle
  const w0 = w;
  const over = [], back = [];
  lap(-BANK, BANK, over); lap(BANK, -BANK, back);
  return { steps, w0, over: over.map((v) => v - w0), back: back.map((v) => v - w0) };
}

let cached = null;
export const table = () => (cached ??= solve());

/** Wheel angle (radians, clockwise) for lever angle `fork` on swing number n. */
export function wheelAngle(n, fork) {
  const T = table();
  const over = ((n % 2) + 2) % 2 === 0;
  const u = ((over ? fork + BANK : BANK - fork) / (2 * BANK)) * T.steps;
  const i = Math.max(0, Math.min(T.steps - 1, Math.floor(u)));
  const f = Math.max(0, Math.min(1, u - i));
  const arr = over ? T.over : T.back;
  return T.w0 + Math.floor(n / 2) * rad(24) + arr[i] + (arr[i + 1] - arr[i]) * f;
}
