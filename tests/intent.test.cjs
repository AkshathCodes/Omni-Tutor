const test = require('node:test');
const assert = require('node:assert/strict');
const { drawingRequest } = require('../dist/tutor/study');

test('drawing intent grounds natural references in the current screen', () => {
  assert.deepEqual(drawingRequest('Draw a flowchart of this function'), { kind: 'flow', useScreen: true });
  assert.deepEqual(drawingRequest('Draw a diagram for this method'), { kind: 'sketch', useScreen: true });
  assert.deepEqual(drawingRequest('Draw the circuit on my screen'), { kind: 'sketch', useScreen: true });
  assert.deepEqual(drawingRequest('Sketch this code'), { kind: 'sketch', useScreen: true });
});

test('standalone drawing requests remain ungrounded', () => {
  assert.deepEqual(drawingRequest('Draw a circuit'), { kind: 'sketch', useScreen: false });
  assert.deepEqual(drawingRequest('Draw a flowchart of binary search on my screen'), { kind: 'flow', useScreen: false });
});
