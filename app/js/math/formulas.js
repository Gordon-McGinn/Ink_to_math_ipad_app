/* Math Ink — known formulas and step checking.
 *
 * LIBRARY: formulas a student is likely to write, with name, subject, meaning of each
 * symbol and when to use it. Same fields as McGinn's Desk's equation library
 * (name, formula, subject, variables, usage), so entries can move there when the apps merge.
 *
 * identify(parsed, text)  -> [{ formula, sides:[i,j] }]  which library formulas a line states
 * checkChain(parsed, scope) -> { steps:[{i, ok, why, via}], allOk, checkable }
 *   Each "=" step is tested by putting random values into every variable (5 trials).
 *   If a step only holds once a definition is used (Re = ρv̄D/μ), it says so.
 *
 * Variable names follow MI_Layout: Greek by name (mu, Delta), bars as vbar, named quantities as Re.
 * No DOM. Needs MI_Layout and math.js.
 */
(function (root) {
  'use strict';
  const LY = root.MI_Layout || require('./layout.js');
  const math = root.math || require('mathjs');

  const LIBRARY = [
    { id: 'matexp', name: 'Matrix exponential (power series)', subject: 'Linear algebra · ODEs',
      latex: 'e^{At}=\\sum_{k=0}^{\\infty}\\frac{A^k t^k}{k!}=I+At+\\frac{A^2t^2}{2!}+\\cdots',
      pattern: /e\^\(?At\)?.*\\sum.*k!/,
      vars: { A: 'constant square matrix', t: 'time (scalar)', I: 'identity matrix', k: 'term index' },
      usage: 'Solves x′ = Ax: x(t) = e^{At} x(0). The series always converges; in practice use eigenvalues, diagonalisation or the Laplace transform rather than summing it.' },
    { id: 'hagen', name: 'Hagen–Poiseuille pressure drop (laminar pipe flow)', subject: 'Fluid mechanics',
      latex: '\\Delta p=\\frac{32\\mu\\bar{v}L}{D^2}', text: '\\Delta p=frac(32\\mu \\bar(v)L,D^(2))',
      vars: { Deltap: 'Δp, pressure drop along the pipe', mu: 'μ, dynamic viscosity', vbar: 'v̄, mean velocity', L: 'pipe length', D: 'pipe diameter' },
      usage: 'Fully developed laminar flow in a round pipe (Re below about 2300).' },
    { id: 'darcy', name: 'Darcy–Weisbach equation', subject: 'Fluid mechanics',
      latex: '\\Delta p=f\\frac{L}{D}\\frac{\\rho\\bar{v}^2}{2}', text: '\\Delta p=f frac(L,D)frac(\\rho \\bar(v)^(2),2)',
      vars: { Deltap: 'Δp, pressure drop', f: 'Darcy friction factor', L: 'pipe length', D: 'pipe diameter', rho: 'ρ, density', vbar: 'v̄, mean velocity' },
      usage: 'Any fully developed pipe flow. Laminar: f = 64/Re. Turbulent: f from the Moody chart or Colebrook equation.' },
    { id: 'flam', name: 'Laminar friction factor', subject: 'Fluid mechanics',
      latex: 'f=\\frac{64}{\\mathrm{Re}}', text: 'f=frac(64,"Re")',
      vars: { f: 'Darcy friction factor', Re: 'Reynolds number' }, usage: 'Laminar pipe flow only (Re < ~2300).' },
    { id: 'reynolds', name: 'Reynolds number', subject: 'Fluid mechanics',
      latex: '\\mathrm{Re}=\\frac{\\rho\\bar{v}D}{\\mu}', text: '"Re"=frac(\\rho \\bar(v)D,\\mu)', defines: 'Re', plain: 'Re = ρv̄D/μ',
      vars: { Re: 'Reynolds number (dimensionless)', rho: 'ρ, density', vbar: 'v̄, mean velocity', D: 'diameter (characteristic length)', mu: 'μ, dynamic viscosity' },
      usage: 'Ratio of inertial to viscous forces; decides laminar vs turbulent.' },
    { id: 'newton2', name: 'Newton’s second law', subject: 'Mechanics', latex: 'F=ma', text: 'F=ma',
      vars: { F: 'net force', m: 'mass', a: 'acceleration' }, usage: 'Sum of forces on a body equals mass times acceleration.' },
    { id: 'ke', name: 'Kinetic energy', subject: 'Mechanics', latex: 'K=\\frac{1}{2}mv^2', text: 'K=frac(1,2)mv^(2)',
      vars: { K: 'kinetic energy', m: 'mass', v: 'speed' }, usage: 'Translational kinetic energy of a body.' },
    { id: 'ohm', name: 'Ohm’s law', subject: 'Circuits', latex: 'V=IR', text: 'V=IR',
      vars: { V: 'voltage', I: 'current', R: 'resistance' }, usage: 'Voltage across a resistor.' },
    { id: 'idealgas', name: 'Ideal gas law', subject: 'Thermodynamics · Chemistry', latex: 'pV=nRT', text: 'pV=nRT',
      vars: { p: 'pressure', V: 'volume', n: 'amount (mol)', R: 'gas constant', T: 'absolute temperature' }, usage: 'Gases far from condensation.' },
    { id: 'pyth', name: 'Pythagorean theorem', subject: 'Geometry', latex: 'a^2+b^2=c^2', text: 'a^(2)+b^(2)=c^(2)', target: 'c', positive: true,
      vars: { a: 'leg', b: 'leg', c: 'hypotenuse' }, usage: 'Right triangles.' },
    { id: 'pythid', name: 'Pythagorean identity', subject: 'Trigonometry', latex: '\\sin^2x+\\cos^2x=1', text: 'sin^(2)x+cos^(2)x=1', identity: true,
      vars: { x: 'any angle' }, usage: 'Holds for every angle.' },
    { id: 'euler', name: 'Euler’s formula', subject: 'Complex numbers', latex: 'e^{i\\theta}=\\cos\\theta+i\\sin\\theta',
      pattern: /e\^\(?itheta\)?=cos\(?theta\)?\+isin/,
      vars: { theta: 'θ, angle (radians)', i: 'imaginary unit' }, usage: 'Links exponentials and trig; gives De Moivre’s theorem.' },
  ];

  // ---------- numeric helpers ----------
  const parsedOf = f => { if (!f._p && f.text) f._p = LY.parseLine(LY.textToTokens(f.text)); return f._p; };
  const realOf = v => (v && typeof v === 'object' && 're' in v) ? (Math.abs(v.im) < 1e-9 ? v.re : NaN) : +v;
  function evalAt(ast, scope) { try { return realOf(math.evaluate(LY.toMath(ast), Object.assign({}, scope))); } catch (e) { return NaN; } }
  function computable(ast) { try { LY.toMath(ast); return true; } catch (e) { return false; } }
  let seed = 12345; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const sample = (vars, fixed) => { const s = Object.assign({}, fixed); vars.forEach(v => { if (!(v in s)) s[v] = 0.4 + 2.2 * rnd(); }); return s; };
  const close = (a, b) => isFinite(a) && isFinite(b) && Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(a), Math.abs(b));
  const varsOf = (...asts) => { const s = new Set(); asts.forEach(a => LY.freeVars(a, s)); return s; };
  const sameSet = (a, b) => a.size === b.size && [...a].every(x => b.has(x));

  // Does "a = b" hold whenever formula f holds?
  function statesFormula(a, b, f) {
    const fp = parsedOf(f); if (!fp || fp.sides.length !== 2) return false;
    const [fa, fb] = fp.sides;
    if (!sameSet(varsOf(a, b), varsOf(fa, fb))) return false;
    const vars = [...varsOf(fa, fb)];
    const target = f.target || (fa.type === 'sym' ? fa.name : null);
    for (let k = 0; k < 5; k++) {
      const s = sample(vars);
      if (f.identity) { if (!close(evalAt(a, s), evalAt(b, s))) return false; continue; }
      if (!target) return false;
      // pick the target's value from the formula, then the student's line must balance
      if (fa.type === 'sym') s[target] = evalAt(fb, s);
      else { delete s[target]; const g = x => { s[target] = x; return evalAt(fa, s) - evalAt(fb, s); }; let lo = 1e-6, hi = 100; if (g(lo) * g(hi) > 0) return false; for (let it = 0; it < 80; it++) { const m = (lo + hi) / 2; if (g(lo) * g(m) <= 0) hi = m; else lo = m; } s[target] = (lo + hi) / 2; }
      if (!isFinite(s[target]) || !close(evalAt(a, s), evalAt(b, s))) return false;
    }
    return true;
  }

  function identify(parsed, text) {
    const out = [], seen = new Set();
    const flat = (text || '').replace(/\s+/g, '');
    for (const f of LIBRARY) {
      if (f.pattern) { if (f.pattern.test(flat)) { out.push({ formula: f, sides: null }); seen.add(f.id); } continue; }
    }
    if (!parsed || !parsed.sides || parsed.sides.length < 2 || parsed.sides.some(s => !s || s.type === 'list')) return out;
    const S = parsed.sides;
    for (const f of LIBRARY) {
      if (seen.has(f.id) || f.pattern) continue;
      for (let i = 0; i < S.length && !seen.has(f.id); i++) for (let j = i + 1; j < S.length; j++) {
        if (computable(S[i]) && computable(S[j]) && statesFormula(S[i], S[j], f)) { out.push({ formula: f, sides: [i, j] }); seen.add(f.id); break; }
      }
    }
    return out;
  }

  // ---------- step checking ----------
  const DEFS = LIBRARY.filter(f => f.defines);
  function checkChain(parsed, scope) {
    scope = scope || {};
    const S = parsed.sides, steps = [];
    for (let i = 0; i + 1 < S.length; i++) {
      const a = S[i], b = S[i + 1];
      if (!a || !b) { steps.push({ i, ok: null, why: 'one side is empty' }); continue; }
      // "Δp = …" at the start names a quantity; it isn't a step that can be wrong
      if (i === 0 && a.type === 'sym' && !(a.name in scope) && !S.slice(1).some(x => x && LY.freeVars(x).has(a.name))) {
        steps.push({ i, ok: null, def: a.name, why: 'names the quantity' }); continue;
      }
      if (!computable(a) || !computable(b)) {
        let why = 'can’t be checked numerically'; try { LY.toMath(a); LY.toMath(b); } catch (e) { why = e.message; }
        steps.push({ i, ok: null, why }); continue;
      }
      const vars = [...varsOf(a, b)].filter(v => !(v in scope));
      const fixed = Object.assign({}, scope);
      const vs = vars.concat(DEFS.flatMap(d => [...varsOf(parsedOf(d).sides[1])])).filter((v, k, arr) => arr.indexOf(v) === k);
      const run = defs => { for (let k = 0; k < 5; k++) { const s = sample(vs, fixed); defs.forEach(d => { s[d.defines] = evalAt(parsedOf(d).sides[1], s); }); if (!close(evalAt(a, s), evalAt(b, s))) return false; } return true; };
      if (run([])) { steps.push({ i, ok: true }); continue; }
      const used = DEFS.filter(d => vars.includes(d.defines));
      if (used.length && run(used)) { steps.push({ i, ok: true, via: used }); continue; }
      steps.push({ i, ok: false });
    }
    const judged = steps.filter(s => s.ok !== null);
    return { steps, checkable: judged.length > 0, allOk: judged.length > 0 && judged.every(s => s.ok) && steps.every(s => s.ok !== null || s.def) };
  }

  const api = { LIBRARY, identify, checkChain, statesFormula };
  root.MI_Formulas = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
