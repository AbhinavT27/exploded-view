import test from 'node:test';
import assert from 'node:assert/strict';
import { BANK, solve, blocked, TEETH } from '../src/objects/escapement.js';
import { TRAIN as N, build } from '../src/objects/watch.js';

const deg = (r) => (r * 180) / Math.PI, TAU = Math.PI * 2;
const close = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not ${b}`);

test('the escape wheel moves half a tooth each beat', () => {
  const T = solve(160), half = 360 / TEETH / 2;
  close(deg(T.over.at(-1)), half, 0.3, 'first beat');
  close(deg(T.back.at(-1)), 2 * half, 0.05, 'both beats');
});

test('the escape wheel never cuts into the pallet stones', () => {
  const T = solve(160);
  for (let i = 0; i <= 160; i += 4) {
    const f = -BANK + (2 * BANK * i) / 160;
    assert.equal(blocked(T.w0 + T.over[i], f), false);
    assert.equal(blocked(T.w0 + T.back[i], -f), false);
  }
});

test('the wheels are counted to keep time', () => {
  const minuteToSeconds = (N.centre / N.thirdPinion) * (N.third / N.fourthPinion);
  assert.equal(minuteToSeconds, 60);
  assert.equal(2 * N.escape * (N.fourth / N.escapePinion) * 60, 18000);
  assert.equal((N.minute / N.cannon) * (N.hour / N.minutePinion), 12);
});

test('after a minute the hands are where they should be', () => {
  const a = build(), at = (t) => { a.pose({ t }); return { ...a.live }; };
  const p = at(0), q = at(60);
  close(Math.abs(q.fourth - p.fourth), TAU, 0.02, 'seconds hand, one turn');
  close(Math.abs(q.minute - p.minute), TAU / 60, 0.001, 'minute hand');
  close(Math.abs(q.hour - p.hour), TAU / 720, 0.0002, 'hour hand');
  assert.ok(q.minute < p.minute && q.hour < p.hour && q.fourth < p.fourth, 'all clockwise from the front');
});

test('every part explains itself', () => {
  const a = build();
  assert.equal(new Set(a.parts.map((p) => p.id)).size, a.parts.length);
  for (const p of a.parts) assert.ok(p.name && p.does?.length > 20, p.id);
});
