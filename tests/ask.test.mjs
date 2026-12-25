// The request to the API, played against a stand-in for Anthropic's server.
// This checks what the page sends and how it reads the reply. It does not
// check how good a real answer is: that needs a real key.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Conversation, Friendly, MODEL } from '../src/photo/ask.js';

const image = { url: 'data:image/jpeg;base64,AAAA', width: 640, height: 480 };
const real = globalThis.fetch;
const sse = (events) => new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
function answer(json, { stop = 'end_turn', titles = ['Naming the object\n', 'Checking the hinge\n'] } = {}) {
  const text = JSON.stringify(json), cut = Math.ceil(text.length / 3);
  return () => sse([
    { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: MODEL, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '' } },
    ...titles.map((t) => ({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: t } })),
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
    ...[0, 1, 2].map((i) => ({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: text.slice(i * cut, (i + 1) * cut) } })),
    { type: 'content_block_stop', index: 1 },
    { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 9 } },
    { type: 'message_stop' },
  ]);
}
async function serve(replies, run) {
  const sent = [];
  globalThis.fetch = async (url, init) => { sent.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) }); return replies[Math.min(sent.length, replies.length) - 1](init.signal); };
  try { await run(sent); } finally { globalThis.fetch = real; }
}

test('sends the photo, then the second look in the same conversation', async () => {
  const spec = { status: 'ok', parts: [{ id: 'a', name: 'Lid' }, { id: 'b', name: 'Base' }] };
  await serve([answer(spec), answer({ looks_right: true, replace: [], remove: [] })], async (sent) => {
    const talk = new Conversation('sk-ant-test', image), titles = [], parts = [];
    assert.deepEqual(await talk.look({ onTitle: (t) => titles.push(t), onPart: (p) => parts.push(p.id) }), spec);
    assert.deepEqual(titles, ['Naming the object', 'Checking the hinge']); assert.deepEqual(parts, ['a', 'b']);
    const [q] = sent;
    assert.ok(q.url.startsWith('https://api.anthropic.com/v1/messages')); assert.equal(q.headers.get('x-api-key') ?? q.headers.get('authorization').replace('Bearer ', ''), 'sk-ant-test');
    assert.equal(q.body.model, 'claude-opus-5-6'); assert.equal(q.body.stream, true); assert.equal(q.body.output_config.format.type, 'json_schema');
    assert.equal(q.body.messages[0].content[0].source.data, 'AAAA'); assert.ok(!JSON.stringify(q.body).includes('sk-ant-test'));
    await talk.check('data:image/jpeg;base64,BBBB', ['the lid floated']);
    const m = sent[1].body.messages;
    assert.deepEqual(m.map((x) => x.role), ['user', 'assistant', 'user']);
    assert.deepEqual(m[0], q.body.messages[0]); assert.equal(m[1].content[0].type, 'thinking'); assert.equal(m[1].content[0].signature, 'sig');
    assert.equal(m[2].content[1].source.data, 'BBBB'); assert.match(m[2].content[2].text, /the lid floated/);
  });
});

const fails = (status, type, message) => () => new Response(JSON.stringify({ type: 'error', error: { type, message } }), { status, headers: { 'content-type': 'application/json', 'x-should-retry': 'false' } });
for (const [name, reply, kind, words] of [
  ['a wrong key', fails(401, 'authentication_error', 'invalid x-api-key'), 'key', /did not accept/],
  ['an empty account', fails(400, 'invalid_request_error', 'Your credit balance is too low'), 'key', /out of credit/],
  ['data retention switched off', fails(400, 'invalid_request_error', 'requires 30-day data retention'), 'key', /retention/],
  ['too many requests', fails(429, 'rate_limit_error', 'slow down'), 'again', /rate limit/],
  ['a busy server', fails(529, 'overloaded_error', 'Overloaded'), 'again', /busy/],
  ['a refusal', answer({}, { stop: 'refusal' }), 'refusal', /chose not to/],
  ['an answer that ran out of room', answer({}, { stop: 'max_tokens' }), 'long', /simpler/],
  ['an answer that broke the schema', answer({}, { stop: 'schema_enforcement_failed' }), 'again', /garbled/],
]) test(`explains ${name} in plain words`, () => serve([reply], async () => {
  await assert.rejects(new Conversation('sk-ant-test', image).look(), (e) => e instanceof Friendly && e.kind === kind && words.test(e.message));
}));

test('stopping stops', () => serve([(signal) => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason)))], async () => {
  const stop = new AbortController(); setTimeout(() => stop.abort(), 20);
  await assert.rejects(new Conversation('sk-ant-test', image).look({ signal: stop.signal }), (e) => e.kind === 'stopped');
}));
