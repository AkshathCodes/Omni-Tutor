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

const paper = { width: 560, height: 320, ink: '#22324a', rule: '#dbe6f2' };
const pen = { cyan: '#067c80', blue: '#225ac2', amber: '#a85b12', violet: '#7443a6', white: '#22324a' };
const handwriting = '"Comic Sans MS", cursive';
let drawingFrame;
let drawingGeneration = 0;

window.overlay.onDiagram(data => {
  const generation = ++drawingGeneration;
  cancelAnimationFrame(drawingFrame);
  drawingFrame = undefined;
  canvas.hidden = !data;
  if (buddy.dataset.state === 'drawing') buddy.hidden = true;
  if (!data) return;
  const { diagram, x, y, cueId } = data;
  const width = Math.floor(Math.min(data.width, data.height * 1.75, 600));
  const height = Math.floor(width / 1.75);
  if (width < 1 || height < 1) { canvas.hidden = true; return; }
  canvas.width = Math.max(1, Math.round(width * devicePixelRatio));
  canvas.height = Math.max(1, Math.round(height * devicePixelRatio));
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
  const left = x + data.width - width;
  const top = y + data.height - height;
  position(canvas, left, top);
  const captions = diagram.kind === 'sketch' ? diagram.items.map(item => item.text).filter(Boolean) : diagram.labels;
  canvas.setAttribute('aria-label', [diagram.title, ...captions].join('. '));
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width / paper.width, canvas.height / paper.height);
  ctx.lineCap = ctx.lineJoin = 'round';
  const strokes = makeStrokes(ctx, diagram);
  const prefix = matchingPrefix(data.previousDiagram, diagram);
  const initialStrokes = prefix ? makeStrokes(ctx, prefix).length : 0;
  const start = Number.isFinite(data.startedAt) ? data.startedAt : Date.now();
  const animate = !data.reducedMotion && !quiet.matches;
  const duration = Number.isFinite(data.durationMs) && data.durationMs > 0
    ? data.durationMs
    : Math.min(185, 2200 / strokes.length) * strokes.length;
  const draw = () => {
    if (generation !== drawingGeneration) return;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, paper.width, paper.height);
    ctx.lineWidth = 1;
    ctx.strokeStyle = paper.rule;
    ctx.beginPath();
    for (let y = 90; y <= 300; y += 25) { ctx.moveTo(24, y); ctx.lineTo(536, y); }
    ctx.stroke();
    const progress = animate
      ? initialStrokes + Math.max(0, Math.min(strokes.length - initialStrokes, (Date.now() - start) / duration * (strokes.length - initialStrokes)))
      : strokes.length;
    let tip;
    for (let i = 0; i < progress; i++) tip = strokes[i](Math.min(1, progress - i));
    if (progress < strokes.length) {
      if (tip) {
        buddy.dataset.state = 'drawing';
        buddy.hidden = false;
        position(buddy, left + tip[0] * width / paper.width - 3, top + tip[1] * height / paper.height - 1);
      }
      drawingFrame = requestAnimationFrame(draw);
    } else {
      drawingFrame = undefined;
      if (buddy.dataset.state === 'drawing') buddy.hidden = true;
      if (Number.isSafeInteger(cueId) && cueId >= 0) window.overlay.diagramFinished(cueId);
    }
  };
  draw();
});

function matchingPrefix(previous, diagram) {
  if (!previous || previous.kind !== diagram.kind || previous.title !== diagram.title) return null;
  const key = diagram.kind === 'sketch' ? 'items' : 'labels';
  if (!Array.isArray(previous[key]) || !Array.isArray(diagram[key]) || previous[key].length > diagram[key].length) return null;
  const isPrefix = previous[key].every((item, index) => JSON.stringify(item) === JSON.stringify(diagram[key][index]));
  return isPrefix ? previous : null;
}

function makeStrokes(ctx, diagram) {
  const strokes = [];
  const stroke = (path, length, tip, color, fill = false) => {
    strokes.push(progress => {
      ctx.save();
      if (fill && progress === 1) {
        ctx.fillStyle = color;
        ctx.globalAlpha = .10;
        ctx.fill(path);
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.8;
      if (progress < 1) ctx.setLineDash([length * progress, length + 1]);
      ctx.stroke(path);
      ctx.restore();
      return tip(progress);
    });
  };
  const line = (x, y, toX, toY, color) => {
    const path = new Path2D();
    path.moveTo(x, y);
    path.lineTo(toX, toY);
    stroke(path, Math.hypot(toX - x, toY - y), p => [x + (toX - x) * p, y + (toY - y) * p], color);
  };
  const arrow = (x, y, toX, toY, color, curved = false) => {
    let angle = Math.atan2(toY - y, toX - x);
    if (curved) {
      const bend = Math.min(36, Math.hypot(toX - x, toY - y) / 3);
      const cx = (x + toX) / 2 + bend * Math.sin(angle);
      const cy = (y + toY) / 2 - bend * Math.cos(angle);
      angle = Math.atan2(toY - cy, toX - cx);
      strokes.push(p => {
        const u = 1 - p;
        const tip = [u*u*x + 2*u*p*cx + p*p*toX, u*u*y + 2*u*p*cy + p*p*toY];
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(u*x + p*cx, u*y + p*cy, ...tip);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.8;
        ctx.stroke();
        return tip;
      });
    } else line(x, y, toX, toY, color);
    const head = new Path2D();
    const left = [toX - 9 * Math.cos(angle - .62), toY - 9 * Math.sin(angle - .62)];
    const right = [toX - 9 * Math.cos(angle + .62), toY - 9 * Math.sin(angle + .62)];
    head.moveTo(...left);
    head.lineTo(toX, toY);
    head.lineTo(...right);
    stroke(head, 18, p => p < .5
      ? left.map((n, i) => n + ([toX, toY][i] - n) * 2 * p)
      : [toX, toY].map((n, i) => n + (right[i] - n) * (2 * p - 1)), color);
  };
  const component = (kind, x, y, toX, toY, color) => {
    const dx = toX - x, dy = toY - y;
    const scale = Math.min(.12, 10 / Math.hypot(dx, dy));
    const point = (t, offset = 0) => [x + dx*t - dy*scale*offset, y + dy*t + dx*scale*offset];
    if (kind === 'capacitor') {
      line(x, y, ...point(.45), color);
      for (const t of [.45, .55]) line(...point(t, -1.5), ...point(t, 1.5), color);
      line(...point(.55), toX, toY, color);
      return;
    }
    const points = [point(0), point(.2), ...Array.from({ length: 6 }, (_, i) =>
      point(.25 + i * .1, i % 2 ? 1 : -1)), point(.8), point(1)];
    const path = new Path2D();
    path.moveTo(x, y);
    for (const point of points.slice(1)) path.lineTo(...point);
    trace(path, points, color, false);
  };
  const trace = (path, points, color, fill) => {
    const lengths = [0];
    for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    const tip = p => {
      const distance = p * lengths[lengths.length - 1];
      let i = lengths.findIndex(length => length >= distance);
      if (i < 1) i = 1;
      const part = (distance - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1);
      return points[i - 1].map((value, axis) => value + (points[i][axis] - value) * part);
    };
    stroke(path, lengths[lengths.length - 1], tip, color, fill);
  };
  const shape = (x, y, w, h, color, ellipse = false) => {
    const path = new Path2D();
    if (ellipse) {
      path.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      const points = Array.from({ length: 1025 }, (_, i) => [
        x + w * (1 + Math.cos(i / 1024 * Math.PI * 2)) / 2,
        y + h * (1 + Math.sin(i / 1024 * Math.PI * 2)) / 2,
      ]);
      trace(path, points, color, true);
    } else {
      const directionX = Math.sign(w) || 1;
      const directionY = Math.sign(h) || 1;
      const width = Math.abs(w);
      const height = Math.abs(h);
      const left = directionX > 0 ? x : x + w;
      const top = directionY > 0 ? y : y + h;
      const right = left + width;
      const bottom = top + height;
      const radius = Math.min(12, width / 2, height / 2);
      path.moveTo(left + radius, top);
      path.lineTo(right - radius, top);
      path.arcTo(right, top, right, top + radius, radius);
      path.lineTo(right, bottom - radius);
      path.arcTo(right, bottom, right - radius, bottom, radius);
      path.lineTo(left + radius, bottom);
      path.arcTo(left, bottom, left, bottom - radius, radius);
      path.lineTo(left, top + radius);
      path.arcTo(left, top, left + radius, top, radius);
      const segments = [
        [left + radius, top, right - radius, top],
        [right - radius, top, right, top + radius, Math.PI * radius / 2, right - radius, top + radius, -Math.PI / 2, 0],
        [right, top + radius, right, bottom - radius],
        [right, bottom - radius, right - radius, bottom, Math.PI * radius / 2, right - radius, bottom - radius, 0, Math.PI / 2],
        [right - radius, bottom, left + radius, bottom],
        [left + radius, bottom, left, bottom - radius, Math.PI * radius / 2, left + radius, bottom - radius, Math.PI / 2, Math.PI],
        [left, bottom - radius, left, top + radius],
        [left, top + radius, left + radius, top, Math.PI * radius / 2, left + radius, top + radius, Math.PI, Math.PI * 1.5],
      ];
      const lengths = segments.map(([x1, y1, x2, y2, arc = 0]) => Math.hypot(x2 - x1, y2 - y1) + arc);
      const total = lengths.reduce((sum, length) => sum + length, 0);
      stroke(path, total, p => {
        let distance = p * total;
        for (const [index, segment] of segments.entries()) {
          const [x1, y1, x2, y2, arc = 0, cx, cy, startAngle, endAngle] = segment;
          const lineLength = Math.hypot(x2 - x1, y2 - y1);
          if (distance <= lengths[index]) {
            if (arc && distance > lineLength) {
              const angle = startAngle + (endAngle - startAngle) * (distance - lineLength) / arc;
              return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
            }
            const part = Math.min(1, distance / (lineLength || 1));
            return [x1 + (x2 - x1) * part, y1 + (y2 - y1) * part];
          }
          distance -= lengths[index];
        }
        return [left + radius, top];
      }, color, true);
    }
  };
  const label = (text, x, y, maxWidth, color = paper.ink, size = 17, weight = 600) => {
    if (!text || maxWidth <= 0) return;
    strokes.push(progress => {
      ctx.save();
      ctx.font = weight + ' ' + size + 'px ' + handwriting;
      const width = Math.min(maxWidth, ctx.measureText(text).width);
      ctx.beginPath();
      ctx.rect(x, y - size * 1.25, Math.max(1, (width + 2) * progress), size * 1.65);
      ctx.clip();
      ctx.fillStyle = color;
      ctx.fillText(text, x, y, maxWidth);
      ctx.restore();
      return [x + width * progress, y];
    });
  };
  const labelLines = (rows, x, y, maxWidth, color = paper.ink) => {
    if (!rows.length || maxWidth <= 0) return;
    strokes.push(progress => {
      ctx.save();
      ctx.font = '600 17px ' + handwriting;
      const widths = rows.map(row => Math.min(maxWidth, ctx.measureText(row).width));
      const width = Math.max(...widths);
      ctx.beginPath();
      ctx.rect(x, y - 22, Math.max(1, (width + 2) * progress), rows.length * 21 + 2);
      ctx.clip();
      ctx.fillStyle = color;
      rows.forEach((row, index) => ctx.fillText(row, x, y + index * 21, maxWidth));
      ctx.restore();
      return [x + width * progress, y + (rows.length - 1) * 21];
    });
  };

  label(diagram.title, 28, 54, 504, paper.ink, 25, 700);
  line(28, 67, 81, 67, pen.blue);
  if (diagram.kind === 'sketch') {
    for (const item of diagram.items) {
      const { color, text } = item;
      const x = 32 + item.x * 490;
      const y = 101 + item.y * 180;
      const toX = 32 + item.toX * 490;
      const toY = 101 + item.toY * 180;
      if (item.shape === 'text') label(text, x, y, 534 - x, pen[color]);
      else if (item.shape === 'arrow') arrow(x, y, toX, toY, pen[color]);
      else if (item.shape === 'curved-arrow') arrow(x, y, toX, toY, pen[color], true);
      else if (item.shape === 'resistor' || item.shape === 'capacitor') component(item.shape, x, y, toX, toY, pen[color]);
      else if (item.shape === 'line') line(x, y, toX, toY, pen[color]);
      else if (item.shape === 'wave') {
        const path = new Path2D();
        const points = Array.from({ length: 97 }, (_, i) => [
          x + (toX - x) * i / 96, (y + toY) / 2 - (toY - y) / 2 * Math.sin(i * Math.PI / 48),
        ]);
        path.moveTo(...points[0]);
        for (const point of points.slice(1)) path.lineTo(...point);
        trace(path, points, pen[color], false);
      }
      else if (['cube', 'sphere', 'cylinder', 'cone', 'pyramid'].includes(item.shape)) {
        strokes.push(solidStroke(ctx, item.shape, x, y, toX - x, toY - y, pen[color]));
      }
      else shape(x, y, toX - x, toY - y, pen[color], item.shape === 'ellipse');
    }
  } else if (diagram.kind === 'pressure-depth') {
    arrow(115, 110, 115, 253, paper.ink);
    arrow(115, 253, 430, 253, paper.ink);
    arrow(115, 110, 382, 250, pen.blue);
    label(diagram.labels[0], 22, 180, 81);
    label(diagram.labels[1], 120, 282, 250);
    label(diagram.labels[2], 292, 151, 220, pen.blue);
    label(diagram.labels[3], 292, 175, 220, pen.blue);
  } else {
    const gap = 28;
    const width = (500 - gap * (diagram.labels.length - 1)) / diagram.labels.length;
    const colors = [pen.blue, pen.cyan, pen.amber, pen.violet];
    for (const [index, text] of diagram.labels.entries()) {
      const x = 30 + index * (width + gap);
      if (index) arrow(x - gap + 4, 179, x - 4, 179, paper.ink);
      shape(x, 120, width, 118, colors[index]);
      ctx.font = '600 17px ' + handwriting;
      const rows = [];
      let row = '';
      for (const word of text.split(/\s+/)) {
        const next = row ? row + ' ' + word : word;
        if (row && ctx.measureText(next).width > width - 20) {
          rows.push(row);
          row = word;
        } else row = next;
      }
      rows.push(row);
      labelLines(rows, x + 10, 184 - (rows.length - 1) * 10, width - 20);
    }
  }
  return strokes;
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
