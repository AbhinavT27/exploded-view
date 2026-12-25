// Takes the pictures the page shows where 3D is not available.
//   node tools/stills.mjs [id ...]
import { createCanvas } from 'gl';
import sharp from 'sharp';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Stage } from '../src/viewer/stage.js';
import { load, view } from '../src/viewer/view.js';
import { buildFromSpec } from '../src/photo/build.js';
import { OBJECTS } from '../src/objects/index.js';

const W = 1200, H = 840, N = 13, dir = 'docs/stills';
mkdirSync(dir, { recursive: true });
const only = process.argv.slice(2);
for (const o of OBJECTS.filter((x) => !only.length || only.includes(x.id))) {
  const canvas = createCanvas(W, H), gl = canvas.getContext('webgl2', { alpha: true, antialias: false });
  canvas.addEventListener ??= () => {};
  const stage = new Stage(canvas, { context: gl, quality: 'high' });
  stage.setSize(W, H);
  const obj = o.photo ? await buildFromSpec(JSON.parse(readFileSync(`examples/${o.id}.json`, 'utf8'))) : await load(o.id);
  stage.scene.add(obj.root); stage.setLook(obj.look);
  for (let i = 0; i < N; i++) {
    obj.pose(obj.state ?? {});
    view(stage, obj, { explode: i / (N - 1) });
    stage.draw(obj.root);
    const px = new Uint8Array(W * H * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    await sharp(px, { raw: { width: W, height: H, channels: 4 } }).flip().removeAlpha().webp({ quality: 80 }).toFile(`${dir}/${o.id}-${i}.webp`);
  }
  const { top, low, glow } = obj.look;
  writeFileSync(`${dir}/${o.id}.json`, JSON.stringify({ frames: N, pieces: obj.pieces, look: { top, low, glow: glow ?? '#ffd23e' }, parts: obj.parts.map((p) => p.name) }) + '\n');
  console.log(o.id, 'done');
}
process.exit(0);
