const R = require('../app/js/recognition/recognizer.js');
const LY = require('../app/js/math/layout.js');
const S = require('./synth.js');
const W = require('./writer.js');
const cases = require('./t_cases.js');
const GL = require('../app/js/recognition/glyphs.js');
// The app starts with Greek letters off (Settings, or Train → Quick calibration turns them on). GREEK=1 tests with them on.
if (!process.env.GREEK) R.setEnabled(R.labels().filter(l => !GL.GREEK_LOWER.concat(GL.GREEK_UPPER).includes(l) || l === 'θ' || l === 'π'));
let pass = 0; const t0 = Date.now();
for (let rep = 0; rep < 3; rep++) {
  S.setSeed((+process.env.SEED || 100) + rep * 31);
  for (const [spec, want] of cases) {
    const { strokes } = W.write(spec, 50, 200, 48);
    const seg = R.segment(strokes, null);
    const res = LY.analyzeSymbols(seg.symbols, seg.refH);
    const got = res.tex.replace(/\s+/g, '');
    const w = want.replace(/\s+/g, '');
    const ok = got === w;
    if (ok) pass++;
    else console.log('FAIL', JSON.stringify(spec).slice(0, 60), '\n   want', w, '\n   got ', got, res.error || '', '\n   syms', seg.symbols.map(s => s.label + '(' + s.cands.slice(0,3).map(c=>c.label+c.cost.toFixed(2)).join(' ') + ')').join(' '));
  }
}
console.log(`${pass}/${cases.length * 3} passed, ${((Date.now() - t0) / (cases.length * 3)).toFixed(0)} ms/expr`);
