// Renders an object to a PNG without a browser, for checking how it looks.
//   node tools/render.mjs watch --e 0,0.5,1 --size 1440x900 --out out/watch.png
import { createCanvas } from 'gl';
import sharp from 'sharp';
import * as THREE from 'three';
import { Stage } from '../src/viewer/stage.js';
import { load, view } from '../src/viewer/view.js';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1]; };
const id = args[0] ?? 'watch';
const [W, H] = opt('size', '1440x900').split('x').map(Number);
const out = opt('out', `out/${id.split('/').pop().replace('.json', '')}.png`);
mkdirSync(dirname(out), { recursive: true });

const canvas = createCanvas(W, H);
canvas.addEventListener ??= () => {};
const context = canvas.getContext('webgl2', { alpha: false, antialias: false });
const stage = new Stage(canvas, { context, quality: opt('quality', 'high') });
stage.setSize(W, H);

console.time('build');
let obj;
if (id.endsWith('.json')) {
  const { readFileSync } = await import('node:fs');
  const { buildFromSpec } = await import('../src/photo/build.js');
  obj = await buildFromSpec(JSON.parse(readFileSync(id, 'utf8')), { detail: Number(opt('detail', 1)) });
  console.log(obj.parts.length, 'parts,', obj.pieces, 'pieces'); console.log('fixes:', obj.fixes); console.log('issues:', obj.issues);
} else obj = await load(id);
console.timeEnd('build');
stage.scene.add(obj.root);
stage.setLook(obj.look);

for (const h of opt('hide', '').split(',').filter(Boolean)) obj.get(h).outer.visible = false;
const list = opt('e', '0').split(',').map(Number);
for (const [i, e] of list.entries()) {
  const t0 = performance.now();
  obj.pose(obj.state ? { ...obj.state, ...JSON.parse(opt('state', '{}')) } : JSON.parse(opt('state', '{}')));
  const focus = opt('focus', null);
  view(stage, obj, { explode: e, cut: opt('cut', null) !== null ? Number(opt('cut')) : 0, focus,
    yaw: opt('yaw') !== undefined ? Number(opt('yaw')) : undefined, pitch: opt('pitch') !== undefined ? Number(opt('pitch')) : undefined,
    zoom: Number(opt('zoom', 1)) });
  stage.draw(obj.root);
  const px = new Uint8Array(W * H * 4);
  context.bindFramebuffer(context.FRAMEBUFFER, null);
  context.readPixels(0, 0, W, H, context.RGBA, context.UNSIGNED_BYTE, px);
  const file = list.length > 1 ? out.replace(/\.png$/, `-${i}.png`) : out;
  await sharp(px, { raw: { width: W, height: H, channels: 4 } }).flip().removeAlpha().png().toFile(file);
  console.log(file, `${(performance.now() - t0).toFixed(0)} ms, ${stage.renderer.info.render.triangles} tris, ${stage.renderer.info.render.calls} calls`);
}
process.exit(0);
