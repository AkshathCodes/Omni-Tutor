const test = require('node:test');
const assert = require('node:assert/strict');
const { validateAnnotation, sameBounds, lessonPrompt, screenCommand, wantsCurrentScreen, alignMarkToLabel } = require('../dist/tutor/contracts');
const { streamOllama, localModelCapabilities } = require('../dist/tutor/providers');
const { isStudyRequest, readStudySteps, StudyFeed, StudyStream, presentStudy } = require('../dist/tutor/study');

test('voice skips Markdown and fenced diagrams while retaining spoken math', () => {
  const { NarrationBuffer } = require('../dist/tutor/narration');
  const voice = new NarrationBuffer();
  const chunks = [
    ...voice.push('**Here is the idea.**\n\n'),
    ...voice.push('```mer'),
    ...voice.push('maid\ngraph TD\nA --> B\n``'),
    ...voice.push('`\n- Use [this formula](https://example.test): **x² = 4**, or 2 * 2.'),
    ...voice.finish(),
  ];
  assert.equal(chunks.join(' '), 'Here is the idea. Use this formula: x squared equals 4, or 2 times 2.');
});

test('a request to draw a flowchart selects a bounded desktop visual', () => {
  const { drawingRequest, readDrawingAnswer } = require('../dist/tutor/study');
  assert.deepEqual(drawingRequest('Could you visually draw out a flow chart for this?'), { kind: 'flow', useScreen: true });
  assert.equal(drawingRequest('What is a flowchart?'), null);
  assert.equal(drawingRequest('Give me a flowchart in Mermaid'), null);
  const diagram = { kind: 'flow', title: 'Loop', labels: ['Read', 'Check', 'Repeat'] };
  const request = { kind: 'flow', useScreen: false };
  assert.deepEqual(readDrawingAnswer({ answer: 'Start by reading a value.', diagram }, request).diagram, diagram);
  assert.throws(() => readDrawingAnswer({ answer: 'Start here.', diagram: { ...diagram, labels: ['One'] } }, request), /drawing/i);
});

test('desktop drawing distinguishes screen grounding from screen placement', () => {
  const { drawingRequest, readDrawingAnswer } = require('../dist/tutor/study');
  assert.deepEqual(drawingRequest("Draw a flowchart of what's happening on my screen"), { kind: 'flow', useScreen: true });
  assert.deepEqual(drawingRequest('Draw out the process you see here'), { kind: 'flow', useScreen: true });
  assert.deepEqual(drawingRequest('Draw a flowchart of binary search on my screen'), { kind: 'flow', useScreen: false });
  assert.deepEqual(drawingRequest("Draw what's happening during electrolysis on my screen"), { kind: 'sketch', useScreen: false });
  assert.deepEqual(drawingRequest('Sketch what I am looking at'), { kind: 'sketch', useScreen: true });
  assert.deepEqual(drawingRequest('Sketch what’s on my screen'), { kind: 'sketch', useScreen: true });
  assert.deepEqual(drawingRequest('Draw a diagram of this code on my screen'), { kind: 'sketch', useScreen: true });
  assert.deepEqual(drawingRequest('Create a visual of this on my screen'), { kind: 'sketch', useScreen: true });
  assert.equal(drawingRequest('What is a flowchart?'), null);
  const diagram = { kind: 'sketch', title: 'Visible editor', items: [
    { shape: 'text', color: 'blue', x: .2, y: .4, toX: 0, toY: 0, text: 'Editor' },
  ] };
  const flow = { kind: 'flow', useScreen: true };
  assert.deepEqual(readDrawingAnswer({ answer: 'The editor is open.', diagram }, { kind: 'sketch', useScreen: true }).diagram, diagram);
  assert.deepEqual(readDrawingAnswer({ answer: 'The screenshot is too blurry.', diagram: null }, flow),
    { answer: 'The screenshot is too blurry.', diagram: null });
  assert.throws(() => readDrawingAnswer({ answer: 'Here it is.', diagram }, flow), /drawing/i);
});

test('spoken drawing requests reach the canvas despite transcription variations', () => {
  const { drawingRequest, drawingSchema, readDrawingAnswer } = require('../dist/tutor/study');
  const flow = { kind: 'flow', useScreen: true };
  assert.deepEqual(drawingRequest("Hey, I'm the Drawflow Chart of what you see on my screen and explain how it works."), flow);
  assert.deepEqual(drawingRequest('Creative Flow Chart and explain how this works and let me know.'), flow);
  assert.deepEqual(drawingRequest("Hey, I'm the creative visual of what you see here. Draw some stuff out. Creative flow chart of what I should do."), flow);
  assert.deepEqual(drawingRequest("Can you explain what's going on my screen? Explain atmospheric pressure and show me some visuals."),
    { kind: 'sketch', useScreen: true });
  assert.equal(drawingRequest('Explain the flowchart on my screen.'), null);
  const standalone = { kind: 'flow', useScreen: false };
  assert.deepEqual(drawingRequest("Hey, I'm the draw flowchart of how a while loop works."), standalone);
  assert.equal(drawingSchema(standalone).properties.diagram.type, 'object');
  assert.throws(() => readDrawingAnswer({ diagram: null, answer: 'A while loop repeats.' }, standalone), /drawing/i);
});

const frame = { id: 'lesson-1', capturedAt: 1000, size: { width: 800, height: 600 } };

test('guided streaming presents a validated step before the rest of the response', async () => {
  const first = { title: 'First step', explanation: 'A formula can contain braces: {x}.', narration: 'Say "x".', mark: null,
    diagram: { kind: 'flow', title: 'From force to pressure', labels: ['Force', 'Area', 'Pressure'] } };
  const second = { ...first, title: 'Second step', diagram: { ...first.diagram, kind: 'script' } };
  const feed = new StudyFeed();
  const stream = new StudyStream(step => feed.push(step));
  const waiting = feed.next();
  for (const character of '{"steps":[' + JSON.stringify(first)) stream.push(character);
  assert.deepEqual(await waiting, first);
  for (const character of ', ' + JSON.stringify(second) + ']}') stream.push(character);
  stream.complete(readStudySteps([first, second]));
  feed.finish();
  const last = await feed.next();
  assert.equal(last.title, second.title);
  assert.equal(last.diagram, undefined);
  assert.equal(await feed.next(), undefined);
  const sketch = { kind: 'sketch', title: 'Weight', items: [
    { shape: 'arrow', color: 'amber', x: .5, y: .4, toX: .5, toY: .9, text: '' },
  ] };
  assert.deepEqual(readStudySteps([first, { ...second, diagram: sketch }])[1].diagram, sketch);
  assert.equal(readStudySteps([first, { ...second,
    diagram: { ...sketch, items: [{ ...sketch.items[0], toY: 1.1 }] } }])[1].diagram, undefined);
});
const mark = { type: 'circle', frameId: frame.id, x: .4, y: .3, width: .2, height: .2, confidence: .9, label: 'Angle' };

test('screen lessons validate structured steps and wait between narrated steps', async () => {
  assert.equal(isStudyRequest('Walk me through it step by step with voice'), true);
  assert.equal(isStudyRequest('Explain atmospheric pressure through a detailed model'), true);
  assert.equal(isStudyRequest('Circle the horizontal arrow'), false);
  const first = { title: 'Choose the surface', explanation: 'Use the contact area.',
    narration: 'The relevant area is where the object touches the floor.', mark: null };
  const next = { ...first, title: 'Calculate' };
  assert.throws(() => readStudySteps([first]), /two to six/);
  assert.throws(() => readStudySteps([first, { ...next, narration: '' }]), /unreadable/);
  const steps = readStudySteps([first, next]);
  const controller = new AbortController();
  const events = [];
  const feed = () => {
    const queued = new StudyFeed();
    steps.forEach(step => queued.push(step));
    queued.finish();
    return queued;
  };
  let advance;
  const playback = presentStudy(feed(), controller.signal, async step => { events.push(step.title); },
    () => new Promise(resolve => { advance = resolve; }));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, [first.title]);
  advance();
  await playback;
  assert.deepEqual(events, [first.title, next.title]);
  await assert.rejects(presentStudy(feed(), controller.signal, async () => { controller.abort(); },
    async () => assert.fail('Canceled narration cannot advance.')), { name: 'AbortError' });
});

test('screen questions require a current image while ordinary subject questions do not', () => {
  for (const question of ["What's on my screen right now?", 'Explain what is going on here',
    'Explain what is on my screen and what atmospheric pressure is.', 'Circle Run.']) {
    assert.equal(wantsCurrentScreen(question), true, question);
  }
  for (const question of ['What is atmospheric pressure?', 'How do screen readers work?', 'What can you do for me?']) {
    assert.equal(wantsCurrentScreen(question), false, question);
  }
});

test('annotation validation rejects stale, uncertain and out-of-frame marks', () => {
  assert.deepEqual(validateAnnotation(mark, frame, 1200), mark);
  for (const patch of [
    { x: NaN }, { x: .95 }, { width: 0 }, { type: 'script' }, { confidence: .5 },
    { frameId: 'other' }, { label: 'a'.repeat(81) }
  ]) assert.equal(validateAnnotation({ ...mark, ...patch }, frame, 1200), null);
  assert.equal(validateAnnotation(mark, frame, 31000), null);
  assert.equal(validateAnnotation(mark, null, 1200), null);
});

test('a nearby exact label can refine a shape without moving it to an unrelated element', () => {
  const label = { x: .4, y: .31, width: .035, height: .05 };
  const offset = { ...mark, x: .43, y: .34, width: .038, height: .05 };
  const circle = alignMarkToLabel(offset, label, frame);
  assert.ok(circle.x < label.x && circle.y < label.y);
  assert.ok(circle.x + circle.width > label.x + label.width);
  assert.ok(circle.y + circle.height > label.y + label.height);
  const underline = alignMarkToLabel({ ...offset, type: 'underline' }, label, frame);
  assert.ok(underline.y > label.y + label.height);
  assert.ok(underline.x <= label.x);
  for (const invalid of [null, { ...label, x: .8 }, { ...label, width: .8 }, { ...label, height: 0 }]) {
    assert.equal(alignMarkToLabel(offset, invalid, frame), offset);
  }
  const pointer = { ...offset, type: 'pointer' };
  assert.equal(alignMarkToLabel(pointer, label, frame), pointer);
});

test('geometry rejects changes and the prompt retains untrusted-content boundaries', () => {
  const rect = { x: -400, y: 25, width: 600, height: 500 };
  assert.equal(sameBounds(rect, { ...rect }), true);
  assert.equal(sameBounds(rect, { ...rect, x: -401 }), false);
  assert.match(lessonPrompt(), /untrusted/i);
  assert.match(lessonPrompt(true), /mark_region/);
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

test('Ollama delivers a flowchart as validated data and leaves JSON out of the answer', async () => {
  const diagram = { kind: 'flow', title: 'Loop', labels: ['Read', 'Check'] };
  const events = [];
  let generations = 0;
  await streamOllama({
    model: 'qwen3.5:4b', messages: [{ role: 'user', content: 'Draw a flowchart of a loop' }],
    signal: new AbortController().signal, emit: text => events.push(text),
    drawing: { kind: 'flow', useScreen: false, show: visual => events.push(visual) },
  }, withLocal(async (_url, options) => {
    generations++;
    const request = JSON.parse(options.body);
    assert.equal(request.format.properties.diagram.type, 'object');
    assert.equal(request.tools, undefined);
    return ndjson([JSON.stringify({ message: { content: JSON.stringify({ diagram, answer: 'Check the input.' }) },
      done: true })]);
  }));
  assert.equal(generations, 1);
  assert.deepEqual(events, [diagram, 'Check the input.']);
});

test('Ollama streams partial cumulative drawing steps once and does not emit legacy answer text', async () => {
  const first = { diagram: { kind: 'flow', title: 'Loop', labels: ['Read', 'Check'] }, narration: 'Read the value.' };
  const second = { diagram: { ...first.diagram, labels: ['Read', 'Check', 'Repeat'] }, narration: 'Repeat if needed.' };
  const response = JSON.stringify({ steps: [first, second] });
  const split = response.indexOf(',{"diagram"') + 1;
  const events = [];
  await streamOllama({
    model: 'qwen3.5:4b', messages: [{ role: 'user', content: 'Draw a flowchart of a loop' }],
    signal: new AbortController().signal, emit: value => events.push(['answer', value]),
    drawing: { kind: 'flow', useScreen: false, show: value => events.push(['legacy', value]),
      step: (diagram, narration) => events.push([diagram, narration]) },
  }, withLocal(async (_url, options) => {
    const request = JSON.parse(options.body);
    assert.deepEqual(request.format.required, ['steps']);
    assert.match(request.messages[0].content, /complete cumulative diagram/);
    assert.equal(request.options.num_predict, 900);
    return ndjson([
      JSON.stringify({ message: { content: response.slice(0, split) }, done: false }) + '\n',
      JSON.stringify({ message: { content: response.slice(split) }, done: false }) + '\n',
      '{"done":true}',
    ]);
  }));
  assert.deepEqual(events, [[first.diagram, first.narration], [second.diagram, second.narration]]);
});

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
