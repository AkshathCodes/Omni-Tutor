// Native runtime smoke test using a synthetic ChatGPT connection and question.
const { app, BrowserWindow, dialog, safeStorage } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const output = process.env.OMNI_TEST_OUTPUT;
if (!output) throw Error('Set OMNI_TEST_OUTPUT to an empty test directory.');
const profile = path.join(output, 'notch-privacy-profile');
app.setPath('userData', profile);

const { ChatGPTConnection } = require('../dist/tutor/chatgpt');
ChatGPTConnection.prototype.hydrate = async function () {
  this.state = { status: 'connected', sharing: true, identity: { email: 'private-fixture@example.invalid' } };
  this.models = [{ slug: 'gpt-6.2-sol', displayName: 'GPT‑6.2 Sol' }];
  this.onState();
};
const requests = [];
ChatGPTConnection.prototype.stream = async function (request) {
  requests.push({ model: request.model, question: request.question, fields: Object.keys(request).sort() });
  request.emit('Use sine for the component opposite the angle.');
};
const reviews = [];
dialog.showMessageBox = async (_owner, details) => {
  reviews.push(details);
  return { response: reviews.length === 1 ? 0 : 1, checkboxChecked: false };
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
  assert.equal(notch.getBounds().height, 46);
  await evaluate('document.querySelector("#notch-toggle").click()');
  await until(() => evaluate('document.documentElement.dataset.notch === "open"'));
  const expanded = notch.getBounds();
  assert.ok(expanded.width > 240 && expanded.height > 46);
  assert.equal(await evaluate('document.querySelector("#overview-page h1").textContent'), 'Study dashboard');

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

  await evaluate('document.querySelector("#notch-toggle").click()');
  await until(() => evaluate('document.documentElement.dataset.notch === "closed"'));
  assert.equal(notch.getBounds().height, 46);
  assert.equal(notch.isVisible(), true);
  console.log('PASS native notch expansion and collapse, trusted confirmation cancellation and approval, one-question dispatch, and Windows-encrypted history.');
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
