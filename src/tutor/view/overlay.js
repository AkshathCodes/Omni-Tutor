'use strict';
const buddy = document.getElementById('buddy');
const mark = document.getElementById('mark');
function position(element, x, y) {
  element.style.transform = 'translate(' + x + 'px,' + y + 'px)';
}
window.overlay.onPosition(data => {
  buddy.hidden = !data;
  if (!data) return;
  position(buddy, data.x, data.y);
  buddy.dataset.state = data.state;
});
window.overlay.onMark(data => {
  mark.hidden = !data;
  if (!data) return;
  buddy.hidden = true;
  mark.className = data.type + (data.reducedMotion ? ' quiet' : '');
  mark.style.width = data.width + 'px';
  mark.style.height = data.height + 'px';
  position(mark, data.x, data.y);
  const label = mark.querySelector('span');
  label.textContent = data.label;
  label.hidden = !data.label;
});
