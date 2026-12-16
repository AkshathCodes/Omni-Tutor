const test = require('node:test');
const assert = require('node:assert/strict');
const { drawingRequest } = require('../dist/tutor/study');
const { teachingVisual, readDrawingSteps, drawingInstructions } = require('../dist/tutor/study');

test('science illustrations need no drawing command and respect opt-outs', () => {
  for (const question of ['What is atmospheric pressure?', 'Explain osmosis', 'Model a 3D pyramid', 'Explain refraction']) {
    assert.deepEqual(teachingVisual(question, false), { kind: 'sketch', useScreen: false });
  }
  assert.equal(teachingVisual('Explain mitosis without a diagram', false), null);
  assert.equal(teachingVisual('Explain this circuit', true).useScreen, true);
  assert.equal(teachingVisual('Explain this circuit', true, true).useScreen, true);
  assert.equal(teachingVisual('Explain atmospheric pressure', true, true).useScreen, false);
  assert.equal(teachingVisual('Explain chirality', false).automatic, true);
  assert.match(drawingInstructions({ kind: 'sketch', useScreen: false }, true), /pressure.*arrows/);
});

test('3D and wave bounds must have positive area', () => {
  for (const shape of ['cube', 'cone', 'sphere', 'cylinder', 'pyramid', 'wave']) {
    const item = { shape, x: .1, y: .2, toX: .7, toY: .9, color: 'cyan', text: '' };
    const step = { diagram: { kind: 'sketch', title: 'Example', items: [item] }, narration: 'Follow the outline.' };
    const parse = () => readDrawingSteps({ steps: [step] }, { kind: 'sketch', useScreen: false });
    assert.deepEqual(parse(), [step]);
    item.toX = item.x;
    assert.throws(parse);
  }
});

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
