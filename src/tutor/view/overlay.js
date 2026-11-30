'use strict';
const buddy = document.getElementById('buddy');
const mark = document.getElementById('mark');
const canvas = document.getElementById('diagram');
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

window.overlay.onDiagram(data => {
  canvas.hidden = !data;
  if (!data) return;
  const { diagram, x, y } = data;
  const width = Math.floor(Math.min(data.width, data.height * 1.75, 600));
  const height = Math.floor(width / 1.75);
  const scale = devicePixelRatio;
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
  position(canvas, x + data.width - width, y + data.height - height);
  const captions = diagram.kind === 'sketch' ? diagram.items.map(item => item.text).filter(Boolean) : diagram.labels;
  canvas.setAttribute('aria-label', [diagram.title, ...captions].join('. '));
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width / 560, canvas.height / 320);
  const background = ctx.createLinearGradient(0, 0, 535, 310);
  background.addColorStop(0, '#192e3b');
  background.addColorStop(1, '#091521');
  ctx.fillStyle = background;
  ctx.beginPath();
  ctx.roundRect(1, 1, 558, 318, 20);
  ctx.fill();
  ctx.strokeStyle = '#567784';
  ctx.stroke();
  ctx.fillStyle = '#7be1db';
  ctx.fillRect(28, 29, 20, 3);
  ctx.fillStyle = '#f3fafc';
  ctx.font = '600 24px system-ui';
  ctx.fillText(diagram.title, 28, 65, 503);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(173,218,229,.10)';
  for (let row = 106; row <= 286; row += 18) {
    ctx.beginPath();
    ctx.moveTo(28, row);
    ctx.lineTo(532, row);
    ctx.stroke();
  }
  if (diagram.kind === 'pressure-depth') drawPressure(ctx, diagram.labels);
  else if (diagram.kind === 'sketch') drawSketch(ctx, diagram.items);
  else drawFlow(ctx, diagram.labels);
  if (!data.reducedMotion && !quiet.matches) {
    canvas.animate({ opacity: [0, 1] }, { duration: 220, easing: 'ease-out' });
  }
});

function drawSketch(ctx, items) {
  const palette = { cyan: '#85e5da', blue: '#9dc4ff', amber: '#ffd290', violet: '#cbb7ff', white: '#e5f2f6' };
  for (const item of items) {
    const { shape, color, text } = item;
    const x = 37 + item.x * 486;
    const y = 93 + item.y * 192;
    const toX = 37 + item.toX * 486;
    const toY = 93 + item.toY * 192;
    if (shape === 'arrow') {
      arrow(ctx, x, y, toX, toY, palette[color]);
      continue;
    }
    ctx.fillStyle = palette[color];
    if (shape === 'text') {
      ctx.font = '600 18px system-ui';
      ctx.fillText(text, x, y, 532 - x);
      continue;
    }
    ctx.strokeStyle = palette[color];
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (shape === 'box') ctx.roundRect(x, y, toX - x, toY - y, 6);
    else if (shape === 'ellipse') ctx.ellipse((x + toX) / 2, (y + toY) / 2, (toX - x) / 2, (toY - y) / 2, 0, 0, Math.PI * 2);
    else { ctx.moveTo(x, y); ctx.lineTo(toX, toY); }
    if (shape !== 'line') {
      ctx.globalAlpha = .17;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.stroke();
  }
}

function drawPressure(ctx, labels) {
  const water = ctx.createLinearGradient(116, 113, 335, 252);
  water.addColorStop(0, '#183645');
  water.addColorStop(1, '#2f949c');
  ctx.fillStyle = water;
  ctx.beginPath();
  ctx.moveTo(116, 113);
  ctx.lineTo(116, 251);
  ctx.lineTo(386, 251);
  ctx.closePath();
  ctx.fill();
  arrow(ctx, 116, 113, 386, 251, '#80ebe4');
  arrow(ctx, 116, 113, 116, 256, '#a9c0cb');
  arrow(ctx, 116, 251, 430, 251, '#a9c0cb');
  ctx.font = '500 17px system-ui';
  ctx.fillStyle = '#ddf2f7';
  ctx.textAlign = 'right';
  ctx.fillText(labels[0], 101, 182, 71);
  ctx.textAlign = 'left';
  ctx.fillText(labels[1], 116, 282, 240);
  ctx.fillText(labels[2] ?? '', 293, 157, 220);
  ctx.fillText(labels[3] ?? '', 293, 180, 220);
}

function drawFlow(ctx, labels) {
  const left = 30;
  const gap = 26;
  const card = (500 - gap * (labels.length - 1)) / labels.length;
  const colors = ['#9fe9e1', '#b3cbff', '#ffd69b', '#c6afff'];
  for (const [index, label] of labels.entries()) {
    const x = left + index * (card + gap);
    if (index) arrow(ctx, x - gap + 5, 188, x - 4, 188, '#92aebd');
    ctx.beginPath();
    ctx.roundRect(x, 130, card, 116, 13);
    ctx.fillStyle = '#203647';
    ctx.fill();
    ctx.strokeStyle = '#3e5f70';
    ctx.stroke();
    ctx.fillStyle = colors[index];
    ctx.beginPath();
    ctx.arc(x + 23, 155, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f3fafc';
    ctx.font = '500 17px system-ui';
    let line = '';
    let y = 187;
    for (const word of label.split(/\s+/)) {
      const next = line ? line + ' ' + word : word;
      if (line && ctx.measureText(next).width > card - 26) {
        ctx.fillText(line, x + 13, y, card - 26);
        y += 21;
        line = word;
      } else line = next;
    }
    ctx.fillText(line, x + 13, Math.min(y, 232), card - 26);
  }
}

function arrow(ctx, x, y, toX, toY, color) {
  const angle = Math.atan2(toY - y, toX - x);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(toX, toY);
  for (const wing of [-.65, .65]) {
    ctx.moveTo(toX, toY);
    ctx.lineTo(toX - 8 * Math.cos(angle + wing), toY - 8 * Math.sin(angle + wing));
  }
  ctx.stroke();
}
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
