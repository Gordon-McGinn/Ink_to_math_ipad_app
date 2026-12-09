// Context-aware reading: lines from the engineering subjects, written in synthetic handwriting, read three ways:
//   plain  — the app default (Greek off), no context
//   greek  — Greek turned on, no context
//   ctx    — Greek off, but the problem's symbols given as context (what the practice pad does)
// AMT=1.4 for messier writing. Exits non-zero if context ever does worse than plain.
const R = require('../app/js/recognition/recognizer.js');
const LY = require('../app/js/math/layout.js');
const S = require('./synth.js');
const W = require('./writer.js');
const GL = require('../app/js/recognition/glyphs.js');

const sub = s => ({ sub: s.split('') });
const cases = [
  [['q', '=', 'h', 'A', '(', 'T', '-', 'T', sub('f'), ')'], 'q=h A(T-T_f)'],
  [['η', '=', '1', '-', { frac: [['T', sub('L')], ['T', sub('H')]] }], '\\eta=1-frac(T_L,T_H)'],
  [['p', '=', 'ρ', 'g', 'h'], 'p=\\rho g h'],
  [['F', '=', 'μ', 'N'], 'F=\\mu N'],
  [['σ', '=', 'E', 'ε'], '\\sigma=E\\epsilon'],
  [['q', '=', { frac: [['k', 'A', 'Δ', 'T'], ['L']] }], 'q=frac(k\\Delta T A,L)'],
  [['ω', '=', '2', 'π', 'f'], '\\omega=2pi f'],
  [['G', '=', { frac: [['k'], ['s', '+', 'a']] }], 'G=frac(k,s+a)'],
  [['α', '=', { frac: [['k'], ['ρ', 'c']] }], '\\alpha=frac(k,\\rho c)'],
  [['Q', '=', 'm', 'c', 'Δ', 'T'], 'Q=m c\\Delta T'],
  [['p', 'v', '=', 'R', 'T'], 'p v=R T'],
  [['q', '=', 'ε', 'σ', 'A', 'T', { sup: ['4'] }], 'q=\\epsilon\\sigma A T^(4)'],
  [['τ', '=', 'r', 'F'], '\\tau=r F'],
  [['v', '=', 'q', 'B'], 'v=q B'],
  [['w', '=', 'p', 'Δ', 'v'], 'w=p\\Delta v'],
  [['y', '=', 'k', 'u'], 'y=k u'],
];
const norm = s => s.replace(/\s+/g, '').replace(/\\,/g, '');
const ALL = R.labels(), GREEK = GL.GREEK_LOWER.concat(GL.GREEK_UPPER);
const greekOff = ALL.filter(l => !GREEK.includes(l) || GL.ALWAYS.includes(l));
const score = { plain: 0, greek: 0, ctx: 0 }; let n = 0; const worse = [];
const t0 = Date.now();
for (let rep = 0; rep < 4; rep++) {
  for (const [spec, text] of cases) {
    S.setSeed((+process.env.SEED || 500) + rep * 37 + n);
    const { strokes } = W.write(spec, 50, 200, 48);
    const want = LY.parseLine(LY.textToTokens(text));
    const vocab = new Set(); want.sides.forEach(s => LY.freeVars(s, vocab));
    const wantTex = norm(LY.astTex(want.sides[0]) + '=' + LY.astTex(want.sides[1]));
    const read = (enabled, ctx) => {
      R.setEnabled(enabled); R.setContext(ctx ? LY.labelsOfVars(vocab) : null);
      const seg = R.segment(strokes, null, new Map());
      R.setContext(null);
      const res = LY.analyzeSymbols(seg.symbols, seg.refH, { vocab: ctx ? vocab : null });
      const p = res.parsed;
      const got = p && p.sides.length === 2 && p.sides[0] && p.sides[1] ? norm(LY.astTex(p.sides[0]) + '=' + LY.astTex(p.sides[1])) : 'ERR ' + res.tex;
      return got;
    };
    const g = { plain: read(greekOff, false), greek: read(ALL, false), ctx: read(greekOff, true) };
    n++;
    for (const k in g) if (g[k] === wantTex) score[k]++;
    if (g.plain === wantTex && g.ctx !== wantTex) worse.push(text + '  ctx read ' + g.ctx);
    if (process.env.V && g.ctx !== wantTex) console.log('miss', text, '\n  want', wantTex, '\n  ctx ', g.ctx, '\n  plain', g.plain);
  }
}
R.setEnabled(null);
const pct = k => (100 * score[k] / n).toFixed(0) + '%';
console.log(`plain ${pct('plain')}   greek on ${pct('greek')}   with context ${pct('ctx')}   (${n} lines, ${((Date.now() - t0) / n).toFixed(0)} ms/line)`);
worse.forEach(w => console.log('WORSE with context:', w));
if (worse.length) process.exitCode = 1;
