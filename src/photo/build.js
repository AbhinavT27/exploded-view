// Parts list from a photo -> an Assembly the viewer can show, like any of the
// hand-built objects.
import * as THREE from 'three';
import { Assembly, smooth } from '../lib/assembly.js';
import { MAT } from '../lib/materials.js';
import { merge, solidFrom } from '../lib/geo.js';
import { run } from '../lib/mesher.js';
import { rotation } from './solid.js';
import { basis, corners, direction, frame, hull, within } from '../viewer/frame.js';

const rad = (d) => (d * Math.PI) / 180;

export function matrixOf(c) {
  const m = rotation(c.slice(3));
  return new THREE.Matrix4().set(m[0], m[1], m[2], c[0], m[3], m[4], m[5], c[1], m[6], m[7], m[8], c[2], 0, 0, 0, 1);
}

/** Backdrop: keep the hue Opus chose, but always dark and rich enough to read on. */
export function backdrop(hex) {
  const c = new THREE.Color(/^#[0-9a-f]{6}$/i.test(hex) ? hex : '#274060');
  const h = c.getHSL({}, THREE.SRGBColorSpace);
  const s = Math.min(0.72, Math.max(0.3, h.s)), l = Math.min(0.3, Math.max(0.2, h.l));
  const at = (k, q) => `#${new THREE.Color().setHSL(h.h, s * q, l * k, THREE.SRGBColorSpace).getHexString()}`;
  return { top: at(1.12, 1), low: at(0.52, 1.05) };
}

function solidsOf(p, m, size) {
  return (m.groups ?? [{ finish: '', start: 0, end: m.pos.length }]).filter((g) => g.end > g.start).map((g) => {
    const one = solidFrom(m.pos.slice(g.start, g.end), 0, m.nor.slice(g.start, g.end));
    const [material, color] = g.finish ? g.finish.split(' ') : [p.material, p.color];
    return [MAT.photo[material](color, size / 100), p.copies.length ? merge(p.copies.map((c) => one.clone().applyMatrix4(matrixOf(c)))) : one];
  });
}

/** The angle that shows the parts largest once they are spread out. */
function bestView(a, axis, aspect) {
  const k = axis.indexOf(Math.max(...axis)), all = corners(a.parts, 1);
  const hidden = (dir, roll) => { // parts with their middle behind another part
    const { right, up } = basis(dir, roll);
    const flat = a.parts.map((p) => {
      const c = corners([p], 1), m = p.box.getCenter(new THREE.Vector3()).add(p.offset(1));
      return { h: hull(c.map((v) => [v.dot(right), v.dot(up)])), x: m.dot(right), y: m.dot(up), z: m.dot(dir), near: (m.dot(dir) + Math.max(...c.map((v) => v.dot(dir)))) / 2 };
    });
    return flat.filter((q, i) => flat.some((r, j) => i !== j && r.near > q.z && within(r.h, q.x, q.y))).length / flat.length;
  };
  const from = k === 1 ? [[-0.55, 0.22], [0.5, 0.22], [-0.55, 0.42], [0.5, 0.42], [2.6, 0.25], [-2.6, 0.25]] : k === 0 ? [[0.42, 0.34], [-0.42, 0.34], [0.6, 0.2]] : [[-0.95, 0.32], [0.95, 0.32], [-0.7, 0.45]];
  let best = null;
  for (const [yaw, pitch] of from) for (let roll = -1.2; roll < 1.21; roll += 0.2) {
    const dir = direction(yaw, pitch), d = frame(all, dir, 22, aspect, {}, roll).distance * (1 + 0.1 * Math.abs(roll)) * (1 + 2.4 * hidden(dir, roll));
    if (!best || d < best.d) best = { d, v: [yaw, pitch, roll] };
  }
  return best.v;
}

export async function buildFromSpec(spec, { detail = 1, onStep } = {}) {
  const r = await run({ kind: 'object', spec, detail }, onStep);
  if (r.parts.length < 2) throw new Error('empty');
  const yaw = rad(spec.camera?.yaw ?? -25), pitch = rad(Math.max(-60, Math.min(89, spec.camera?.pitch ?? 15)));
  const views = { wide: { together: [yaw, pitch, 0], apart: [0, 0.3, 0] }, tall: { together: [yaw, pitch, 0], apart: [0, 0.3, 0] } };
  const a = new Assembly({
    id: 'photo', name: spec.object || 'Your object', generated: true, spec, fixes: r.fixes, issues: r.issues, stuck: r.stuck,
    look: { ...backdrop(spec.backdrop), glow: '#ffd23e', section: '#f0653a', scale: r.size },
    views, cutPlane: null,
  });
  const size = r.size;
  for (const [i, p] of r.parts.entries()) {
    const m = r.meshes[i];
    if (!m.pos.length) continue;
    const solids = solidsOf(p, m, size);
    const part = a.add(p.id, {
      name: p.name, does: p.does, without: p.without, made: null, seen: p.seen, sure: p.sure, copies: Math.max(1, p.copies.length),
      label: 3, moves: p.moves, solids,
    });
    part.motion = p.motion;
  }
  a.centre = r.centre;
  for (const [k, aspect] of [['wide', 1.6], ['tall', 0.62]]) views[k].apart = bestView(a, r.axis, aspect);
  const has = a.parts.some((p) => p.motion.kind !== 'none');
  a.runs = has;
  const q = new THREE.Quaternion(), ax = new THREE.Vector3(), o = new THREE.Vector3();
  // Sliding and swinging only mean something near where the part belongs, so
  // they fade as the object comes apart. Spinning parts keep spinning.
  const near = () => 1 - smooth(a.explode / 0.35);
  /** s.cycle: how many cycles the mechanism has run. */
  a.pose = (s = {}) => {
    const c = s.cycle ?? 0;
    for (const p of a.parts) {
      const m = p.motion;
      if (m.kind === 'none') continue;
      ax.set(...m.axis); o.set(...m.through);
      // slide and swing go out by the full amount and back; phase shifts the start
      const wave = (Math.cos(m.phase * Math.PI * 2) - Math.cos((c + m.phase) * Math.PI * 2)) / 2 * near();
      if (m.kind === 'slide') { p.inner.position.copy(ax).multiplyScalar(m.amount * wave); continue; }
      q.setFromAxisAngle(ax, m.kind === 'spin' ? m.amount * c * Math.PI * 2 : rad(m.amount) * wave);
      p.inner.quaternion.copy(q);
      p.inner.position.copy(o).applyQuaternion(q).multiplyScalar(-1).add(o);
    }
  };
  a.state = { cycle: 0 };
  return a;
}

/** Shows parts one by one while the list is still being written. */
export function draft(onChange) {
  let a = null, queue = Promise.resolve();
  const boxes = [];
  return {
    add(raw) {
      queue = queue.then(async () => {
        const { part: p, mesh: m } = await run({ kind: 'part', raw, detail: 0.5 });
        if (!p || !m.pos.length) return;
        const first = !a;
        if (first) {
          a = new Assembly({ id: 'draft', name: '', look: { ...backdrop('#33506b'), glow: '#ffd23e', section: '#f0653a', scale: 100 }, views: { wide: { together: [-0.5, 0.35, 0], apart: [-0.5, 0.35, 0] } }, cutPlane: null });
          a.pose = () => {}; a.state = { cycle: 0 }; a.runs = false;
        }
        const part = a.add(`${boxes.length}-${p.id}`, { name: p.name, does: '', label: 3, copies: Math.max(1, p.copies.length), moves: [], solids: solidsOf(p, m, a.look.scale) });
        boxes.push(part.box);
        const all = boxes.reduce((b, x) => b.union(x), new THREE.Box3());
        a.look.scale = Math.max(...all.getSize(new THREE.Vector3()).toArray());
        onChange(a, first);
      }).catch(() => {}); // a sketch may miss a part; the finished build will not
    },
  };
}
