// How often the template reader finds sin / cos / tan / ln / log in synthetic handwriting.
//   node test/t_fn.js            (AMT=1.4 for messier writing)
const R = require('../app/js/recognition/recognizer.js');
const LY = require('../app/js/math/layout.js');
const S = require('./synth.js');
const W = require('./writer.js');
const cases = [
  [['s', 'i', 'n', 'x'], '\\sin'], [['c', 'o', 's', 'x'], '\\cos'], [['t', 'a', 'n', 'x'], '\\tan'],
  [['s', 'i', 'n', '(', 'x', ')'], '\\sin'], [['c', 'o', 's', '(', 'x', ')'], '\\cos'],
  [['c', 'o', 's', 'θ'], '\\cos'], [['s', 'i', 'n', 'θ'], '\\sin'], [['2', 's', 'i', 'n', 'x'], '\\sin'],
  [['1', 'n', 'x'], '\\ln'], [['1', 'o', 'g', 'x'], '\\log'], [['c', 'o', 's', 'x', '+', '1'], '\\cos'],
];
const reps = +process.env.REPS || 10;
let pass = 0, total = 0; const miss = {};
for (let rep = 0; rep < reps; rep++) {
  S.setSeed(500 + rep * 17);
  for (const [spec, want] of cases) {
    let strokes;
    try { strokes = W.write(spec, 50, 200, 48).strokes; } catch (e) { console.log('cannot write', spec.join(''), e.message); process.exit(1); }
    const seg = R.segment(strokes, null);
    const tex = LY.analyzeSymbols(seg.symbols, seg.refH).tex;
    total++;
    if (tex.includes(want)) pass++;
    else { const k = spec.join(''); (miss[k] = miss[k] || []).push(tex.replace(/\s+/g, '') + '  [' + seg.symbols.map(s => s.label).join(' ') + ']'); }
  }
}
for (const k in miss) console.log('MISS', k, miss[k].length + 'x', '\n   e.g.', miss[k][0]);
console.log(pass + '/' + total + ' function names found');
