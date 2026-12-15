import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { streamResponse } from '../vendor/siwc-local/dist/responses.js';
const { ChatGPTConnection } = createRequire(import.meta.url)('../dist/tutor/chatgpt');

const sse = values => new Response(values.map(value => 'data: ' + JSON.stringify(value) + '\n\n').join(''),
  { headers: { 'content-type': 'text/event-stream' } });
const options = {
  model: 'gpt-6.1-terra',
  input: [{ role: 'user', content: 'Which component uses sine?' }],
  reasoningEffort: 'low',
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
    assert.deepEqual(request.reasoning, { effort: 'low' });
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

test('a screen turn sends one inline image and requests structured output through plan OAuth', async t => {
  const jpeg = 'data:image/jpeg;base64,/9j/2Q==';
  const format = { type: 'json_schema', name: 'screen_tutoring', strict: true, schema: { type: 'object' } };
  const resultText = '{"answer":"Look at the top arrow.","mark":null}';
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(String(url), 'https://api.openai.com/v1/responses');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer synthetic-token');
    const request = JSON.parse(init.body);
    assert.equal(request.store, false);
    assert.equal(request.stream, true);
    assert.deepEqual(request.text, { format });
    assert.deepEqual(request.input, [{ role: 'user', content: [
      { type: 'input_text', text: 'Which component uses sine?' },
      { type: 'input_image', image_url: jpeg, detail: 'high' },
    ] }]);
    return sse([{ type: 'response.output_text.delta', delta: resultText },
      { type: 'response.completed', response: { status: 'completed' } }]);
  });
  const result = await streamResponse('synthetic-token', {
    ...options, attachment: { jpeg, format },
  }, new AbortController().signal);
  assert.equal(result.text, resultText);
  assert.equal(fetch.mock.callCount(), 1);
  await assert.rejects(streamResponse('synthetic-token', {
    ...options, attachment: { jpeg: 'https://example.invalid/private.png', format },
  }, new AbortController().signal), { code: 'invalid_request' });
  assert.equal(fetch.mock.callCount(), 1);
});

test('Omni starts target verification before narration and emits the mark only once', async () => {
  const connection = new ChatGPTConnection(() => {});
  connection.state = { status: 'connected', sharing: true };
  const events = [];
  const mark = { type: 'box', label: 'R1' };
  const text = JSON.stringify({ mark, answer: 'Check R1.' });
  connection.client = async () => ({ streamResponse(request) {
    assert.deepEqual(Object.keys(request.attachment.format.schema.properties), ['mark', 'answer']);
    for (const char of text) request.onDelta(char);
    assert.deepEqual(events[0], mark);
    assert.equal(events.slice(1).join(''), 'Check R1.');
    return { text };
  } });
  await connection.stream({ model: options.model, question: options.input[0], signal: new AbortController().signal,
    emit: text => events.push(text), screen: { jpeg: '/9j/2Q==', propose: mark => events.push(mark) } });
  assert.deepEqual(events, [mark, ...'Check R1.']);
});

test('Omni handles answer-first screen responses and uses low effort for the ordinary turn', async () => {
  const connection = new ChatGPTConnection(() => {});
  connection.state = { status: 'connected', sharing: true };
  const events = [];
  connection.client = async () => ({ streamResponse(request) {
    assert.equal(request.reasoningEffort, 'low');
    assert.match(request.instructions, /## Identity\nYou are Omni/);
    request.onDelta('{"answer":"Look at the top ');
    assert.deepEqual(events, ['Look at the top ']);
    request.onDelta('arrow.",');
    assert.deepEqual(events, ['Look at the top ', 'arrow.']);
    return { text: '{"answer":"Look at the top arrow.","mark":null}' };
  } });
  await connection.stream({ model: options.model, question: options.input[0], signal: new AbortController().signal,
    emit: text => events.push(text), screen: { jpeg: '/9j/2Q==', propose: mark => events.push(mark) } });
  assert.deepEqual(events, ['Look at the top ', 'arrow.', null]);
});

test('a standalone flowchart uses one low-effort structured ChatGPT request without a screenshot', async () => {
  const connection = new ChatGPTConnection(() => {});
  connection.state = { status: 'connected', sharing: true };
  const events = [];
  const diagram = { kind: 'flow', title: 'Loop', labels: ['Read', 'Check'] };
  connection.client = async () => ({ streamResponse(request) {
    assert.equal(request.reasoningEffort, 'low');
    assert.equal(request.attachment, undefined);
    assert.equal(request.format.name, 'desktop_flowchart');
    return { text: JSON.stringify({ answer: 'Start by reading a value.', diagram }) };
  } });
  await connection.stream({ model: options.model, question: { role: 'user', content: 'Draw a flowchart of a loop' },
    signal: new AbortController().signal, emit: text => events.push(text),
    drawing: { kind: 'flow', useScreen: false, show: value => events.push(value) } });
  assert.deepEqual(events, [diagram, 'Start by reading a value.']);
});

test('a streamed drawing emits validated cumulative steps once and handles partial JSON', async () => {
  const connection = new ChatGPTConnection(() => {});
  connection.state = { status: 'connected', sharing: true };
  const events = [];
  const first = { diagram: { kind: 'flow', title: 'Loop', labels: ['Read', 'Check'] }, narration: 'Read the value.' };
  const second = { diagram: { ...first.diagram, labels: ['Read', 'Check', 'Repeat'] }, narration: 'Repeat if needed.' };
  const response = JSON.stringify({ steps: [first, second] });
  connection.client = async () => ({ streamResponse(request) {
    assert.equal(request.format.name, 'desktop_flowchart');
    assert.deepEqual(request.format.schema.required, ['steps']);
    assert.match(request.instructions, /complete cumulative diagram/);
    const split = response.indexOf(',{"diagram"') + 1;
    request.onDelta(response.slice(0, split));
    assert.deepEqual(events, [[first.diagram, first.narration]]);
    request.onDelta(response.slice(split));
    return { text: response };
  } });
  await connection.stream({ model: options.model, question: { role: 'user', content: 'Draw a flowchart of a loop' },
    signal: new AbortController().signal, emit: value => events.push(['answer', value]),
    drawing: { kind: 'flow', useScreen: false, show: value => events.push(['legacy', value]),
      step: (diagram, narration) => events.push([diagram, narration]) } });
  assert.deepEqual(events, [[first.diagram, first.narration], [second.diagram, second.narration]]);
});

test('a step caller accepts the legacy final drawing response when no deltas arrive', async () => {
  const connection = new ChatGPTConnection(() => {});
  connection.state = { status: 'connected', sharing: true };
  const events = [];
  const diagram = { kind: 'flow', title: 'Loop', labels: ['Read', 'Check'] };
  connection.client = async () => ({ streamResponse: async () => ({
    text: JSON.stringify({ diagram, answer: 'Check the value.' }),
  }) });
  await connection.stream({ model: options.model, question: { role: 'user', content: 'Draw a flowchart of a loop' },
    signal: new AbortController().signal, emit: value => events.push(['answer', value]),
    drawing: { kind: 'flow', useScreen: false, show: value => events.push(['legacy', value]),
      step: (visual, narration) => events.push([visual, narration]) } });
  assert.deepEqual(events, [[diagram, 'Check the value.']]);
});

test('a grounded drawing sends the current screenshot and leaves the canvas empty if unreadable', async () => {
  const connection = new ChatGPTConnection(() => {});
  connection.state = { status: 'connected', sharing: true };
  const events = [];
  connection.client = async () => ({ streamResponse(request) {
    assert.equal(request.attachment.jpeg, 'data:image/jpeg;base64,/9j/2Q==');
    assert.equal(request.attachment.format.name, 'desktop_sketch');
    assert.match(request.instructions, /Ground the drawing in the supplied current screenshot/);
    assert.match(request.instructions, /return a null diagram/);
    return { text: JSON.stringify({ diagram: null, answer: 'Could you zoom in on the code?' }) };
  } });
  const request = { model: options.model, question: { role: 'user', content: 'Sketch the code on my screen' },
    signal: new AbortController().signal, emit: text => events.push(text),
    drawing: { kind: 'sketch', useScreen: true, show: value => events.push(value) } };
  await assert.rejects(connection.stream(request), /Capture the study window/);
  await connection.stream({ ...request, screen: { jpeg: '/9j/2Q==', propose: mark => events.push(mark) } });
  assert.deepEqual(events, ['Could you zoom in on the code?']);
});
