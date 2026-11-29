import assert from 'node:assert/strict';
import test from 'node:test';
import { streamResponse } from '../vendor/siwc-local/dist/responses.js';

const sse = values => new Response(values.map(value => 'data: ' + JSON.stringify(value) + '\n\n').join(''),
  { headers: { 'content-type': 'text/event-stream' } });
const options = {
  model: 'synthetic-eligible-model',
  input: [
    { role: 'user', content: 'Prior question' },
    { role: 'assistant', content: 'Prior response' },
    { role: 'user', content: 'Which component uses sine?' },
  ],
};

test('ChatGPT OAuth adapter sends only the selected image and streams through completion', async t => {
  const chunks = [];
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(String(url), 'https://api.openai.com/v1/responses');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer synthetic-token');
    assert.equal(init.redirect, 'error');
    const request = JSON.parse(init.body);
    assert.equal(request.store, false);
    assert.equal(request.stream, true);
    assert.deepEqual(request.input.slice(0, 2), options.input.slice(0, 2));
    assert.deepEqual(request.input.at(-1), { role: 'user', content: [
      { type: 'input_text', text: 'Which component uses sine?' },
      { type: 'input_image', image_url: 'data:image/jpeg;base64,YQ==', detail: 'auto' },
    ] });
    return sse([{ type: 'response.output_text.delta', delta: 'Use sine for the opposite component.' },
      { type: 'response.completed', response: { status: 'completed' } }]);
  });
  const result = await streamResponse('synthetic-token', { ...options, image: 'YQ==', onDelta: delta => chunks.push(delta) },
    new AbortController().signal);
  assert.deepEqual(chunks, [result.text]);
  assert.equal(fetch.mock.callCount(), 1);
  await assert.rejects(streamResponse('synthetic-token', { ...options, image: 'https://invalid.test/image' },
    new AbortController().signal), { code: 'invalid_request' });
  assert.equal(fetch.mock.callCount(), 1);
});

test('plan limits return a safe error without invoking a fallback provider or retrying', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'synthetic screen text' },
  }, { status: 429 }));
  await assert.rejects(streamResponse('synthetic-token', options, new AbortController().signal),
    error => error.code === 'subscription_sharing_usage_limit_exceeded' && !error.message.includes('synthetic screen text'));
  assert.equal(fetch.mock.callCount(), 1);
});
