// Opt-in, live QA. Send only the approved image named in each local manifest entry.
const { app, BrowserWindow, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { setTimeout: pause } = require('node:timers/promises');
const { ChatGPTConnection } = require('../dist/tutor/chatgpt');
const { DesktopOverlay } = require('../dist/tutor/desktop');
const { validateAnnotation } = require('../dist/tutor/contracts');
const { presentStudy, StudyFeed } = require('../dist/tutor/study');
const { speak } = require('../dist/tutor/windows');

const manifest = process.env.OMNI_STUDY_CASES;
const output = process.env.OMNI_STUDY_OUTPUT;
const model = process.env.OMNI_STUDY_MODEL || 'gpt-6.1-terra';
assert.ok(manifest && output, 'Set OMNI_STUDY_CASES and OMNI_STUDY_OUTPUT.');
const cases = JSON.parse(fs.readFileSync(manifest, 'utf8'));
assert.ok(Array.isArray(cases) && cases.length > 0);
for (const entry of cases) {
  assert.match(entry.id, /^[a-z0-9-]+$/i);
  assert.match(entry.image, /\.png$/i);
  assert.ok(typeof entry.question === 'string' && entry.question.trim());
}
fs.mkdirSync(output, { recursive: true });
app.setPath('userData', path.join(process.env.LOCALAPPDATA, 'Omni Tutor'));

const page = `<!doctype html><meta charset="utf-8"><title>Omni Tutor · Practice walkthrough</title>
<style>
  *{box-sizing:border-box}body{margin:0;background:#101a2a;color:#edf3ff;font:16px 'Segoe UI',sans-serif}
  header{padding:17px 26px;border-bottom:1px solid #365070;display:flex;justify-content:space-between;align-items:center}
  header strong{font-size:20px}main{display:grid;grid-template-columns:64% 36%;height:calc(100vh - 60px)}
  #paper{padding:18px;display:grid;align-content:start;justify-items:center}
  img{max-width:100%;max-height:calc(100vh - 112px);display:block}
  aside{padding:20px;overflow:auto}h2{margin:0 0 10px;font-size:20px}
  #state{color:#acd5ff}#lesson{white-space:pre-wrap;line-height:1.55;margin-top:18px}
  button{border:0;border-radius:6px;padding:7px 11px}
</style>
<header><strong>Omni Tutor · Practice walkthrough</strong><span id="model"></span>
<button type="button" onclick="window.close()">Close walkthrough</button></header>
<main><section id="paper"><img id="question" alt="Practice worksheet question"></section>
<aside><h2 id="case-title">Preparing the practice set</h2><div id="state"></div><div id="lesson"></div></aside></main>`;

function render(id, value) {
  document.getElementById(id).textContent = value;
  return true;
}

function previewMark(mark, crop) {
  document.getElementById('replay-mark')?.remove();
  if (!mark) return true;
  const layer = document.createElement('div');
  layer.id = 'replay-mark';
  const line = mark.type === 'underline';
  const pointer = mark.type === 'pointer' || mark.type === 'arrow';
  Object.assign(layer.style, { position: 'absolute', pointerEvents: 'none',
    left: crop.x + crop.width * mark.x + 'px', top: crop.y + crop.height * mark.y + 'px',
    width: crop.width * mark.width + 'px', height: crop.height * mark.height + 'px',
    border: line || pointer ? '0' : '3px solid #07856f',
    borderBottom: line ? '4px solid #07856f' : undefined,
    borderRadius: mark.type === 'circle' ? '50%' : '4px',
    background: 'transparent', color: '#1268bc', font: 'bold 28px Segoe UI',
  });
  if (pointer) layer.textContent = '➜';
  document.body.append(layer);
  return true;
}

async function run() {
  const adapter = new ChatGPTConnection(() => {});
  await adapter.hydrate();
  assert.equal(adapter.state.status, 'connected', 'Connect ChatGPT in Omni Tutor before the live run.');
  assert.equal(adapter.state.sharing, true, 'Enable plan usage in Omni Tutor before the live run.');
  await adapter.action('models');
  assert.ok(adapter.models.some(item => item.slug === model), 'The requested model is unavailable.');
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width = Math.min(1240, area.width - 34);
  const height = Math.min(810, area.height - 34);
  const view = new BrowserWindow({ x: area.x + Math.floor((area.width - width) / 2),
    y: area.y + Math.floor((area.height - height) / 2), width, height, frame: false,
    show: false, alwaysOnTop: true, backgroundColor: '#101a2a',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  const controller = new AbortController();
  const overlay = new DesktopOverlay();
  view.on('closed', () => { controller.abort(); overlay.reset(); app.quit(); });
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  await view.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(page));
  view.show();
  const invoke = (fn, ...args) =>
    view.webContents.executeJavaScript('(' + fn.toString() + ')(...'+JSON.stringify(args)+')');
  const paint = () => view.webContents.executeJavaScript(
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
  await invoke(render, 'model', model + ' · live study');
  const report = [];
  const narrate = process.env.OMNI_STUDY_SPEAK === '1';
  const save = () => fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2));
  for (const entry of cases) {
    controller.signal.throwIfAborted();
    overlay.clearMark();
    await invoke(previewMark, null, null);
    await invoke(render, 'case-title', entry.id.toUpperCase());
    await invoke(render, 'state', 'Reading the question…');
    await invoke(render, 'lesson', '');
    const image = fs.readFileSync(path.resolve(path.dirname(manifest), entry.image)).toString('base64');
    const crop = await invoke(async value => {
      const img = document.getElementById('question');
      img.src = 'data:image/png;base64,' + value;
      await img.decode();
      const r = img.getBoundingClientRect();
      return { x: Math.ceil(r.x), y: Math.ceil(r.y), width: Math.floor(r.width), height: Math.floor(r.height) };
    }, image);
    await paint();
    const snapshot = await view.webContents.capturePage(crop);
    const pixels = snapshot.toJPEG(94);
    assert.ok(!snapshot.isEmpty());
    const frame = { id: entry.id, size: snapshot.getSize(), capturedAt: Date.now() };
    const feed = new StudyFeed();
    const started = Date.now();
    const result = { case: entry.id, page: entry.page, model, steps: [] };
    report.push(result);
    void adapter.stream({ model, question: { role: 'user', content: entry.question },
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]), emit: () => {},
      screen: { jpeg: pixels.toString('base64'), size: frame.size, propose: () => {}, onStudyStep: step => feed.push(step) },
    }).then(() => { result.streamMs = Date.now() - started; feed.finish(); }, error => feed.finish(error));
    await presentStudy(feed, controller.signal, async (step, index) => {
      overlay.clearMark();
      if (!index) result.firstStepMs = Date.now() - started;
      result.steps.push({ ...step });
      const checked = validateAnnotation({ ...step.mark, frameId: frame.id }, frame, frame.capturedAt);
      const fresh = await view.webContents.capturePage(crop);
      const visible = pixels.equals(fresh.toJPEG(94)) && view.isVisible();
      if (visible) {
        const bounds = view.getContentBounds();
        const paper = { x: bounds.x + crop.x, y: bounds.y + crop.y, width: crop.width, height: crop.height };
        if (checked) await overlay.mark(paper, checked, false, () => view.isVisible(), 12_000);
        else if (step.diagram) await overlay.illustrate(paper, { x: .41, y: .47, width: .55, height: .49 },
          step.diagram, false, () => view.isVisible());
      }
      await invoke(render, 'state', 'Step ' + (index + 1) + ' · ' + step.title);
      await invoke(render, 'lesson', step.explanation);
      await invoke(previewMark, checked, crop);
      await paint();
      const screenshot = await view.webContents.capturePage();
      await invoke(previewMark, null, crop);
      await paint();
      const screenshotName = entry.id + '-step-' + (index + 1) + '.png';
      fs.writeFileSync(path.join(output, screenshotName), screenshot.toPNG());
      Object.assign(result.steps[index], { validMark: !!checked, overlayDrawn: !!(visible && (checked || step.diagram)),
        screenshot: screenshotName });
      if (narrate) {
        const speechStarted = Date.now();
        await speak(step.narration, controller.signal, true);
        result.steps[index].speechMs = Date.now() - speechStarted;
      }
      save();
      console.log(entry.id + ' · step ' + (index + 1) + (result.steps[index].overlayDrawn ? ' · desktop visual' : ''));
    }, () => pause(800, undefined, { signal: controller.signal }));
    save();
    const lastMark = [...result.steps].reverse().find(step => step.mark !== null);
    if (lastMark) await invoke(previewMark,
      validateAnnotation({ ...lastMark.mark, frameId: frame.id }, frame, frame.capturedAt), crop);
    await pause(1200, undefined, { signal: controller.signal });
  }
  await invoke(render, 'state', 'Verified run complete');
  console.log('PASS completed ' + cases.length + ' live practice cases with ' + model + '.');
}

app.whenReady().then(run).catch(error => {
  console.error('RUN FAILED: ' + (error?.message || 'Unknown error'));
  app.exit(1);
});
