const LY = require('../app/js/math/layout.js');
const P = require('../app/js/math/practice.js');
let n = 0, bad = 0;
for (const t of P.TOPICS) for (let lv = 1; lv <= 3; lv++) for (let k = 0; k < 6; k++) {
  const p = P.generate(t.id, lv); n++;
  if (!p) { bad++; console.log('NULL', t.id, lv); continue; }
  if (k === 0) console.log(t.id, lv, p.prompt, '|', p.tex, '|', p.kind, p.answer ? JSON.stringify(p.answer).slice(0, 50) : p.integrand, '|', p.sol.answerTex.slice(0, 60));
}
console.log('generated', n, 'failed', bad);
// checking
const chk = (text, ans) => { const p = P.build(text); return P.check(p, LY.textToTokens(ans)); };
console.log('x=2 for 3x+5=11:', JSON.stringify(chk('3x+5=11', 'x=2')), JSON.stringify(chk('3x+5=11', '2')), JSON.stringify(chk('3x+5=11', '3')));
console.log('quad roots:', JSON.stringify(chk('x^2-5x+6=0', '3,2')), JSON.stringify(chk('x^2-5x+6=0', 'x=2')), JSON.stringify(chk('x^2-5x+6=0', 'x=2,x=3')));
console.log('fractions:', JSON.stringify(chk('frac(1,2)+frac(3,4)', 'frac(5,4)')), JSON.stringify(chk('frac(1,2)+frac(3,4)', '1.25')), JSON.stringify(chk('frac(1,2)+frac(3,4)', 'frac(4,6)')));
console.log('deriv:', JSON.stringify(chk('d/dx x^3 sin(x)', '3x^2 sin(x)+x^3cos(x)')), JSON.stringify(chk('d/dx x^3 sin(x)', '3x^2 cos(x)')));
console.log('antideriv:', JSON.stringify(chk('int 3x^2 dx', 'x^3+C')), JSON.stringify(chk('int 3x^2 dx', 'x^3+7')), JSON.stringify(chk('int 3x^2 dx', 'x^3/3')));
console.log('irrational:', JSON.stringify(chk('x^2-2=0', '1.414,-1.414')), JSON.stringify(chk('x^2-2=0', 'sqrt(2), -sqrt(2)')));
const sim = P.similar(LY.textToTokens('2x^2+3x-2=0')); console.log('similar:', sim && sim.tex, sim && sim.sol.answerTex);
const sim2 = P.similar(LY.textToTokens('frac(1,2)+frac(3,4)')); console.log('similar:', sim2 && sim2.tex, sim2 && sim2.sol.answerTex);
const sim3 = P.similar(LY.textToTokens('d/dx x^3+4x')); console.log('similar:', sim3 && sim3.tex, sim3 && sim3.kind);
