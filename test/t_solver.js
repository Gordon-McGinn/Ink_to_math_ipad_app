const LY = require('../app/js/math/layout.js');
const SV = require('../app/js/math/solver.js');
const cases = [
  '2+3*4', '1/2+3/4', '(2+3)^2-4', 'sqrt(16)+2^10', 'sin(pi/6)', '3x+5=11', '2x+3=x-4', 'x/2+1=3',
  'x^2-5x+6=0', '2x^2+3x-2=0', 'x^2-2=0', 'x^2+x+1=0', 'x^3-6x^2+11x-6=0', 'sin(x)=0.5', 'e^x=5',
  'd/dx x^3 sin(x)', 'd/dx (x^2+1)/(x-1)', 'int x^2 dx', 'int_0^3 x^2 dx', 'int sin(x)^2 dx', 'int_0^1 e^(x^2) dx',
  'x^2+2x+1', 'y=2x-7', '3=3', 'a', '4ab-9', '(x+1)^2', 'ln(e^2)', 'log(1000)', '2^(-1)', '7-3+8', '12.5+7'
];
for (const c of cases) {
  const toks = LY.textToTokens(c);
  let parsed;
  try { parsed = LY.parseLine(toks); } catch (e) { console.log(c.padEnd(26), 'PARSE ERR', e.message); continue; }
  const an = SV.analyze(parsed, {});
  const r = SV.run(an.primary, parsed, {}, an);
  console.log(c.padEnd(26), '[' + an.primary + ']', r.error ? 'ERR ' + r.error : (r.prefixTex ? r.prefixTex + ' ' : '') + r.answerTex, r.steps && r.steps.length ? ' | ' + r.steps.length + ' steps' : '');
}
const p = LY.parseLine(LY.textToTokens('2x^2+3x-2=0'));
console.log(SV.run('solve', p, {}, SV.analyze(p, {})).steps.map(s => s.note + ': ' + s.tex).join('\n'));
const q = LY.parseLine(LY.textToTokens('1/2+3/4*2'));
console.log(SV.run('evaluate', q, {}, SV.analyze(q, {})).steps.map(s => s.note + ': ' + s.tex).join('\n'));
