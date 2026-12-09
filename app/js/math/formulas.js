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
    { id: 'idealgas', name: 'Ideal gas law', subject: 'Thermodynamics · Chemistry', latex: 'pV=nRT', text: 'pV=nRT', target: 'p',
      vars: { p: 'pressure', V: 'volume', n: 'amount (mol)', R: 'gas constant', T: 'absolute temperature' }, usage: 'Gases far from condensation.' },
    { id: 'pyth', name: 'Pythagorean theorem', subject: 'Geometry', latex: 'a^2+b^2=c^2', text: 'a^(2)+b^(2)=c^(2)', target: 'c', positive: true,
      vars: { a: 'leg', b: 'leg', c: 'hypotenuse' }, usage: 'Right triangles.' },
    { id: 'pythid', name: 'Pythagorean identity', subject: 'Trigonometry', latex: '\\sin^2x+\\cos^2x=1', text: 'sin^(2)x+cos^(2)x=1', identity: true,
      vars: { x: 'any angle' }, usage: 'Holds for every angle.' },
    { id: 'euler', name: 'Euler’s formula', subject: 'Complex numbers', latex: 'e^{i\\theta}=\\cos\\theta+i\\sin\\theta',
      pattern: /e\^\(?itheta\)?=cos\(?theta\)?\+isin/,
      vars: { theta: 'θ, angle (radians)', i: 'imaginary unit' }, usage: 'Links exponentials and trig; gives De Moivre’s theorem.' },
  ];

  // subject packs (library.js): materials, thermo, heat transfer, fluids, controls, vector mechanics
  const PACKS = root.MI_Library || (typeof require !== 'undefined' ? require('./library.js') : null);
  if (PACKS) PACKS.FORMULAS.forEach(f => { if (!LIBRARY.some(g => g.id === f.id)) LIBRARY.push(f); });
  const DERIVATIONS = PACKS ? PACKS.DERIVATIONS : [];

  // ---------- numeric helpers ----------
  const parsedOf = f => { if (!f._p && f.text) f._p = LY.parseLine(LY.textToTokens(f.text)); return f._p; };
  // ---------- evaluator: numbers and 3-vectors ----------
  // Variables named with an arrow (Fvec) or hat (nhat) are vectors; î ĵ k̂ are the unit axes.
  // × is the cross product and · the dot product when both sides are vectors.
  // d/dx and ∂/∂x are differentiated numerically; definite integrals use Simpson's rule.
  function NoNum(msg) { this.message = msg; }
  const isVecName = n => /^[^_]+(vec|hat)(_|$)/.test(n) && n.length > 3;
  const AXES = { ihat: [1, 0, 0], jhat: [0, 1, 0], khat: [0, 0, 1] };
  const isV = x => Array.isArray(x);
  const vop = (a, b, f) => isV(a) && isV(b) ? a.map((x, k) => f(x, b[k])) : (isV(a) || isV(b)) ? null : f(a, b);
  const FN = { sin: Math.sin, cos: Math.cos, tan: Math.tan, sec: x => 1 / Math.cos(x), csc: x => 1 / Math.sin(x), cot: x => 1 / Math.tan(x), ln: Math.log, log: Math.log10,
    exp: Math.exp, sqrt: Math.sqrt, asin: Math.asin, acos: Math.acos, atan: Math.atan, abs: Math.abs };
  function gamma(n) { if (Number.isInteger(n) && n >= 0 && n < 171) { let r = 1; for (let k = 2; k <= n; k++) r *= k; return r; } return NaN; }
  function ev(n, s) {
    switch (n.type) {
      case 'num': return n.v;
      case 'sym':
        if (n.name in s) return s[n.name];
        if (AXES[n.name]) return AXES[n.name];
        if (n.name === 'pi') return Math.PI;
        if (n.name === 'e') return Math.E;
        if (n.name === 'inf') throw new NoNum('∞ can’t be used in a numeric check');
        if (n.name === 'nabla') throw new NoNum('∇ acts on fields; it can’t be checked with numbers');
        throw new NoNum('no value for ' + n.name);
      case 'group': return ev(n.a, s);
      case 'neg': { const a = ev(n.a, s); return isV(a) ? a.map(x => -x) : -a; }
      case 'add': case 'sub': {
        const r = vop(ev(n.a, s), ev(n.b, s), n.type === 'add' ? (x, y) => x + y : (x, y) => x - y);
        if (r === null) throw new NoNum('a vector is added to a number');
        return r;
      }
      case 'mul': {
        const a = ev(n.a, s), b = ev(n.b, s);
        if (isV(a) && isV(b)) {
          if (n.op === '×') return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
          if (n.op === '·') return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
          throw new NoNum('two vectors side by side: write · (dot) or × (cross)');
        }
        if (isV(a)) return a.map(x => x * b);
        if (isV(b)) return b.map(x => x * a);
        return a * b;
      }
      case 'div': case 'frac': {
        const a = ev(n.a, s), b = ev(n.b, s);
        if (isV(b)) throw new NoNum('dividing by a vector isn’t defined');
        return isV(a) ? a.map(x => x / b) : a / b;
      }
      case 'pow': {
        const a = ev(n.a, s), b = ev(n.b, s);
        if (isV(b)) throw new NoNum('a vector exponent isn’t defined');
        if (isV(a)) { if (b === 2) return a[0] * a[0] + a[1] * a[1] + a[2] * a[2]; throw new NoNum('a vector to a power'); }
        return Math.pow(a, b);
      }
      case 'fact': { const a = ev(n.a, s); return gamma(a); }
      case 'fn': {
        const a = ev(n.a, s);
        if (n.name === 'abs' && isV(a)) return Math.hypot(a[0], a[1], a[2]);
        if (isV(a)) throw new NoNum(n.name + ' of a vector');
        const f = FN[n.name]; if (!f) throw new NoNum('unknown function ' + n.name);
        return f(a);
      }
      case 'deriv': case 'pderiv': {
        const x0 = typeof s[n.v] === 'number' ? s[n.v] : 1.3;
        const h = 1e-4 * Math.max(1, Math.abs(x0));
        const at = x => ev(n.a, Object.assign({}, s, { [n.v]: x }));
        const a = at(x0 + h), b = at(x0 - h);
        return isV(a) ? a.map((q, k) => (q - b[k]) / (2 * h)) : (a - b) / (2 * h);
      }
      case 'int': {
        if (!n.lo || !n.hi) throw new NoNum('an indefinite integral has an unknown constant');
        const lo = ev(n.lo, s), hi = ev(n.hi, s), N = 200, h = (hi - lo) / N;
        let sum = 0;
        for (let k = 0; k <= N; k++) { const w = k === 0 || k === N ? 1 : k % 2 ? 4 : 2; const y = ev(n.a, Object.assign({}, s, { [n.v]: lo + k * h })); if (isV(y)) throw new NoNum('integral of a vector'); sum += w * y; }
        return sum * h / 3;
      }
      case 'sum': {
        const lo = ev(n.lo, s), hi = n.hi.type === 'sym' && n.hi.name === 'inf' ? null : ev(n.hi, s);
        if (hi === null) throw new NoNum('an infinite series can’t be added up term by term');
        if (!Number.isInteger(lo) || !Number.isInteger(hi) || hi - lo > 5000) throw new NoNum('sum limits must be whole numbers');
        let t = 0; for (let k = lo; k <= hi; k++) t += ev(n.a, Object.assign({}, s, { [n.v]: k })); return t;
      }
      case 'dots': throw new NoNum('“…” stands for terms that aren’t written out');
      case 'list': throw new NoNum('a list of values');
      default: throw new NoNum('can’t compute ' + n.type);
    }
  }
  const realOf = v => (v && typeof v === 'object' && 're' in v) ? (Math.abs(v.im) < 1e-9 ? v.re : NaN) : v;
  function evalAt(ast, scope) { try { const v = ev(ast, scope); return isV(v) ? v : +v; } catch (e) { return NaN; } }
  function whyNot(ast, scope) { try { ev(ast, scope); return null; } catch (e) { return e.message || String(e); } }
  function computable(ast) { return whyNot(ast, sampleFor(ast)) === null; }
  let seed = 12345; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const randVal = v => isVecName(v) && !AXES[v] ? (/hat$/.test(v) ? unit([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]) : [0.4 + 2.2 * rnd(), 0.4 + 2.2 * rnd(), 0.4 + 2.2 * rnd()]) : 0.4 + 2.2 * rnd();
  const unit = a => { const m = Math.hypot(a[0], a[1], a[2]) || 1; return a.map(x => x / m); };
  const sample = (vars, fixed, ranges) => { const s = Object.assign({}, fixed); vars.forEach(v => { if (v in s || AXES[v]) return; const r = ranges && ranges[v]; s[v] = r ? r[0] + (r[1] - r[0]) * rnd() : randVal(v); }); return s; };
  function sampleFor(ast) { return sample([...LY.freeVars(ast)]); }
  const close1 = (a, b) => isFinite(a) && isFinite(b) && Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
  const close = (a, b) => isV(a) || isV(b) ? isV(a) && isV(b) && a.every((x, k) => close1(x, b[k])) : close1(a, b);
  const varsOf = (...asts) => { const s = new Set(); asts.forEach(a => LY.freeVars(a, s)); return s; };
  const sameSet = (a, b) => a.size === b.size && [...a].every(x => b.has(x));

  // Does "a = b" hold whenever formula f holds?
  // a root of g anywhere from -1e6 to 1e6: find a sign change on a coarse grid, then bisect
  function solveFor(g) {
    const grid = [-1e6, -1e4, -1e3, -100, -10, -1, -0.01, 1e-6, 0.01, 0.1, 1, 3, 10, 30, 100, 300, 1e3, 3e3, 1e4, 1e5, 1e6];
    let prev = null;
    for (const x of grid) {
      const y = g(x);
      if (!isFinite(y)) { prev = null; continue; }
      if (y === 0) return x;
      if (prev && prev.y * y < 0) {
        let lo = prev.x, hi = x, glo = prev.y;
        for (let it = 0; it < 200; it++) { const m = (lo + hi) / 2, gm = g(m); if (!isFinite(gm)) break; if (glo * gm <= 0) hi = m; else { lo = m; glo = gm; } }
        return (lo + hi) / 2;
      }
      prev = { x, y };
    }
    return NaN;
  }
  function statesFormula(a, b, f) {
    const fp = parsedOf(f); if (!fp || fp.sides.length !== 2) return false;
    const [fa, fb] = fp.sides;
    if (!sameSet(varsOf(a, b), varsOf(fa, fb))) return false;
    const vars = [...varsOf(fa, fb)];
    const target = f.target || (fa.type === 'sym' ? fa.name : null);
    for (let k = 0; k < 5; k++) {
      const s = sample(vars, null, f.ranges);
      if (f.identity) { if (!close(evalAt(a, s), evalAt(b, s))) return false; continue; }
      if (!target) return false;
      // pick the target's value from the formula, then the student's line must balance
      if (fa.type === 'sym') s[target] = evalAt(fb, s);
      else { delete s[target]; s[target] = solveFor(x => { s[target] = x; return evalAt(fa, s) - evalAt(fb, s); }); }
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
        const why = whyNot(a, sampleFor(a)) || whyNot(b, sampleFor(b)) || 'can’t be checked numerically';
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

  // ---------- grading worked solutions (derive / apply / recall) ----------
  // A task describes a small "world": base symbols get random values, system definitions are applied in order,
  // and the target's left symbol is set from its right side. Every line the student writes must hold in that world.
  const parseText = t => LY.parseLine(LY.textToTokens(t));
  function substDefs(n, defs, depth) {
    if (!n || typeof n !== 'object' || (depth || 0) > 12) return n;
    if (n.type === 'sym' && defs[n.name]) return { type: 'group', a: substDefs(defs[n.name], defs, (depth || 0) + 1) };
    const o = Object.assign({}, n);
    ['a', 'b', 'lo', 'hi'].forEach(k => { if (n[k]) o[k] = substDefs(n[k], defs, depth); });
    if (n.items) o.items = n.items.map(x => substDefs(x, defs, depth));
    return o;
  }
  function taskModel(task) {
    const sys = (task.system || []).map(parseText).filter(p => p.sides.length === 2 && p.sides[0].type === 'sym').map(p => ({ name: p.sides[0].name, rhs: p.sides[1] }));
    const tgt = parseText(task.target);
    const defs = {}; sys.forEach(d => { defs[d.name] = d.rhs; });
    const [tl, tr] = tgt.sides;
    const sysUses = new Set(); sys.forEach(d => LY.freeVars(d.rhs, sysUses));
    const tgtDef = tl.type === 'sym' && !defs[tl.name] && !sysUses.has(tl.name) ? tl.name : null;
    const known = new Set(); sys.forEach(d => { known.add(d.name); LY.freeVars(d.rhs, known); }); LY.freeVars(tl, known); LY.freeVars(tr, known);
    const base = [...known].filter(v => !defs[v] && v !== tgtDef);
    const trial = () => { const s = sample(base, null, task.ranges); sys.forEach(d => { s[d.name] = evalAt(d.rhs, s); }); if (tgtDef) s[tgtDef] = evalAt(tr, s); return s; };
    const trials = []; for (let k = 0; k < 14 && trials.length < 6; k++) { const s = trial(); if (Object.values(s).every(v => isV(v) ? v.every(isFinite) : isFinite(v))) trials.push(s); }
    return { defs, tgt, tgtDef, known, trials };
  }
  function nice(k) {
    for (const d of [1, 2, 3, 4, 6, 8]) { const v = k * d; if (Math.abs(v - Math.round(v)) < 1e-4 * Math.max(1, Math.abs(v))) return String(Math.round(v)) + (d > 1 ? '/' + d : ''); }
    return k.toPrecision(3);
  }
  function diagnose(ratios, diffs, n) {
    if (ratios.length < n) return 'holds for some values but not others: something only works by coincidence';
    const r0 = ratios[0], d0 = diffs[0], same = (a, b) => Math.abs(a - b) < 1e-5 * Math.max(1, Math.abs(b));
    if (ratios.every(r => same(r, r0))) {
      if (same(r0, -1)) return { type: 'sign', text: 'sign error: the two sides are negatives of each other' };
      return { type: 'factor', text: 'off by a constant factor: the left side is ' + nice(r0) + ' times the right side' };
    }
    if (diffs.every(d => same(d, d0))) return { type: 'constant', text: 'off by a constant: left − right = ' + nice(d0) };
    return { type: 'wrong', text: 'the two sides aren’t equal' };
  }
  function valuesOf(ast, trials, defs) { const A = substDefs(ast, defs); return trials.map(s => evalAt(A, s)); }
  const sameVals = (x, y) => { let n = 0; for (let k = 0; k < x.length; k++) { const a = x[k], b = y[k]; if (!isV(a) && !isV(b) && (!isFinite(a) || !isFinite(b))) continue; if (!close(a, b)) return false; n++; } return n > 0; };
  function judgePair(a, b, M, defs) {
    const t0 = M.trials[0] || {};
    const err = whyNot(substDefs(a, defs), t0) || whyNot(substDefs(b, defs), t0);
    if (err) return { ok: null, why: { type: 'eval', text: err } };
    const x = valuesOf(a, M.trials, defs), y = valuesOf(b, M.trials, defs);
    let n = 0; const ratios = [], diffs = [];
    for (let k = 0; k < x.length; k++) {
      const p = x[k], q = y[k];
      if (isV(p) !== isV(q)) return { ok: false, why: { type: 'kind', text: 'one side is a vector and the other a number' } };
      if (isV(p)) { if (!p.every(isFinite) || !q.every(isFinite)) continue; n++; if (!close(p, q)) { ratios.push(NaN); diffs.push(NaN); } continue; }
      if (!isFinite(p) || !isFinite(q)) continue;
      n++;
      if (!close(p, q)) { ratios.push(p / q); diffs.push(p - q); }
    }
    if (!n) return { ok: null, why: { type: 'eval', text: whyNot(substDefs(a, defs), M.trials[0] || {}) || whyNot(substDefs(b, defs), M.trials[0] || {}) || 'couldn’t be evaluated' } };
    if (!ratios.length) return { ok: true };
    return { ok: false, why: diagnose(ratios, diffs, n) };
  }
  // lines: parsed lines (MI_Layout.parseLine) or typed text, in the order written
  function statementsOf(lines) {
    const out = []; let prevLast = null;
    lines.forEach((ln, li) => {
      let p = ln;
      if (typeof ln === 'string') { try { p = parseText(ln); } catch (e) { out.push({ line: li, error: e.message || String(e) }); return; } }
      if (!p) return;
      const clauses = p.clauses || [p];
      clauses.forEach((c, ci) => {
        if (c.error) { out.push({ line: li, error: c.error, lead: c.lead }); return; }
        let sides = (c.sides || []).slice();
        if (!sides.length) { if (c.lead) out.push({ line: li, prose: c.lead }); return; }
        if (sides[0] === null && prevLast && sides.length > 1) sides[0] = prevLast;   // a line that starts with "="
        out.push({ line: li, clause: ci, sides, rels: c.rels || [], lead: c.lead || '' });
        prevLast = sides[sides.length - 1];
      });
    });
    return out;
  }
  const REASON_WORDS = /^(since|because|∵|∴|therefore|thus|hence|so|using|use|substitute|rearrange|integrate|differentiate|divide|multiply|cancel|let|where|assume|apply|from|taking|take|⇒|→|recall|define)/i;

  function gradeWork(task, lines) {
    const M = taskModel(task);
    const defs = Object.assign({}, M.defs);
    const known = new Set(M.known);
    const sts = statementsOf(lines);
    const steps = [], errorTypes = {};
    let checked = 0, valid = 0, reasons = 0;
    const sidesSeen = [];
    for (const st of sts) {
      if (st.prose) { if (REASON_WORDS.test(st.prose)) reasons++; continue; }
      if (st.error) { steps.push({ line: st.line, ok: null, note: 'couldn’t read this line: ' + st.error }); continue; }
      if (st.lead && REASON_WORDS.test(st.lead)) reasons++;
      const S = st.sides;
      if (S.some(x => !x)) { steps.push({ line: st.line, ok: null, note: 'one side is empty' }); continue; }
      // "let θ = T − T_f": a new symbol defined by the student
      if (S.length === 2 && S[0].type === 'sym' && !known.has(S[0].name) && !defs[S[0].name] && [...LY.freeVars(S[1])].every(v => known.has(v) || defs[v])) {
        defs[S[0].name] = S[1]; known.add(S[0].name);
        steps.push({ line: st.line, ok: null, def: S[0].name, note: 'defines ' + S[0].name.replace(/_/g, '') });
        continue;
      }
      if (!varsOf(...S).size) { steps.push({ line: st.line, ok: null, note: 'only numbers: arithmetic isn’t part of the derivation' }); continue; }
      const unknown = [...varsOf(...S)].filter(v => !known.has(v) && !defs[v]);
      S.forEach(x => sidesSeen.push(x));
      if (unknown.length) {
        steps.push({ line: st.line, ok: null, note: 'not checked: ' + unknown.map(u => LY.symTex(u).replace(/\\|[{}]|mathrm|frac|partial/g, '').trim() || u).join(', ') + ' isn’t part of this problem. Define new symbols first, e.g. “let θ = T − T_f”.' });
        continue;
      }
      for (let k = 0; k + 1 < S.length; k++) {
        const rel = st.rels[k] || '=';
        if (rel !== '=') { steps.push({ line: st.line, i: k, ok: null, note: '“' + rel + '” isn’t graded' }); continue; }
        const j = judgePair(S[k], S[k + 1], M, defs);
        const tex = LY.astTex(S[k]) + (j.ok === false ? ' \\ne ' : ' = ') + LY.astTex(S[k + 1]);
        if (j.ok === null) { steps.push({ line: st.line, i: k, ok: null, tex, note: 'not checked: ' + j.why.text }); continue; }
        checked++;
        if (j.ok) { valid++; steps.push({ line: st.line, i: k, ok: true, tex }); }
        else { errorTypes[j.why.type] = (errorTypes[j.why.type] || 0) + 1; steps.push({ line: st.line, i: k, ok: false, tex, note: j.why.text }); }
      }
    }
    // key steps and the result
    const vsOf = ast => varsOf(ast);
    const matches = (ast, mAst) => sameSet(vsOf(ast), vsOf(mAst)) && sameVals(valuesOf(ast, M.trials, defs), valuesOf(mAst, M.trials, defs));
    const milestones = (task.milestones || []).map(m => { let ast = null; try { ast = parseText(m.text).sides[0]; } catch (e) { /* bad data */ } return { label: m.label, hit: !!ast && sidesSeen.some(s => matches(s, ast)) }; });
    const [tl, tr] = M.tgt.sides;
    let target = 'missing';
    const stsOk = sts.filter(s => s.sides && s.sides.every(Boolean));
    if (stsOk.some(s => s.sides.some(x => matches(x, tl)) && s.sides.some(x => matches(x, tr)))) target = 'reached';
    else if (stsOk.some(s => sameSet(varsOf(...s.sides), varsOf(tl, tr)) && s.sides.length === 2 && judgePair(s.sides[0], s.sides[1], M, defs).ok)) target = 'equivalent';
    // score: valid steps 40, result 35, key steps 15, reasoning written out 10
    // correct steps that lead nowhere (no key step, no result) earn half
    const progress = target !== 'missing' || milestones.some(m => m.hit);
    const stepScore = checked ? 40 * valid / checked * (progress ? 1 : 0.5) : 0;
    const resScore = target === 'reached' ? 35 : target === 'equivalent' ? 22 : 0;
    const msScore = milestones.length ? 15 * milestones.filter(m => m.hit).length / milestones.length : (target !== 'missing' ? 15 : 0);
    const whyScore = reasons ? 10 : 0;
    const score = Math.round(stepScore + resScore + msScore + whyScore);
    const grade = score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : 'F';
    const feedback = [], suggest = [];
    const firstBad = steps.find(s => s.ok === false);
    if (!checked) feedback.push('None of your lines could be checked yet. Write each step as an equation using the problem’s symbols.');
    if (firstBad) feedback.push('The first mistake is on line ' + (firstBad.line + 1) + ': ' + firstBad.note + '.');
    if (target === 'reached') feedback.push('You reached the result.');
    else if (target === 'equivalent') feedback.push('You have an equivalent form of the result; finish by solving for ' + (tl.type === 'sym' ? LY.symTex(tl.name).replace(/\\|[{}]/g, '') : 'the target') + '.');
    else feedback.push('The final result isn’t written yet.');
    milestones.filter(m => !m.hit).forEach(m => feedback.push('Key step not shown: ' + m.label + '.'));
    if (!reasons) suggest.push('Say why each step works: start lines with “since”, “using”, “substitute” or ∴. Graders look for the reasoning, not only the algebra.');
    if (errorTypes.factor) suggest.push('Watch constant factors when you cancel or combine fractions (for example 64/2 = 32).');
    if (errorTypes.sign) suggest.push('Track minus signs when moving terms across the equals sign.');
    if (errorTypes.constant) suggest.push('A term was dropped or added: check each term survives the step.');
    if (errorTypes.kind) suggest.push('Keep vectors and scalars apart: a vector equation needs a vector on both sides.');
    if (steps.some(s => /isn’t part of this problem/.test(s.note || ''))) suggest.push('Introduce any new symbol with “let …” before you use it.');
    if (target === 'missing' && task.hints) task.hints.forEach(h => suggest.push('Hint: ' + h));
    return { score, grade, steps, milestones, target, feedback, suggest, checked, valid };
  }

  // ---------- making tasks ----------
  const fmtNum = v => { const a = Math.abs(v); return a !== 0 && (a < 1e-3 || a >= 1e5) ? v.toExponential(2) : String(+v.toPrecision(3)); };
  const texNum = v => { const s = fmtNum(v); const m = /^(-?[\d.]+)e([+-]\d+)$/.exec(s); return m ? m[1] + '\\times 10^{' + (+m[2]) + '}' : s; };
  // Apply: values for all but one symbol; find the last one
  function makeApply(f) {
    const p = parsedOf(f); if (!p || p.sides.length !== 2) return null;
    const [fa, fb] = p.sides;
    const all = [...varsOf(fa, fb)];
    if (all.some(isVecName)) return null;
    const ask = f.target || (fa.type === 'sym' ? fa.name : null); if (!ask) return null;
    for (let tries = 0; tries < 20; tries++) {
      const s = {};
      all.filter(v => v !== ask).forEach(v => { const r = (f.ranges && f.ranges[v]) || [2, 20]; s[v] = +(r[0] + (r[1] - r[0]) * rnd()).toPrecision(2); });
      let val;
      if (fa.type === 'sym' && fa.name === ask) val = evalAt(fb, s);
      else { val = solveFor(x => { s[ask] = x; return evalAt(fa, s) - evalAt(fb, s); }); delete s[ask]; }
      if (!isFinite(val)) continue;
      // the asked-for value belongs to the problem's world too, so the formula line and the answer line both check
      const system = Object.keys(s).map(k => LY.varText(k).trim() + '=' + fmtNum(s[k])).concat([LY.varText(ask).trim() + '=' + val]);
      const givensTex = Object.keys(s).map(k => LY.symTex(k).trim() + '=' + texNum(s[k]));
      return { kind: 'apply', id: 'apply_' + f.id, formula: f, subject: f.subject, ask, answer: val,
        prompt: 'Using ' + f.name.toLowerCase().replace(/^./, c => c.toUpperCase()) + ', find ' + (f.vars[ask] || ask).split(',')[0] + '. Show your steps.',
        askTex: LY.symTex(ask).trim(), givensTex, system, target: f.text, milestones: [] };
    }
    return null;
  }
  function gradeApply(task, lines) {
    const g = gradeWork(task, lines);
    const sts = statementsOf(lines).filter(s => s.sides && s.sides.every(Boolean));
    // the answer: "<ask> = number" anywhere, or a number at the end of the last line
    let got = null;
    for (const st of sts) {
      const hasAsk = st.sides.some(x => x.type === 'sym' && x.name === task.ask);
      const nums = st.sides.filter(x => varsOf(x).size === 0).map(x => evalAt(x, {})).filter(v => !isV(v) && isFinite(v));
      if (hasAsk && nums.length) got = nums[nums.length - 1];
    }
    const right = got !== null && Math.abs(got - task.answer) <= 0.01 * Math.max(1e-12, Math.abs(task.answer));
    const stepScore = g.checked ? 30 * g.valid / g.checked : 0;
    const formScore = g.target !== 'missing' ? 20 : 0;
    const score = Math.round((right ? 50 : 0) + stepScore + formScore);
    const feedback = [right ? 'Your answer ' + fmtNum(got) + ' is right.' : got !== null ? 'Your answer ' + fmtNum(got) + ' doesn’t match ' + fmtNum(task.answer) + '.' : 'Finish with “' + task.ask.replace(/_/g, '') + ' = number”.']
      .concat(g.feedback.filter(x => !/final result|reached the result|Key step/.test(x)));
    if (g.target === 'missing') feedback.push('Start by writing the formula you are using; it shows the method, not only the number.');
    return Object.assign(g, { score, grade: score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : 'F', feedback, answerRight: right, got });
  }
  // Recall: write the formula from its name
  function gradeRecall(f, lines) {
    const sts = statementsOf(lines).filter(s => s.sides && s.sides.length >= 2 && s.sides.every(Boolean));
    const fp = parsedOf(f), want = varsOf(...fp.sides);
    for (const st of sts) for (let i = 0; i < st.sides.length; i++) for (let j = i + 1; j < st.sides.length; j++) {
      if (statesFormula(st.sides[i], st.sides[j], f)) return { score: 100, grade: 'A', ok: true, feedback: ['Correct: that is ' + f.name + '.'], suggest: [] };
    }
    const have = sts.length ? varsOf(...sts[sts.length - 1].sides) : new Set();
    const name = v => (f.vars[v] || v).split(',')[0];
    const missing = [...want].filter(v => !have.has(v)), extra = [...have].filter(v => !want.has(v));
    const fb = [];
    if (!sts.length) fb.push('Write the formula as an equation.');
    else if (!missing.length && !extra.length) fb.push('The right symbols, but they aren’t combined correctly.');
    if (missing.length) fb.push('Missing: ' + missing.map(name).join(', ') + '.');
    if (extra.length) fb.push('Not in this formula: ' + extra.map(v => v.replace(/_/g, '')).join(', ') + '.');
    return { score: sts.length && !missing.length && !extra.length ? 40 : 0, grade: 'F', ok: false, feedback: fb, suggest: [f.usage ? 'When it applies: ' + f.usage : ''].filter(Boolean) };
  }
  // A formula from somewhere else (McGinn's Desk equation book): { title, subject, formula (LaTeX), variables, guidance }
  function formulaFromDesk(eq) {
    const LT = root.MI_LatexText || (typeof require !== 'undefined' ? require('../recognition/latex-to-text.js') : null);
    let text; try { text = LT.convert(eq.formula).text; } catch (e) { text = null; }
    if (!text) return null;
    let p; try { p = parseText(text); } catch (e) { return null; }
    if (!p.sides || p.sides.length < 2) return null;
    const vars = {}; varsOf(...p.sides).forEach(v => { vars[v] = v.replace(/_/g, ''); });
    return { id: 'desk_' + (eq.id || eq.normalizedKey || text), name: eq.title || 'Saved equation', subject: eq.subject || 'General', latex: eq.formula, text,
      vars, usage: eq.guidance || '', variablesText: eq.variables || '' };
  }

  // every variable a practice task uses: the reader prefers these symbols when the ink is ambiguous
  function vocabOf(task) {
    const vs = new Set();
    const addText = t => { try { const p = parseText(t); (p.clauses || [p]).forEach(c => (c.sides || []).forEach(s => { if (s) LY.freeVars(s, vs); })); } catch (e) { /* skip */ } };
    if (!task) return vs;
    if (task.formula) { Object.keys(task.formula.vars || {}).forEach(v => vs.add(v)); if (task.formula.text) addText(task.formula.text); }
    (task.system || []).forEach(addText); (task.givens || []).forEach(addText);
    if (task.target) addText(task.target);
    (task.milestones || []).forEach(m => addText(m.text));
    if (task.ask) vs.add(task.ask);
    return vs;
  }

  const api = { vocabOf, LIBRARY, DERIVATIONS, SUBJECTS: PACKS ? PACKS.SUBJECTS : [], identify, checkChain, statesFormula, gradeWork, gradeApply, gradeRecall, makeApply, formulaFromDesk, evaluate: evalAt };
  root.MI_Formulas = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
