// writes strokes for a few specs to JSON for browser replay
const S = require('./synth.js'); const W = require('./writer.js');
S.setSeed(42);
const specs = { quad: [['3','x','-','7','=','2','x','+','5'], 60, 520, 50],
  sqrt: [[{sqrt:['1','4','4']},'+','2',{sup:['5']},'='], 60, 680, 50],
  ans: [['x','=','2',',','3'], 40, 150, 60] };
const out = {};
for (const k in specs) { const [spec, x, y, h] = specs[k]; out[k] = W.write(spec, x, y, h).strokes.map(s => s.pts.map(p => [Math.round(p[0]*10)/10, Math.round(p[1]*10)/10])); }
require('fs').writeFileSync('/tmp/strokes.json', JSON.stringify(out));
