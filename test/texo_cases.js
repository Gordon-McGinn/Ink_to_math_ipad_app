// Writes synthetic handwriting for every case in t_cases.js (two writers each), plus
// the template reader's answer, to test/out/texo_cases.json, for comparing Texo with
// the templates in the browser (feed each case's strokes to MathInk._texo.toPixels and
// the worker). Run from the repo root:
//   AMT=1.6 node test/texo_cases.js     (AMT = how messy; 1 = normal)
const fs = require('fs'), path = require('path');
const R = require('../app/js/recognition/recognizer.js');
const LY = require('../app/js/math/layout.js');
const S = require('./synth.js');
const W = require('./writer.js');
const cases = require('./t_cases.js');
const norm = s => s.replace(/\s+/g, '');
const out = [];
for (let rep = 0; rep < 2; rep++) {
  S.setSeed((+process.env.SEED || 100) + rep * 31);
  for (const [spec, want] of cases) {
    const { strokes } = W.write(spec, 50, 200, 48);
    const seg = R.segment(strokes, null);
    const res = LY.analyzeSymbols(seg.symbols, seg.refH);
    out.push({ want: norm(want), templates: norm(res.tex), strokes: strokes.map(s => s.pts.map(p => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10])) });
  }
}
fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'out', 'texo_cases.json'), JSON.stringify(out));
console.log(out.length + ' cases written; templates exact: ' + out.filter(c => c.templates === c.want).length);
