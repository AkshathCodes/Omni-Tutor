const { app, BrowserWindow, nativeImage } = require('electron');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const fs = require('node:fs');
const path = require('node:path');
app.setPath('userData', fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'omni-stream-')));
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
const windows = require('../dist/tutor/windows');
let keys;
windows.watchHotkey = callbacks => { keys = callbacks; return () => {}; };
windows.warmSpeech = () => {};
const spoken = [];
windows.speak = async (text, signal, slow, start) => { spoken.push(text); start?.(); };
const jpeg = nativeImage.createFromBitmap(Buffer.alloc(320 * 180 * 4, 255),
  { width: 320, height: 180 }).toJPEG(85).toString('base64');
windows.takeCapture = async source => ({ id: 'fixture', capturedAt: Date.now(), source,
  name: 'Fixture', size: { width: 320, height: 180 }, bounds: source.target.physical, jpeg });
const chunks = [];
let consistent = false;
require('../dist/tutor/listener').startListener = () => ({
  push: data => chunks.push(Buffer.from(data)), cancel() {},
  finish: async pcm => {
    consistent = Buffer.concat(chunks).equals(Buffer.from(pcm));
    return 'What is the capital of France';
  },
});
const { ChatGPTConnection } = require('../dist/tutor/chatgpt');
ChatGPTConnection.prototype.hydrate = async function () {
  this.state = { status: 'connected', sharing: true };
  this.models = ['gpt-6.1-terra', 'gpt-6-luna'].map(slug => ({ slug, displayName: slug }));
  this.onState();
};
let sent;
ChatGPTConnection.prototype.stream = async request => { sent = request; request.emit('Paris.'); };
require('../dist/tutor/main');
async function until(check) {
  for (let i = 0; i < 100; i++) {
    const value = await check();
    if (value) return value;
    await delay(60);
  }
  throw Error('Timed out at ' + check);
}
app.whenReady().then(async () => {
  const notch = await until(() => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('#notch')));
  const run = js => notch.webContents.executeJavaScript(js);
  await until(() => run('!!window.tutor'));
  await run('window.tutor.settings({ route:"frontier", cloudConsent:true, backgroundConsent:true, chatgptModel:"gpt-6.1-terra" })');
  keys.down({ owner: 1234, handle: '123', physical: { x: 20, y: 60, width: 320, height: 180 } });
  await until(() => chunks.length >= 3);
  assert.equal(sent, undefined);
  keys.up();
  await until(() => spoken.length);
  assert.equal(consistent, true);
  assert.equal(sent.model, 'gpt-6-luna');
  assert.equal(sent.screen, undefined);
  assert.deepEqual(spoken, ['Paris.']);
  console.log('PASS fake microphone streamed matching PCM before release, mocked Luna received text only.');
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
