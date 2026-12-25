// Sends the photo to Opus 5.6 and turns the answer back into a parts list.
//
// The request goes straight from this browser to Anthropic's API with the
// visitor's own key. There is no server in between, and the key is only ever
// kept in this browser's storage.
import { PROMPT, REVIEW_PROMPT, REVIEW_SCHEMA, SCHEMA } from './spec.js';

export const MODEL = 'claude-opus-5-6';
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

const picture = (url) => ({ type: 'image', source: { type: 'base64', media_type: url.slice(5, url.indexOf(';')), data: url.slice(url.indexOf(',') + 1) } });

/** One conversation about one photo. */
export class Conversation {
  constructor(key, image, { load = () => import('../../vendor/anthropic-sdk.min.js') } = {}) {
    this.key = key; this.image = image; this.load = load;
    this.messages = [];
  }

  async turn(content, schema, { onTitle = () => {}, onText = () => {}, signal } = {}) {
    const { default: Anthropic } = await this.load();
    const client = new Anthropic({ apiKey: this.key, dangerouslyAllowBrowser: true, maxRetries: 2 });
    this.messages.push({ role: 'user', content });
    let tail = '';
    const stream = client.beta.messages.stream({
      model: MODEL, max_tokens: 64000, betas: ['thinking-display-titles-2026-12-01', 'server-side-fallback-2026-07-01'],
      thinking: { type: 'adaptive', display: 'titles' },
      fallbacks: 'default',
      output_config: { effort: 'high', format: { type: 'json_schema', schema } },
      system: PROMPT, messages: this.messages,
    }, { signal });
    stream.on('thinking', (d) => { // titles arrive as short lines
      tail += d; const lines = tail.split('\n'); tail = lines.pop();
      for (const l of lines) if (l.trim()) onTitle(l.trim());
    });
    stream.on('text', (d) => onText(d));
    let message;
    try { message = await stream.finalMessage(); } catch (e) { this.messages.pop(); throw explain(e, Anthropic); }
    const why = message.stop_reason;
    if (why !== 'end_turn') {
      this.messages.pop();
      if (why === 'refusal') throw new Friendly('Opus 5.6 chose not to take this one apart. Try a different object.', 'refusal');
      if (why === 'max_tokens') throw new Friendly('This object has more parts than fit in one answer. Try something a little simpler.', 'long');
      throw new Friendly('The answer came back garbled. Trying again usually works.', 'again');
    }
    this.messages.push({ role: 'assistant', content: message.content });
    const text = message.content.filter((b) => b.type === 'text').at(-1)?.text ?? '';
    try { return JSON.parse(text); } catch { throw new Friendly('The answer came back garbled. Trying again usually works.', 'again'); }
  }

  /** First look: photo in, parts list out. */
  async look({ onTitle, onPart, signal } = {}) {
    const read = onPart ? partsReader(onPart) : () => {};
    return this.turn([picture(this.image.url), { type: 'text', text: `This photo is ${this.image.width} by ${this.image.height} pixels. Return its parts list.` }], SCHEMA, { onTitle, onText: read, signal });
  }

  /** Second look: compares its own model, drawn from the same angle, with the photo. */
  async check(rendered, issues, { onTitle, signal } = {}) {
    const found = issues.length ? `\n\nThe page checked how the parts fit together and found:\n${issues.slice(0, 20).map((i) => `- ${i}`).join('\n')}` : '\n\nThe page checked how the parts fit together and found no problems.';
    return this.turn([picture(this.image.url), picture(rendered), { type: 'text', text: REVIEW_PROMPT + found }], REVIEW_SCHEMA, { onTitle, signal });
  }
}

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

function explain(e, A) {
  if (e instanceof Friendly) return e;
  if (e instanceof A.APIUserAbortError || e?.name === 'AbortError') return new Friendly('Stopped.', 'stopped');
  if (e instanceof A.APIConnectionError) return new Friendly('The connection to Anthropic dropped. Check your internet and try again.', 'network');
  if (e instanceof A.AuthenticationError) return new Friendly('Anthropic did not accept that key. Check that you copied all of it.', 'key');
  if (e instanceof A.PermissionDeniedError) return new Friendly('That key is not allowed to use Opus 5.6. Check its workspace in the Claude Console.', 'key');
  if (e instanceof A.NotFoundError) return new Friendly('That key cannot reach Opus 5.6. Check its workspace in the Claude Console.', 'key');
  if (e instanceof A.RateLimitError) return new Friendly('Your key has hit its rate limit. Wait a minute and try again.', 'again');
  const status = e?.status, said = String(e?.error?.error?.message ?? '');
  if (status === 402 || /credit balance|billing/i.test(said)) return new Friendly('Your Anthropic account is out of credit. Add some in the Claude Console, then try again.', 'key');
  if (/retention/i.test(said)) return new Friendly('Opus 5.6 needs 30-day data retention, and the organisation behind this key has that switched off.', 'key');
  if (status === 413) return new Friendly('That picture is too large to send. Try a smaller one.');
  if (status >= 500) return new Friendly('Anthropic is busy right now. Try again in a moment.', 'again');
  return new Friendly(said ? `Anthropic could not use this request: ${said.slice(0, 200)}` : 'Something went wrong while talking to Anthropic. Try again.', 'again');
}
