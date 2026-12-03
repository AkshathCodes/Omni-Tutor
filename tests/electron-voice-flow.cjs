// Verify the actual Windows renderer and desktop overlay using a synthetic provider.
const { app, BrowserWindow } = require('electron');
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
const spoken = [];
windows.speak = async text => { spoken.push(text); };
let finishAnswer;
let requests = 0;
require('../dist/tutor/providers').streamOllama = async request => {
  requests++;
  assert.equal(request.image, undefined);
  if (request.flow) {
    request.flow({ kind: 'flow', title: 'Synthetic lab process', labels: ['Read', 'Check', 'Report'] });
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
  await evaluate('window.tutor.ask("Draw a flowchart of taking a voltage reading on my screen")');
  const overlay = await until(() => find('overlay.html'));
  const drawn = await until(() => overlay.webContents.executeJavaScript(
    'document.querySelector("#diagram")?.getAttribute("aria-label")'));
  assert.equal(drawn, 'Synthetic lab process. Read. Check. Report');
  assert.equal(overlay.isVisible(), true);
  assert.equal(requests, 2);
  assert.equal(await evaluate('window.tutor.state().then(state => state.messages.at(-1).content)'),
    'Read the voltage, check the unit, and report the value.');
  console.log('PASS narration began before generation finished, and a single flowchart request drew on the desktop.');
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
