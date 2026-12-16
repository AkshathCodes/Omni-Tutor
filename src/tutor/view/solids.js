'use strict';

// Orthographic projection. Each ring shares its vertices with the next band.
function solidStroke(ctx, kind, x, y, width, height, color) {
  const sphere = kind === 'sphere';
  const sides = kind === 'cube' || kind === 'pyramid' ? 4 : 32;
  const bands = sphere ? 16 : 1;
  const rings = Array.from({ length: bands + 1 }, (_, row) => {
    const latitude = Math.PI * row / bands;
    const r = sphere ? Math.sin(latitude) : row === 0 && ['cone', 'pyramid'].includes(kind) ? 0 : 1;
    const h = sphere ? -Math.cos(latitude) : (row * 2 - 1) * (sides === 4 ? Math.SQRT1_2 : 1);
    return Array.from({ length: sides }, (_, i) => {
      const a = i * 2 * Math.PI / sides;
      return [r * Math.cos(a), h, r * Math.sin(a)];
    });
  });
  const faces = [];
  for (let row = 0; row < bands; row++) {
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      faces.push([rings[row][i], rings[row][j], rings[row+1][j], rings[row+1][i]]);
    }
  }
  if (!sphere) faces.push(rings[0], rings[bands]);
  const cache = new Map();
  let finished;
  return progress => {
    if (progress === 1 && finished) {
      ctx.drawImage(finished, x, y, width, height);
      return [x + width, y + height/2];
    }
    const yaw = .44 + .85 * (1 - progress);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const scale = Math.min(width, height) / (sphere ? 2 : 2.65);
    cache.clear();
    for (const ring of rings) for (const vertex of ring) {
      const [a, b, z] = vertex;
      const depth = z*c - a*s;
      cache.set(vertex, [x + width/2 + scale*(a*c + z*s),
        y + height/2 + scale*(b*.94 + depth*.34), depth*.94 - b*.34]);
    }
    const projected = faces.map(face => {
      const points = face.map(vertex => cache.get(vertex));
      return { points, depth: points.reduce((sum, p) => sum + p[2], 0) / points.length };
    }).sort((a, b) => a.depth - b.depth);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, width * progress, height);
    ctx.clip();
    for (const { points } of projected) {
      const a = points[0], b = points[1], d = points.at(-1);
      const corner = Math.hypot(b[0]-a[0], b[1]-a[1], b[2]-a[2]) < 1e-8 ? points[2] : b;
      const u = corner.map((v, i) => v - a[i]), v = d.map((n, i) => n - a[i]);
      const nx = u[1]*v[2] - u[2]*v[1], ny = u[2]*v[0] - u[0]*v[2];
      const nz = (u[0]*v[1] - u[1]*v[0]) / scale;
      const normal = Math.hypot(nx, ny, nz);
      if (normal < 1e-8) continue;
      const light = Math.sign(nz) * (.5*nx + .7*ny - .3*nz) / normal;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      for (const p of points.slice(1)) ctx.lineTo(p[0], p[1]);
      ctx.closePath();
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.fillStyle = color;
      ctx.globalAlpha = Math.max(.14, Math.min(.9, .55 + .4*light));
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = sides === 4 ? 1.8 : .45;
      ctx.strokeStyle = sides === 4 ? color : color + '55';
      ctx.stroke();
    }
    ctx.restore();
    if (progress === 1) {
      const { a, d } = ctx.getTransform();
      finished = new OffscreenCanvas(Math.max(1, Math.round(width*a)), Math.max(1, Math.round(height*d)));
      finished.getContext('2d').drawImage(ctx.canvas, x*a, y*d, width*a, height*d, 0, 0, finished.width, finished.height);
    }
    return [x + width * progress, y + height / 2];
  };
}
