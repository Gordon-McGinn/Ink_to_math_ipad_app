// C/c, S/s … (GL.TWINS and the size-only pairs P/p, K/k, Y/y) have one shape; in a line their size decides, alone it can't
const same = (a, b) => a !== b && a.toLowerCase() === b.toLowerCase() && 'CSUVWXZOPKY'.includes(a.toUpperCase());
const R = require('../app/js/recognition/recognizer.js');
const S = require('./synth.js');
const GL = require('../app/js/recognition/glyphs.js');
S.setSeed(7);
const labels = Object.keys(GL.G).filter(l => !['-','='].includes(l));
let tot=0, ok=0, top3=0; const conf = {};
const t0 = Date.now();
for (const l of labels) {
  let c=0, c3=0;
  for (let k=0;k<20;k++) {
    const g = S.glyph(l, 100, 100, 60);
    const res = R.classify(g.strokes.map(s=>s.pts));
    tot++; if (res[0] && (res[0].label===l || same(res[0].label,l))) {ok++;c++;} else { const key=l+'→'+(res[0]&&res[0].label); conf[key]=(conf[key]||0)+1; }
    if (res.slice(0,3).some(r=>r.label===l || same(r.label,l))) {top3++;c3++;}
  }
  process.stdout.write(`${l}:${c}/20 `);
}
console.log(`\nTop1 ${(100*ok/tot).toFixed(1)}%  Top3 ${(100*top3/tot).toFixed(1)}%  time/sym ${((Date.now()-t0)/tot).toFixed(1)}ms`);
console.log(Object.entries(conf).sort((a,b)=>b[1]-a[1]).slice(0,25).map(e=>e[0]+':'+e[1]).join('  '));
