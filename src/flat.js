// For browsers that cannot draw in 3D: the same objects as ready-made pictures,
// taken with tools/stills.mjs. The slider steps through them.
import { OBJECTS } from './objects/index.js';
import { about } from './ui/about.js';
import { chip } from './ui/chip.js';

const $ = (id) => document.getElementById(id);
const img = $('photo'), range = $('explode');
let now, frames = [], raf = 0;
img.id = 'flat'; img.hidden = false;

function show(i) {
  const f = frames[Math.round(i)];
  if (f?.complete && img.src !== f.src) img.src = f.src;
  const e = i / (frames.length - 1);
  range.value = Math.round(e * 1000); range.style.setProperty('--v', `${e * 100}%`);
}

function play() {
  cancelAnimationFrame(raf);
  const t0 = performance.now() + 700, go = (t) => { const k = Math.min(1, Math.max(0, (t - t0) / 1900)); show((k * k * (3 - 2 * k)) * (frames.length - 1)); if (k < 1) raf = requestAnimationFrame(go); };
  raf = requestAnimationFrame(go);
}

async function open(o) {
  now = o;
  const s = await (await fetch(`docs/stills/${o.id}.json`)).json(), r = document.documentElement.style;
  if (now !== o) return;
  r.setProperty('--top', s.look.top); r.setProperty('--low', s.look.low); r.setProperty('--glow', s.look.glow);
  img.alt = `${o.name}, drawn with its parts pulled apart: ${s.parts.join(', ')}.`;
  $('name').textContent = o.name; $('sum').textContent = `${s.pieces} parts.`;
  frames = Array.from({ length: s.frames }, (_, i) => { const f = new Image(); f.src = `docs/stills/${o.id}-${i}.webp`; return f; });
  $('picker').replaceChildren(...OBJECTS.map((x) => { const b = chip(x, x === now); b.onclick = () => open(x); return b; }));
  await frames[0].decode().catch(() => {});
  if (now !== o) return;
  img.src = frames[0].src; show(0); play();
}

const why = () => { const t = $('tip'); t.textContent = 'Your own photos need a browser that can draw in 3D (WebGL 2). This one cannot, so here are pictures of the examples.'; t.hidden = false; setTimeout(() => { t.hidden = true; }, 7000); };
range.addEventListener('input', () => { cancelAnimationFrame(raf); show((range.value / 1000) * (frames.length - 1)); });
$('shoot').onclick = why; $('choose').onclick = why;
about(); why();
open(OBJECTS.find((o) => o.id === location.hash.slice(1)) ?? OBJECTS[0]);
