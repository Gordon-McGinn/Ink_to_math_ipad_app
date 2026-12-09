// Lays out a spec of symbols like a person would write it, producing strokes.
const S = require('./synth.js');
const GL = require('../app/js/recognition/glyphs.js');
let qid = 1;

// spec item: 'x' | '2' | '=' ... | {sup:[...]} | {sub:[...]} | {frac:[[num],[den]]} | {sqrt:[...]} | {int:[lo,hi]} | {dot:true}
function write(spec, x, base, h, out) {
  out = out || [];
  let cx = x;
  let last = null; // bbox of last item
  const gap = () => 0.22 * h * (0.8 + 0.4 * S.rnd());
  for (const it of spec) {
    if (typeof it === 'string') {
      const cls = (GL.META[it] || { cls: 'x' }).cls;
      let gx = cx, gy, gh;
      if (it === '=') {
        const w = 0.62 * h, ax = base - 0.4 * h;
        out.push(S.line(cx, ax - 0.13 * h, cx + w, ax - 0.13 * h + S.rr(-1, 1)));
        out.push(S.line(cx + S.rr(-2, 2), ax + 0.13 * h, cx + w + S.rr(-2, 2), ax + 0.13 * h));
        last = { x0: cx, x1: cx + w, y0: ax - 0.15 * h, y1: ax + 0.15 * h }; cx += w + gap(); continue;
      }
      if (it === '-') {
        const w = 0.55 * h, ax = base - 0.4 * h;
        out.push(S.line(cx, ax, cx + w, ax + S.rr(-1.5, 1.5)));
        last = { x0: cx, x1: cx + w, y0: ax - 1, y1: ax + 1 }; cx += w + gap(); continue;
      }
      if (it === '.') { out.push(S.dot(cx, base - 3)); cx += 0.25 * h; continue; }
      if (it === ',') { out.push(S.line(cx + 4, base - 0.12 * h, cx, base + 0.18 * h)); cx += 0.35 * h; continue; }
      if (cls === 'full') { gh = h; gy = base - h; }
      else if (cls === 'x') { gh = 0.68 * h; gy = base - gh; }
      else if (cls === 'desc') { gh = h; gy = base - 0.62 * h; }
      else if (cls === 'op') { gh = 0.62 * h; gy = base - 0.4 * h - gh / 2; }
      else if (cls === 'tall') { gh = 1.35 * h; gy = base - 1.12 * h; }
      else { gh = h; gy = base - h; }
      if (it === 'i') { // stem + dot
        const st = S.line(cx + 4, base - 0.62 * h, cx + 3, base);
        out.push(st, S.dot(cx + 3, base - 0.9 * h));
        last = { x0: cx, x1: cx + 6, y0: base - 0.9 * h, y1: base }; cx += 6 + gap(); continue;
      }
      const g = S.glyph(it, gx, gy, gh);
      out.push(...g.strokes);
      last = { x0: gx, x1: gx + g.width, y0: gy, y1: gy + gh };
      cx += g.width + gap();
    } else if (it.sup || it.sub) {
      const sh = 0.6 * h;
      const b = it.sup ? (last ? last.y0 + 0.45 * sh : base - 0.6 * h) : base + 0.35 * h;
      const r = write(it.sup || it.sub, cx - 0.1 * h, b, sh, out);
      cx = r.x + gap() * 0.5;
    } else if (it.frac) {
      const startX = cx + 0.05 * h, ax = base - 0.4 * h;
      const tmp = [];
      const rn = write(it.frac[0], 0, 0, h, tmp);
      const rd = write(it.frac[1], 0, 0, h, []);
      const w = Math.max(rn.x, rd.x) + 0.3 * h;
      // numerator above bar, denominator below
      write(it.frac[0], startX + (w - rn.x) / 2, ax - 0.28 * h, h, out);
      out.push(S.line(startX, ax, startX + w, ax + S.rr(-2, 2)));
      write(it.frac[1], startX + (w - rd.x) / 2, ax + 0.28 * h + h, h, out);
      last = { x0: startX, x1: startX + w, y0: ax - 1.3 * h, y1: ax + 1.3 * h };
      cx = startX + w + gap();
    } else if (it.sqrt) {
      const hookW = 0.55 * h;
      const inner = write(it.sqrt, 0, 0, h, []);
      const x1 = cx + hookW + inner.x + 0.2 * h;
      const top = base - 1.25 * h;
      const pts = [[cx, base - 0.45 * h], [cx + 0.12 * h, base - 0.55 * h], [cx + 0.3 * h, base + 0.05 * h], [cx + hookW, top], [x1, top + S.rr(-2, 2)]];
      const dense = [];
      for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < 10; k++) dense.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k / 10 + S.rr(-0.7, 0.7), pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k / 10 + S.rr(-0.7, 0.7), 0.5, 0]);
      dense.push([x1, top, 0.5, 0]);
      out.push({ id: 'q' + (qid++), pts: dense });
      write(it.sqrt, cx + hookW + 0.1 * h, base, h, out);
      last = { x0: cx, x1, y0: top, y1: base };
      cx = x1 + gap();
    } else if (it.int) {
      const g = S.glyph('∫', cx, base - 1.55 * h, 2.3 * h, { amt: 0.5 });
      out.push(...g.strokes);
      const ix1 = cx + g.width;
      if (it.int[1]) write(it.int[1], ix1 + 0.05 * h, base - 1.35 * h, 0.55 * h, out);
      if (it.int[0]) write(it.int[0], cx - 0.05 * h, base + 0.75 * h, 0.55 * h, out);
      last = { x0: cx, x1: ix1, y0: base - 1.55 * h, y1: base + 0.75 * h };
      cx = ix1 + 0.5 * h;
    }
  }
  return { x: cx, strokes: out };
}
module.exports = { write };
