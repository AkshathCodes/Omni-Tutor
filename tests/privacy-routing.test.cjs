const test = require('node:test');
const assert = require('node:assert/strict');
const { effectiveProvider, isReasoningModel, makeCloudQuestion, defaultSettings } = require('../dist/tutor/contracts');

test('only opted-in Deep learning routes to the user’s ChatGPT subscription', () => {
  assert.equal(effectiveProvider(defaultSettings), 'demo');
  assert.equal(effectiveProvider({ ...defaultSettings, cloudConsent: true }), 'chatgpt');
  assert.equal(effectiveProvider({ ...defaultSettings, provider: 'ollama', mode: 'fast', cloudConsent: true }), 'ollama');
});

test('reasoning discovery rejects other account catalog entries', () => {
  for (const model of ['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-5-mini', 'o3']) {
    assert.equal(isReasoningModel(model), true, model);
  }
  for (const model of ['gpt-5-chat-latest', 'gpt-6.1-instant', 'gpt-image-1', 'gpt-4o', 'claude-sonnet']) {
    assert.equal(isReasoningModel(model), false, model);
  }
});

test('hotkey screen turns require the ChatGPT path even in Fast mode', () => {
  assert.equal(effectiveProvider({ ...defaultSettings, mode: 'fast', provider: 'ollama' }, true), 'chatgpt');
  assert.equal(effectiveProvider(defaultSettings, true), 'chatgpt');
});

test('ChatGPT requires per-question approval and receives only the reviewed text', () => {
  assert.equal(makeCloudQuestion('Question', false), null);
  assert.equal(makeCloudQuestion(' ', true), null);
  assert.deepEqual(makeCloudQuestion('  Why use sine?  ', true), [{ role: 'user', content: 'Why use sine?' }]);
});
