// Hands the photo to the small server on this computer, which asks Opus 5.6,
// and turns the answer back into a parts list. The API key stays with the
// server. This page never sees it.
const LONG_EDGE = 1568; // enough detail to read a switch or a seam

/** A photo file -> what the page shows and what the API gets. */
export async function prepare(file) {
  if (file.type && !file.type.startsWith('image/')) throw new Friendly('That file is not a picture. A JPG, PNG or WebP works best.');
  let bitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {
    throw new Friendly('This browser could not open that picture. If it is a HEIC photo, take a screenshot of it or export it as a JPG and try again.');
  }
  const k = Math.min(1, LONG_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * k)); canvas.height = Math.max(1, Math.round(bitmap.height * k));
  if (Math.min(canvas.width, canvas.height) < 120) throw new Friendly('That picture is too small to see any detail. Try a bigger one.');
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  // Drawing to a canvas also drops everything hidden in the file, such as
  // where it was taken.
  const url = canvas.toDataURL('image/jpeg', 0.9);
  return { url, width: canvas.width, height: canvas.height };
}

/** An error whose message can be shown to the visitor as it is. */
export class Friendly extends Error {
  constructor(message, kind = 'other') { super(message); this.kind = kind; }
}

/**
 * Picks finished items out of a JSON array while the text is still arriving,
 * so parts can appear one by one.
 */
export function partsReader(onPart) {
  let text = '', at = -1;
  return (delta) => {
    text += delta;
    if (at < 0) { const m = /"parts"\s*:\s*\[/.exec(text); if (!m) return; at = m.index + m[0].length; }
    for (;;) {
      let i = at;
      while (i < text.length && text[i] !== '{') { if (text[i] === ']') return; i++; }
      let depth = 0, quoted = false, j = i;
      for (; j < text.length; j++) {
        const c = text[j];
        if (quoted) { if (c === '\\') j++; else if (c === '"') quoted = false; continue; }
        if (c === '"') quoted = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) break;
      }
      if (j >= text.length) return;
      try { onPart(JSON.parse(text.slice(i, j + 1))); } catch { /* the full answer is parsed again at the end */ }
      at = j + 1;
    }
  };
}

/** Whether photos can be read here: 'ready', 'no-key', 'no-install', or 'copy' when no local server is behind the page. */
export async function helper() {
  try {
    const r = await fetch('api/status', { cache: 'no-store' });
    const { photos } = await r.json();
    return ['ready', 'no-key', 'no-install'].includes(photos) ? photos : 'copy';
  } catch { return 'copy'; }
}

/** Both looks at one photo. The local server passes them on to Opus 5.6. */
export class Conversation {
  constructor(image) { this.image = image; }

  async turn(path, body, { onStep = () => {}, onText = () => {}, signal } = {}) {
    let r;
    try { r = await fetch(`api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-exploded-view': '1' }, body: JSON.stringify(body), signal }); } catch (e) { throw lost(e); }
    if (!r.ok) { const said = await r.json().catch(() => ({})); throw new Friendly(said.message ?? 'The program on this computer did not answer. Is it still running?', said.kind); }
    const reader = r.body.getReader(), decode = new TextDecoder();
    let rest = '', answer = null;
    const line = (text) => {
      const m = JSON.parse(text);
      if (m.step) onStep(m.step); else if (m.text) onText(m.text); else if (m.answer) answer = m.answer; else if (m.error) throw new Friendly(m.error.message, m.error.kind);
    };
    try {
      for (;;) {
        const { done, value } = await reader.read();
        rest += decode.decode(value, { stream: !done });
        const lines = rest.split('\n'); rest = lines.pop();
        for (const l of lines) if (l) line(l);
        if (done) break;
      }
    } catch (e) { throw e instanceof Friendly ? e : lost(e); }
    if (!answer) throw new Friendly('The program on this computer stopped before it had an answer. Try again.', 'again');
    return answer;
  }

  /** First look: photo in, parts list out. */
  look({ onStep, onPart, signal } = {}) {
    const { url, width, height } = this.image;
    return this.turn('look', { photo: url, width, height }, { onStep, onText: onPart ? partsReader(onPart) : undefined, signal });
  }

  /** Second look: compares its own model, drawn from the same angle, with the photo. */
  check(drawn, spec, found, { onStep, signal } = {}) {
    return this.turn('check', { photo: this.image.url, drawn, spec, found }, { onStep, signal });
  }
}

const lost = (e) => (e?.name === 'AbortError' ? new Friendly('Stopped.', 'stopped') : new Friendly('The program on this computer stopped answering. Start it again with npm start.', 'again'));

/** Applies the second look to the parts list. Returns how many parts changed. */
export function revise(spec, review) {
  const next = { ...spec, camera: review.camera ?? spec.camera, parts: spec.parts.slice() };
  let changed = 0;
  for (const id of review.remove ?? []) { const i = next.parts.findIndex((p) => p.id === id); if (i >= 0) { next.parts.splice(i, 1); changed++; } }
  for (const p of (review.replace ?? []).slice(0, 12)) {
    const i = next.parts.findIndex((q) => q.id === p.id);
    if (i >= 0) next.parts[i] = p; else next.parts.push(p);
    changed++;
  }
  return { spec: next, changed };
}
