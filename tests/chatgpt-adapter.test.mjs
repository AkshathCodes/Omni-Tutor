import assert from 'node:assert/strict';
import test from 'node:test';
import { streamResponse } from '../vendor/siwc-local/dist/responses.js';

const sse = values => new Response(values.map(value => 'data: ' + JSON.stringify(value) + '\n\n').join(''),
  { headers: { 'content-type': 'text/event-stream' } });
const options = {
  model: 'gpt-6.2-sol',
  input: [{ role: 'user', content: 'Which component uses sine?' }],
  reasoningEffort: 'medium',
};

test('ChatGPT sends the reviewed text through plan OAuth and streams with reasoning effort', async t => {
  const chunks = [];
  const old = process.env.OPENAI_CUSTOM_HEADERS;
  process.env.OPENAI_CUSTOM_HEADERS = 'X-Private-Label: synthetic-private-value';
  t.after(() => { if (old === undefined) delete process.env.OPENAI_CUSTOM_HEADERS;
    else process.env.OPENAI_CUSTOM_HEADERS = old; });
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(String(url), 'https://api.openai.com/v1/responses');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer synthetic-token');
    assert.equal(init.redirect, 'error');
    assert.equal(new Headers(init.headers).has('x-private-label'), false);
    const request = JSON.parse(init.body);
    assert.equal(request.store, false);
    assert.equal(request.stream, true);
    assert.deepEqual(request.reasoning, { effort: 'medium' });
    assert.deepEqual(request.input, [{ role: 'user', content: 'Which component uses sine?' }]);
    assert.doesNotMatch(JSON.stringify(request), /image|screenshot fixture|prior conversation/i);
    return sse([{ type: 'response.output_text.delta', delta: 'Use sine for the opposite component.' },
      { type: 'response.completed', response: { status: 'completed' } }]);
  });
  const result = await streamResponse('synthetic-token', {
    ...options, image: 'screenshot fixture', previousResponseId: 'prior conversation',
    onDelta: delta => chunks.push(delta),
  }, new AbortController().signal);
  assert.deepEqual(chunks, [result.text]);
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
