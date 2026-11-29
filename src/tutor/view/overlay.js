'use strict';
const buddy = document.getElementById('buddy');
const mark = document.getElementById('mark');
const quiet = matchMedia('(prefers-reduced-motion: reduce)');
let flight;
function position(element, x, y) {
  element.style.transform = 'translate(' + x + 'px,' + y + 'px)';
}
window.overlay.onPosition(data => {
  buddy.hidden = !data;
  if (!data) return;
  position(buddy, data.x, data.y);
  buddy.dataset.state = data.state;
  buddy.classList.toggle('quiet', data.reducedMotion);
});
window.overlay.onMark(data => {
  mark.hidden = !data;
  flight?.cancel();
  buddy.hidden = !data;
  if (!data) return;
  buddy.dataset.state = 'pointing';
  buddy.classList.toggle('quiet', data.reducedMotion);
  const x = data.x + data.width / 2 - 3;
  const y = data.y + data.height / 2 - 1;
  position(buddy, x, y);
  if (data.origin && !quiet.matches) {
    flight = buddy.animate([
      { transform: 'translate(' + data.origin.x + 'px,' + data.origin.y + 'px)' },
      { transform: buddy.style.transform },
    ], { duration: 285, easing: 'cubic-bezier(.18,.74,.24,1)' });
  }
  mark.className = data.type + (data.reducedMotion ? ' quiet' : '');
  mark.style.width = data.width + 'px';
  mark.style.height = data.height + 'px';
  position(mark, data.x, data.y);
  const label = mark.querySelector('span');
  label.textContent = data.label;
  label.hidden = !data.label;
  if (!label.hidden) {
    label.style.left = '';
    label.style.top = '';
    const bounds = label.getBoundingClientRect();
    if (bounds.right > innerWidth - 8) label.style.left = Math.max(8 - data.x, innerWidth - bounds.right - 8) + 'px';
    if (bounds.bottom > innerHeight - 8) label.style.top = Math.max(8 - data.y, -bounds.height - 5) + 'px';
  }
});
