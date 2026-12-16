const test = require('node:test');
const assert = require('node:assert/strict');
const { chooseFrontierModel, isQuickQuestion } = require('../dist/tutor/routing');

const catalog = [{ slug: 'gpt-6.2-luna' }, { slug: 'gpt-6.2-sol' }, { slug: 'gpt-5-luna' }];

test('short simple standalone question routes Terra to the exact available Luna model', () => {
  assert.equal(chooseFrontierModel('gpt-6.1-terra', catalog, 'What is the capital of France?', false), 'gpt-6.2-luna');
  assert.equal(isQuickQuestion('What is the capital of France'), true);
});

test('visual, academic, code, and complex questions keep Terra', () => {
  for (const [question, visual] of [
    ['What is the capital of France?', true],
    ['Which arrow shows the force?', false],
    ['What is happening here?', false],
    ['What are the steps?', false],
    ['How do I derive voltage across a resistor?', false],
    ['How do I implement a binary search function?', false],
    ['What is the capital of France and how was it chosen?', false],
  ]) {
    assert.equal(chooseFrontierModel('gpt-6.1-terra', catalog, question, visual), 'gpt-6.1-terra');
  }
});

test('other selections are preserved and missing or nonmatching Luna models are ignored', () => {
  assert.equal(chooseFrontierModel('gpt-6.2-sol', catalog, 'What is the capital of France?', false), 'gpt-6.2-sol');
  assert.equal(chooseFrontierModel('gpt-6.1-terra', [{ slug: 'gpt-6.2-sol' }, { slug: 'gpt-5-luna' }], 'What is the capital of France?', false), 'gpt-6.1-terra');
  assert.equal(chooseFrontierModel('gpt-6.1-terra', catalog, 'How do I derive voltage across a resistor?', false), 'gpt-6.1-terra');
});
