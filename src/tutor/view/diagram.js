'use strict';
(function draw() {
  const c = document.getElementById('diagram').getContext('2d');
  c.fillStyle = '#eff3f9';
  c.fillRect(0, 0, 1000, 550);

  function line(x, y, endX, endY, color, weight = 2, dashed = false) {
    c.strokeStyle = color;
    c.lineWidth = weight;
    c.setLineDash(dashed ? [11, 8] : []);
    c.beginPath(); c.moveTo(x, y); c.lineTo(endX, endY); c.stroke();
    c.setLineDash([]);
  }
  function arrow(x, y, endX, endY, color, weight) {
    line(x, y, endX, endY, color, weight);
    const angle = Math.atan2(endY - y, endX - x);
    for (const side of [-1, 1]) {
      line(endX, endY, endX - 21 * Math.cos(angle + side * .52),
        endY - 21 * Math.sin(angle + side * .52), color, weight);
    }
  }
  function text(value, x, y, size, color, style = '600') {
    c.font = style + ' ' + size + 'px "Comic Sans MS", cursive';
    c.fillStyle = color;
    c.fillText(value, x, y);
  }

  for (let x = 25; x < 1000; x += 25) line(x, 0, x, 550, x % 100 ? '#e3e9f2' : '#d7e0ed', 1);
  for (let y = 25; y < 550; y += 25) line(0, y, 1000, y, y % 100 ? '#e3e9f2' : '#d7e0ed', 1);
  c.lineCap = 'round';
  text('Resolve a force into components', 54, 65, 28, '#293e5b');
  line(302, 383, 838, 383, '#8f9db3', 2);
  line(302, 383, 302, 103, '#8f9db3', 2);
  line(302, 418, 302, 383, '#8f9db3', 2);
  line(266, 383, 302, 383, '#8f9db3', 2);
  line(690, 160, 690, 383, '#6579a3', 2, true);
  line(302, 160, 690, 160, '#6579a3', 2, true);
  arrow(302, 383, 690, 383, '#247468', 5);
  arrow(302, 383, 302, 160, '#1d688e', 5);
  arrow(302, 383, 690, 160, '#514ba3', 7);
  c.beginPath();
  c.arc(302, 383, 106, -.521, 0);
  c.strokeStyle = '#6757b2';
  c.lineWidth = 4;
  c.stroke();
  text('θ', 425, 352, 32, '#514ba3');
  text('F', 710, 164, 37, '#514ba3', 'italic 700');
  text('Fᵧ  =  F sin θ', 82, 245, 27, '#1d688e');
  text('Fₓ  =  F cos θ', 495, 434, 27, '#247468');
  text('x', 855, 390, 22, '#566783', 'italic 600');
  text('y', 294, 111, 22, '#566783', 'italic 600');
  c.fillStyle = '#273b62'; c.beginPath(); c.arc(302, 383, 7, 0, 2 * Math.PI); c.fill();
  text('The reference angle determines which component is opposite.', 54, 503, 22, '#465875', '450');
})();
