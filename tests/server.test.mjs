// The local server and what it sends to Anthropic, played against a stand-in
// for Anthropic. This does not check how good a real answer is: that needs a
// real key.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { make } from '../server/index.mjs';
import { MODEL, findKey, opus } from '../server/opus.mjs';
import { Conversation, Friendly, helper } from '../src/photo/ask.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const photo = 'data:image/jpeg;base64,AAAA', image = { url: photo, width: 640, height: 480 };
const spec = { status: 'ok', parts: [{ id: 'a', name: 'Lid' }, { id: 'b', name: 'Base' }] };
const KEY = 'test-key-not-real-123';
const real = globalThis.fetch, seen = []; // everything the page gets to see
let server, home, port, reply, sent, key = KEY;

/** Anthropic's answer, as its streaming API sends it. */
function answer(json, { stop = 'end_turn' } = {}) {
  const text = JSON.stringify(json), cut = Math.ceil(text.length / 3);
  const events = [
    { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: MODEL, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
    ...['Naming the object\n', 'Checking the hinge\n'].map((thinking) => ({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking } })),
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
    ...[0, 1, 2].map((i) => ({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: text.slice(i * cut, (i + 1) * cut) } })),
    { type: 'content_block_stop', index: 1 },
    { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 9 } },
    { type: 'message_stop' },
  ];
  return () => new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
}
const fails = (status, type, message) => () => new Response(JSON.stringify({ type: 'error', error: { type, message } }), { status, headers: { 'content-type': 'application/json', 'x-should-retry': 'false' } });

before(async () => {
  const anthropic = async (url, init) => { sent = { url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) }; return reply(init.signal); };
  server = make(opus({ key: async () => key, fetch: anthropic })); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port; home = `http://127.0.0.1:${port}`;
  // the page asks for api/…; a browser adds these two headers by itself
  globalThis.fetch = async (path, init = {}) => {
    const r = await real(new URL(path, home), { ...init, headers: { ...init.headers, origin: home, 'sec-fetch-site': 'same-origin' } });
    r.clone().text().then((t) => seen.push(t, JSON.stringify([...r.headers])), () => {}); return r;
  };
});
after(() => { globalThis.fetch = real; server.close(); server.closeAllConnections(); });
const raw = (path, { method = 'GET', headers = {}, body } = {}) => new Promise((done, fail) => { const r = request({ port, host: '127.0.0.1', path, method, headers }, (res) => { let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => done({ status: res.statusCode, headers: res.headers, text: t })); }); r.on('error', fail); r.end(body); });

test('first look: the photo reaches Opus 5.6 with the key, and parts come back while it writes', async () => {
  reply = answer(spec);
  const parts = [], steps = [];
  assert.deepEqual(await new Conversation(image).look({ onPart: (p) => parts.push(p.name), onStep: (s) => steps.push(s) }), spec);
  assert.deepEqual(parts, ['Lid', 'Base']); assert.deepEqual(steps, ['Naming the object', 'Checking the hinge']);
  assert.ok(sent.url.startsWith('https://api.anthropic.com/v1/messages')); assert.equal(sent.headers.get('authorization'), `Bearer ${KEY}`);
  assert.equal(sent.body.model, 'claude-opus-5-6'); assert.equal(sent.body.stream, true); assert.equal(sent.body.output_config.format.type, 'json_schema'); assert.equal(sent.body.tools, undefined);
  const c = sent.body.messages[0].content;
  assert.equal(c[0].source.data, 'AAAA'); assert.match(c[1].text, /640 by 480/); assert.ok(!JSON.stringify(sent.body).includes(KEY));
});

test('second look: gets the photo, the drawing, the parts list and what was found', async () => {
  reply = answer({ looks_right: true, replace: [], remove: [] });
  assert.equal((await new Conversation(image).check('data:image/jpeg;base64,BBBB', spec, ['the lid floated'])).looks_right, true);
  const c = sent.body.messages[0].content;
  assert.deepEqual(c.map((x) => x.type), ['image', 'image', 'text']); assert.equal(c[1].source.data, 'BBBB');
  assert.match(c[2].text, /the lid floated/); assert.match(c[2].text, /"name":"Base"/);
});

for (const [name, r, kind, words] of [
  ['a wrong key', fails(401, 'authentication_error', 'invalid x-api-key'), 'key', /did not accept the key in your \.env/],
  ['a key without this model', fails(404, 'not_found_error', 'model'), 'key', /cannot use Opus 5\.6/],
  ['an empty account', fails(400, 'invalid_request_error', 'Your credit balance is too low'), 'key', /out of credit/],
  ['data retention switched off', fails(400, 'invalid_request_error', 'requires 30-day data retention'), 'key', /retention/],
  ['too many requests', fails(429, 'rate_limit_error', 'slow down'), 'again', /rate limit/],
  ['a busy server', fails(529, 'overloaded_error', 'Overloaded'), 'again', /busy/],
  ['a refusal', answer({}, { stop: 'refusal' }), 'refusal', /chose not to/],
  ['an answer that ran out of room', answer({}, { stop: 'max_tokens' }), 'long', /simpler/],
  ['an answer that broke the schema', answer({}, { stop: 'schema_enforcement_failed' }), 'again', /garbled/],
  ['an error that repeats the key', fails(400, 'invalid_request_error', `bad header ${KEY}`), 'again', /bad header your key/],
]) test(`explains ${name} in plain words`, async () => {
  reply = r; await assert.rejects(new Conversation(image).look(), (e) => e instanceof Friendly && e.kind === kind && words.test(e.message));
});

test('Stop ends the request, and the next photo can start', async () => {
  let ended = false; const stop = new AbortController(); setTimeout(() => stop.abort(), 100);
  reply = (signal) => new Promise((_, no) => signal.addEventListener('abort', () => { ended = true; no(signal.reason); }));
  await assert.rejects(new Conversation(image).look({ signal: stop.signal }), (e) => e.kind === 'stopped');
  await new Promise((r) => setTimeout(r, 100)); assert.ok(ended); reply = answer(spec);
  assert.deepEqual(await new Conversation(image).look(), spec);
});

test('with no key the page is told so, and nothing is sent', async () => {
  assert.equal(await helper(), 'ready');
  key = null; sent = null;
  try { assert.equal(await helper(), 'no-key'); await assert.rejects(new Conversation(image).look(), (e) => e.kind === 'no-key'); assert.equal(sent, null); } finally { key = KEY; }
  assert.equal(await opus({ load: async () => null }).status(), 'no-install');
});

test('finds the key in .env, then in the environment, and never takes the placeholder for one', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'ev-test-')), '.env'), put = (t) => writeFileSync(file, t);
  assert.equal(await findKey(file, {}), null);
  put(readFileSync(join(root, '.env.example'))); assert.equal(await findKey(file, {}), null);
  assert.equal(await findKey(file, { ANTHROPIC_API_KEY: 'from-env' }), 'from-env');
  for (const t of ['ANTHROPIC_API_KEY=abc-123', 'ANTHROPIC_API_KEY="abc-123"\r\n', '\uFEFFANTHROPIC_API_KEY= abc-123 \n']) { put(t); assert.equal(await findKey(file, { ANTHROPIC_API_KEY: 'from-env' }), 'abc-123', t); }
  put('ANTHROPIC_API_KEY='); assert.equal(await findKey(file, {}), null);
  put('ANTHROPIC_API_KEY=abc\u2026123'); assert.equal(await findKey(file, {}), null);
});

test('the key never reaches the page or the terminal', async () => {
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(seen.length > 20); assert.ok(!seen.some((t) => t.includes(KEY)));
  const child = spawn(process.execPath, ['server/index.mjs'], { cwd: root, env: { ...process.env, ANTHROPIC_API_KEY: KEY, PORT: '18473' } });
  let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  for (let i = 0; i < 100 && !out.includes('Ctrl+C'); i++) await new Promise((r) => setTimeout(r, 50));
  child.kill(); assert.match(out, /Found your API key/); assert.ok(!out.includes(KEY));
});

test('a page with no local server behind it is a copy', async () => {
  const f = globalThis.fetch; globalThis.fetch = async () => new Response('<h1>404</h1>', { status: 404 });
  try { assert.equal(await helper(), 'copy'); } finally { globalThis.fetch = f; }
});

test('other websites cannot use the server', async () => {
  const body = JSON.stringify({ photo, width: 1, height: 1 }), host = `localhost:${port}`, own = { host, origin: `http://${host}`, 'x-exploded-view': '1', 'content-type': 'application/json' };
  const post = (h) => raw('/api/look', { method: 'POST', headers: { ...own, ...h }, body });
  reply = answer(spec);
  assert.equal((await post({})).status, 200);
  assert.equal((await post({ origin: 'https://evil.example' })).status, 403);
  assert.equal((await post({ origin: 'null' })).status, 403);
  assert.equal((await post({ host: 'evil.example' })).status, 403); // another name pointed at this computer
  assert.equal((await post({ 'x-exploded-view': '' })).status, 403);
  assert.equal((await post({ 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await raw('/api/status', { headers: { host, 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await raw('/', { headers: { host: 'evil.example' } })).status, 403);
  assert.equal((await post({})).headers['access-control-allow-origin'], undefined);
});

test('only a real picture gets through', async () => {
  for (const bad of ['https://example.com/a.jpg', 'data:text/html;base64,AAAA', 'data:image/jpeg;base64,AA AA', '', null]) await assert.rejects(new Conversation({ ...image, url: bad }).look(), /could not be read/);
});

test('hands out the page and nothing else', async () => {
  const get = async (p) => (await raw(p, { headers: { host: `localhost:${port}` } })).status;
  for (const p of ['/', '/style.css', '/src/main.js', '/vendor/three.min.js', '/examples/stapler.json']) assert.equal(await get(p), 200, p);
  for (const p of ['/.git/config', '/package.json', '/server/opus.mjs', '/.env', '/.env.example', '/src/../.env', '/src/%2e%2e/.env', '/src/../package.json', '/src/%2e%2e/package.json', '/..%2f..%2fetc/passwd', '/node_modules/three/package.json', '/%']) assert.equal(await get(p), 404, p);
});

test('the page has no place for a key, and git ignores .env', () => {
  const page = readFileSync(join(root, 'index.html'), 'utf8');
  assert.ok(!/<input(?! id="(file|snap|explode)")/.test(page), 'an unexpected input');
  assert.match(page, /connect-src 'self';/); assert.ok(!page.includes('api.anthropic.com'));
  const files = readdirSync(join(root, 'src'), { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(root, 'src', f), 'utf8'));
  assert.ok(!files.some((t) => /ANTHROPIC_API_KEY|x-api-key|api\.anthropic/.test(t)));
  const rules = readFileSync(join(root, '.gitignore'), 'utf8').split('\n');
  assert.ok(rules.includes('.env*') && rules.includes('!.env.example'));
  assert.match(readFileSync(join(root, '.env.example'), 'utf8'), /^ANTHROPIC_API_KEY=your-api-key-here$/m);
});
