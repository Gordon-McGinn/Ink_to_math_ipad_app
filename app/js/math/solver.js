/* Math Ink — the "Math Assistant": what can be done with a recognized line,
 * and doing it (with steps where it helps).
 * Uses math.js (numbers, derivatives, polynomial detection) and nerdamer
 * (exact forms, solving, integrals). All of it runs locally in the page.
 */
(function (root) {
  'use strict';
  const LY = root.MI_Layout || require('./layout.js');
  const math = root.math || require('mathjs');
  const nerdamer = root.nerdamer || require('nerdamer');

  // ---------- number helpers ----------
  function toFrac(x, maxDen = 10000) {
    if (!isFinite(x)) return null;
    const sign = x < 0 ? -1 : 1; x = Math.abs(x);
    let h1 = 1, h0 = 0, k1 = 0, k0 = 1, b = x;
    for (let i = 0; i < 40; i++) {
      const a = Math.floor(b);
      [h1, h0] = [a * h1 + h0, h1]; [k1, k0] = [a * k1 + k0, k1];
      if (k1 > maxDen) { h1 = h0; k1 = k0; break; }
      if (Math.abs(x - h1 / k1) < 1e-10 * Math.max(1, x)) break;
      if (b - a < 1e-12) break;
      b = 1 / (b - a);
    }
    if (Math.abs(x - h1 / k1) > 1e-9 * Math.max(1, x)) return null;
    return { n: sign * h1, d: k1 };
  }
  function trimNum(x) {
    if (Math.abs(x) < 1e-12) return '0';
    if (Math.abs(x) >= 1e9 || Math.abs(x) < 1e-5) { const s = x.toExponential(5).replace(/\.?0+e/, 'e'); const [m, e] = s.split('e'); return m + '\\times 10^{' + parseInt(e, 10) + '}'; }
    return String(parseFloat(x.toPrecision(10)));
  }
  function numTex(x, opts) {
    opts = opts || {};
    if (typeof x !== 'number' || !isFinite(x)) return x === Infinity ? '\\infty' : x === -Infinity ? '-\\infty' : '\\text{undefined}';
    if (Math.abs(x - Math.round(x)) < 1e-10 * Math.max(1, Math.abs(x))) return String(Math.round(x));
    if (opts.frac !== false) { const f = toFrac(x, 1000); if (f && f.d !== 1) return (f.n < 0 ? '-' : '') + '\\frac{' + Math.abs(f.n) + '}{' + f.d + '}'; }
    return trimNum(x);
  }
  const dec = x => (typeof x === 'number' && isFinite(x)) ? trimNum(+x.toPrecision(8)) : '';
  function realOf(v) {
    if (typeof v === 'number') return v;
    if (v && typeof v.re === 'number') return Math.abs(v.im) < 1e-12 ? v.re : NaN;
    if (v && typeof v.valueOf === 'function') { const n = +v.valueOf(); return isFinite(n) ? n : NaN; }
    return NaN;
  }
  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; }

  // tidy nerdamer/mathjs TeX: 3 \cdot x -> 3x
  // CAS output spells our variable names plainly (vbar, Deltap, Re); show them as v̄, Δp, Re
  // (?<!\\) keeps LaTeX commands such as \cdot and \ddot untouched
  const NV = '(Delta[A-Za-z]+|[A-Za-z]+?(?:bar|hat|ddot|dot|vec|tilde)|Re|Nu|Pr|Ma|Fr|We|St)';
  const NAMED_WRAPPED = new RegExp('\\\\(?:mathrm|text|mathit)\\{' + NV + '\\}', 'g');
  const NAMED_BARE = new RegExp('(?<![\\\\A-Za-z])(?<!\\\\(?:mathrm|text|mathit)\\{)' + NV + '(?![A-Za-z])', 'g');
  const prettyVar = (m, name) => { const s = LY.symTex(name).trim(); return s.startsWith('\\mathrm') && !/^(Re|Nu|Pr|Ma|Fr|We|St)$/.test(name) ? m : '{' + s + '}'; };
  function tidy(t) {
    return String(t)
      .replace(NAMED_WRAPPED, prettyVar).replace(NAMED_BARE, prettyVar)
      .replace(/\\mathrm\{(sin|cos|tan|sec|csc|cot|ln|log|exp)\}/g, '\\$1')
      .replace(/\\mathrm\{([a-zA-Z])\}/g, '$1')
      .replace(/\{\s*([a-zA-Z0-9])\s*\}(?=\^)/g, '$1')
      .replace(/(\d)\s*\\cdot\s*(?=[a-zA-Z]|\\(?!cdot)|\\left)/g, '$1')
      .replace(/([}\)a-zA-Z])\s*\\cdot\s*(?=[a-zA-Z]|\\(?!cdot|frac)|\\left)/g, '$1 ')
      .replace(/\s+/g, ' ').trim();
  }
  const lnFix = t => t.replace(/\\log(?!_|10)/g, '\\ln');
  function nerdTex(s, subs) { return lnFix(tidy(nerdamer(s, subs || {}).toTeX())); }
  function nerdOK(s) { return s && !/integrate|undefined|NaN/.test(s); }

  // ---------- compile for numbers ----------
  function compile(str, v, scope) {
    const c = math.compile(str);
    return x => { try { const o = Object.assign({}, scope); if (v) o[v] = x; return realOf(c.evaluate(o)); } catch (e) { return NaN; } };
  }

  function findRoots(f, a, b, n = 2400) {
    const xs = [], out = [];
    let px = a, py = f(a);
    for (let i = 1; i <= n; i++) {
      const x = a + (b - a) * i / n, y = f(x);
      if (isFinite(py) && isFinite(y)) {
        if (py === 0) xs.push(px);
        else if (py * y < 0) {
          let lo = px, hi = x, flo = py;
          for (let k = 0; k < 80; k++) { const m = (lo + hi) / 2, fm = f(m); if (!isFinite(fm)) break; if (flo * fm <= 0) hi = m; else { lo = m; flo = fm; } }
          const r = (lo + hi) / 2, fr = f(r);
          const scale = Math.max(1, Math.abs(py), Math.abs(y));
          if (isFinite(fr) && Math.abs(fr) < 1e-6 * scale) xs.push(r);
        }
      }
      px = x; py = y;
    }
    // tangent roots: tiny local minima of |f|
    const h = (b - a) / n;
    for (let i = 1; i < n; i++) {
      const x = a + h * i, y0 = Math.abs(f(x - h)), y1 = Math.abs(f(x)), y2 = Math.abs(f(x + h));
      if (y1 < y0 && y1 < y2 && y1 < 1e-3) {
        let lo = x - h, hi = x + h;
        for (let k = 0; k < 60; k++) { const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3; if (Math.abs(f(m1)) < Math.abs(f(m2))) hi = m2; else lo = m1; }
        const r = (lo + hi) / 2; if (Math.abs(f(r)) < 1e-9) xs.push(r);
      }
    }
    xs.sort((p, q) => p - q);
    for (const x of xs) if (!out.length || Math.abs(x - out[out.length - 1]) > 1e-6 * Math.max(1, Math.abs(x))) out.push(Math.abs(x) < 1e-12 ? 0 : x);
    return out;
  }
  function findExtrema(f, a, b, n = 800) {
    const out = [], h = (b - a) / n;
    let prev = null;
    for (let i = 1; i < n; i++) {
      const x = a + h * i, d = f(x + h / 2) - f(x - h / 2);
      if (!isFinite(d)) { prev = null; continue; }
      if (prev !== null && prev * d < 0) {
        const isMin = prev < 0;
        let lo = x - h, hi = x + h;
        for (let k = 0; k < 60; k++) { const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3; const g1 = f(m1), g2 = f(m2); if (isMin ? g1 < g2 : g1 > g2) hi = m2; else lo = m1; }
        const r = (lo + hi) / 2, y = f(r);
        if (isFinite(y)) out.push({ x: r, y, kind: isMin ? 'min' : 'max' });
      }
      prev = d;
    }
    return out;
  }

  // ---------- classification ----------
  const ACT = {
    evaluate: 'Evaluate', solve: 'Solve', simplify: 'Simplify', expand: 'Expand', factor: 'Factor',
    derivative: 'Derivative', integral: 'Integral', graph: 'Graph', check: 'Check', zeros: 'Zeros'
  };
  function varsOf(n, scope) { const s = LY.freeVars(n); Object.keys(scope || {}).forEach(k => s.delete(k)); return Array.from(s); }

  function analyze(parsed, scope) {
    scope = scope || {};
    if (!parsed || !parsed.sides || !parsed.sides[0]) return { kind: 'empty', actions: [] };
    const [L, R] = parsed.sides;
    const has = t => LY.contains(L, t) || LY.contains(R, t);
    if (L.type === 'list' || (R && R.type === 'list')) return { kind: 'list', actions: [] };
    if (parsed.sides.length === 1) {
      if (L.type === 'deriv') return mk('derivative', ['derivative', 'graph'], varsOf(L, scope));
      if (L.type === 'int') return mk('integral', ['integral'], varsOf(L, scope));
      if (has('deriv') || has('int')) return mk('evaluate', ['evaluate'], []);
      const vs = varsOf(L, scope);
      if (!vs.length) return mk('evaluate', ['evaluate'], vs);
      if (vs.length === 1) return mk('simplify', ['simplify', 'graph', 'derivative', 'integral', 'zeros', 'expand', 'factor'], vs);
      return mk('simplify', ['simplify', 'expand', 'factor'], vs);
    }
    if (parsed.sides.length === 2 && !R) return mk('evaluate', ['evaluate'], varsOf(L, scope), { inline: true });
    if (parsed.sides.length > 2) return mk('check', ['check'], []);
    const vl = varsOf(L, scope), vr = varsOf(R, scope);
    const all = Array.from(new Set(vl.concat(vr)));
    if (L.type === 'sym' && !vr.includes(L.name) && !has('deriv') && !has('int')) {
      if (!vr.length) return mk('evaluate', ['evaluate'], all, { assign: L.name });
      if (vr.length === 1) return mk('graph', ['graph', 'solve', 'derivative'], all, { fnOf: vr[0], dep: L.name });
    }
    if (!all.length) return mk('check', ['check'], all);
    if (all.length === 1) return mk('solve', ['solve', 'graph'], all);
    const v = all.includes('x') ? 'x' : all[0];
    return mk('solve', ['solve'], all, { solveFor: all.includes('y') ? 'y' : v });
  }
  function mk(primary, actions, vars, extra) {
    return Object.assign({ kind: primary, primary, actions: actions.map(id => ({ id, label: ACT[id] })), vars }, extra || {});
  }

  // ---------- step-by-step arithmetic ----------
  function exactOf(node) { // number node -> fraction {n,d} or null
    if (node.type === 'num') return toFrac(node.v) || null;
    if (node.type === 'frac' && node.a.type === 'num' && node.b.type === 'num') { const A = toFrac(node.a.v), B = toFrac(node.b.v); if (A && B && B.n) { const g = gcd(A.n * B.d, A.d * B.n); return g === 1 || true ? { n: A.n * B.d, d: A.d * B.n } : null; } }
    if (node.type === 'neg') { const f = exactOf(node.a); return f ? { n: -f.n, d: f.d } : null; }
    if (node.type === 'group') return exactOf(node.a);
    return null;
  }
  function fracNode(f) {
    const g = gcd(f.n, f.d) || 1, n = f.n / g, d = f.d / g;
    const base = d === 1 ? { type: 'num', v: Math.abs(n), text: String(Math.abs(n)) } : { type: 'frac', a: { type: 'num', v: Math.abs(n), text: String(Math.abs(n)) }, b: { type: 'num', v: d, text: String(d) } };
    return n < 0 ? { type: 'neg', a: base } : base;
  }
  function stepOnce(node) {
    // reduce the first innermost operation whose operands are exact numbers
    if (!node || node.type === 'num' || node.type === 'sym') return null;
    for (const k of ['a', 'b']) {
      if (node[k] && typeof node[k] === 'object') {
        const r = stepOnce(node[k]);
        if (r) { const c = Object.assign({}, node); c[k] = r.node; return { node: c, note: r.note }; }
      }
    }
    if (node.type === 'group') { if (node.a.type === 'num' || (node.a.type === 'neg' && node.a.a.type === 'num') || node.a.type === 'frac') return { node: node.a, note: 'Remove the brackets' }; return null; }
    const A = node.a ? exactOf(node.a) : null, B = node.b ? exactOf(node.b) : null;
    if (node.type === 'frac' && A && B && B.n !== 0) {
      const q = { n: A.n * B.d, d: A.d * B.n }; if (q.d < 0) { q.n = -q.n; q.d = -q.d; }
      const g = gcd(q.n, q.d);
      if (g > 1 || A.d !== 1 || B.d !== 1) return { node: fracNode(q), note: 'Simplify the fraction' };
      return null;
    }
    if (!A || (node.b && !B)) return null;
    let f, note;
    switch (node.type) {
      case 'add': f = { n: A.n * B.d + B.n * A.d, d: A.d * B.d }; note = A.d !== 1 || B.d !== 1 ? 'Add the fractions (common denominator ' + A.d * B.d / gcd(A.d, B.d) + ')' : 'Add'; break;
      case 'sub': f = { n: A.n * B.d - B.n * A.d, d: A.d * B.d }; note = A.d !== 1 || B.d !== 1 ? 'Subtract the fractions (common denominator ' + A.d * B.d / gcd(A.d, B.d) + ')' : 'Subtract'; break;
      case 'mul': f = { n: A.n * B.n, d: A.d * B.d }; note = 'Multiply'; break;
      case 'div': if (B.n === 0) return null; f = { n: A.n * B.d, d: A.d * B.n }; note = A.d !== 1 || B.d !== 1 ? 'Divide: multiply by the reciprocal' : 'Divide'; break;
      case 'pow': if (B.d !== 1 || Math.abs(B.n) > 12) return null; f = { n: Math.pow(A.n, Math.abs(B.n)), d: Math.pow(A.d, Math.abs(B.n)) }; if (B.n < 0) f = { n: f.d, d: f.n }; note = 'Evaluate the power'; break;
      case 'neg': f = { n: -A.n, d: A.d }; note = null; break;
      default: return null;
    }
    if (f.d < 0) { f.n = -f.n; f.d = -f.d; }
    if (!isFinite(f.n) || !isFinite(f.d) || Math.abs(f.n) > 1e12) return null;
    return { node: fracNode(f), note };
  }
  function arithmeticSteps(ast) {
    const steps = []; let cur = ast;
    for (let i = 0; i < 14; i++) {
      const r = stepOnce(cur);
      if (!r) break;
      cur = r.node;
      if (r.note) steps.push({ note: r.note, tex: LY.astTex(cur) });
    }
    return steps.length > 1 ? steps : [];
  }

  // ---------- actions ----------
  function sideStr(n, scope) { return LY.toMath(n); }
  function subsStr(scope) { const o = {}; for (const k in scope) o[k] = String(scope[k]); return o; }

  function doEvaluate(parsed, scope) {
    const L = parsed.sides[0];
    if (L.type === 'deriv') return doDerivative(parsed, scope);
    if (L.type === 'int') return doIntegral(parsed, scope);
    const s = sideStr(L, scope);
    const val = math.evaluate(s, Object.assign({}, scope));
    const r = realOf(val);
    const res = { title: 'Value', steps: [] };
    if (!isFinite(r)) {
      if (val && typeof val.re === 'number') { res.answerTex = tidy(math.format(val, { precision: 8 }).replace(/\bi\b/, 'i')); return res; }
      res.answerTex = '\\text{undefined}'; return res;
    }
    let exact = null;
    try { exact = nerdTex(LY.toNerd(L), subsStr(scope)); } catch (e) { /* ignore */ }
    const decT = dec(r);
    const nice = numTex(r);
    const usesDecimals = JSON.stringify(L).includes('.') && /"text":"[0-9]*\.[0-9]/.test(JSON.stringify(L));
    if (usesDecimals) { res.answerTex = decT; res.value = r; return res; }
    if (exact && exact.length < 60 && exact.replace(/\s/g, '') !== decT && !/\./.test(exact)) {
      res.answerTex = exact + (exact.replace(/\s/g, '') === nice.replace(/\s/g, '') && /^-?\d+$/.test(nice) ? '' : ' \\approx ' + decT);
      if (/^-?\d+$/.test(exact.trim())) res.answerTex = exact;
    } else res.answerTex = nice === decT ? decT : nice + (/frac/.test(nice) ? ' = ' + decT : '');
    res.value = r;
    if (!Object.keys(scope || {}).length) res.steps = arithmeticSteps(L);
    return res;
  }

  function polyOf(str, v, scope) {
    try {
      const r = math.rationalize(str, Object.assign({}, scope), true);
      if (r.denominator) return null;
      if (r.variables.length === 0) return [realOf(math.evaluate(str, Object.assign({}, scope)))];
      if (r.variables.length !== 1 || r.variables[0] !== v) return null;
      return r.coefficients.map(Number);
    } catch (e) { return null; }
  }
  const coefTex = (c, v, first) => {
    if (Math.abs(c) < 1e-12) return '';
    const s = numTex(Math.abs(c)); const sign = c < 0 ? '-' : (first ? '' : '+');
    if (!v) return sign + s;
    return sign + (Math.abs(Math.abs(c) - 1) < 1e-12 ? '' : s) + v;
  };
  function polyTex(cs, v) { // ascending coefficients
    let s = '';
    for (let i = cs.length - 1; i >= 0; i--) {
      const vv = i === 0 ? '' : i === 1 ? v : v + '^{' + i + '}';
      s += coefTex(cs[i], vv, s === '');
    }
    return s || '0';
  }

  function doSolve(parsed, scope, opts) {
    opts = opts || {};
    const [L, R] = parsed.sides;
    const all = varsOf({ type: 'add', a: L, b: R }, scope);
    const v = opts.v || (all.includes('x') ? 'x' : all[0]);
    const ls = sideStr(L), rs = sideStr(R);
    const others = all.filter(x => x !== v);
    const res = { title: 'Solve for ' + v, steps: [], v };
    if (others.length) return solveSymbolic(L, R, v, scope, res);
    const pl = polyOf(ls, v, scope), pr = polyOf(rs, v, scope);
    const pf = polyOf('(' + ls + ') - (' + rs + ')', v, scope);
    const vT = v === 'theta' ? '\\theta' : v;
    if (pf && pf.length <= 2) {
      const a = (pf[1] || 0), b = pf[0];
      if (pl && pr && pl.length <= 2 && pr.length <= 2) {
        const aL = pl[1] || 0, bL = pl[0] || 0, aR = pr[1] || 0, bR = pr[0] || 0;
        const orig = LY.astTex(L) + ' = ' + LY.astTex(R);
        const simp = polyTex([bL, aL], vT) + ' = ' + polyTex([bR, aR], vT);
        if (simp.replace(/\s/g, '') !== orig.replace(/\s|\\left|\\right/g, '')) res.steps.push({ note: 'Simplify each side', tex: simp });
        if (Math.abs(aR) > 1e-12) res.steps.push({ note: (aR > 0 ? 'Subtract ' : 'Add ') + numTex(Math.abs(aR)) + v + ' on both sides', tex: polyTex([bL, aL - aR], vT) + ' = ' + numTex(bR) });
        if (Math.abs(bL) > 1e-12) res.steps.push({ note: (bL > 0 ? 'Subtract ' : 'Add ') + numTex(Math.abs(bL)) + ' on both sides', tex: polyTex([0, aL - aR], vT) + ' = ' + numTex(bR - bL) });
      }
      if (Math.abs(a) < 1e-12) {
        res.answerTex = Math.abs(b) < 1e-12 ? '\\text{every } ' + vT + ' \\text{ works}' : '\\text{no solution}';
        res.roots = []; return res;
      }
      const x = -b / a;
      if (Math.abs(a - 1) > 1e-12) res.steps.push({ note: 'Divide both sides by ' + numTex(a), tex: vT + ' = ' + numTex(x) });
      res.answerTex = vT + ' = ' + numTex(x) + (/frac/.test(numTex(x)) ? ' \\approx ' + dec(x) : '');
      res.roots = [x];
      return res;
    }
    if (pf && pf.length === 3 && Math.abs(pf[2]) > 1e-12) return quadratic(pf, vT, res, L, R);
    if (pf && pf.length > 3) {
      // higher degree: exact via nerdamer where it gives real roots, otherwise numeric
      res.steps.push({ note: 'Move everything to one side', tex: polyTex(pf, vT) + ' = 0' });
    } else res.steps.push({ note: 'Rewrite as one side equal to zero', tex: LY.astTex(L) + ' - \\left(' + LY.astTex(R) + '\\right) = 0' });
    return numericSolve(L, R, v, scope, res);
  }

  function quadratic(cs, vT, res, L, R) {
    let [c, b, a] = cs;
    res.steps.push({ note: 'Move everything to one side', tex: polyTex(cs, vT) + ' = 0' });
    // integer coefficients make the exact form tidier
    const fr = [a, b, c].map(x => toFrac(x, 1000));
    let scale = 1;
    if (fr.every(Boolean)) { scale = fr.reduce((m, f) => m * f.d / gcd(m, f.d), 1); }
    const A = Math.round(a * scale), B = Math.round(b * scale), C = Math.round(c * scale);
    const intOK = fr.every(Boolean) && Math.abs(A - a * scale) < 1e-9 && Math.abs(B - b * scale) < 1e-9 && Math.abs(C - c * scale) < 1e-9;
    if (scale !== 1 && intOK) res.steps.push({ note: 'Multiply by ' + scale + ' to clear fractions', tex: polyTex([C, B, A], vT) + ' = 0' });
    const [qa, qb, qc] = intOK ? [A, B, C] : [a, b, c];
    res.steps.push({ note: 'Read off the coefficients', tex: 'a = ' + numTex(qa) + ',\\; b = ' + numTex(qb) + ',\\; c = ' + numTex(qc) });
    const D = qb * qb - 4 * qa * qc;
    res.steps.push({ note: 'Discriminant', tex: '\\Delta = b^2 - 4ac = ' + numTex(D) });
    const sq = Math.sqrt(Math.abs(D));
    if (D >= 0) {
      const r1 = (-qb - sq) / (2 * qa), r2 = (-qb + sq) / (2 * qa);
      const roots = (D === 0 ? [r1] : [r1, r2]).sort((p, q) => p - q);
      res.roots = roots;
      const rational = intOK && Math.abs(Math.round(sq) - sq) < 1e-9;
      if (rational) {
        const fs = roots.map(r => numTex(r));
        const fac = roots.map(r => '\\left(' + vT + (r < 0 ? ' + ' + numTex(-r) : ' - ' + numTex(r)) + '\\right)').join('');
        res.steps.push({ note: 'The discriminant is a perfect square, so it factors', tex: (qa !== 1 ? numTex(qa) : '') + (D === 0 ? '\\left(' + vT + (r1 < 0 ? ' + ' + numTex(-r1) : ' - ' + numTex(r1)) + '\\right)^2' : fac) + ' = 0' });
        res.answerTex = roots.length === 1 ? vT + ' = ' + fs[0] : vT + ' = ' + fs[0] + ' \\;\\text{or}\\; ' + vT + ' = ' + fs[1];
      } else {
        res.steps.push({ note: 'Quadratic formula', tex: vT + ' = \\frac{-b \\pm \\sqrt{\\Delta}}{2a} = \\frac{' + numTex(-qb) + ' \\pm \\sqrt{' + numTex(D) + '}}{' + numTex(2 * qa) + '}' });
        let exact = null;
        if (intOK) {
          let k = 1, m = D;
          for (let f = 2; f * f <= m; f++) while (m % (f * f) === 0) { m /= f * f; k *= f; }
          const g = gcd(gcd(Math.abs(qb), k), Math.abs(2 * qa)) || 1;
          let nb = -qb / g, nk = k / g, den = 2 * qa / g;
          if (den < 0) { nb = -nb; den = -den; }
          const rad = (nk === 1 ? '' : nk) + '\\sqrt{' + m + '}';
          const top = (nb === 0 ? '' : nb + ' ') + '\\pm ' + rad;
          exact = den === 1 ? top : '\\frac{' + top + '}{' + den + '}';
        }
        res.answerTex = vT + ' = ' + (exact || '') + (exact ? ' \\approx ' : '') + roots.map(dec).join(',\\; ');
      }
    } else {
      const re = -qb / (2 * qa), im = sq / (2 * Math.abs(qa));
      res.steps.push({ note: 'Δ < 0, so there are no real solutions; the complex pair is', tex: vT + ' = ' + numTex(re) + ' \\pm ' + numTex(im) + 'i' });
      res.answerTex = '\\text{no real solution}\\;(' + vT + ' = ' + dec(re) + ' \\pm ' + dec(im) + 'i)';
      res.roots = [];
    }
    return res;
  }

  function numericSolve(L, R, v, scope, res) {
    const f = compile('(' + sideStr(L) + ') - (' + sideStr(R) + ')', v, scope);
    let roots = findRoots(f, -60, 60);
    let exactRoots = null;
    try {
      const sol = nerdamer.solve(LY.toNerd(L) + '=' + LY.toNerd(R), v);
      const arr = (sol.symbol && sol.symbol.elements) ? sol.symbol.elements : null;
      const txt = sol.toString().replace(/^\[|\]$|^\{|\}$/g, '');
      if (txt && !/i/.test(txt.replace(/sin|pi|lim/g, ''))) exactRoots = txt.split(',').map(s => s.trim()).filter(Boolean);
    } catch (e) { /* numeric only */ }
    const vT = v === 'theta' ? '\\theta' : v;
    res.roots = roots;
    if (!roots.length) { res.answerTex = '\\text{no real solution found in } [-60, 60]'; return res; }
    const shown = roots.length > 8 ? roots.filter(r => Math.abs(r) < 10).slice(0, 8) : roots;
    let ex = null;
    if (exactRoots && exactRoots.length && exactRoots.length <= 4) {
      try { ex = exactRoots.map(s => nerdTex(s)); } catch (e) { ex = null; }
    }
    if (ex && ex.length === roots.length) {
      try { const vals = exactRoots.map(s => +nerdamer(s).evaluate().text('decimals')); const idx = vals.map((x, i) => i).sort((p, q) => vals[p] - vals[q]); ex = idx.map(i => ex[i]); } catch (e) { /* keep order */ }
    }
    if (ex && ex.length === roots.length && ex.every(t => t.length < 40)) res.answerTex = ex.map((t, i) => vT + ' = ' + t + (/^-?\d+$/.test(t) ? '' : ' \\approx ' + dec(roots[i]))).join(',\\; ');
    else res.answerTex = shown.map(r => vT + ' \\approx ' + dec(r)).join(',\\; ') + (roots.length > shown.length ? ',\\; \\dots' : '');
    if (roots.length > 8) res.note = 'Many solutions (likely periodic); showing those between −10 and 10.';
    return res;
  }

  function solveSymbolic(L, R, v, scope, res) {
    try {
      const sol = nerdamer.solve(LY.toNerd(L) + '=' + LY.toNerd(R), v);
      const txt = sol.toString().replace(/^\[|\]$/g, '');
      if (!txt) throw new Error('none');
      const parts = txt.split(',').map(s => nerdTex(s.trim()));
      res.answerTex = parts.map(p => (v === 'theta' ? '\\theta' : v) + ' = ' + p).join(',\\; ');
      res.exprs = txt.split(',').map(s => s.trim());
    } catch (e) { res.answerTex = '\\text{could not isolate } ' + v; }
    return res;
  }

  // derivative rules (names only, for the steps)
  function dependsOn(n, v) { return LY.freeVars(n).has(v); }
  function ruleFor(n, v) {
    if (!dependsOn(n, v)) return 'Constant: its derivative is 0';
    if (n.type === 'group') return ruleFor(n.a, v);
    if (n.type === 'sym') return 'd/d' + v + ' of ' + v + ' is 1';
    if (n.type === 'neg') return ruleFor(n.a, v);
    if (n.type === 'mul') {
      const da = dependsOn(n.a, v), db = dependsOn(n.b, v);
      if (da && db) return 'Product rule: (uv)′ = u′v + uv′';
      return 'Constant multiple, then ' + lower(ruleFor(da ? n.a : n.b, v));
    }
    if (n.type === 'div' || n.type === 'frac') return dependsOn(n.b, v) ? 'Quotient rule: (u/v)′ = (u′v − uv′)/v²' : 'Constant multiple, then ' + lower(ruleFor(n.a, v));
    if (n.type === 'pow') {
      if (n.a.type === 'sym' && n.a.name === 'e') return dependsOn(n.b, v) && !(n.b.type === 'sym') ? 'Exponential with chain rule' : 'd/dx eˣ = eˣ';
      if (!dependsOn(n.b, v)) return (n.a.type === 'sym' ? 'Power rule: d/dx xⁿ = n·xⁿ⁻¹' : 'Power rule with chain rule');
      return 'Exponential: d/dx aᵘ = aᵘ·ln(a)·u′';
    }
    if (n.type === 'fn') {
      const inner = n.a.type === 'sym' || (n.a.type === 'group' && n.a.a.type === 'sym') ? '' : ' with chain rule';
      const base = { sin: 'd/dx sin u = cos u', cos: 'd/dx cos u = −sin u', tan: 'd/dx tan u = sec²u', ln: 'd/dx ln u = 1/u', log: 'd/dx log u = 1/(u ln 10)', sqrt: 'd/dx √u = 1/(2√u)', exp: 'd/dx eᵘ = eᵘ' }[n.name] || 'Standard derivative';
      return base + inner;
    }
    return 'Differentiate';
  }
  const lower = s => s.charAt(0).toLowerCase() + s.slice(1);
  function terms(n, sign = 1, out = []) {
    if (n.type === 'add') { terms(n.a, sign, out); terms(n.b, sign, out); }
    else if (n.type === 'sub') { terms(n.a, sign, out); terms(n.b, -sign, out); }
    else out.push({ n, sign });
    return out;
  }

  function derivTex(str, v) {
    let t;
    try { t = nerdTex('diff(' + str + ',' + v + ')'); } catch (e) { t = null; }
    if (!t || t.length > 140) { try { t = tidy(math.simplify(math.derivative(str, v)).toTex()); } catch (e) { /* keep */ } }
    return t;
  }

  function doDerivative(parsed, scope, opts) {
    opts = opts || {};
    let body = parsed.sides[0], v = opts.v;
    if (body.type === 'deriv') { v = body.v; body = body.a; }
    if (parsed.sides.length === 2 && parsed.sides[1] && parsed.sides[0].type === 'sym') body = parsed.sides[1];
    v = v || (varsOf(body, scope)[0] || 'x');
    const vT = v === 'theta' ? '\\theta' : v;
    const str = LY.toNerd(body);
    const res = { title: 'Derivative', steps: [] };
    const ts = terms(body);
    if (ts.length > 1) {
      res.steps.push({ note: 'Differentiate term by term', tex: '\\frac{d}{d' + vT + '}\\left(' + LY.astTex(body) + '\\right)' });
      for (const t of ts.slice(0, 8)) {
        const d = derivTex(LY.toNerd(t.n), v);
        res.steps.push({ note: ruleFor(t.n, v), tex: '\\frac{d}{d' + vT + '}\\left(' + LY.astTex(t.n) + '\\right) = ' + d });
      }
    } else res.steps.push({ note: ruleFor(body, v), tex: '\\frac{d}{d' + vT + '}\\left(' + LY.astTex(body) + '\\right)' });
    const d = derivTex(str, v);
    res.answerTex = d;
    res.prefixTex = '\\frac{d}{d' + vT + '}\\left(' + LY.astTex(body) + '\\right) =';
    try { res.exprMath = math.derivative(LY.toMath(body), v).toString(); } catch (e) { /* ignore */ }
    res.plot = { v, curves: [{ str: LY.toMath(body), label: 'f' }].concat(res.exprMath ? [{ str: res.exprMath, label: 'f′' }] : []) };
    return res;
  }

  function simpson(f, a, b, n = 2000) {
    if (n % 2) n++;
    const h = (b - a) / n; let s = f(a) + f(b);
    for (let i = 1; i < n; i++) s += f(a + i * h) * (i % 2 ? 4 : 2);
    return s * h / 3;
  }

  function doIntegral(parsed, scope, opts) {
    opts = opts || {};
    let node = parsed.sides[0], v = opts.v, lo = null, hi = null, body = node;
    if (node.type === 'int') { v = node.v; body = node.a; lo = node.lo; hi = node.hi; }
    v = v || varsOf(body, scope)[0] || 'x';
    const vT = v === 'theta' ? '\\theta' : v;
    const res = { title: lo && hi ? 'Definite integral' : 'Integral', steps: [] };
    const str = LY.toNerd(body);
    let F = null;
    try { const r = nerdamer('integrate(' + str + ',' + v + ')').toString(); if (nerdOK(r)) F = r; } catch (e) { F = null; }
    const ts = terms(body);
    if (ts.length > 1) {
      res.steps.push({ note: 'Integrate term by term', tex: '\\int ' + LY.astTex(body) + '\\,d' + vT });
      for (const t of ts.slice(0, 8)) {
        try { const r = nerdamer('integrate(' + LY.toNerd(t.n) + ',' + v + ')'); const s = r.toString(); if (nerdOK(s)) res.steps.push({ note: intRule(t.n, v), tex: '\\int ' + LY.astTex(t.n) + '\\,d' + vT + ' = ' + nerdTex(s) }); } catch (e) { /* skip */ }
      }
    } else if (F) res.steps.push({ note: intRule(body, v), tex: '\\int ' + LY.astTex(body) + '\\,d' + vT + ' = ' + nerdTex(F) });
    if (lo && hi) {
      const a = realOf(math.evaluate(LY.toMath(lo), Object.assign({}, scope))), b = realOf(math.evaluate(LY.toMath(hi), Object.assign({}, scope)));
      const f = compile(LY.toMath(body), v, scope);
      const num = simpson(f, a, b);
      let exact = null;
      if (F) {
        try {
          const sub = {}; sub[v] = '(' + LY.toNerd(hi) + ')'; const Fb = nerdamer(F, sub).toString();
          sub[v] = '(' + LY.toNerd(lo) + ')'; const Fa = nerdamer(F, sub).toString();
          const diff = nerdamer('(' + Fb + ')-(' + Fa + ')');
          exact = lnFix(tidy(diff.toTeX()));
          const chk = realOf(+diff.evaluate().text('decimals'));
          if (!isFinite(chk) || Math.abs(chk - num) > 1e-4 * Math.max(1, Math.abs(num))) exact = null;
          res.steps.push({ note: 'Evaluate F(' + v + ') between the limits', tex: '\\Big[' + nerdTex(F) + '\\Big]_{' + LY.astTex(lo) + '}^{' + LY.astTex(hi) + '}' + (exact ? ' = ' + exact : '') });
        } catch (e) { exact = null; }
      } else res.steps.push({ note: 'No antiderivative found, so it was integrated numerically (Simpson’s rule)', tex: '\\approx ' + dec(num) });
      res.answerTex = exact && exact.length < 50 ? exact + (/^-?\d+$/.test(exact) ? '' : ' \\approx ' + dec(num)) : '\\approx ' + dec(num);
      res.value = num;
      res.plot = { v, curves: [{ str: LY.toMath(body), label: 'f' }], shade: [a, b] };
      return res;
    }
    if (!F) { res.answerTex = '\\text{no elementary antiderivative found}'; return res; }
    res.answerTex = nerdTex(F) + ' + C';
    res.exprNerd = F;
    try { res.plot = { v, curves: [{ str: LY.toMath(body), label: 'f' }, { str: nerdamer(F).toString().replace(/\blog\(/g, 'log('), label: 'F' }] }; } catch (e) { /* ignore */ }
    return res;
  }
  function intRule(n, v) {
    if (!dependsOn(n, v)) return 'Constant: ∫k dx = kx';
    if (n.type === 'sym') return 'Power rule: ∫x dx = x²/2';
    if (n.type === 'pow' && n.a.type === 'sym' && n.a.name === v && !dependsOn(n.b, v)) return 'Power rule: ∫xⁿ dx = xⁿ⁺¹/(n+1)';
    if (n.type === 'mul' && (!dependsOn(n.a, v) || !dependsOn(n.b, v))) return 'Pull out the constant, then ' + lower(intRule(dependsOn(n.a, v) ? n.a : n.b, v));
    if (n.type === 'fn' && n.name === 'sin') return '∫sin u du = −cos u';
    if (n.type === 'fn' && n.name === 'cos') return '∫cos u du = sin u';
    if (n.type === 'pow' && n.a.type === 'sym' && n.a.name === 'e') return '∫eᵘ du = eᵘ';
    if ((n.type === 'frac' || n.type === 'div') && n.a.type === 'num' && n.a.v === 1 && n.b.type === 'sym') return '∫1/x dx = ln|x|';
    return 'Antiderivative';
  }

  function doSimplify(parsed, scope, kind) {
    const L = parsed.sides[0];
    const res = { title: kind === 'expand' ? 'Expanded' : kind === 'factor' ? 'Factored' : 'Simplified', steps: [] };
    const s = LY.toNerd(L);
    try {
      if (kind === 'expand') res.answerTex = nerdTex('expand(' + s + ')');
      else if (kind === 'factor') res.answerTex = nerdTex('factor(' + s + ')');
      else {
        let a = null, b = null;
        try { a = tidy(math.simplify(LY.toMath(L)).toTex()); } catch (e) { /* ignore */ }
        try { b = nerdTex('simplify(' + s + ')'); } catch (e) { /* ignore */ }
        res.answerTex = [a, b].filter(Boolean).sort((p, q) => p.length - q.length)[0] || LY.astTex(L);
      }
    } catch (e) { res.answerTex = '\\text{could not ' + (kind || 'simplify') + ' this}'; }
    const vs = varsOf(L, scope);
    if (vs.length === 1) res.plot = { v: vs[0], curves: [{ str: LY.toMath(L), label: 'f' }] };
    return res;
  }

  function doGraph(parsed, scope, an) {
    const [L, R] = parsed.sides;
    const res = { title: 'Graph', steps: [] };
    let v, curves = [];
    if (an && an.fnOf) { v = an.fnOf; curves = [{ str: LY.toMath(R), label: an.dep }]; res.answerTex = LY.astTex(L) + ' = ' + LY.astTex(R); }
    else if (R) {
      v = varsOf({ type: 'add', a: L, b: R }, scope)[0] || 'x';
      if (!varsOf(R, scope).length) { curves = [{ str: '(' + LY.toMath(L) + ') - (' + LY.toMath(R) + ')', label: 'f' }]; res.note = 'Drawn as y = left side − right side; its zeros are the solutions.'; }
      else { curves = [{ str: LY.toMath(L), label: 'left' }, { str: LY.toMath(R), label: 'right' }]; res.note = 'Both sides are drawn; where they cross are the solutions.'; }
    }
    else if (L.type === 'deriv') return doDerivative(parsed, scope);
    else { v = varsOf(L, scope)[0] || 'x'; curves = [{ str: LY.toMath(L), label: 'f' }]; res.answerTex = 'y = ' + LY.astTex(L); }
    res.plot = { v, curves };
    return res;
  }

  function doCheck(parsed, scope) {
    const hasVars = parsed.sides.some(s => s && varsOf(s, scope).length);
    if (hasVars || parsed.sides.length > 2) return checkSteps(parsed, scope);
    const vals = parsed.sides.map(s => realOf(math.evaluate(LY.toMath(s), Object.assign({}, scope))));
    const ok = vals.every(x => Math.abs(x - vals[0]) < 1e-9 * Math.max(1, Math.abs(vals[0])));
    return { title: 'Check', steps: [], answerTex: ok ? '\\text{True}' : '\\text{False: }' + vals.map(dec).join(' \\ne '), truth: ok };
  }

  // A derivation written as one line: A = B = C. Each "=" is tested with random values (MI_Formulas).
  function checkSteps(parsed, scope) {
    const FM = root.MI_Formulas || require('./formulas.js');
    const c = FM.checkChain(parsed, scope);
    const S = parsed.sides, steps = [];
    let firstBad = -1;
    c.steps.forEach((s, k) => {
      const tex = LY.astTex(S[s.i]) + (s.ok === false ? ' \\ne ' : ' = ') + LY.astTex(S[s.i + 1]);
      let note;
      if (s.def) note = 'Names the quantity ' + s.def.replace(/^Delta/, 'Δ');
      else if (s.ok === true) note = 'Step ' + (k + 1) + ' ✓ follows' + (s.via ? ' using ' + s.via.map(d => d.plain || d.name).join(', ') : '');
      else if (s.ok === false) { note = 'Step ' + (k + 1) + ' ✗ does not follow — the two sides differ'; if (firstBad < 0) firstBad = k + 1; }
      else note = 'Step ' + (k + 1) + ': not checked — ' + s.why;
      steps.push({ note, tex });
    });
    const answerTex = !c.checkable ? '\\text{Can’t check this numerically}' : c.allOk ? '\\text{Every step checks out}' : firstBad > 0 ? '\\text{Step ' + firstBad + ' has a mistake}' : '\\text{Checked steps are right}';
    const note = !c.checkable ? 'Series with “…” or ∞ and other symbolic forms can’t be tested with numbers. The line is still typed and recognised.' : 'Each step was tested by putting random values into every variable.';
    return { title: 'Check each step', steps, answerTex, note, truth: c.allOk };
  }

  function run(action, parsed, scope, an, opts) {
    scope = scope || {};
    try {
      switch (action) {
        case 'evaluate': return doEvaluate(parsed, scope);
        case 'solve': return doSolve(parsed, scope, Object.assign({ v: an && an.solveFor }, opts));
        case 'derivative': return doDerivative(parsed, scope, opts);
        case 'integral': return doIntegral(parsed, scope, opts);
        case 'simplify': return doSimplify(parsed, scope);
        case 'expand': return doSimplify(parsed, scope, 'expand');
        case 'factor': return doSimplify(parsed, scope, 'factor');
        case 'graph': return doGraph(parsed, scope, an);
        case 'zeros': return doSolve({ sides: [parsed.sides[0], { type: 'num', v: 0, text: '0' }], rels: ['='] }, scope, opts);
        case 'check': return doCheck(parsed, scope);
      }
    } catch (e) { return { title: 'Hmm', error: e.message || String(e), steps: [] }; }
    return { title: '', error: 'unknown action', steps: [] };
  }

  const api = { analyze, run, compile, findRoots, findExtrema, numTex, dec, toFrac, tidy, simpson, realOf, polyOf };
  root.MI_Solver = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
