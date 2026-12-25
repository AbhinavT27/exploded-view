// Camera framing shared by the page and the command-line renderer.
import * as THREE from 'three';
import { shared } from '../lib/materials.js';
import { smooth } from '../lib/assembly.js';
import { basis, corners, direction, frame } from './frame.js';

export { basis, corners, direction, frame };

/** Hand-built objects, for the command-line renderer. */
export const load = async (id) => (await import(`../objects/${id}.js`)).build();

/** Pick the object's camera angles for this explode amount and window shape. */
export function angles(obj, e, aspect) {
  const v = aspect < 0.85 && obj.views.tall ? obj.views.tall : obj.views.wide;
  const k = smooth(Math.min(1, e / 0.75));
  const mix = (a, b) => a + (b - a) * k;
  return { yaw: mix(v.together[0], v.apart[0]), pitch: mix(v.together[1], v.apart[1]), roll: mix(v.together[2] ?? 0, v.apart[2] ?? 0) };
}

export function setCut(obj, amount) {
  // amount 0 = whole, 1 = cut to the middle
  const c = obj.cutPlane;
  if (!c) return;
  shared.uCut.value.set(...c.n, c.from + (c.to - c.from) * amount);
  for (const p of obj.parts) {
    const on = amount > 0.001 && p.cut;
    for (const m of p.meshes) {
      for (const mat of [m.material, m.customDepthMaterial]) {
        const has = !!mat.defines?.EV_CUT;
        if (has === on) continue;
        mat.defines = { ...(mat.defines ?? {}) };
        if (on) mat.defines.EV_CUT = 1; else delete mat.defines.EV_CUT;
        if (mat === m.material) mat.side = on ? THREE.DoubleSide : THREE.FrontSide;
        mat.needsUpdate = true;
      }
    }
  }
}

/** One-shot framing used by the command-line renderer. */
export function view(stage, obj, { explode = 0, cut = 0, focus = null, yaw, pitch, roll, zoom = 1 } = {}) {
  obj.setExplode(explode);
  setCut(obj, cut);
  const a = angles(obj, explode, stage.camera.aspect);
  const dir = direction(yaw ?? a.yaw, pitch ?? a.pitch);
  const parts = focus ? focus.split(',').map((f) => obj.get(f)) : obj.parts;
  for (const p of obj.parts) p.dim = focus && !parts.includes(p) ? 0.86 : 0;
  const f = frame(corners(parts, explode), dir, stage.camera.fov, stage.camera.aspect, { l: 0.05, r: 0.05, t: 0.1, b: 0.1 }, roll ?? a.roll);
  stage.camera.up.copy(basis(dir, roll ?? a.roll).up);
  stage.camera.position.copy(f.target).addScaledVector(dir, f.distance / zoom);
  stage.camera.near = f.distance * 0.02; stage.camera.far = f.distance * 4;
  stage.camera.lookAt(f.target);
  stage.camera.updateProjectionMatrix();
  obj.root.updateMatrixWorld(true);
  const all = new THREE.Box3().setFromPoints(corners(obj.parts, explode));
  const s = all.getBoundingSphere(new THREE.Sphere());
  stage.light(s.center, s.radius);
}
