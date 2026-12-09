// Subject packs and graded practice: every formula parses, every derivation's target holds in its own
// model, worked solutions get sensible grades, and wrong steps are caught with the right diagnosis.
const LY = require('../app/js/math/layout.js');
const FM = require('../app/js/math/formulas.js');
let pass = 0, total = 0;
const ok = (c, label, extra) => { total++; if (c) pass++; else console.log('FAIL', label, extra === undefined ? '' : JSON.stringify(extra)); };

// every library formula parses into two sides and states itself
for (const f of FM.LIBRARY) {
  if (f.pattern) continue;
  let p = null; try { p = LY.parseLine(LY.textToTokens(f.text)); } catch (e) { ok(false, 'parse ' + f.id, e.message); continue; }
  ok(p.sides.length === 2 && p.sides.every(Boolean), 'two sides: ' + f.id);
  const vs = new Set(); p.sides.forEach(s => LY.freeVars(s, vs));
  const missingDoc = [...vs].filter(v => !(v in f.vars) && !['ihat', 'jhat', 'khat'].includes(v));
  ok(!missingDoc.length, 'every symbol explained: ' + f.id, missingDoc);
  if (f.identity) continue;
  if (![...vs].some(v => /vec|hat/.test(v))) ok(FM.statesFormula(p.sides[0], p.sides[1], f), 'states itself: ' + f.id);
}
// every derivation: its target is a correct one-line answer, and the givens hold
for (const d of FM.DERIVATIONS) {
  const g = FM.gradeWork(d, [d.target]);
  ok(g.target === 'reached' && g.steps.every(s => s.ok !== false), 'target holds: ' + d.id, { target: g.target, steps: g.steps.map(s => s.note || s.ok) });
  const gv = FM.gradeWork(d, d.givens);
  ok(gv.steps.every(s => s.ok !== false), 'givens hold: ' + d.id, gv.steps.filter(s => s.ok === false).map(s => s.tex + ' ' + s.note));
}

// your Hagen–Poiseuille chain, worked line by line
const hagen = FM.DERIVATIONS.find(d => d.id === 'd_hagen');
const good = FM.gradeWork(hagen, [
  '\\Delta p=f frac(L,D)frac(\\rho \\bar(v)^(2),2)',
  'using f=frac(64,"Re")',
  '\\Delta p=frac(64,"Re")frac(L,D)frac(\\rho \\bar(v)^(2),2)',
  '=frac(64\\mu,\\rho \\bar(v)D)frac(L,D)frac(\\rho \\bar(v)^(2),2)',
  '\\therefore \\Delta p=frac(32\\mu \\bar(v)L,D^(2))',
]);
ok(good.grade === 'A' && good.target === 'reached' && good.milestones.every(m => m.hit), 'full Hagen derivation gets an A', { score: good.score, fb: good.feedback, ms: good.milestones });
const bad = FM.gradeWork(hagen, [
  '\\Delta p=frac(64,"Re")frac(L,D)frac(\\rho \\bar(v)^(2),2)',
  '\\Delta p=frac(64\\mu L \\bar(v),D^(2))',
]);
ok(bad.steps.some(s => s.ok === false && /factor/.test(s.note) && /2/.test(s.note)), 'dropping the ½ is diagnosed as a factor of 2', bad.steps);
ok(bad.score < 70 && bad.suggest.some(s => /factor/.test(s)), 'wrong derivation scores low and says why', { score: bad.score, sug: bad.suggest });
const sign = FM.gradeWork(FM.DERIVATIONS.find(d => d.id === 'd_carnot'), ['\\eta=frac(Q_H-Q_L,Q_H)', '\\eta=frac(Q_L,Q_H)-1']);
ok(sign.steps.some(s => s.ok === false && /sign/.test(s.note)), 'sign error is named', sign.steps);
// a student-defined symbol, then used
const lump = FM.DERIVATIONS.find(d => d.id === 'd_lumped');
const gl = FM.gradeWork(lump, ['let \\theta=T-T_f', '\\theta=(T_i-T_f)e^(-frac(t,\\tau))', '\\therefore T=T_f+(T_i-T_f)e^(-frac(t,\\tau))']);
ok(gl.steps[0].def === 'theta' && gl.steps[1].ok === true && gl.target === 'reached', '“let θ = …” defines a symbol', gl.steps);
// integral derivation and a vector one
const iso = FM.gradeWork(FM.DERIVATIONS.find(d => d.id === 'd_isowork'), ['W=int_(V_1)^(V_2) P dV', '=int_(V_1)^(V_2) frac(m R T,V) dV', '=m R T(ln(V_2)-ln(V_1))', '\\therefore W=m R T ln(frac(V_2,V_1))']);
ok(iso.grade === 'A', 'isothermal work derivation (integral) gets an A', { score: iso.score, steps: iso.steps.map(s => s.ok + ' ' + (s.note || '')) });
const mom = FM.gradeWork(FM.DERIVATIONS.find(d => d.id === 'd_moment'), ['\\vec(M)=r\\hat(i)\\times F(cos(\\theta)\\hat(i)+sin(\\theta)\\hat(j))', '=r F sin(\\theta)(\\hat(i)\\times \\hat(j))', '\\therefore \\vec(M)=r F sin(\\theta)\\hat(k)']);
ok(mom.target === 'reached' && mom.steps.every(s => s.ok !== false), 'vector moment derivation', mom.steps);
const momBad = FM.gradeWork(FM.DERIVATIONS.find(d => d.id === 'd_moment'), ['\\vec(M)=\\vec(F)\\times \\vec(r)']);
ok(momBad.steps.some(s => s.ok === false), 'F × r instead of r × F is wrong', momBad.steps);

// apply: numbers in, answer out
let applied = 0;
for (const f of FM.LIBRARY) {
  if (f.pattern || f.identity) continue;
  const t = FM.makeApply(f); if (!t) continue;
  applied++;
  const ans = LY.varText(t.ask).trim() + '=' + (Math.abs(t.answer) < 1e-3 || Math.abs(t.answer) > 1e9 ? 'frac(' + t.answer * 1e6 + ',1000000)' : t.answer);
  const g = FM.gradeApply(t, [f.text, ans]);
  ok(g.answerRight && g.score >= 80, 'apply ' + f.id, { score: g.score, fb: g.feedback });
}
ok(applied >= 35, 'most formulas make apply problems', applied);
// recall
const carnot = FM.LIBRARY.find(f => f.id === 'carnot');
ok(FM.gradeRecall(carnot, ['\\eta=1-frac(T_L,T_H)']).ok, 'recall Carnot');
ok(!FM.gradeRecall(carnot, ['\\eta=1-frac(T_H,T_L)']).ok, 'recall Carnot upside down is wrong');
ok(/Missing/.test(FM.gradeRecall(carnot, ['\\eta=1-T_L']).feedback.join(' ')), 'recall says what is missing');
// an equation saved in McGinn's Desk
const desk = FM.formulaFromDesk({ id: 7, title: 'Reynolds number', subject: 'Fluid mechanics', formula: '\\mathrm{Re}=\\frac{\\rho V D}{\\mu}', variables: '', guidance: 'laminar below 2300' });
ok(desk && desk.text && FM.makeApply(desk), 'Desk equation becomes a practice problem', desk);

console.log(pass + '/' + total + ' passed');
if (pass !== total) process.exitCode = 1;
