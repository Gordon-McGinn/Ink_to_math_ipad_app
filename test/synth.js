// Synthetic "handwriting" for tests: glyph shapes with random slant, scale,
// rotation, wobble, trimmed ends and uneven sampling.
const GL = require('../app/js/recognition/glyphs.js');
let seed = 12345;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
function setSeed(s) { seed = s; }
function rr(a, b) { return a + (b - a) * rnd(); }

function distort(variant, amt = 1) {
  const rot = rr(-0.12, 0.12) * amt, slant = rr(-0.25, 0.3) * amt, sx = 1 + rr(-0.25, 0.25) * amt;
  return variant.map(stroke => {
    const n = stroke.length;
    const waves = [1, 2, 3].map(f => ({ f, ax: rr(-0.035, 0.035) * amt, ay: rr(-0.035, 0.035) * amt, ph: rr(0, 6.28) }));
    const t0 = Math.floor(rr(0, 0.05) * n * amt), t1 = n - Math.floor(rr(0, 0.05) * n * amt);
    const out = [];
    for (let i = Math.max(0, t0); i < Math.max(t0 + 2, t1); i++) {
      const p = stroke[Math.min(i, n - 1)];
      const t = i / n;
      let x = p[0], y = p[1];
      for (const w of waves) { x += w.ax * Math.sin(6.283 * w.f * t + w.ph); y += w.ay * Math.sin(6.283 * w.f * t + w.ph + 1); }
      x += slant * (1 - y); x *= sx;
      const c = Math.cos(rot), s = Math.sin(rot);
      const nx = 0.5 + (x - 0.5) * c - (y - 0.5) * s, ny = 0.5 + (x - 0.5) * s + (y - 0.5) * c;
      out.push([nx + rr(-0.004, 0.004), ny + rr(-0.004, 0.004)]);
    }
    // uneven sampling: drop some points
    return out.filter((p, i) => i === 0 || i === out.length - 1 || rnd() > 0.3);
  });
}

let sid = 1;
// place glyph: label, x, baseline-top y, height in px -> strokes [{id, pts}]
function glyph(label, x, y, h, opts = {}) {
  const vars = GL.G[label];
  const v = opts.variant !== undefined ? vars[opts.variant % vars.length] : vars[Math.floor(rnd() * vars.length)];
  const d = distort(v, (opts.amt === undefined ? 1 : opts.amt) * (+process.env.AMT || 1));
  let maxX = 0; d.forEach(s => s.forEach(p => { maxX = Math.max(maxX, p[0]); }));
  return { strokes: d.map(s => ({ id: 's' + (sid++), pts: s.map(p => [x + p[0] * h, y + p[1] * h, 0.5, 0]) })), width: maxX * h };
}
function line(x0, y0, x1, y1) {
  const pts = []; const n = 20;
  for (let i = 0; i <= n; i++) pts.push([x0 + (x1 - x0) * i / n + rr(-1, 1), y0 + (y1 - y0) * i / n + rr(-0.8, 0.8), 0.5, 0]);
  return { id: 's' + (sid++), pts };
}
function dot(x, y) { return { id: 's' + (sid++), pts: [[x, y, 0.5, 0], [x + 1.5, y + 1, 0.5, 0], [x + 2, y + 2, 0.5, 0]] }; }
module.exports = { distort, glyph, line, dot, rnd, rr, setSeed };
