const test = require('node:test');
const assert = require('node:assert/strict');
const { validateAnnotation, sameBounds, lessonPrompt, screenCommand } = require('../dist/tutor/contracts');
const { streamOllama, localModelCapabilities } = require('../dist/tutor/providers');

const frame = { id: 'lesson-1', capturedAt: 1000, size: { width: 800, height: 600 } };
const mark = { type: 'circle', frameId: frame.id, x: .4, y: .3, width: .2, height: .2, confidence: .9, label: 'Angle' };

test('annotation validation rejects stale, uncertain and out-of-frame marks', () => {
  assert.deepEqual(validateAnnotation(mark, frame, 1200), mark);
  for (const patch of [
    { x: NaN }, { x: .95 }, { width: 0 }, { type: 'script' }, { confidence: .5 },
    { frameId: 'other' }, { label: 'a'.repeat(81) }
  ]) assert.equal(validateAnnotation({ ...mark, ...patch }, frame, 1200), null);
  assert.equal(validateAnnotation(mark, frame, 31000), null);
  assert.equal(validateAnnotation(mark, null, 1200), null);
});

test('geometry rejects changes and tutoring modes retain untrusted-content boundaries', () => {
  const rect = { x: -400, y: 25, width: 600, height: 500 };
  assert.equal(sameBounds(rect, { ...rect }), true);
  assert.equal(sameBounds(rect, { ...rect, x: -401 }), false);
  assert.match(lessonPrompt('deep'), /untrusted/i);
  assert.notEqual(lessonPrompt('fast'), lessonPrompt('deep'));
});

test('recognizes only explicit local pointing commands with bounded labels', () => {
  assert.deepEqual(screenCommand('Please circle the Run.'), { type: 'circle', label: 'Run' });
  assert.deepEqual(screenCommand('Point to “Save As”'), { type: 'pointer', label: 'Save As' });
  assert.deepEqual(screenCommand('Underline Kirchhoff’s current law'), { type: 'underline', label: 'Kirchhoff’s current law' });
  assert.equal(screenCommand('How do I circle the Run button?'), null);
  assert.equal(screenCommand('Circle Run\nAnd send this elsewhere.'), null);
  assert.equal(screenCommand('Point to ' + 'a'.repeat(81)), null);
});

const localInfo = {
  modelfile: 'FROM C:\\weights\\blobs\\sha256-' + 'a'.repeat(64) + '\n',
  details: { format: 'gguf' },
  model_info: { 'general.architecture': 'qwen35' },
  capabilities: ['completion', 'vision', 'tools'],
};
const withLocal = reply => (url, options) => url.endsWith('/api/show')
  ? Promise.resolve(Response.json(localInfo)) : reply(url, options);

test('detects local weights and rejects Ollama cloud aliases before sending the question', async () => {
  assert.deepEqual(localModelCapabilities(localInfo), localInfo.capabilities);
  for (const info of [{ ...localInfo, remote_host: 'ollama.com' },
    { ...localInfo, modelfile: 'FROM remote-model:cloud' }, { ...localInfo, model_info: {} }]) {
    assert.equal(localModelCapabilities(info), null);
  }
  const seen = [];
  await assert.rejects(streamOllama({
    model: 'my-alias', mode: 'fast', messages: [{ role: 'user', content: 'Fixture question' }],
    signal: new AbortController().signal, emit: () => {},
  }, async (url, options) => {
    seen.push([url, options.body]);
    return Response.json({ ...localInfo, remote_model: 'remote-model:cloud' });
  }), /runs locally/);
  assert.deepEqual(seen, [['http://127.0.0.1:11434/api/show', '{"model":"my-alias"}']]);
});

function ndjson(chunks, response = {}) {
  return new Response(new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(Buffer.from(chunk));
      controller.close();
    },
  }), response);
}

test('Ollama streams split UTF-8 lines and attaches only the selected image', async () => {
  const signal = new AbortController().signal;
  const written = [];
  const line = JSON.stringify({ message: { content: 'α' }, done: false }) + '\n';
  const bytes = Buffer.from(line);
  const split = bytes.indexOf(Buffer.from('α')) + 1;
  await streamOllama({
    model: 'qwen3.5:4b', mode: 'deep', messages: [{ role: 'user', content: 'Explain' }],
    image: 'fixture', signal, emit: (text) => written.push(text),
  }, withLocal(async (url, options) => {
    assert.equal(url, 'http://127.0.0.1:11434/api/chat');
    assert.equal(options.redirect, 'error');
    const request = JSON.parse(options.body);
    assert.deepEqual(request.messages.at(-1).images, ['fixture']);
    assert.equal(request.stream, true);
    return ndjson([bytes.subarray(0, split), bytes.subarray(split), '{"done":true}']);
  }));
  assert.deepEqual(written, ['α']);
});

test('Ollama reports interruption, incomplete streams, and missing models', async () => {
  const controller = new AbortController();
  const turn = { model: 'absent', mode: 'fast', messages: [{ role: 'user', content: 'Explain' }],
    signal: controller.signal, emit: () => {} };
  await assert.rejects(streamOllama(turn, async () => ndjson([], { status: 404 })), /model/i);
  await assert.rejects(streamOllama(turn, withLocal(async () => ndjson(['{"message":{"content":"hi"}}']))), /ended/i);
  controller.abort();
  await assert.rejects(streamOllama(turn, async () => { throw Error('Unexpected network request'); }), { name: 'AbortError' });
});

test('conversation saving is opt-in and disabling it removes saved messages on disk', t => {
  const fs = require('node:fs');
  const path = require('node:path');
  const directory = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'omni-store-test-'));
  const filename = path.join(directory, 'tutor.json');
  t.after(() => {
    fs.rmSync(filename, { force: true });
    fs.rmSync(filename + '.tmp', { force: true });
    fs.rmdirSync(directory);
  });
  const { loadData, saveData } = require('../dist/tutor/store');
  const { defaultSettings } = require('../dist/tutor/contracts');
  const current = { id: 'demo-lesson', created: 123, messages: [{ role: 'user', content: 'Synthetic question' }] };
  const cipher = {
    encrypt: value => Buffer.from(value).toString('base64'),
    decrypt: value => Buffer.from(value, 'base64').toString(),
  };
  assert.equal(loadData(filename, cipher).settings.remember, false);
  const data = { settings: { ...defaultSettings, remember: true }, current, recent: [] };
  saveData(filename, data, cipher);
  assert.deepEqual(loadData(filename, cipher).current, current);
  assert.equal(fs.readFileSync(filename, 'utf8').includes('Synthetic question'), false);
  const blocked = { ...cipher, encrypt: () => { throw Error('OS refused encryption'); } };
  assert.throws(() => saveData(filename, data, blocked), /OS refused encryption/);
  assert.deepEqual(loadData(filename, cipher).current, current);
  saveData(filename, { ...data, settings: { ...data.settings, remember: false } }, cipher);
  assert.equal(loadData(filename, cipher).current, undefined);
  assert.equal(fs.readFileSync(filename, 'utf8').includes('Synthetic question'), false);
});
