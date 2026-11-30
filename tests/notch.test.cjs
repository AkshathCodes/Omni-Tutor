const test = require('node:test');
const assert = require('node:assert/strict');
const { notchBounds } = require('../dist/tutor/notch');

test('anchors each size at the top center of a secondary monitor work area', () => {
  const workArea = { x: -1920, y: 40, width: 1920, height: 1000 };
  assert.deepEqual(notchBounds(workArea, false), { x: -1004, y: 40, width: 88, height: 24 });
  assert.deepEqual(notchBounds(workArea, 'companion'), { x: -1170, y: 40, width: 420, height: 398 });
  const expanded = notchBounds(workArea, true);
  assert.equal(expanded.y, 40);
  assert.equal(expanded.x + expanded.width / 2, -960);
  assert.ok(expanded.width === 696 && expanded.height === 590);
});

test('keeps the expanded notch inside a small work area', () => {
  const workArea = { x: 1920, y: -600, width: 360, height: 330 };
  const expanded = notchBounds(workArea, true);
  assert.ok(expanded.x >= workArea.x);
  assert.ok(expanded.x + expanded.width <= workArea.x + workArea.width);
  assert.ok(expanded.y + expanded.height <= workArea.y + workArea.height);
});
