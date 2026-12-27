// Asks Opus 5.6 about a photo, with your own key from the .env file.
//
// The key is read here, on your computer, each time it is needed. It goes to
// Anthropic with the request and nowhere else: not to the page, not to the
// terminal, not into an error message. tests/server.test.mjs checks that.
import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import { PROMPT, REVIEW_PROMPT, REVIEW_SCHEMA, SCHEMA } from '../src/photo/spec.js';

export const MODEL = 'claude-opus-5-6';
const FILE = fileURLToPath(new URL('../.env', import.meta.url));

/** An error whose message can be shown as it is. */
export class Friendly extends Error {
  constructor(message, kind = 'other') { super(message); this.kind = kind; }
}

/** The key from .env, or else from the environment. Null when there is none, or only the placeholder. */
export async function findKey(file = FILE, env = process.env) {
  let own = {};
  try { own = parseEnv((await readFile(file, 'utf8')).replace(/^\uFEFF/, '')); } catch { /* no .env yet */ }
  // A key is plain letters, digits and dashes. Anything else is not a key.
  return [own.ANTHROPIC_API_KEY, env.ANTHROPIC_API_KEY].map((k) => k?.trim()).find((k) => k && /^[\w-]+$/.test(k) && !/^your[-_]/i.test(k)) ?? null;
}

const picture = (url) => ({ type: 'image', source: { type: 'base64', media_type: url.slice(5, url.indexOf(';')), data: url.slice(url.indexOf(',') + 1) } });
const library = () => import('@anthropic-ai/sdk').then((m) => m.default, () => null);

/** The options are only there for the tests. */
export function opus({ key = findKey, load = library, fetch } = {}) {
  /** 'ready', 'no-key', or 'no-install' when npm install has not been run. */
  const status = async () => (!await load() ? 'no-install' : await key() ? 'ready' : 'no-key');

  /** onText gets the answer as it is being written, onStep a few words on what Opus 5.6 is doing. */
  async function ask(content, schema, { onText = () => {}, onStep = () => {}, signal } = {}) {
    const Anthropic = await load(), apiKey = await key();
    if (!Anthropic) throw new Friendly('One setup step is missing.', 'no-install');
    if (!apiKey) throw new Friendly('There is no API key yet.', 'no-key');
    const client = new Anthropic({ apiKey, authToken: null, baseURL: 'https://api.anthropic.com', logLevel: 'off', maxRetries: 2, ...(fetch && { fetch }) });
    let message, tail = '';
    try {
      const stream = client.beta.messages.stream({
        model: MODEL, max_tokens: 64000, betas: ['thinking-display-titles-2026-12-01', 'server-side-fallback-2026-07-01'],
        thinking: { type: 'adaptive', display: 'titles' },
        fallbacks: 'default',
        output_config: { effort: 'high', format: { type: 'json_schema', schema } },
        system: PROMPT, messages: [{ role: 'user', content }],
      }, { signal });
      stream.on('thinking', (d) => { // titles arrive as short lines
        tail += d; const lines = tail.split('\n'); tail = lines.pop();
        for (const l of lines) if (l.trim()) onStep(l.trim());
      });
      stream.on('text', (d) => onText(d));
      message = await stream.finalMessage();
    } catch (e) { throw explain(e, Anthropic, apiKey); }
    const why = message.stop_reason, garbled = () => new Friendly('The answer came back garbled. Trying again usually works.', 'again');
    if (why === 'refusal') throw new Friendly('Opus 5.6 chose not to take this one apart. Try a different object.', 'refusal');
    if (why === 'max_tokens') throw new Friendly('This object has more parts than fit in one answer. Try something a little simpler.', 'long');
    if (why !== 'end_turn') throw garbled();
    try { return { answer: JSON.parse(message.content.filter((b) => b.type === 'text').at(-1).text), model: message.model }; } catch { throw garbled(); }
  }

  return {
    status,
    /** First look: photo in, parts list out. */
    look: ({ photo, width, height }, on) => ask([picture(photo), { type: 'text', text: `This photo is ${width} by ${height} pixels. Return its parts list.` }], SCHEMA, on),
    /** Second look: the photo, the model drawn from the same angle, and what the page's own checks found. */
    check({ photo, drawn, spec, found = [] }, on) {
      const notes = found.length ? `The page checked how the parts fit together and found:\n${found.slice(0, 20).map((i) => `- ${i}`).join('\n')}` : 'The page checked how the parts fit together and found no problems.';
      return ask([picture(photo), picture(drawn), { type: 'text', text: `${REVIEW_PROMPT}\n\n${notes}\n\nYour parts list:\n${JSON.stringify(spec)}` }], REVIEW_SCHEMA, on);
    },
  };
}

function explain(e, A, key) {
  if (e instanceof A.APIUserAbortError || e?.name === 'AbortError') return new Friendly('Stopped.', 'stopped');
  if (e instanceof A.APIConnectionError) return new Friendly('The connection to Anthropic dropped. Check your internet and try again.', 'network');
  if (e instanceof A.AuthenticationError) return new Friendly('Anthropic did not accept the key in your .env file. Check that you copied all of it.', 'key');
  if (e instanceof A.PermissionDeniedError || e instanceof A.NotFoundError) return new Friendly('Your key cannot use Opus 5.6. Check its workspace in the Claude Console.', 'key');
  if (e instanceof A.RateLimitError) return new Friendly('Your key has hit its rate limit. Wait a minute and try again.', 'again');
  const status = e?.status, said = String(e?.error?.error?.message ?? '').replaceAll(key, 'your key');
  if (status === 402 || /credit balance|billing/i.test(said)) return new Friendly('Your Anthropic account is out of credit. Add some in the Claude Console, then try again.', 'key');
  if (/retention/i.test(said)) return new Friendly('Opus 5.6 needs 30-day data retention, and the organisation behind your key has that switched off.', 'key');
  if (status === 413) return new Friendly('That picture is too large to send. Try a smaller one.');
  if (status >= 500) return new Friendly('Anthropic is busy right now. Try again in a moment.', 'again');
  return new Friendly(said ? `Anthropic could not use this request: ${said.slice(0, 200)}` : 'Something went wrong while talking to Anthropic. Try again.', 'again');
}
