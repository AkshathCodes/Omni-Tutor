// Verify the actual Windows renderer and desktop overlay using a synthetic provider.
const { app, BrowserWindow, nativeImage, screen } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-flow-test-'));
app.setPath('userData', profile);
const windows = require('../dist/tutor/windows');
windows.watchHotkey = () => () => {};
windows.warmSpeech = () => {};
const prepared = [];
windows.prepareSpeech = text => prepared.push(text);
const pixels = Buffer.alloc(320 * 180 * 4, 255);
pixels.fill(90, 0, 48);
const jpeg = nativeImage.createFromBitmap(pixels, { width: 320, height: 180 }).toJPEG(85).toString('base64');
windows.takeCapture = async source => {
  const display = screen.getPrimaryDisplay();
  assert.deepEqual(source, { kind: 'display', target: display.id });
  return { id: 'synthetic-frame', capturedAt: Date.now(), source, name: 'Synthetic study surface',
    size: { width: 320, height: 180 }, bounds: display.bounds, jpeg, fingerprint: 'synthetic', labelBounds: null };
};
const spoken = [];
let beginDrawingSpeech;
let finishDrawingSpeech;
windows.speak = async (text, _signal, _slow, onStart) => {
  spoken.push(text);
  if (onStart && !beginDrawingSpeech) {
    await new Promise(resolve => { beginDrawingSpeech = () => { onStart(15000); resolve(); }; });
    await new Promise(resolve => { finishDrawingSpeech = resolve; });
  } else onStart?.();
};
const { ChatGPTConnection } = require('../dist/tutor/chatgpt');
ChatGPTConnection.prototype.hydrate = async function () {
  this.state = { status: 'connected', sharing: true };
  this.models = [{ slug: 'gpt-6.1-terra', displayName: 'GPT-6.1 Terra' }];
  this.onState();
};
const frontierRequests = [];
ChatGPTConnection.prototype.client = async () => ({ streamResponse(request) {
  frontierRequests.push(request);
  assert.equal(request.model, 'gpt-6.1-terra');
  assert.equal(request.attachment.format.name, 'desktop_flowchart');
  assert.equal(request.attachment.jpeg, 'data:image/jpeg;base64,' + jpeg);
  const steps = [
    { diagram: { kind: 'flow', title: 'Heap array', labels: ['Read by level', 'Store values'] },
      narration: 'Read the tree level by level.' },
    { diagram: { kind: 'flow', title: 'Heap array', labels: ['Read by level', 'Store values', 'Check order'] },
      narration: 'Store the values in that order.' },
  ];
  const text = JSON.stringify({ steps });
  request.onDelta(text.slice(0, text.indexOf('},{') + 1));
  request.onDelta(text.slice(text.indexOf('},{') + 1));
  return { text };
} });
let finishAnswer;
let requests = 0;
require('../dist/tutor/providers').streamOllama = async request => {
  requests++;
  assert.equal(request.image, request.drawing?.useScreen ? jpeg : undefined);
  if (request.drawing) {
    assert.equal(request.drawing.kind, request.drawing.useScreen ? 'sketch' : 'flow');
    request.drawing.show(request.drawing.useScreen ? {
      kind: 'sketch', title: 'Voltage divider on screen', items: [
        { shape: 'box', color: 'blue', x: .14, y: .15, toX: .41, toY: .45, text: '' },
        { shape: 'arrow', color: 'violet', x: .45, y: .33, toX: .67, toY: .33, text: '' },
        { shape: 'text', color: 'blue', x: .70, y: .36, toX: 0, toY: 0, text: 'V out' },
      ],
    } : { kind: 'flow', title: 'Synthetic lab process', labels: ['Read', 'Check', 'Report'] });
    request.emit('Read the voltage, check the unit, and report the value.');
    return;
  }
  request.emit('**Use the same units.** Then ');
  await new Promise(resolve => { finishAnswer = resolve; });
  request.emit('compare the results.');
};
require('../dist/tutor/main');

async function until(check) {
  for (let i = 0; i < 120; i++) {
    const value = await check();
    if (value) return value;
    await delay(60);
  }
  throw Error('Timed out waiting for ' + check);
}

app.whenReady().then(async () => {
  const find = suffix => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith(suffix));
  const notch = await until(() => find('#notch'));
  await until(() => notch.webContents.executeJavaScript('Boolean(window.tutor)'));
  await notch.webContents.executeJavaScript('window.tutor.window("open")');
  const workspace = await until(() => find('#workspace'));
  const evaluate = script => workspace.webContents.executeJavaScript(script);
  await until(() => evaluate('Boolean(window.tutor)'));
  const pending = evaluate('window.tutor.ask("How do I compare voltages?")');
  await until(() => spoken.length);
  assert.deepEqual(spoken, ['Use the same units.']);
  assert.equal(await evaluate('window.tutor.state().then(state => state.messages.at(-1).role)'), 'user');
  finishAnswer();
  await pending;
  assert.deepEqual(spoken, ['Use the same units.', 'Then compare the results.']);
  const pendingDrawing = evaluate('window.tutor.ask("Draw a flowchart of taking a voltage reading on my screen")');
  await until(() => beginDrawingSpeech);
  assert.equal(find('overlay.html')?.isVisible() ?? false, false);
  beginDrawingSpeech();
  const overlay = await until(() => find('overlay.html'));
  const drawn = await until(() => overlay.webContents.executeJavaScript(
    'document.querySelector("#diagram")?.getAttribute("aria-label")'));
  assert.equal(drawn, 'Synthetic lab process. Read. Check. Report');
  assert.equal(overlay.isVisible(), true);
  await until(() => overlay.webContents.executeJavaScript(
    'matchMedia("(prefers-reduced-motion: reduce)").matches || !document.getElementById("buddy").hidden'));
  await delay(2800);
  assert.equal(await overlay.webContents.executeJavaScript(
    'matchMedia("(prefers-reduced-motion: reduce)").matches || !document.getElementById("buddy").hidden'), true,
    'the cursor follows the 15-second clip beyond the old animation cap');
  await delay(12_300);
  assert.equal(overlay.isVisible(), true, 'canvas stays visible past its old timeout while audio is playing');
  finishDrawingSpeech();
  await pendingDrawing;
  assert.equal(overlay.isVisible(), true, 'canvas remains visible after playback');
  assert.equal(requests, 2);
  assert.equal(await evaluate('window.tutor.state().then(state => state.messages.at(-1).content)'),
    'Read the voltage, check the unit, and report the value.');
  const screenQuestion = JSON.stringify('Sketch what’s on my screen');
  assert.equal(await evaluate(`window.tutor.ask(${screenQuestion})`), false);
  assert.equal(requests, 2);
  await overlay.webContents.executeJavaScript(`{
    const prototype = CanvasRenderingContext2D.prototype;
    const original = prototype.fillText;
    window.fixtureFonts = new Set();
    prototype.fillText = function (...args) { window.fixtureFonts.add(this.font); return original.apply(this, args); };
    void 0;
  }`);
  await evaluate(`window.tutor.capture({kind: 'display', displayId: ${screen.getPrimaryDisplay().id}})`);
  await evaluate(`window.tutor.ask(${screenQuestion})`);
  const sample = () => overlay.webContents.executeJavaScript(`(() => {
    const canvas = document.querySelector('#diagram');
    return { label: canvas.getAttribute('aria-label'),
      pixel: [...canvas.getContext('2d').getImageData(8, 8, 1, 1).data],
      image: canvas.toDataURL(), reduced: matchMedia('(prefers-reduced-motion: reduce)').matches };
  })()`);
  const initial = await until(async () => {
    const value = await sample();
    return value.label === 'Voltage divider on screen. V out' && value;
  });
  assert.deepEqual(initial.pixel, [255, 255, 255, 255]);
  await delay(1400);
  const final = await sample();
  if (!initial.reduced) assert.notEqual(final.image, initial.image);
  if (process.env.OMNI_TEST_OUTPUT) {
    fs.writeFileSync(path.join(process.env.OMNI_TEST_OUTPUT, 'omni-white-canvas.png'), Buffer.from(final.image.split(',')[1], 'base64'));
  }
  assert.match(await overlay.webContents.executeJavaScript('[...window.fixtureFonts].join(" ")'), /Comic Sans MS/);
  assert.equal(overlay.isVisible(), true);
  assert.equal(requests, 3);
  await evaluate(`window.tutor.settings({ route: 'frontier', cloudConsent: true, backgroundConsent: true,
    chatgptModel: 'gpt-6.1-terra' })`);
  await evaluate(`window.tutor.capture({kind: 'display', displayId: ${screen.getPrimaryDisplay().id}})`);
  await evaluate('window.tutor.ask("Creative Flow Chart and explain how this works and let me know.")');
  await until(async () => (await sample()).label === 'Heap array. Read by level. Store values. Check order');
  assert.deepEqual(spoken.slice(-2), ['Read the tree level by level.', 'Store the values in that order.']);
  assert.equal(prepared.at(-1), 'Store the values in that order.');
  assert.equal(frontierRequests.length, 1);
  assert.equal(await evaluate('window.tutor.state().then(state => state.messages.at(-1).content)'),
    'Read the tree level by level. Store the values in that order.');
  console.log('PASS early narration and desktop Canvas. Frontier passed the spoken flowchart request and screenshot to the drawing schema.');
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
