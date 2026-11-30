const { app, BrowserWindow, safeStorage } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');

const fixture = process.env.OMNI_TEST_FIXTURE === '1';
const output = process.env.OMNI_TEST_OUTPUT;
if (!output) throw new Error('Set OMNI_TEST_OUTPUT to an empty test artifact directory.');

function evalIn(window, source) {
  return window.webContents.executeJavaScript(source, true);
}
async function until(callback, duration = 10000) {
  const start = Date.now();
  while (Date.now() - start < duration) {
    const result = await callback();
    if (result) return result;
    await delay(60);
  }
  throw Error('Timed out waiting for ' + callback);
}
const windowWith = suffix => BrowserWindow.getAllWindows().find(window =>
  window.webContents.getURL().endsWith(suffix));

const mainDir = path.resolve(__dirname, '..');
const testDir = path.join(output, fixture ? 'fixture-profile' : 'tutor-profile');
app.setPath('userData', testDir);
if (!fixture) require('../dist/tutor/main');

app.whenReady().then(async () => {
  if (fixture) {
    const window = new BrowserWindow({
      width: 640, height: 440, x: 120, y: 110, show: false, alwaysOnTop: true,
      webPreferences: { sandbox: true, nodeIntegration: false },
    });
    await window.loadFile(path.join(__dirname, 'fixture.html'));
    window.show();
    window.focus();
    await fs.writeFile(path.join(output, 'fixture.ready'), String(process.pid));
    return;
  }

  const notch = await until(() => windowWith('#notch'));
  await until(() => evalIn(notch, 'typeof window.tutor === "object" && document.readyState === "complete"'));
  assert.equal(windowWith('#workspace'), undefined);
  await evalIn(notch, 'window.tutor.window("open")');
  const workspace = await until(() => windowWith('#workspace'));
  await until(() => evalIn(workspace, 'typeof window.tutor === "object" && !!document.querySelector("#question")'));
  const initial = await evalIn(workspace, 'window.tutor.state()');
  assert.equal(initial.notchOpen, false);
  assert.ok(Math.abs(notch.getBounds().width - 88) <= 2);
  assert.equal(initial.settings.provider, 'ollama');
  await until(() => evalIn(workspace, 'window.tutor.state().then(x => x.shortcutAvailable)'));
  assert.equal(initial.capture, null);
  assert.equal(initial.settings.remember, false);
  assert.equal(await evalIn(workspace, 'typeof require'), 'undefined');
  const snap = async (window, name) => {
    const image = await window.webContents.capturePage();
    assert.equal(image.isEmpty(), false);
    await fs.writeFile(path.join(output, name + '.png'), image.toPNG());
  };
  await snap(workspace, 'workspace');
  console.log('PASS restricted Windows renderer, shortcut registration, and screenshot-free startup');

  await evalIn(workspace, 'window.tutor.settings({ provider: "demo", speak: false })');
  await evalIn(workspace, 'document.querySelector("[data-question]").click()');
  await until(() => evalIn(workspace, 'document.querySelector("#transcript").innerText.includes("limiting case")'));
  await until(() => evalIn(workspace, 'window.tutor.state().then(x => x.status === "ready" && x.messages.length === 2)'));
  assert.equal(await evalIn(workspace, 'document.querySelector("#preview-mark").hidden'), false);
  await snap(workspace, 'lesson');
  console.log('PASS offline streamed explanation and frame-bound lesson annotation');

  await evalIn(workspace, 'window.tutor.settings({ theme: "light", reducedMotion: true, remember: true })');
  await until(() => evalIn(workspace, 'document.documentElement.dataset.theme === "light"'));
  await snap(workspace, 'light');
  const file = path.join(testDir, 'tutor.json');
  const saved = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(saved.current, undefined);
  const savedHistory = JSON.parse(safeStorage.decryptString(Buffer.from(saved.history, 'base64')));
  assert.equal(savedHistory.current.messages.length, 2);
  await evalIn(workspace, 'window.tutor.settings({ remember: false, reducedMotion: false, theme: "dark" })');
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).history, undefined);
  console.log('PASS light theme, preference persistence, and history removal from disk');

  await evalIn(workspace, 'window.tutor.session("new")');
  await evalIn(workspace, 'document.querySelector("[data-question]").click()');
  await until(() => evalIn(workspace, 'window.tutor.state().then(x => x.status === "responding")'));
  await evalIn(workspace, 'document.querySelector("#stop").click()');
  await until(() => evalIn(workspace, 'window.tutor.state().then(x => x.status === "ready")'));
  assert.doesNotMatch(await evalIn(workspace, 'document.querySelector("#transcript").innerText'), /limiting case/);
  console.log('PASS interruption from the normal Stop control');

  const child = spawn(process.execPath, [__filename], {
    cwd: mainDir, env: { ...process.env, OMNI_TEST_FIXTURE: '1' }, windowsHide: true,
    stdio: 'ignore',
  });
  try {
    await until(() => fs.readFile(path.join(output, 'fixture.ready'), 'utf8').catch(() => ''));
    const { getTarget } = require('../dist/tutor/windows');
    const target = await getTarget(AbortSignal.timeout(4500));
    assert.equal(target?.owner, child.pid, 'Only the synthetic study window should be captured.');
    const powershell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    await promisify(execFile)(powershell,
      ['-NoProfile', '-Command', 'Add-Type -AssemblyName System.Windows.Forms; [Windows.Forms.SendKeys]::SendWait("^+ ")'],
      { windowsHide: true });
    const panel = await until(() => windowWith('#notch'), 9000);
    await until(() => evalIn(panel, 'window.tutor.state().then(x => x.hasTarget && x.notchOpen && x.status === "ready" && x.capture)'), 22000);
    await until(() => {
      const overlay = windowWith('overlay.html');
      return overlay?.isVisible() && overlay;
    });
    await snap(panel, 'notch-capture');
    const frame = await until(() => evalIn(panel, 'window.tutor.state().then(x => x.capture)'), 22000);
    assert.match(frame.name, /Omni Tutor QA lesson/i);
    assert.equal(frame.image, undefined);
    assert.match(await evalIn(panel, 'window.tutor.preview(' + JSON.stringify(frame.id) + ')'), /^data:image\/jpeg;base64,/);
    assert.ok(frame.size.width > 300 && frame.size.height > 200);
    assert.ok(!JSON.stringify(await fs.readFile(file, 'utf8')).includes(frame.id));
    await snap(workspace, 'capture');
    await evalIn(panel, 'document.querySelector("#notch-toggle").click()');
    await until(() => evalIn(panel, 'window.tutor.state().then(x => !x.notchOpen)'));
    assert.ok(Math.abs(panel.getBounds().width - 88) <= 2);
    assert.equal((await evalIn(workspace, 'window.tutor.state()')).capture, null);
    console.log('PASS actual global shortcut, click-through overlay, one-window capture, and dismissal cleanup');
  } finally {
    child.kill();
  }
  if (process.env.OMNI_TEST_OLLAMA !== '0') {
    const models = await evalIn(workspace, 'window.tutor.models()');
    assert.ok(models.includes('qwen3.5:4b'));
    await evalIn(workspace, 'window.tutor.session("new")');
    await evalIn(workspace, 'window.tutor.settings({ provider: "ollama", model: "qwen3.5:0.8b" })');
    const start = Date.now();
    await evalIn(workspace, 'document.querySelector("#question").value = "What is the current through a 6 ohm resistor with 12 volts across it? State the law, and answer in amperes."; document.querySelector("#compose").requestSubmit();');
    await until(() => evalIn(workspace, 'document.querySelectorAll(".turn p")[1]?.textContent?.trim()'), 110000);
    const firstTokenMs = Date.now() - start;
    await until(() => evalIn(workspace, 'window.tutor.state().then(x => x.status === "ready" && x.messages.length === 2)'), 120000);
    const final = await evalIn(workspace, 'window.tutor.state()');
    assert.equal(final.error, '');
    assert.match(final.messages.at(-1).content, /\b2\s*(?:a\b|ampere)/i);
    await snap(workspace, 'ollama');
    console.log('PASS local Ollama model discovery and correct streamed answer. First visible text in ' + firstTokenMs + ' ms.');
  }
  app.quit();
}).catch(error => {
  console.error(error);
  app.exit(1);
});
