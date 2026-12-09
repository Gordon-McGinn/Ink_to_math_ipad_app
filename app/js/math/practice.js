/* Math Ink — practice problems and answer checking.
 * Every problem is a short text line run through the same parser and solver
 * the notebook uses, so the worked solution always matches the checker.
 */
(function (root) {
  'use strict';
  const LY = root.MI_Layout || require('./layout.js');
  const SV = root.MI_Solver || require('./solver.js');
  const math = root.math || require('mathjs');

  const ri = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const nz = (a, b) => { let x = 0; while (x === 0) x = ri(a, b); return x; };
  const pickOne = arr => arr[Math.floor(Math.random() * arr.length)];
  const sgn = (k, first) => k < 0 ? '-' + Math.abs(k) : (first ? '' : '+') + k;
  const term = (k, v, first) => { if (k === 0) return ''; const a = Math.abs(k); return (k < 0 ? '-' : first ? '' : '+') + (a === 1 && v ? '' : a) + v; };
  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; }

  const TOPICS = [
    { id: 'arith', name: 'Arithmetic' },
    { id: 'fractions', name: 'Fractions' },
    { id: 'powers', name: 'Powers & roots' },
    { id: 'linear', name: 'Linear equations' },
    { id: 'quadratic', name: 'Quadratics' },
    { id: 'derivative', name: 'Derivatives' },
    { id: 'integral', name: 'Integrals' },
  ];

  const GEN = {
    arith(d) {
      if (d === 1) return pickOne([() => `${ri(12, 99)}+${ri(12, 99)}`, () => `${ri(50, 150)}-${ri(10, 49)}`, () => `${ri(3, 9)}*${ri(12, 25)}`, () => { const b = ri(3, 12); return `${b * ri(3, 15)}/${b}`; }])();
      if (d === 2) return pickOne([() => `${ri(2, 20)}+${ri(2, 9)}*${ri(2, 9)}`, () => `(${ri(2, 12)}+${ri(2, 12)})*${ri(2, 9)}`, () => { const c = ri(2, 9); return `${ri(20, 60)}-${c * ri(2, 9)}/${c}`; }])();
      return pickOne([() => `(${-ri(2, 9)})*${ri(2, 9)}+${ri(2, 6)}^2`, () => `${ri(2, 5)}^3-${ri(2, 9)}*(${ri(1, 9)}-${ri(10, 19)})`, () => `(${ri(10, 30)}-${ri(31, 60)})/${pickOne([1, 1, 1])}*${ri(2, 4)}`])();
    },
    fractions(d) {
      const f = () => { const den = ri(2, 9); return `frac(${ri(1, den - 1)},${den})`; };
      if (d === 1) return `${f()}+${f()}`;
      if (d === 2) return pickOne([() => `${f()}*${f()}`, () => `${f()}/${f()}`, () => `${f()}-${f()}`])();
      return `${f()}+${f()}*${f()}`;
    },
    powers(d) {
      if (d === 1) return pickOne([() => `${ri(2, 5)}^${ri(2, 4)}`, () => `sqrt(${ri(2, 15) ** 2})`, () => `${ri(2, 3)}^${ri(5, 8)}`])();
      if (d === 2) return pickOne([() => `${ri(2, 5)}^(-${ri(1, 3)})`, () => `(frac(${ri(1, 4)},${ri(5, 9)}))^2`, () => pickOne(['8^(frac(2,3))', '27^(frac(1,3))', '16^(frac(3,4))', '4^(frac(3,2))', '32^(frac(2,5))'])])();
      return { text: `x^${ri(2, 6)}*x^${ri(2, 6)}/x^${ri(1, 3)}`, kind: 'expr', prompt: 'Simplify' };
    },
    linear(d) {
      const x = d === 3 ? null : nz(-9, 9);
      if (d === 1) { const a = nz(2, 9), b = nz(-15, 15); return `${a}x${sgn(b)}=${a * x + b}`; }
      if (d === 2) { const a = nz(2, 6), b = nz(-6, 6), c = ri(1, a - 1) || 1, dd = a * (x + b) - c * x; return `${a}(x${sgn(b)})=${c}x${sgn(dd)}`; }
      const a = ri(2, 5), b = nz(-5, 5), den = ri(2, 5); let c = ri(1, 9); while (gcd(c, den) !== 1) c++;
      return `frac(x,${a})${sgn(b)}=frac(${c},${den})`;
    },
    quadratic(d) {
      if (d === 1) { const r1 = nz(-9, 9), r2 = nz(-9, 9); return `x^2${term(-(r1 + r2), 'x')}${sgn(r1 * r2)}=0`; }
      if (d === 2) { const a = ri(2, 4), r = nz(-6, 6), p = nz(-5, 5), q = ri(2, 3); /* (q x - p)(a' x - r) */ const A = q * 1, B = -p, C = a, D = -a * r; return `${A * C}x^2${term(A * D + B * C, 'x')}${sgn(B * D)}=0`; }
      const b = nz(-8, 8), c = nz(-9, 3); return `x^2${term(b, 'x')}${sgn(c)}=0`;
    },
    derivative(d) {
      if (d === 1) { const a = nz(-9, 9), n = ri(2, 6), b = nz(-9, 9), m = ri(1, n - 1); return { text: `d/dx (${term(a, 'x^' + n, true)}${term(b, m === 1 ? 'x' : 'x^' + m)}${sgn(ri(1, 20))})` }; }
      if (d === 2) return { text: 'd/dx ' + pickOne([`${nz(2, 7)}sin(${ri(2, 5)}x)`, `e^(${ri(2, 5)}x)`, `${ri(2, 9)}cos(x)+x^${ri(2, 4)}`, `${ri(2, 6)}ln(x)`, `sqrt(x)`]) };
      return { text: 'd/dx ' + pickOne([`x^${ri(2, 4)}e^x`, `sin(x^${ri(2, 3)})`, `(${ri(2, 5)}x+${ri(1, 9)})^${ri(3, 5)}`, `x sin(x)`, `ln(x^2+${ri(1, 9)})`]) };
    },
    integral(d) {
      if (d === 1) { const a = ri(1, 6), n = ri(1, 4), b = nz(-9, 9); return { text: `int ${term(a * (n + 1), n === 1 ? 'x' : 'x^' + n, true)}${sgn(b)} dx` }; }
      if (d === 2) return { text: 'int ' + pickOne([`cos(${ri(2, 5)}x) dx`, `e^(${ri(2, 5)}x) dx`, `${ri(2, 9)}sin(x) dx`, `frac(${ri(2, 9)},x) dx`, `sqrt(x) dx`]) };
      const a = ri(0, 2), b = a + ri(1, 3), n = ri(1, 3), k = ri(1, 4);
      return { text: `int_${a}^${b} ${k === 1 ? '' : k}x${n === 1 ? '' : '^' + n} dx` };
    },
  };

  function toTokens(text) { return LY.textToTokens(text); }

  function build(text, extra) {
    const toks = toTokens(text);
    const parsed = LY.parseLine(toks);
    const an = SV.analyze(parsed, {});
    let action = an.primary;
    if (extra && extra.kind === 'expr') action = 'simplify';
    const sol = SV.run(action, parsed, {}, an);
    if (sol.error) return null;
    const p = { text, tex: LY.toTex(toks, false), parsed, an, sol, action };
    const L = parsed.sides[0];
    if (action === 'solve') {
      if (!sol.roots || !sol.roots.length) return null;
      p.kind = 'numbers'; p.answer = sol.roots; p.prompt = 'Solve for ' + (sol.v || 'x');
    } else if (action === 'evaluate' && L.type !== 'int' && L.type !== 'deriv') {
      if (!isFinite(sol.value)) return null;
      p.kind = 'numbers'; p.answer = [sol.value]; p.prompt = 'Work it out';
    } else if (L.type === 'deriv') {
      p.kind = 'expr'; p.answer = math.derivative(LY.toMath(L.a), L.v).toString(); p.v = L.v; p.prompt = 'Differentiate';
    } else if (L.type === 'int' && L.lo) {
      p.kind = 'numbers'; p.answer = [sol.value]; p.prompt = 'Evaluate the integral';
    } else if (L.type === 'int') {
      p.kind = 'antideriv'; p.integrand = LY.toMath(L.a); p.v = L.v; p.prompt = 'Integrate';
    } else if (extra && extra.kind === 'expr') {
      p.kind = 'expr'; p.answer = LY.toMath(L); p.v = 'x'; p.prompt = extra.prompt || 'Simplify';
    } else return null;
    return p;
  }

  function generate(topic, level) {
    for (let tries = 0; tries < 25; tries++) {
      let g = GEN[topic](level);
      if (typeof g === 'string') g = { text: g };
      try { const p = build(g.text, g); if (p) { p.topic = topic; p.level = level; return p; } } catch (e) { /* try again */ }
    }
    return null;
  }

  // vary the numbers in a recognized line to make look-alike problems
  function similar(tokens) {
    const vary = (toks, keep) => toks.map(t => {
      const c = Object.assign({}, t);
      if (c.t === 'num' && /^[0-9]+$/.test(c.text) && !keep) {
        const v = parseInt(c.text, 10);
        const nv = v <= 1 ? v : Math.max(2, v + ri(-Math.max(2, Math.ceil(v * 0.6)), Math.max(2, Math.ceil(v * 0.6))));
        c.text = String(nv); c.parts = [];
      } else c.parts = [];
      ['sub', 'num', 'den', 'body', 'lo', 'hi'].forEach(k => { if (Array.isArray(c[k])) c[k] = vary(c[k], keep); });
      if (Array.isArray(c.sup)) c.sup = vary(c.sup, true);
      return c;
    });
    for (let tries = 0; tries < 20; tries++) {
      const toks = vary(tokens);
      try {
        const text = tokensToText(toks);
        const p = build(text);
        if (p && (p.kind !== 'numbers' || p.answer.every(x => Math.abs(x) < 1e6))) { p.topic = 'similar'; p.level = 0; return p; }
      } catch (e) { /* try again */ }
    }
    return null;
  }
  function tokensToText(toks) {
    let s = '';
    for (const t of toks) {
      let x = '';
      switch (t.t) {
        case 'num': x = t.text; break;
        case 'var': x = LY.varText(t.name); break;
        case 'const': x = t.name === 'pi' ? 'pi' : t.name === 'inf' ? '\\infty ' : t.name === 'nabla' ? '\\nabla ' : 'e'; break;
        case 'sum': x = '\\sum '; break;
        case 'dots': x = '...'; break;
        case 'fact': x = '!'; break;
        case 'text': x = ' \\text(' + t.s + ') '; break;
        case 'logic': x = { '∴': ' \\therefore ', '∵': ' \\because ', '⇒': ' => ', '→': ' -> ', '⇔': ' <=> ' }[t.op] || ' '; break;
        case 'partial': x = '\\partial '; break;
        case 'op': x = { '×': '\\times ', '·': '*', '÷': '/', '/': '/', '+': '+', '-': '-' }[t.op]; break;
        case 'rel': x = { '=': '=', '<': '<', '>': '>', '≤': '<=', '≥': '>=', '≠': ' != ', '≈': '~=' }[t.op] || '='; break;
        case 'lp': x = '('; break;
        case 'rp': x = ')'; break;
        case 'comma': x = ','; break;
        case 'fn': x = ' ' + t.name; break;
        case 'frac': {
          const n = tokensToText(t.num), d = tokensToText(t.den);
          x = (n === 'd' && /^d[a-z]$/.test(d)) ? 'd/d' + d[1] + ' ' : 'frac(' + n + ',' + d + ')';
          break;
        }
        case 'sqrt': x = 'sqrt(' + tokensToText(t.body) + ')'; break;
        case 'int': x = ' int' + (t.lo ? '_(' + tokensToText(t.lo) + ')' : '') + (t.hi ? '^(' + tokensToText(t.hi) + ')' : '') + ' '; break;
      }
      if (t.sub) x += '_(' + tokensToText(t.sub) + ')';
      if (t.sup) x += '^(' + tokensToText(t.sup) + ')';
      s += x;
    }
    return s;
  }

  // ---------- checking ----------
  function splitTop(toks, type) {
    const out = [[]];
    for (const t of toks) { if (t.t === type) out.push([]); else out[out.length - 1].push(t); }
    return out.filter(x => x.length);
  }
  function lastSide(chunk) { const sides = splitTop(chunk, 'rel'); return sides[sides.length - 1] || []; }
  function valuesFrom(tokens) {
    const vals = [];
    for (const chunk of splitTop(tokens, 'comma')) {
      const side = lastSide(chunk);
      if (!side.length) continue;
      const ast = LY.parseTokens(side);
      if (LY.freeVars(ast).size) throw new Error('the answer still has a letter in it');
      vals.push(SV.realOf(math.evaluate(LY.toMath(ast))));
    }
    return vals;
  }
  const close = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

  function sample(fn, v) {
    const pts = [0.37, 0.81, 1.23, 1.71, 2.29, 2.83, -0.63, -1.37, -2.11];
    return pts.map(x => { const o = { C: 0 }; o[v] = x; try { return SV.realOf(fn.evaluate(o)); } catch (e) { return NaN; } });
  }
  function equivalent(userStr, expStr, v) {
    const a = math.compile(userStr), b = math.compile(expStr);
    const ya = sample(a, v), yb = sample(b, v);
    let n = 0;
    for (let i = 0; i < ya.length; i++) {
      if (!isFinite(ya[i]) || !isFinite(yb[i])) { if (isFinite(ya[i]) !== isFinite(yb[i]) && i < 6) return false; continue; }
      if (!close(ya[i], yb[i], 1e-6)) return false;
      n++;
    }
    return n >= 4;
  }
  function antiderivOK(userStr, integrand, v) {
    const F = math.compile(userStr), f = math.compile(integrand);
    const pts = [0.43, 0.91, 1.37, 1.88, 2.41, 2.9];
    let n = 0;
    for (const x of pts) {
      const h = 1e-4, o = s => { const q = { C: 0 }; q[v] = s; return q; };
      let d, y;
      try { d = (SV.realOf(F.evaluate(o(x + h))) - SV.realOf(F.evaluate(o(x - h)))) / (2 * h); y = SV.realOf(f.evaluate(o(x))); } catch (e) { return false; }
      if (!isFinite(d) || !isFinite(y)) continue;
      if (Math.abs(d - y) > 1e-4 * Math.max(1, Math.abs(y))) return false;
      n++;
    }
    return n >= 4;
  }

  function check(problem, tokens) {
    if (!tokens || !tokens.length) return { ok: false, reason: 'Write an answer first.' };
    try {
      if (problem.kind === 'numbers') {
        const got = valuesFrom(tokens).filter(isFinite);
        const want = problem.answer.slice();
        if (!got.length) return { ok: false, reason: 'I could not read a number.' };
        const tol = want.some(w => Math.abs(w - Math.round(w)) > 1e-9 && !SV.toFrac(w, 200)) ? 6e-3 : 1e-6;
        const used = new Set();
        const allMatch = got.every(g => { const k = want.findIndex((w, i) => !used.has(i) && close(g, w, tol)); if (k < 0) return false; used.add(k); return true; });
        if (allMatch && used.size === want.length) return { ok: true };
        if (allMatch) return { ok: false, partial: true, reason: 'Right so far, but there ' + (want.length - used.size === 1 ? 'is another solution.' : 'are more solutions.') };
        return { ok: false };
      }
      const side = lastSide(tokens.filter(t => t.t !== 'comma'));
      const ast = LY.parseTokens(side);
      const str = LY.toMath(ast);
      if (problem.kind === 'expr') return { ok: equivalent(str, problem.answer, problem.v || 'x') };
      if (problem.kind === 'antideriv') return { ok: antiderivOK(str, problem.integrand, problem.v || 'x') };
    } catch (e) { return { ok: false, reason: 'I could not read that as math: ' + (e.message || e) }; }
    return { ok: false };
  }

  const api = { TOPICS, generate, similar, check, tokensToText, build };
  root.MI_Practice = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
