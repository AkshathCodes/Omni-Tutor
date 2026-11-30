// Native runtime smoke test using a synthetic ChatGPT connection and question.
const { app, BrowserWindow, dialog, nativeImage, safeStorage, screen } = require('electron');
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
app.once('ready', () => { screen.getCursorScreenPoint = () => ({ x: 300, y: 255 }); });
let hotkey;
let captures = 0;
let drawingChecks = 0;
let changed = false;
let chromeChanged = false;
let targetChanged = false;
let transcriptions = 0;
const spoken = 'Which arrow shows the force?';
let spokenQuestion = spoken;
const narration = [];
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
  if (options?.visibleRegion) drawingChecks++;
  return { id: 'screen-' + ++captures, capturedAt: Date.now(), source, name: 'Synthetic study window',
    size: { width: 320, height: 180 }, bounds: studyWindow.physical,
    jpeg: targetChanged ? targetJpeg : chromeChanged ? alternateJpeg : jpeg,
    fingerprint: targetChanged ? 'target-changed' : changed ? 'changed' : chromeChanged ? 'chrome-changed' : 'same',
    labelBounds: options?.label === 'Run' ? { x: .25, y: .15, width: .2, height: .2 }
      : options?.label === 'Top arrow' ? { x: .31, y: .22, width: .055, height: .045 } : null };
};
windows.transcribe = async pcm => {
  assert.ok(pcm.byteLength >= 1600);
  transcriptions++;
  return spokenQuestion;
};
windows.speak = async (text, _signal, slow) => { narration.push({ text, slow }); };
const localRequests = [];
require('../dist/tutor/providers').streamOllama = async request => {
  localRequests.push(request);
  request.emit('Twelve volts divided by six ohms gives two amperes.');
};

const { ChatGPTConnection } = require('../dist/tutor/chatgpt');
ChatGPTConnection.prototype.hydrate = async function () {
  this.state = { status: 'connected', sharing: true, identity: { email: 'private-fixture@example.invalid' } };
  this.models = [{ slug: 'gpt-6.1-terra', displayName: 'GPT-6.1 Terra' }];
  this.onState();
};
const requests = [];
let finishGuide;
ChatGPTConnection.prototype.stream = async function (request) {
  requests.push({ model: request.model, question: request.question, fields: Object.keys(request).sort(),
    ...(request.screen ? { jpeg: request.screen.jpeg } : {}) });
  if (request.screen?.onStudyStep) {
    request.screen.onStudyStep({ title: 'Choose the area', explanation: 'Use the part touching the floor.',
      narration: 'Use the area touching the floor.',
      mark: { type: 'underline', x: .24, y: .46, width: .23, height: .025, label: 'Contact area', confidence: .97 } });
    await new Promise(resolve => { finishGuide = resolve; });
    request.screen.onStudyStep({ title: 'Compare force and area', explanation: 'Smaller contact area increases pressure.',
      narration: 'For the same force, a smaller area increases pressure.', mark: null,
      diagram: { kind: 'sketch', title: 'Same force, different pressure', items: [
        { shape: 'box', color: 'cyan', x: .08, y: .59, toX: .43, toY: .76, text: '' },
        { shape: 'box', color: 'cyan', x: .70, y: .45, toX: .83, toY: .76, text: '' },
        { shape: 'line', color: 'white', x: .04, y: .77, toX: .96, toY: .77, text: '' },
        { shape: 'arrow', color: 'amber', x: .255, y: .15, toX: .255, toY: .55, text: '' },
        { shape: 'arrow', color: 'amber', x: .765, y: .02, toX: .765, toY: .42, text: '' },
        { shape: 'text', color: 'cyan', x: .08, y: .93, toX: 0, toY: 0, text: 'Wider contact' },
        { shape: 'text', color: 'amber', x: .65, y: .93, toX: 0, toY: 0, text: 'Higher pressure' },
      ] } });
    return;
  }
  if (request.screen) request.screen.propose({
    type: 'circle', x: .25, y: .15, width: .2, height: .2, label: 'Top arrow', confidence: .95,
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
  assert.equal(BrowserWindow.getAllWindows().some(w => w.webContents.getURL().endsWith('#workspace')), false);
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
  assert.ok(Math.abs(expanded.width - 420) <= 2);
  assert.equal(await evaluate('document.querySelector("#overview-page").hidden && !document.querySelector("#tutor-page").hidden'), true);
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

  const originalSend = overlay.webContents.send;
  let cursorUpdates = 0;
  overlay.webContents.send = function (channel, ...args) {
    if (channel === 'tutor:position') cursorUpdates++;
    return originalSend.call(this, channel, ...args);
  };
  await delay(260);
  assert.ok(cursorUpdates <= 1, 'A stationary cursor should not send repeated position updates.');
  overlay.webContents.send = originalSend;
  console.log('PASS stationary cursor skips repeated position updates.');

  const snapshot = await evaluate('window.tutor.state()');
  assert.deepEqual(snapshot.chatgpt, { status: 'connected', sharing: true });
  assert.doesNotMatch(JSON.stringify(snapshot), /@example\.invalid/);
  await evaluate('window.tutor.settings({cloudConsent:true,chatgptModel:"gpt-6.1-terra",remember:true,speak:false})');
  await evaluate('document.querySelector("#companion-dashboard").click()');
  await until(() => evaluate('!document.querySelector("#overview-page").hidden'));
  const preview = await notch.webContents.capturePage();
  await fs.writeFile(path.join(output, 'omni-native-dashboard.png'), preview.toPNG());
  await evaluate('document.querySelector("#notch-toggle").click()');
  await until(() => evaluate('document.documentElement.dataset.notch === "closed"'));
  await evaluate('document.querySelector("#notch-toggle").click()');
  await until(() => evaluate('document.documentElement.dataset.notch === "open" && !document.querySelector("#tutor-page").hidden'));
  await evaluate('document.querySelector("[data-route=frontier]").click()');
  await until(() => evaluate('window.tutor.state().then(x => x.settings.route === "frontier")'));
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
  assert.equal(await evaluate('document.documentElement.dataset.companion === "true"'), true);
  await fs.writeFile(path.join(output, 'omni-companion-answer.png'), (await notch.webContents.capturePage()).toPNG());
  assert.equal(reviews.length, 2);
  assert.deepEqual(requests, [{ model: 'gpt-6.1-terra', question: { role: 'user', content: question },
    fields: ['emit', 'model', 'question', 'signal'] }]);
  const saved = await fs.readFile(path.join(profile, 'tutor.json'), 'utf8');
  assert.ok(!saved.includes(question));
  const decrypted = safeStorage.decryptString(Buffer.from(JSON.parse(saved).history, 'base64'));
  assert.ok(decrypted.includes(question));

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
  await until(() => reviews.length === 3);
  await until(() => evaluate('document.querySelector("#question").value === ' + JSON.stringify(spoken)));
  assert.equal(await evaluate('document.documentElement.dataset.companion === "true"'), true);
  assert.equal(await evaluate('document.querySelector("#capture-preview").getBoundingClientRect().width > 0'), true);
  const localFrame = await evaluate('window.tutor.state().then(x => x.capture)');
  assert.equal(localFrame.image, undefined);
  assert.equal(await evaluate('window.tutor.preview("expired")'), null);
  assert.equal(transcriptions, 1);
  assert.equal(await evaluate('window.fixtureRecorder.stream.getTracks().every(track => track.readyState === "ended")'), true);
  await fs.writeFile(path.join(output, 'omni-screen-review.png'), (await notch.webContents.capturePage()).toPNG());
  assert.equal(reviews.length, 3);
  assert.equal(requests.length, 1);
  assert.match(reviews[2].message, /screenshot and question/);
  assert.ok(reviews[2].detail.endsWith(spoken));
  await evaluate('document.querySelector("#compose").requestSubmit()');
  await until(() => evaluate('window.tutor.state().then(x => x.status === "ready" && x.mark?.label === "Top arrow")'));
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1], { model: 'gpt-6.1-terra', question: { role: 'user', content: spoken },
    fields: ['emit', 'model', 'question', 'screen', 'signal'], jpeg });
  assert.equal(captures, 2);
  await until(() => overlay.webContents.executeJavaScript('!document.querySelector("#mark").hidden && document.querySelector("#mark").textContent === "Top arrow"'));
  const grounded = await evaluate('window.tutor.state().then(x => x.mark)');
  assert.equal(grounded.type, 'circle');
  assert.ok(grounded.x > .29 && grounded.x < .31);
  assert.ok(grounded.width < .1);
  await delay(310);
  const groundedPreview = await overlay.webContents.capturePage({
    x: 202 - overlay.getBounds().x, y: 182 - overlay.getBounds().y, width: 140, height: 105,
  });
  await fs.writeFile(path.join(output, 'omni-grounded-circle.png'), groundedPreview.toPNG());
  console.log('PASS the Terra shape was aligned to a nearby exact label on the verified frame.');

  // Preview the annotation only when rechecking the desktop finds changed pixels.
  hotkey.down(studyWindow);
  await until(() => evaluate('window.fixtureRecorder?.state === "recording"'));
  await until(() => captures === 3);
  await delay(350);
  changed = true;
  hotkey.up();
  await until(() => evaluate('window.tutor.state().then(x => x.status === "ready" && x.mark?.frameId === "screen-3")'));
  assert.equal(captures, 4);
  assert.equal(await overlay.webContents.executeJavaScript('document.querySelector("#mark").hidden'), true);
  console.log('PASS held microphone and screenshot preview, approval before ChatGPT vision, and desktop mark gated on unchanged pixels.');

  changed = false;
  spokenQuestion = '';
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
  assert.equal(drawingChecks, 3);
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
  assert.equal(drawingChecks, 3);
  assert.equal(requests.length, 3);
  console.log('PASS changed pixels inside the target prevent local drawing.');

  targetChanged = false;
  await evaluate('window.tutor.settings({cloudConsent:true})');
  const nextFrame = 'screen-' + (captures + 1);
  hotkey.down(studyWindow);
  await until(() => evaluate('window.tutor.state().then(x => x.capture?.id === ' + JSON.stringify(nextFrame) + ')'));
  hotkey.up();
  await until(() => evaluate('window.tutor.state().then(x => x.status === "ready")'));
  await until(() => evaluate('!document.querySelector("#send").disabled'));
  await evaluate('document.querySelector("#question").value = "Walk me through pressure with voice."; document.querySelector("#compose").requestSubmit();');
  await until(() => narration.length === 1);
  assert.equal(await overlay.webContents.executeJavaScript('!document.querySelector("#mark").hidden'), true);
  assert.equal(await evaluate('document.querySelector("#next-study").hidden'), true);
  finishGuide();
  await until(() => evaluate('!document.querySelector("#next-study").hidden'));
  assert.equal(requests.length, 4);
  assert.deepEqual(narration, [{ text: 'Use the area touching the floor.', slow: true }]);
  assert.equal(await evaluate('window.tutor.state().then(x => x.draft.includes("Compare force and area"))'), false);
  await evaluate('document.querySelector("#next-study").click()');
  await until(() => evaluate('window.tutor.state().then(x => x.status === "ready" && !x.study)'));
  assert.equal(requests.length, 4);
  assert.deepEqual(narration.at(-1), { text: 'For the same force, a smaller area increases pressure.', slow: true });
  const board = await overlay.webContents.executeJavaScript(`(() => {
    const canvas = document.querySelector('#diagram');
    const { x, y, width, height } = canvas.getBoundingClientRect();
    return { x, y, width, height, label: canvas.getAttribute('aria-label'),
      painted: canvas.getContext('2d').getImageData(12, 12, 1, 1).data[3] > 0,
      clickThrough: getComputedStyle(canvas).pointerEvents === 'none' };
  })()`);
  assert.equal(board.clickThrough, true);
  assert.equal(board.painted, true);
  assert.match(board.label, /Same force, different pressure.*Higher pressure/);
  await delay(300);
  const illustration = await overlay.webContents.capturePage({ x: board.x, y: board.y, width: board.width, height: board.height });
  assert.ok(illustration.toBitmap().some((byte, index) => index % 4 !== 3 && byte > 200),
    'The composited diagram should contain visible ink.');
  await fs.writeFile(path.join(output, 'omni-study-canvas.png'), illustration.toPNG());
  console.log('PASS guided narration and page ink start before the response finishes, and Next shows a click-through canvas from one reviewed request.');

  await evaluate('document.querySelector("[data-route=local]").click()');
  await until(() => evaluate('window.tutor.state().then(x => x.settings.route === "local")'));
  spokenQuestion = 'How much current flows through six ohms at twelve volts?';
  hotkey.down(studyWindow);
  await until(() => evaluate('window.fixtureRecorder?.state === "recording"'));
  await delay(350);
  hotkey.up();
  await until(() => evaluate('document.querySelector("#transcript").textContent.includes("two amperes")'));
  assert.equal(localRequests.length, 1);
  assert.equal(localRequests[0].image, jpeg);
  assert.equal(requests.length, 4);
  assert.equal(reviews.length, 6);
  assert.equal(await evaluate('document.documentElement.dataset.companion === "true" && document.querySelector("#overview-page").hidden'), true);
  console.log('PASS Local and Frontier stay in the companion, with automatic hotkey submission and no ChatGPT request for Local.');

  // A shortcut pressed in Omni should reuse the study window selected when its companion opened.
  await evaluate('document.querySelector("#notch-toggle").click()');
  await until(() => evaluate('document.documentElement.dataset.notch === "closed"'));
  await evaluate('document.querySelector("#notch-toggle").click()');
  await until(() => evaluate('window.tutor.state().then(x => x.notchOpen && x.hasTarget)'));
  const ownHandle = notch.getNativeWindowHandle();
  const ownWindow = { handle: String(ownHandle.length === 8 ? ownHandle.readBigUInt64LE() : ownHandle.readUInt32LE()),
    owner: process.pid };
  const previousCaptures = captures;
  spokenQuestion = '';
  hotkey.down(ownWindow);
  await until(() => evaluate('window.tutor.state().then(x => x.capture?.name === "Synthetic study window")'));
  assert.equal(captures, previousCaptures + 1);
  hotkey.up();
  await until(() => evaluate('window.tutor.state().then(x => x.status === "ready")'));
  console.log('PASS a shortcut in the companion captures its previously selected study window.');

  await evaluate('document.querySelector("#notch-toggle").click()');
  await until(() => evaluate('document.documentElement.dataset.notch === "closed"'));
  spokenQuestion = 'What does the visible diagram show?';
  hotkey.down(ownWindow);
  await until(() => evaluate('window.fixtureRecorder?.state === "recording"'));
  await delay(350);
  hotkey.up();
  await until(() => evaluate('document.querySelector("#question").value === ' + JSON.stringify(spokenQuestion)));
  assert.equal(captures, previousCaptures + 1);
  assert.equal(localRequests.length, 1);
  assert.equal(requests.length, 4);
  assert.match(await evaluate('document.querySelector("#error").textContent'), /text-only/i);
  console.log('PASS no target leaves the transcribed question for an explicit text-only send.');

  assert.equal(await evaluate('window.tutor.ask("What is on my screen right now?")'), false);
  assert.equal(requests.length, 4);
  assert.equal(localRequests.length, 1);
  await evaluate('document.querySelector("#notch-toggle").click()');
  await until(() => evaluate('document.documentElement.dataset.notch === "closed"'));
  await evaluate('document.querySelector("#notch-toggle").click()');
  await until(() => evaluate('window.tutor.state().then(x => x.notchOpen && x.hasTarget)'));
  await evaluate('window.tutor.settings({route:"frontier"})');
  await evaluate('window.tutor.capture({kind:"window"})');
  await until(() => evaluate('document.querySelector("#capture-preview").naturalWidth === 320'));
  await evaluate('window.tutor.ask("What does this show?")');
  assert.equal(requests.length, 5);
  assert.equal(requests.at(-1).jpeg, jpeg);
  assert.match(reviews.at(-1).detail, /One screenshot of Synthetic study window/);
  assert.equal(await evaluate('window.tutor.state().then(x => x.capture.attached)'), false);

  chromeChanged = true;
  await evaluate('window.tutor.ask("What is on my screen right now?")');
  assert.equal(requests.length, 6);
  assert.equal(requests.at(-1).jpeg, alternateJpeg);
  console.log('PASS Frontier receives a manually staged screenshot or a freshly captured window. A screen question with no window sends nothing.');

  await evaluate('document.querySelector("#notch-toggle").click()');
  await until(() => evaluate('document.documentElement.dataset.notch === "closed"'));
  assert.deepEqual(shapes.get(notch.id), [{ x: 0, y: 0, width: 88, height: 24 }]);
  assert.equal(notch.isVisible(), true);
  console.log('PASS native notch expansion and collapse, trusted confirmation cancellation and approval, one-question dispatch, and Windows-encrypted history.');
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
