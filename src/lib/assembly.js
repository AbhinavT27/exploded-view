// An Assembly is a set of parts. Each part has a home position (where it sits
// when the object is together), a take-apart path, and optionally a motion
// that the mechanism drives whether or not the object is apart.
import * as THREE from 'three';
import { shadowMaterial } from './materials.js';

const clamp01 = (x) => Math.max(0, Math.min(1, x));
export const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };

export class Part {
  constructor(id, o) {
    Object.assign(this, { label: 1, cut: true, copies: 1, ...o, id });
    // moves: [{ by: [x, y, z], t: [start, end] }]
    this.moves = (o.moves ?? []).map((m) => ({ by: new THREE.Vector3(...m.by), t: m.t ?? [0, 1] }));
    this.outer = new THREE.Group();
    this.inner = new THREE.Group();
    this.outer.add(this.inner);
    this.outer.name = id;
    this.meshes = [];
    this.uniforms = [];
    for (const [make, geometry, opt] of o.solids) {
      const mat = make();
      const mesh = opt?.instances
        ? new THREE.InstancedMesh(geometry, mat, opt.instances)
        : new THREE.Mesh(geometry, mat);
      if (opt?.instances) mesh.frustumCulled = false;
      mesh.castShadow = !mat.transparent;
      mesh.receiveShadow = !mat.transparent;
      mesh.customDepthMaterial = shadowMaterial(mat.userData.u);
      mesh.userData.part = this;
      if (mat.transparent) mesh.renderOrder = 5;
      this.meshes.push(mesh);
      this.uniforms.push(mat.userData.u);
      this.inner.add(mesh);
    }
    this.shift = this.outer.position;
    this.dim = 0; this.hi = 0;
  }

  /** World offset at explode amount e, 0 = together, 1 = fully apart. */
  offset(e, out = new THREE.Vector3()) {
    out.set(0, 0, 0);
    for (const m of this.moves) out.addScaledVector(m.by, smooth((e - m.t[0]) / (m.t[1] - m.t[0])));
    return out;
  }

  /** Bounding box of the part in its home position, without motion. */
  get box() {
    if (!this._box) {
      this._box = new THREE.Box3();
      for (const m of this.meshes) {
        if (m.isInstancedMesh) { m.computeBoundingBox(); this._box.union(m.boundingBox); continue; }
        m.geometry.computeBoundingBox();
        this._box.union(m.geometry.boundingBox);
      }
      if (this.homeMatrix) this._box.applyMatrix4(this.homeMatrix);
    }
    return this._box;
  }

  /** Middle of the part where it is right now, motion included. */
  middle(out = new THREE.Vector3()) {
    if (!this._mid) {
      const b = new THREE.Box3();
      for (const m of this.meshes) { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); b.union(m.isInstancedMesh ? m.boundingBox ?? m.geometry.boundingBox : m.geometry.boundingBox); }
      this._mid = b.getCenter(new THREE.Vector3());
    }
    this.inner.updateMatrix();
    return out.copy(this._mid).applyMatrix4(this.inner.matrix).add(this.outer.position);
  }

  /** The outermost points of the part in 26 directions: a tight stand-in for
   *  its outline when framing the picture. */
  get rim() {
    if (!this._rim) {
      const dirs = [];
      for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) if (x || y || z) dirs.push([x, y, z, -Infinity, 0, 0, 0]);
      for (const m of this.meshes) {
        if (m.isInstancedMesh) { const { min, max } = this.box; return (this._rim = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z))); }
        const a = m.geometry.attributes.position.array, step = 3 * Math.max(1, Math.floor(a.length / 9000));
        for (let i = 0; i < a.length; i += step) for (const d of dirs) {
          const k = a[i] * d[0] + a[i + 1] * d[1] + a[i + 2] * d[2];
          if (k > d[3]) { d[3] = k; d[4] = a[i]; d[5] = a[i + 1]; d[6] = a[i + 2]; }
        }
      }
      this._rim = dirs.map((d) => new THREE.Vector3(d[4], d[5], d[6]));
      if (this.homeMatrix) for (const p of this._rim) p.applyMatrix4(this.homeMatrix);
    }
    return this._rim;
  }
}

export class Assembly {
  constructor(info) {
    Object.assign(this, info);
    this.parts = [];
    this.byId = new Map();
    this.root = new THREE.Group();
    this.explode = 0;
  }

  add(id, o) {
    if (this.byId.has(id)) throw new Error(`duplicate part ${id}`);
    const p = new Part(id, o);
    this.parts.push(p);
    this.byId.set(id, p);
    this.root.add(p.outer);
    return p;
  }

  get(id) { return this.byId.get(id); }

  setExplode(e) {
    this.explode = e;
    for (const p of this.parts) p.offset(e, p.outer.position);
  }

  /** Number of separate physical pieces, counting copies drawn as one part. */
  get pieces() { return this.parts.reduce((n, p) => n + p.copies, 0); }

  dispose() {
    for (const p of this.parts) for (const m of p.meshes) { m.geometry.dispose(); m.material.dispose(); }
  }
}
