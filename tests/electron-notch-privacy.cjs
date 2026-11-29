// Native runtime smoke test using a synthetic ChatGPT connection and question.
const { app, BrowserWindow, dialog, nativeImage, safeStorage } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const output = process.env.OMNI_TEST_OUTPUT;
if (!output) throw Error('Set OMNI_TEST_OUTPUT to an empty test directory.');
const profile = path.join(output, 'notch-privacy-profile');
app.setPath('userData', profile);
app.commandLine.appendSwitch('use-fake-device-for-media-stream');

const windows = require('../dist/tutor/windows');
const studyWindow = { handle: '1234', owner: 5678, physical: { x: 140, y: 165, width: 320, height: 180 } };
let hotkey;
let captures = 0;
let foregroundChecks = 0;
let changed = false;
let chromeChanged = false;
let targetChanged = false;
let transcriptions = 0;
const jpeg = nativeImage.createFromBitmap(Buffer.alloc(320 * 180 * 4, 255), { width: 320, height: 180 })
  .toJPEG(85).toString('base64');
const alternatePixels = Buffer.alloc(320 * 180 * 4, 255);
for (let y = 0; y < 9; y++) alternatePixels.fill(80, y * 320 * 4, (y * 320 + 32) * 4);
const alternateJpeg = nativeImage.createFromBitmap(alternatePixels, { width: 320, height: 180 })
  .toJPEG(85).toString('base64');
for (let y = 32; y < 43; y++) alternatePixels.fill(35, (y * 320 + 96) * 4, (y * 320 + 118) * 4);
const targetJpeg = nativeImage.createFromBitmap(alternatePixels, { width: 320, height: 180 })
  .toJPEG(85).toString('base64');
windows.watchHotkey = callbacks => { hotkey = callbacks; callbacks.availability(true); return () => {}; };
windows.getTarget = async (_signal, handle) => {
  if (handle !== undefined) assert.equal(handle, studyWindow.handle);
  return studyWindow;
};
windows.takeCapture = async (source, _signal, options) => {
  assert.deepEqual(source, { kind: 'window', target: studyWindow });
  if (options?.foreground) foregroundChecks++;
  return { id: 'screen-' + ++captures, capturedAt: Date.now(), source, name: 'Synthetic study window',
    size: { width: 320, height: 180 }, bounds: studyWindow.physical,
    jpeg: targetChanged ? targetJpeg : chromeChanged ? alternateJpeg : jpeg,
    fingerprint: targetChanged ? 'target-changed' : changed ? 'changed' : chromeChanged ? 'chrome-changed' : 'same',
    labelBounds: options?.label === 'Run' ? { x: .25, y: .15, width: .2, height: .2 } : null };
};
windows.transcribe = async pcm => {
  assert.ok(pcm.byteLength >= 1600);
  transcriptions++;
  return 'Which arrow shows the force?';
};

const { ChatGPTConnection } = require('../dist/tutor/chatgpt');
ChatGPTConnection.prototype.hydrate = async function () {
  this.state = { status: 'connected', sharing: true, identity: { email: 'private-fixture@example.invalid' } };
  this.models = [{ slug: 'gpt-6.2-sol', displayName: 'GPT‑6.2 Sol' }];
  this.onState();
};
const requests = [];
ChatGPTConnection.prototype.stream = async function (request) {
  requests.push({ model: request.model, question: request.question, fields: Object.keys(request).sort(),
    ...(request.screen ? { jpeg: request.screen.jpeg } : {}) });
  if (request.screen) request.screen.propose({
    type: 'arrow', x: .25, y: .15, width: .2, height: .2, label: 'Top arrow', confidence: .95,
  });
  request.emit('Use sine for the component opposite the angle.');
};
const reviews = [];
dialog.showMessageBox = async (_owner, details) => {
  reviews.push(details);
  return { response: [1, 3].includes(reviews.length) ? 0 : 1, checkboxChecked: false };
};

const shapes = new Map();
const setShape = BrowserWindow.prototype.setShape;
BrowserWindow.prototype.setShape = function (rects) {
  shapes.set(this.id, rects);
  return setShape.call(this, rects);
};
require('../dist/tutor/main');

async function until(check) {
  for (let i = 0; i < 140; i++) {
    const result = await check();
    if (result) return result;
    await delay(70);
  }
  throw Error('Timed out: ' + check);
}

app.whenReady().then(async () => {
  const notch = await until(() => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('#notch')));
  const evaluate = script => notch.webContents.executeJavaScript(script, true);
  await until(() => evaluate('document.readyState === "complete" && !document.querySelector("#notch").hidden'));
  assert.deepEqual(shapes.get(notch.id), [{ x: 0, y: 0, width: 88, height: 24 }]);
  assert.ok(Math.abs(notch.getBounds().width - 88) <= 2);
  const slit = await evaluate(`(() => {
    const trigger = document.querySelector("#notch-toggle");
    const line = getComputedStyle(trigger, "::before");
    return { width: line.width, height: line.height, color: line.backgroundColor,
      bare: trigger.childElementCount === 0 && !trigger.textContent.trim() };
  })()`);
  assert.deepEqual(slit, { width: '60px', height: '3px', color: 'rgb(70, 155, 241)', bare: true });
  const collapsedPreview = await notch.webContents.capturePage();
  await fs.writeFile(path.join(output, 'omni-native-slit.png'), collapsedPreview.toPNG());
  await evaluate('document.querySelector("#notch-toggle").click()');
  await until(() => evaluate('document.documentElement.dataset.notch === "open"'));
  const expanded = notch.getBounds();
  assert.deepEqual(shapes.get(notch.id), []);
  assert.ok(expanded.width > 88 && expanded.height > 24);
  assert.equal(await evaluate('document.querySelector("#overview-page h1").textContent'), 'Study dashboard');
  const overlay = await until(() => BrowserWindow.getAllWindows().find(window =>
    window.webContents.getURL().endsWith('/overlay.html') && window.isVisible()));
  const pointer = await until(() => overlay.webContents.executeJavaScript(`(() => {
    const buddy = document.querySelector("#buddy");
    if (!buddy || buddy.hidden) return null;
    const shape = document.querySelector(".buddy-pointer");
    if (!shape) return null;
    return {
      body: getComputedStyle(shape, "::after").backgroundColor,
      facet: getComputedStyle(shape.querySelector("i")).backgroundColor,
      polygon: getComputedStyle(shape, "::before").clipPath.startsWith("polygon("),
    };
  })()`));
  assert.deepEqual(pointer, { body: 'rgb(22, 118, 236)', facet: 'rgb(107, 198, 255)', polygon: true });
  console.log('PASS 60 × 3 blue slit with no mark or text, and native blue faceted companion cursor.');

  const snapshot = await evaluate('window.tutor.state()');
  assert.deepEqual(snapshot.chatgpt, { status: 'connected', sharing: true });
  assert.doesNotMatch(JSON.stringify(snapshot), /@example\.invalid/);
  await evaluate('window.tutor.settings({cloudConsent:true,mode:"deep",chatgptModel:"gpt-6.2-sol",remember:true})');
  const preview = await notch.webContents.capturePage();
  await fs.writeFile(path.join(output, 'omni-native-dashboard.png'), preview.toPNG());
  await evaluate('document.querySelector("#notch-reason").click()');
  await until(() => evaluate('!document.querySelector("#tutor-page").hidden'));
  const question = 'Why does the vertical force component use sine?';
  await evaluate('document.querySelector("#question").value=' + JSON.stringify(question) +
    ';document.querySelector("#compose").requestSubmit()');
  await until(() => evaluate('document.querySelector("#question").value === ' + JSON.stringify(question)));
  assert.equal(reviews.length, 1);
  assert.equal(requests.length, 0);
  assert.ok(reviews[0].detail.endsWith(question));
  assert.equal(reviews[0].defaultId, 0);
  assert.equal(reviews[0].cancelId, 0);

  await evaluate('document.querySelector("#compose").requestSubmit()');
  await until(() => evaluate('document.querySelector("#transcript").textContent.includes("component opposite")'));
  assert.equal(reviews.length, 2);
  assert.deepEqual(requests, [{ model: 'gpt-6.2-sol', question: { role: 'user', content: question },
    fields: ['emit', 'model', 'question', 'signal'] }]);
  const saved = await fs.readFile(path.join(profile, 'tutor.json'), 'utf8');
  assert.ok(!saved.includes(question));
  const decrypted = safeStorage.decryptString(Buffer.from(JSON.parse(saved).history, 'base64'));
  assert.ok(decrypted.includes(question));

  await evaluate('window.tutor.settings({mode:"fast"})');
  await evaluate(`(() => {
    const start = MediaRecorder.prototype.start;
    MediaRecorder.prototype.start = function (...args) {
      window.fixtureRecorder = this;
      return start.apply(this, args);
    };
  })()`);
  hotkey.down(studyWindow);
  await until(() => evaluate('window.fixtureRecorder?.state === "recording"'));
  await until(() => evaluate('document.querySelector("#capture-preview").naturalWidth === 320'));
  assert.equal(await evaluate('document.documentElement.dataset.notch'), 'closed');
  await until(() => overlay.webContents.executeJavaScript('document.querySelector("#buddy").dataset.state === "listening"'));
  assert.equal(transcriptions, 0);
  assert.equal(requests.length, 1);
  await delay(350);
  hotkey.up();
  const spoken = 'Which arrow shows the force?';
  await until(() => evaluate('document.querySelector("#question").value === ' + JSON.stringify(spoken)));
  assert.equal(await evaluate('document.querySelector("#capture-preview").getBoundingClientRect().width > 0'), true);
  const localFrame = await evaluate('window.tutor.state().then(x => x.capture)');
  assert.equal(localFrame.image, undefined);
  assert.equal(await evaluate('window.tutor.preview("expired")'), null);
  assert.equal(transcriptions, 1);
  assert.equal(await evaluate('window.fixtureRecorder.stream.getTracks().every(track => track.readyState === "ended")'), true);
  await fs.writeFile(path.join(output, 'omni-screen-review.png'), (await notch.webContents.capturePage()).toPNG());
  await evaluate('document.querySelector("#compose").requestSubmit()');
  await until(() => evaluate('document.querySelector("#question").value === ' + JSON.stringify(spoken)));
  assert.equal(reviews.length, 3);
  assert.equal(requests.length, 1);
  assert.match(reviews[2].message, /screenshot and question/);
  assert.ok(reviews[2].detail.endsWith(spoken));
  await evaluate('document.querySelector("#compose").requestSubmit()');
  await until(() => evaluate('window.tutor.state().then(x => x.status === "ready" && x.mark?.label === "Top arrow")'));
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1], { model: 'gpt-6.2-sol', question: { role: 'user', content: spoken },
    fields: ['emit', 'model', 'question', 'screen', 'signal'], jpeg });
  assert.equal(captures, 2);
  await until(() => overlay.webContents.executeJavaScript('!document.querySelector("#mark").hidden && document.querySelector("#mark").textContent === "Top arrow"'));

  // Preview the annotation only when rechecking the desktop finds changed pixels.
  hotkey.down(studyWindow);
  await until(() => evaluate('window.fixtureRecorder?.state === "recording"'));
  await until(() => captures === 3);
  await delay(350);
  hotkey.up();
  await until(() => evaluate('document.querySelector("#question").value === ' + JSON.stringify(spoken)));
  changed = true;
  await evaluate('document.querySelector("#compose").requestSubmit()');
  await until(() => evaluate('window.tutor.state().then(x => x.status === "ready" && x.mark?.frameId === "screen-3")'));
  assert.equal(captures, 4);
  assert.equal(await overlay.webContents.executeJavaScript('document.querySelector("#mark").hidden'), true);
  console.log('PASS held microphone and screenshot preview, approval before ChatGPT vision, and desktop mark gated on unchanged pixels.');

  changed = false;
  await evaluate('window.tutor.settings({cloudConsent:false})');
  hotkey.down(studyWindow);
  await until(() => captures === 5);
  hotkey.up();
  await until(() => evaluate('window.tutor.state().then(x => x.status === "ready")'));
  await until(() => evaluate('!document.querySelector("#send").disabled'));
  chromeChanged = true;
  await evaluate('document.querySelector("#question").value = "Circle Run."; document.querySelector("#compose").requestSubmit();');
  await until(() => evaluate('window.tutor.state().then(x => x.status === "ready" && x.mark?.frameId === "screen-5")'));
  assert.equal(reviews.length, 5);
  assert.equal(requests.length, 3);
  assert.equal(foregroundChecks, 3);
  await until(() => overlay.webContents.executeJavaScript(`(() => {
    const mark = document.querySelector('#mark');
    const buddy = document.querySelector('#buddy');
    return !mark.hidden && mark.classList.contains('circle') && mark.textContent === 'Run' &&
      !buddy.hidden && buddy.dataset.state === 'pointing';
  })()`));
  const overlayBounds = overlay.getBounds();
  assert.deepEqual(await overlay.webContents.executeJavaScript(`(() => {
    const mark = document.querySelector('#mark');
    return [mark.style.transform, mark.style.width, mark.style.height];
  })()`), ['translate(' + (220 - overlayBounds.x) + 'px, ' + (192 - overlayBounds.y) + 'px)', '64px', '36px']);
  await delay(320);
  const markImage = await overlay.webContents.capturePage({ x: 205 - overlayBounds.x, y: 174 - overlayBounds.y,
    width: 180, height: 110 });
  await fs.writeFile(path.join(output, 'omni-native-local-point.png'), markImage.toPNG());
  console.log('PASS exact-label annotation bypasses ChatGPT and places the blue pointer and circle at validated desktop coordinates.');

  chromeChanged = false;
  hotkey.down(studyWindow);
  await until(() => captures === 8);
  hotkey.up();
  await until(() => evaluate('window.tutor.state().then(x => x.status === "ready")'));
  targetChanged = true;
  assert.equal(await evaluate('window.tutor.ask("Circle Run.")'), false);
  assert.equal(await evaluate('window.tutor.state().then(x => x.mark)'), null);
  assert.equal(foregroundChecks, 3);
  assert.equal(requests.length, 3);
  console.log('PASS changed pixels inside the target prevent local drawing.');

  await evaluate('document.querySelector("#notch-toggle").click()');
  await until(() => evaluate('document.documentElement.dataset.notch === "closed"'));
  assert.deepEqual(shapes.get(notch.id), [{ x: 0, y: 0, width: 88, height: 24 }]);
  assert.equal(notch.isVisible(), true);
  console.log('PASS native notch expansion and collapse, trusted confirmation cancellation and approval, one-question dispatch, and Windows-encrypted history.');
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
