const test = require('node:test');
const assert = require('node:assert/strict');
const { effectiveProvider, isReasoningModel, makeCloudQuestion, defaultSettings, lessonPrompt } = require('../dist/tutor/contracts');
const { cleanSettings } = require('../dist/tutor/store');

test('Local and Frontier select the provider independently from subscription consent', () => {
  assert.equal(effectiveProvider(defaultSettings), 'ollama');
  assert.equal(effectiveProvider({ ...defaultSettings, cloudConsent: true }), 'ollama');
  assert.equal(effectiveProvider({ ...defaultSettings, route: 'frontier', cloudConsent: false }), 'chatgpt');
});

test('reasoning discovery rejects other account catalog entries', () => {
  for (const model of ['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-5-mini', 'o3']) {
    assert.equal(isReasoningModel(model), true, model);
  }
  for (const model of ['gpt-5-chat-latest', 'gpt-6.1-instant', 'gpt-image-1', 'gpt-4o', 'claude-sonnet']) {
    assert.equal(isReasoningModel(model), false, model);
  }
});

test('the hotkey cannot cross the Local and Frontier boundary', () => {
  assert.equal(effectiveProvider(defaultSettings, true), 'ollama');
  assert.equal(effectiveProvider({ ...defaultSettings, route: 'frontier' }, true), 'chatgpt');
});

test('legacy settings preserve the previous active provider and local model', () => {
  assert.equal(cleanSettings({ mode: 'deep', cloudConsent: true }).route, 'frontier');
  const local = cleanSettings({ mode: 'fast', fastModel: 'local-small', model: 'local-large', cloudConsent: true });
  assert.equal(local.route, 'local');
  assert.equal(local.model, 'local-small');
  assert.equal(cleanSettings({ route: 'frontier' }, local).model, 'local-small');
});

test('Omni has one structured tutoring personality across providers', () => {
  const prompt = lessonPrompt(false);
  assert.match(prompt, /## Identity\nYou are Omni/);
  assert.match(prompt, /## Teaching depth/);
  assert.match(prompt, /## Screen and source boundaries/);
  assert.doesNotMatch(prompt, /mark_region/);
});

test('ChatGPT requires per-question approval and receives only the reviewed text', () => {
  assert.equal(makeCloudQuestion('Question', false), null);
  assert.equal(makeCloudQuestion(' ', true), null);
  assert.deepEqual(makeCloudQuestion('  Why use sine?  ', true), [{ role: 'user', content: 'Why use sine?' }]);
});
