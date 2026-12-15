// Native targeted-capture test using a synthetic window. No full-display capture.
const assert = require('node:assert/strict');
const Module = require('node:module');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

const load = Module._load;
Module._load = function (specifier, ...args) {
  return specifier === 'electron' ? { screen: {
    screenToDipRect: (_window, rect) => rect,
    getAllDisplays: () => [{ bounds: { x: 0, y: 0, width: 3840, height: 2160 } }],
    getDisplayMatching: () => ({ bounds: { x: 0, y: 0, width: 3840, height: 2160 } }),
  } } : load.call(this, specifier, ...args);
};
const { getTarget, resolveWindowAnchor, takeCapture, watchHotkey } = require('../dist/tutor/windows');
Module._load = load;

const fixture = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class CaptureFixtureShell {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr FindWindow(string className, string title);
}
'@
$form = [Windows.Forms.Form]::new()
$form.Text = 'Omni Tutor Capture Fixture'
$form.StartPosition = [Windows.Forms.FormStartPosition]::Manual
$form.Location = [Drawing.Point]::new(190, 170)
$form.Size = [Drawing.Size]::new(620, 410)
$form.BackColor = [Drawing.Color]::MidnightBlue
$form.ShowInTaskbar = $false
$form.TopMost = $true
$panel = [Windows.Forms.Panel]::new()
$panel.Dock = [Windows.Forms.DockStyle]::Left
$panel.Width = 210
$panel.BackColor = [Drawing.Color]::Thistle
$panel.AutoScroll = $true
$panel.AutoScrollMinSize = [Drawing.Size]::new(0, 800)
$form.Controls.Add($panel)
$studyPane = [Windows.Forms.Panel]::new()
$studyPane.SetBounds(220, 60, 340, 145)
$studyPane.AutoScroll = $true
$studyPane.AutoScrollMinSize = [Drawing.Size]::new(0, 400)
$form.Controls.Add($studyPane)
$button = [Windows.Forms.Button]::new()
$button.Text = 'Run'
$button.SetBounds(60, 60, 90, 40)
$studyPane.Controls.Add($button)
foreach ($x in 280,430) {
  $duplicate = [Windows.Forms.Button]::new()
  $duplicate.Text = 'Duplicate'
  $duplicate.SetBounds($x, 220, 90, 40)
  $form.Controls.Add($duplicate)
}
$occluder = [Windows.Forms.Form]::new()
$occluder.Text = 'Fixture controls'
$occluder.StartPosition = [Windows.Forms.FormStartPosition]::Manual
$occluder.SetBounds(205, 180, 205, 180)
$occluder.TopMost = $true
$occluder.ShowInTaskbar = $false
$timer = [Windows.Forms.Timer]::new()
$timer.Interval = 80
$timer.add_Tick({
  if ([IO.File]::Exists($env:OMNI_CAPTURE_READY + '.sidebar') -and
      ![IO.File]::Exists($env:OMNI_CAPTURE_READY + '.sidebar-done')) {
    $panel.AutoScrollPosition = [Drawing.Point]::new(0, 30)
    [IO.File]::WriteAllText($env:OMNI_CAPTURE_READY + '.sidebar-done', 'ok')
  }
  if ([IO.File]::Exists($env:OMNI_CAPTURE_READY + '.move') -and
      ![IO.File]::Exists($env:OMNI_CAPTURE_READY + '.moved')) {
    $studyPane.AutoScrollPosition = [Drawing.Point]::new(0, 30)
    [IO.File]::WriteAllText($env:OMNI_CAPTURE_READY + '.moved', 'ok')
  }
  if ([IO.File]::Exists($env:OMNI_CAPTURE_READY + '.cover')) {
    $timer.Stop()
    $button.Hide()
    $occluder.Show()
    $occluder.Activate()
    [IO.File]::WriteAllText($env:OMNI_CAPTURE_READY + '.covered', 'ok')
  }
})
$form.add_Shown({
  $taskbar = [CaptureFixtureShell]::FindWindow('Shell_TrayWnd', $null)
  [IO.File]::WriteAllText($env:OMNI_CAPTURE_READY + '.taskbar', $taskbar.ToInt64().ToString())
  [IO.File]::WriteAllText($env:OMNI_CAPTURE_READY,$form.Handle.ToInt64().ToString())
  $timer.Start()
})
[Windows.Forms.Application]::Run($form)
`;

async function verify() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'omni-capture-test-'));
  const ready = path.join(directory, 'ready.txt');
  const executable = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const child = spawn(executable, ['-NoProfile', '-NonInteractive', '-EncodedCommand',
    Buffer.from(fixture, 'utf16le').toString('base64')], {
    windowsHide: true, env: { ...process.env, OMNI_CAPTURE_READY: ready }, stdio: 'ignore',
  });
  try {
    let handle;
    for (let attempt = 0; attempt < 80 && !handle; attempt++) {
      handle = await fs.readFile(ready, 'utf8').catch(() => '');
      if (!handle) await wait(75);
    }
    assert.match(handle || '', /^\d+$/);
    const taskbar = await fs.readFile(ready + '.taskbar', 'utf8');
    assert.match(taskbar, /^[1-9]\d*$/);
    assert.equal(await getTarget(AbortSignal.timeout(7000), taskbar), null, 'Taskbar cannot be an automatic study target');
    console.log('PASS the native study-window selector rejected the Windows taskbar.');
    const target = await getTarget(AbortSignal.timeout(7000), handle);
    assert.equal(target?.handle, handle);
    assert.equal(target?.owner, child.pid);
    const shot = await takeCapture({ kind: 'window', target }, AbortSignal.timeout(11500));
    assert.equal(shot.name, 'Omni Tutor Capture Fixture');
    assert.equal(shot.size.width, target.physical.width);
    assert.equal(shot.size.height, target.physical.height);
    assert.equal(Buffer.from(shot.jpeg, 'base64').readUInt16BE(0), 0xffd8);
    assert.match(shot.fingerprint, /^[a-f0-9]{64}$/);
    const labeled = await takeCapture({ kind: 'window', target }, AbortSignal.timeout(11500), { label: 'run' });
    assert.deepEqual(labeled.bounds, shot.bounds);
    assert.deepEqual(labeled.size, shot.size);
    assert.ok(labeled.labelBounds.x > .3 && labeled.labelBounds.x < .65);
    assert.ok(labeled.labelBounds.y > .2 && labeled.labelBounds.y < .55);
    assert.ok(labeled.labelId);
    const resolve = id => resolveWindowAnchor(target, 'run', id, AbortSignal.timeout(5000));
    const anchor = await resolve(labeled.labelId);
    assert.deepEqual(anchor.region, labeled.labelBounds);
    await assert.rejects(resolve('wrong-identity'));
    await fs.writeFile(ready + '.sidebar', 'scroll');
    await wait(250);
    assert.equal(await fs.readFile(ready + '.sidebar-done', 'utf8'), 'ok');
    assert.deepEqual(await resolve(labeled.labelId), anchor);
    await fs.writeFile(ready + '.move', 'move');
    assert.equal(await fs.readFile(ready + '.moved', 'utf8').catch(async () => {
      await wait(250);
      return fs.readFile(ready + '.moved', 'utf8');
    }), 'ok');
    const moved = await resolve(labeled.labelId);
    assert.deepEqual(moved.bounds, anchor.bounds);
    assert.ok(moved.region.y < anchor.region.y);
    console.log('PASS the anchor followed its scrolling pane and ignored sidebar scrolling.');
    for (const label of ['Duplicate', 'Missing', 'Run*']) {
      const unmatched = await takeCapture({ kind: 'window', target }, AbortSignal.timeout(11500), { label });
      assert.equal(unmatched.labelBounds, null);
    }
    console.log('PASS native accessibility locates one exact label in the captured window and rejects ambiguous or missing labels.');
    const uncovered = { x: .62, y: .55, width: .26, height: .24 };
    const covered = { x: .075, y: .18, width: .20, height: .21 };
    await takeCapture({ kind: 'window', target }, AbortSignal.timeout(11500), { visibleRegion: covered });
    console.log('PASS Win32 validated the test region before the controls covered it.');
    await fs.writeFile(ready + '.cover', 'cover');
    let active = false;
    for (let attempt = 0; attempt < 60 && !active; attempt++) {
      active = await fs.stat(ready + '.covered').then(() => true, () => false);
      if (!active) await wait(75);
    }
    assert.equal(active, true);
    await assert.rejects(resolve(labeled.labelId));
    await assert.rejects(takeCapture({ kind: 'window', target }, AbortSignal.timeout(11500),
      { visibleRegion: covered }), error => {
      assert.match(error.cause?.stderr ?? '', /Drawing region is covered/);
      return true;
    });
    await takeCapture({ kind: 'window', target }, AbortSignal.timeout(11500), { visibleRegion: uncovered });
    console.log('PASS Win32 rejected a covered annotation and allowed a visible section of the same window.');
    await assert.rejects(takeCapture({ kind: 'window', target: { ...target, owner: 1 } },
      AbortSignal.timeout(11500)), /could not capture/i);
    if (process.env.OMNI_TEST_VISION === '1') {
      const { streamOllama } = require('../dist/tutor/providers');
      let answer = '';
      await streamOllama({
        model: 'qwen3.5:0.8b', mode: 'fast', image: shot.jpeg,
        messages: [{ role: 'user', content: 'What two main colors fill the large plain areas in this screenshot? Answer with just the colors.' }],
        signal: AbortSignal.timeout(90000), emit: chunk => { answer += chunk; },
      });
      assert.match(answer, /(?:purpl|thistle|lavender|lilac|violet)/i);
      assert.match(answer, /(?:blue|navy)/i);
      console.log('PASS local vision described the synthetic capture:', answer.trim().slice(0, 180));
    }
    console.log('PASS Windows captured the exact synthetic window (' + shot.size.width + ' × ' + shot.size.height +
      ') and rejected a mismatched process ID.');
    let shortcutReady = false;
    const stopWatching = watchHotkey({ availability: value => { shortcutReady = value; }, down: () => {}, up: () => {} });
    try {
      for (let attempt = 0; attempt < 60 && !shortcutReady; attempt++) await wait(50);
      assert.equal(shortcutReady, true, 'Native shortcut monitor initialized');
      console.log('PASS the Windows shortcut monitor initialized.');
    } finally { stopWatching(); }
  } finally {
    const exited = new Promise(resolve => child.once('exit', resolve));
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await exited;
    }
    await Promise.all(['', '.cover', '.covered', '.move', '.moved', '.sidebar', '.sidebar-done', '.taskbar']
      .map(suffix => fs.unlink(ready + suffix).catch(() => {})));
    await fs.rmdir(directory);
  }
}

verify().catch(error => {
  console.error(error.cause?.stderr?.trim() || error.stderr?.trim() || error.message);
  process.exitCode = 1;
});
