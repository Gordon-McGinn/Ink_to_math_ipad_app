// Known-formula detection and "=" chain checking.  node test/t_formulas.js
const LT = require('../app/js/recognition/latex-to-text.js');
const LY = require('../app/js/math/layout.js');
const FM = require('../app/js/math/formulas.js');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) pass++; else { fail++; console.log('FAIL', msg); } };
const fromTex = tex => { const r = LT.convert(tex); const p = LY.parseLine(LY.textToTokens(r.text)); return { r, p }; };

// 1. pressure drop chain from the textbook image (as Texo reads it)
{
  const { r, p } = fromTex('\\Delta p = 3 2 \\bigg ( \\frac { L } { D } \\bigg ) \\frac { \\mu \\bar { v } } { D } = 6 4 \\bigg ( \\frac { L } { D } \\bigg ) \\bigg ( \\frac { \\mu } { \\rho \\bar { v } D } \\bigg ) \\frac { \\rho \\bar { v } ^ { 2 } } { 2 } = \\frac { 6 4 } { \\mathrm { R e } } \\bigg ( \\frac { L } { D } \\bigg ) \\frac { \\rho \\bar { v } ^ { 2 } } { 2 }');
  ok(p.sides.length === 4, 'chain has 4 sides');
  ok(p.sides[0].type === 'sym' && p.sides[0].name === 'Deltap', 'Δp is one quantity: ' + JSON.stringify(p.sides[0]));
  const c = FM.checkChain(p);
  ok(c.steps[0].def === 'Deltap', 'first step names Δp');
  ok(c.steps[1].ok === true, 'step 2 follows');
  ok(c.steps[2].ok === true && c.steps[2].via && c.steps[2].via[0].id === 'reynolds', 'step 3 follows using Re = ρv̄D/μ');
  ok(c.allOk, 'whole chain checks out');
  const ids = FM.identify(p, r.text).map(x => x.formula.id);
  ok(ids.includes('hagen'), 'identifies Hagen–Poiseuille: ' + ids);
  const tex = LY.astTex(p.sides[0]) + ' / ' + LY.astTex(p.sides[1]);
  ok(/\\Delta p/.test(tex) && /\\bar\{v\}/.test(tex) && /\\mu/.test(tex), 'typesets Greek and bars: ' + tex);
}
// a wrong step is caught
{
  const { p } = fromTex('\\Delta p = 3 2 \\frac { L } { D } \\frac { \\mu \\bar { v } } { D } = 1 6 \\frac { L \\mu \\bar { v } } { D ^ { 2 } }');
  const c = FM.checkChain(p);
  ok(c.steps[1].ok === false && !c.allOk, 'catches 32 → 16');
}
// 2. matrix exponential: recognised, parsed, but not checkable numerically
{
  const { r, p } = fromTex('e ^ { A t } = \\sum _ { k = 0 } ^ { \\infin } { \\frac { A ^ { k } t ^ { k } } { k! } } = I + A t + { \\frac { A ^ { 2 } t ^ { 2 } } { 2! } } + \\cdots');
  ok(p.sides.length === 3, 'series chain parses');
  ok(p.sides[1].type === 'sum', 'Σ parsed as a sum');
  const c = FM.checkChain(p);
  ok(!c.checkable && c.steps.every(s => s.ok === null), 'infinite series not judged');
  ok(FM.identify(p, r.text).some(x => x.formula.id === 'matexp'), 'identifies the matrix exponential');
}
// finite sums and factorials compute
{
  const p = LY.parseLine(LY.textToTokens('\\sum_(k=1)^(4)k=10'));
  ok(FM.checkChain(p).allOk, 'Σ k for k = 1..4 = 10');
  const q = LY.parseLine(LY.textToTokens('5!=120'));
  ok(FM.checkChain(q).allOk, '5! = 120');
}
// rearranged textbook formulas
ok(FM.identify(LY.parseLine(LY.textToTokens('a=frac(F,m)')), '').some(x => x.formula.id === 'newton2'), 'a = F/m is Newton’s second law');
ok(FM.identify(LY.parseLine(LY.textToTokens('sin^(2)x+cos^(2)x=1')), '').some(x => x.formula.id === 'pythid'), 'Pythagorean identity');
ok(!FM.identify(LY.parseLine(LY.textToTokens('F=2ma')), '').some(x => x.formula.id === 'newton2'), 'F = 2ma is not Newton’s law');
// text round trip for the new names
{
  const toks = LY.textToTokens('\\Delta p=frac(\\mu \\bar(v),"Re")');
  const PR = require('../app/js/math/practice.js');
  const back = PR.tokensToText(toks);
  const again = LY.astTex(LY.parseLine(LY.textToTokens(back)).sides[1]);
  ok(/\\mu/.test(again) && /\\bar\{v\}/.test(again) && /\\mathrm\{Re\}/.test(again), 'round trip: ' + back + ' -> ' + again);
}
console.log(pass + '/' + (pass + fail) + ' passed');
process.exit(fail ? 1 : 0);
