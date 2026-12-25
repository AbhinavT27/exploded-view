import { Viewer } from './viewer/viewer.js';
import { Labels } from './ui/labels.js';
import { OBJECTS, WATCH_STEPS } from './objects/index.js';
import { buildFromSpec, backdrop, draft } from './photo/build.js';
import { Conversation, Friendly, prepare, revise } from './photo/ask.js';
import { pack, unpack, remember, remembered, keys } from './ui/store.js';
import { Tick } from './ui/sound.js';

const $ = (id) => document.getElementById(id);
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const phone = () => innerWidth <= 860;
const wait = (ms) => new Promise((r) => setTimeout(r, still ? 0 : ms));

let viewer;
try { viewer = new Viewer($('view'), { still }); } catch (e) {
  console.error(e); $('tip').textContent = 'This browser cannot draw in 3D here. The page needs WebGL 2, which most phones and computers have switched on.'; $('tip').hidden = false;
  throw e;
}
const labels = new Labels($('labels'), $('lines'), viewer, (p) => read(p));
const tick = new Tick();
let now = null; // { id, name, obj, spec, photo }
let ticket = 0; // goes up whenever something new is opened; stale work checks it

// ---------------------------------------------------------------- layout
function pads() {
  viewer.pad = phone()
    ? { l: 18, r: 18, t: 64, b: 322 + 14 }
    : { l: parseInt(getComputedStyle(document.documentElement).getPropertyValue('--side'), 10) + 34, r: 40, t: 84, b: 124 };
  viewer.dirty = true;
}
addEventListener('resize', pads);
addEventListener('unhandledrejection', (ev) => console.error(ev.reason));
pads();

// ---------------------------------------------------------------- showing an object
function paint(look) {
  const r = document.documentElement.style;
  r.setProperty('--top', look.top); r.setProperty('--low', look.low); r.setProperty('--glow', look.glow);
  document.querySelector('meta[name=theme-color]').content = look.top;
}

const sum = (o) => {
  const n = o.obj.pieces, guess = o.obj.parts.filter((p) => p.seen === false).length;
  return o.spec ? `${n} parts. ${guess ? `${guess} of them are an informed guess.` : ''}` : `${n} parts. ${o.sum ?? ''}`;
};

function present(o, { e = 0 } = {}) {
  const old = viewer.show(o.obj, { e });
  if (old && old !== o.obj) old.dispose();
  now = o;
  paint(o.obj.look);
  labels.reset(o.obj);
  $('name').textContent = o.name; $('sum').textContent = sum(o);
  slider(e); actions(); section('home'); picker();
  if (o.id === 'watch') setClock(o.obj);
}

/** Set the hands to the visitor's own time. */
function setClock(a) {
  const d = new Date(), TAU = Math.PI * 2, s = d.getSeconds() + d.getMilliseconds() / 1000, m = d.getMinutes() + s / 60;
  a.state = { t: 0, hand: (-m / 60) * TAU, sec: (-s / 60) * TAU, wind: a.state.wind };
  a.pose(a.state);
  a.state.hourOffset = (-((d.getHours() % 12) + m / 60) / 12) * TAU - a.live.hour;
}

async function open(id, { quick = false } = {}) {
  const item = OBJECTS.find((o) => o.id === id) ?? OBJECTS[0], my = ++ticket;
  closeCard(true);
  history.replaceState(null, '', item.id === 'watch' ? location.pathname : `#${item.id}`);
  if (!item.photo) {
    const obj = await item.load();
    if (my !== ticket) return;
    hidePhoto();
    present({ ...item, obj });
    await wait(quick ? 500 : 900);
    if (my === ticket) viewer.explode(1, 2.1);
    return;
  }
  const spec = await (await fetch(`examples/${item.id}.json`)).json();
  if (my !== ticket) return;
  await reveal({ id: item.id, name: item.name, spec, photo: `examples/${item.id}.jpg` }, my);
}

/** Photo first, then the model in the same place, then take it apart. */
async function reveal(o, my) {
  const look = { ...backdrop(o.spec.backdrop), glow: '#ffd23e' };
  labels.reset(null); $('name').textContent = o.name; $('sum').textContent = 'Building it from the photo';
  const img = o.photo ? await showPhoto(o.photo) : null;
  if (my !== ticket) return;
  paint(look);
  if (viewer.obj) viewer.obj.root.visible = false;
  viewer.dirty = true;
  let obj;
  const [built] = await Promise.all([buildFromSpec(o.spec, { detail: phone() ? 0.72 : 1 }), wait(o.photo ? 1000 : 0)]);
  obj = built;
  if (my !== ticket) { obj.dispose(); return; }
  o.obj = obj;
  present(o);
  await frames(3);
  if (img) await matchPhoto(img, o.spec);
  if (my !== ticket) return;
  await wait(650);
  if (my === ticket && viewer.eTo === 0) viewer.explode(1, 2.3);
}
const frames = async (n) => { for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r)); };

// ---------------------------------------------------------------- the photo itself
const photo = $('photo');
function showPhoto(src) {
  return new Promise((done) => {
    photo.getAnimations().forEach((a) => a.cancel());
    photo.onload = () => {
      photo.hidden = false;
      const { l, r, t, b } = viewer.pad, W = viewer.w - l - r, H = viewer.h - t - b, k = Math.min(W / photo.naturalWidth, H / photo.naturalHeight);
      photo.style.width = `${photo.naturalWidth}px`;
      photo.style.transform = place(l + (W - photo.naturalWidth * k) / 2, t + (H - photo.naturalHeight * k) / 2, k);
      photo.animate([{ opacity: 0 }, { opacity: 1 }], { duration: still ? 0 : 260 });
      photo.style.opacity = 1;
      done(photo);
    };
    photo.onerror = () => done(null);
    photo.src = src;
  });
}
const place = (x, y, k) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${k.toFixed(5)})`;
const hidePhoto = () => { photo.hidden = true; photo.getAnimations().forEach((a) => a.cancel()); };

/** Where the photo has to sit so that the object in it covers the model. */
function overModel(img, spec) {
  const b = viewer.bounds(), [x0, y0, x1, y1] = boxOf(spec, img);
  const k = Math.sqrt(((b.x1 - b.x0) * (b.y1 - b.y0)) / ((x1 - x0) * (y1 - y0)));
  return place((b.x0 + b.x1) / 2 - ((x0 + x1) / 2) * k, (b.y0 + b.y1) / 2 - ((y0 + y1) / 2) * k, k);
}
function boxOf(spec, img) {
  const b = spec.box, W = img.naturalWidth, H = img.naturalHeight;
  return Array.isArray(b) && b.length === 4 && b[2] - b[0] > W * 0.04 && b[3] - b[1] > H * 0.04 && b[2] <= W * 1.05 && b[3] <= H * 1.05 ? b : [W * 0.1, H * 0.1, W * 0.9, H * 0.9];
}

async function matchPhoto(img, spec) {
  const to = overModel(img, spec);
  await img.animate([{ transform: img.style.transform }, { transform: to }], { duration: still ? 0 : 620, easing: 'cubic-bezier(.5,0,.2,1)', fill: 'forwards' }).finished.catch(() => {});
  img.style.transform = to;
  await img.animate([{ opacity: 1 }, { opacity: 0 }], { duration: still ? 0 : 700, easing: 'ease-in-out', fill: 'forwards' }).finished.catch(() => {});
  hidePhoto();
}

let comparing = false;
async function compare() {
  if (comparing || !now?.photo) return;
  comparing = true;
  const o = now, back = viewer.eTo;
  closeCard(true); labels.on = false;
  viewer.recentre(); viewer.explode(0, 0.9); await wait(1150); await frames(4);
  const img = now === o ? await showPhoto(o.photo) : null;
  if (img && now === o) {
    img.getAnimations().forEach((a) => a.cancel());
    img.style.transform = overModel(img, o.spec);
    await img.animate([{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 1, offset: 0.62 }, { opacity: 0 }], { duration: 3400, easing: 'linear' }).finished.catch(() => {});
    if (now === o) { hidePhoto(); viewer.explode(back, 1.3); }
  }
  labels.on = true; comparing = false;
}

// ---------------------------------------------------------------- picker, slider, buttons
const icon = '<svg viewBox="0 0 26 26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="13" cy="13" r="7.6"/><path d="M13 8.6V13l2.8 1.8M10 5.8 10.6 2h4.8l.6 3.8M10 20.2l.6 3.8h4.8l.6-3.8"/></svg>';
function picker() {
  const mine = remembered();
  $('picker').replaceChildren(...[...mine.map((m) => ({ ...m, mine: true })), ...OBJECTS].map((o) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pick'; b.setAttribute('role', 'listitem');
    if (now?.id === o.id) b.setAttribute('aria-current', 'true');
    if (o.photo) { const i = new Image(); i.src = o.mine ? o.thumb : `examples/${o.id}.jpg`; i.alt = ''; i.loading = 'lazy'; b.append(i); } else { const i = document.createElement('i'); i.style.setProperty('--tint', o.tint); i.innerHTML = icon; b.append(i); }
    const s = document.createElement('span'); s.textContent = o.name; b.append(s);
    b.addEventListener('click', () => { if (now?.id === o.id) return; if (o.mine) openMine(o); else open(o.id, { quick: true }); });
    return b;
  }));
}

async function openMine(o) {
  const my = ++ticket;
  closeCard(true); history.replaceState(null, '', location.pathname);
  await reveal({ id: o.id, name: o.name, spec: o.spec, photo: o.thumb, mine: true, small: true }, my).catch((e) => tip(e.message));
}

const range = $('explode');
function slider(e) { range.value = Math.round(e * 1000); range.style.setProperty('--v', `${e * 100}%`); range.setAttribute('aria-valuetext', `${Math.round(e * 100)}% apart`); }
range.addEventListener('input', () => { viewer.setExplode(range.value / 1000); slider(viewer.e); });
viewer.onExplode = slider;

function actions() {
  const list = [], a = now.obj;
  const add = (text, act, { on, wide } = {}) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = text;
    if (on !== undefined) b.setAttribute('aria-pressed', on);
    if (wide) b.className = 'wide-only';
    b.addEventListener('click', () => act(b)); list.push(b); return b;
  };
  if (now.id === 'watch') {
    add('How it runs', () => walk(0));
    add('Slow motion', (b) => { const on = b.getAttribute('aria-pressed') !== 'true'; viewer.speed = on ? 0.06 : 1; b.setAttribute('aria-pressed', on); if (!on) setClock(a); }, { on: viewer.speed < 1 });
    add('Sound', (b) => { tick.on = !tick.on; b.setAttribute('aria-pressed', tick.on); }, { on: tick.on, wide: true });
  } else {
    if (a.runs) add('Run it', (b) => { viewer.running = !viewer.running; b.setAttribute('aria-pressed', viewer.running); if (!viewer.running) { a.state.cycle = 0; } viewer.dirty = true; }, { on: viewer.running });
    if (now.photo) add('Compare with photo', compare, { wide: true });
    if (now.mine) add('Copy link', share);
  }
  $('actions').replaceChildren(...list);
}

async function share() {
  const url = `${location.origin}${location.pathname}#x=${await pack(now.spec)}`;
  try { await navigator.clipboard.writeText(url); tip('Link copied. It holds the parts list, not your photo.'); } catch { prompt('Copy this link', url); }
}

let tipTimer;
function tip(text) { const t = $('tip'); t.textContent = text; t.hidden = false; clearTimeout(tipTimer); tipTimer = setTimeout(() => { t.hidden = true; }, 5200); }

// ---------------------------------------------------------------- reading about parts
function section(id) {
  for (const s of ['home', 'work', 'card']) $(s).hidden = s !== id;
  document.body.classList.toggle('reading', id === 'card'); document.body.classList.toggle('working', id === 'work');
}
/** Parts in the order they sit along the object once apart. */
function inOrder() {
  const a = now.obj, axis = [0, 1, 2].map((k) => a.parts.reduce((s, p) => s + Math.abs(p.moves.reduce((t, m) => t + m.by.getComponent(k), 0)), 0));
  const k = axis.indexOf(Math.max(...axis)), at = (p) => (p.box.min.getComponent(k) + p.box.max.getComponent(k)) / 2 + p.moves.reduce((t, m) => t + m.by.getComponent(k), 0);
  return a.parts.slice().sort((p, q) => at(q) - at(p));
}
let reading = null; // { list, i } or { walk, i }

function read(p, list) {
  if (!p || !now) return;
  list ??= inOrder();
  const i = list.indexOf(p); reading = { list, i };
  if (viewer.eTo < 0.4) viewer.explode(1, 1.1);
  viewer.look([p]); viewer.lit = null;
  fill({ tag: p.seen === undefined ? (p.group ?? '') : p.seen ? 'In the photo' : `Informed guess, ${p.sure}% sure`, name: p.copies > 1 ? `${p.name} ×${p.copies}` : p.name, does: p.does, without: p.without, facts: p.made ? [['Made of', p.made]] : [], count: `${i + 1} of ${list.length}` });
}

function walk(i) {
  const s = WATCH_STEPS[i], a = now.obj; reading = { walk: true, i };
  if (viewer.eTo < 0.4) viewer.explode(1, 1.1);
  viewer.look(s.show.map((id) => a.get(id)));
  viewer.speed = s.slow ? 0.08 : 1;
  if (!s.slow) setClock(a);
  fill({ tag: 'How it runs', name: s.title, does: s.text, count: `${i + 1} of ${WATCH_STEPS.length}` });
}

function fill({ tag, name, does, without, facts = [], count }) {
  section('card');
  $('card-tag').textContent = tag; $('card-tag').hidden = !tag;
  $('card-name').textContent = name; $('card-does').textContent = does ?? '';
  const w = $('card-without'); w.hidden = !without; w.textContent = without ? `Without it, ${without.replace(/^without it,?\s*/i, '').replace(/\.?$/, '.')}` : '';
  $('card-facts').replaceChildren(...facts.flatMap(([k, v]) => { const a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = v; return [a, b]; }));
  $('card-count').textContent = count; $('card').scrollTop = 0;
}

function step(d) {
  if (!reading) return;
  const n = reading.walk ? WATCH_STEPS.length : reading.list.length, i = (reading.i + d + n) % n;
  if (reading.walk) walk(i); else read(reading.list[i], reading.list);
}
function closeCard(quiet) {
  if (!reading) return;
  const slow = reading.walk && viewer.speed < 1;
  reading = null; viewer.look(null); section('home');
  if (slow) { viewer.speed = 1; if (now?.id === 'watch') setClock(now.obj); }
  if (now && !quiet) actions();
}
$('card-prev').onclick = () => step(-1); $('card-next').onclick = () => step(1); $('card-close').onclick = () => closeCard();
viewer.onPick = (p) => { if (p) read(p); else closeCard(); };
viewer.onHover = (p) => { if (viewer.lit !== p) { viewer.lit = p; viewer.dirty = true; } $('view').classList.toggle('over', !!p); };
addEventListener('keydown', (ev) => {
  if (document.querySelector('dialog[open]') || ev.target.matches('input:not([type=range])') || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  if (ev.key === 'Escape') closeCard();
  else if (ev.target === range) return;
  else if (ev.key === 'ArrowRight') { if (reading) step(1); else if (now && ev.target === $('view')) read(inOrder()[0]); } else if (ev.key === 'ArrowLeft') step(-1);
  else if (ev.key === ' ' && ev.target === $('view')) { ev.preventDefault(); viewer.explode(viewer.eTo > 0.5 ? 0 : 1); }
});

let beat = null;
viewer.onFrame = (dt) => {
  labels.frame(dt);
  if (now?.id === 'watch') { const n = Math.floor(now.obj.state.t * 5); if (beat !== null && n !== beat && viewer.speed === 1) tick.play(n % 2); beat = n; }
};

// ---------------------------------------------------------------- taking a photo
let shot = null, stop = null;

async function take(file) {
  if (!file) return;
  try {
    if (/json$/i.test(file.name ?? '') || file.type === 'application/json') { const spec = JSON.parse(await file.text()); const my = ++ticket; closeCard(true); await reveal({ id: 'shared', name: clean(spec.object), spec, mine: true }, my); return; }
    shot = await prepare(file);
  } catch (e) { tip(e instanceof Friendly ? e.message : 'That file could not be opened.'); return; }
  $('ask-photo').src = shot.url; $('ask-error').hidden = true;
  const k = keys.get(); $('key').value = k.key ?? ''; $('keep').checked = k.kept;
  $('ask').showModal();
  if (!k.key) $('key').focus(); else $('ask-go').focus();
}
const clean = (s) => String(s || 'Your object').slice(0, 60);

$('choose').onclick = () => $('file').click();
$('file').onchange = (ev) => { take(ev.target.files[0]); ev.target.value = ''; };
$('snap').onchange = (ev) => { take(ev.target.files[0]); ev.target.value = ''; };
$('shoot').onclick = async () => {
  // phones have a better camera screen than a web page can offer
  if (matchMedia('(pointer: coarse)').matches) { $('snap').click(); return; }
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, facingMode: 'environment' } });
    $('video').srcObject = s; $('camera').showModal();
  } catch { tip('No camera to use here. Choose a picture instead.'); $('file').click(); }
};
const cameraOff = () => { $('video').srcObject?.getTracks().forEach((t) => t.stop()); $('video').srcObject = null; if ($('camera').open) $('camera').close(); };
$('camera').addEventListener('close', cameraOff); $('camera-close').onclick = cameraOff;
$('camera-snap').onclick = () => {
  const v = $('video'), c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext('2d').drawImage(v, 0, 0);
  c.toBlob((b) => { cameraOff(); take(new File([b], 'photo.jpg', { type: 'image/jpeg' })); }, 'image/jpeg', 0.92);
};
addEventListener('paste', (ev) => { const f = [...(ev.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/')); if (f) take(f); });
let over = 0;
addEventListener('dragenter', (ev) => { ev.preventDefault(); if (ev.dataTransfer?.types.includes('Files')) { over++; document.body.classList.add('drop'); } });
addEventListener('dragover', (ev) => ev.preventDefault());
addEventListener('dragleave', () => { if (--over <= 0) { over = 0; document.body.classList.remove('drop'); } });
addEventListener('drop', (ev) => { ev.preventDefault(); over = 0; document.body.classList.remove('drop'); take(ev.dataTransfer.files[0]); });

$('ask-cancel').onclick = () => $('ask').close();
$('ask').querySelector('form').addEventListener('submit', (ev) => { ev.preventDefault(); $('ask-go').click(); });
$('ask-go').onclick = () => {
  const key = $('key').value.trim();
  if (!/^sk-ant-[\w-]{20,}$/.test(key)) { $('ask-error').textContent = key ? 'That does not look like an Anthropic key. They start with sk-ant-.' : 'Paste your key first.'; $('ask-error').hidden = false; $('key').focus(); return; }
  keys.set(key, $('keep').checked);
  $('ask').close();
  dissect(key, shot);
};
$('work-stop').onclick = () => stop?.abort();

/** The whole journey of one photo. */
async function dissect(key, image) {
  const my = ++ticket;
  stop = new AbortController();
  const { signal } = stop;
  closeCard(true); section('work');
  $('work-title').textContent = 'Looking at your photo'; $('work-line').textContent = 'Working out what it is and what is inside.'; $('work-parts').replaceChildren();
  $('name').textContent = 'Your photo'; $('sum').textContent = ''; $('actions').replaceChildren(); labels.reset(null); slider(0);
  if (viewer.obj) viewer.obj.root.visible = false;
  now = null; viewer.dirty = true;
  const img = await showPhoto(image.url);
  const talk = new Conversation(key, image);
  const live = (title) => { if (my === ticket) $('work-line').textContent = title; };
  let count = 0;
  const sketch = draft((obj, first) => { // parts appear in 3D while Opus is still writing
    if (my !== ticket || signal.aborted) return;
    if (first) { img?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: still ? 0 : 500, fill: 'forwards' }); viewer.show(obj)?.dispose(); paint(obj.look); $('work-title').textContent = 'Building it'; }
    viewer.dirty = true;
  });
  try {
    const spec = await talk.look({
      signal, onTitle: live,
      onPart: (raw) => {
        if (my !== ticket) return;
        const li = document.createElement('li'); li.textContent = String(raw.name ?? '').slice(0, 60); if (!raw.seen) li.dataset.guess = '';
        $('work-parts').append(li); $('work').scrollTop = 1e6;
        $('work-title').textContent = `${++count} parts so far`;
        sketch.add(raw);
      },
    });
    if (my !== ticket) return;
    if (spec.status !== 'ok') throw new Friendly(spec.message || 'There was nothing to take apart in that photo.', spec.status);
    spec.object = clean(spec.object);
    $('work-title').textContent = spec.object; live('Checking that every part fits');
    const detail = phone() ? 0.72 : 1;
    let final = spec, obj = await buildFromSpec(spec, { detail, onStep: live });
    if (my !== ticket || signal.aborted) return;
    remember({ id: `mine-${Date.now()}`, name: spec.object, spec, thumb: await thumb(image.url, spec) });

    // second look: compare the model with the photo from the same angle
    live('Comparing it with your photo');
    try {
      viewer.show(obj)?.dispose(); await frames(4);
      const seen = await picture(obj);
      const review = await talk.check(seen, obj.issues, { signal, onTitle: live });
      if (my !== ticket) return;
      const r = revise(spec, review);
      if (r.changed || review.camera) {
        live(r.changed ? `Correcting ${r.changed} ${r.changed === 1 ? 'part' : 'parts'}` : 'Lining it up');
        const better = await buildFromSpec(r.spec, { detail, onStep: live });
        obj = better; final = r.spec;
      }
    } catch (e) { if (e.kind === 'stopped' || signal.aborted) tip('Stopped before the second look, so this is the first try.'); else tip('The second look did not finish, so this is the first try.'); }
    if (my !== ticket) return;
    const me = remember({ id: remembered()[0].id, name: spec.object, spec: final, thumb: remembered()[0].thumb });
    await showPhoto(image.url);
    present({ id: me.id, name: spec.object, spec: final, photo: image.url, obj, mine: true });
    await frames(3); await matchPhoto(photo, final); await wait(600);
    if (my === ticket) { viewer.explode(1, 2.4); tip(final.inside_note || 'The inside is an informed guess.'); }
  } catch (e) {
    if (my !== ticket) return;
    const kind = e.kind ?? 'other', said = e instanceof Friendly ? e.message : e.message === 'empty' ? 'There was not enough to build from. Try a clearer photo.' : 'Something went wrong while building it. Try again.';
    if (!(e instanceof Friendly)) console.error(e);
    hidePhoto(); section('home');
    if (kind === 'key') { $('ask-error').textContent = said; $('ask-error').hidden = false; $('ask').showModal(); $('key').select(); } else if (kind !== 'stopped') tip(said);
    open('watch', { quick: true });
  } finally { if (stop?.signal === signal) stop = null; }
}

/** The model as Opus will see it: together, from the photo's angle. */
async function picture(obj) {
  const pad = viewer.pad; viewer.pad = { l: 40, r: 40, t: 40, b: 40 };
  viewer.setExplode(0); viewer.cam = null; viewer.dirty = true;
  viewer.cam = viewer.goal(0); viewer.render();
  const c = document.createElement('canvas'), k = Math.min(1, 1100 / Math.max(viewer.w, viewer.h));
  c.width = Math.round(viewer.w * k); c.height = Math.round(viewer.h * k);
  c.getContext('2d').drawImage($('view'), 0, 0, c.width, c.height);
  viewer.pad = pad; viewer.cam = null; viewer.dirty = true;
  return c.toDataURL('image/jpeg', 0.88);
}

/** Small copy of the photo, kept in this browser for the picker. */
function thumb(url) {
  return new Promise((done) => { const i = new Image(); i.onload = () => { const k = 420 / Math.max(i.width, i.height), c = document.createElement('canvas'); c.width = Math.round(i.width * k); c.height = Math.round(i.height * k); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); done(c.toDataURL('image/jpeg', 0.76)); }; i.onerror = () => done(''); i.src = url; });
}

// ---------------------------------------------------------------- about
$('about-open').onclick = () => $('about').showModal();
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (ev) => { if (ev.target === d || ev.target.closest('[data-close]')) d.close(); });
$('credits').append('Example photos, all dedicated to the public domain (CC0) on Wikimedia Commons: ', ...OBJECTS.filter((o) => o.photo).flatMap((o, i, all) => { const a = document.createElement('a'); a.href = o.photo.page; a.rel = 'noopener'; a.textContent = `${o.name.toLowerCase()} by ${o.photo.author}`; return [a, o.photo.note ? ` (${o.photo.note})` : '', i < all.length - 1 ? ', ' : '.']; }));

// ---------------------------------------------------------------- start
picker();
(async () => {
  const h = location.hash.slice(1);
  if (h.startsWith('x=')) {
    try { const spec = await unpack(h.slice(2)); const my = ++ticket; await reveal({ id: 'shared', name: clean(spec.object), spec, mine: true }, my); return; } catch { tip('That link is damaged or incomplete.'); }
  }
  await open(OBJECTS.some((o) => o.id === h) ? h : 'watch');
})().catch((e) => { console.error(e); tip('This browser could not start the 3D view. It needs WebGL 2.'); });
