/* Math Ink — 2-D layout analysis.
 * symbols (from the recognizer) -> structure (fractions, roots, integrals,
 * powers, subscripts) -> tokens -> { LaTeX for display, AST for computing }.
 */
(function (root) {
  'use strict';
  const GL = root.MI_Glyphs || (typeof require !== 'undefined' ? require('../recognition/glyphs.js') : null);
  const META = GL.META;

  const median = a => { if (!a.length) return NaN; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const union = list => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of list) { x0 = Math.min(x0, n.x0); y0 = Math.min(y0, n.y0); x1 = Math.max(x1, n.x1); y1 = Math.max(y1, n.y1); }
    return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  };

  // ---------- structure ----------
  function atom(sym) { return Object.assign({ k: 'atom', label: sym.label, sym }, pick(sym)); }
  function pick(b) { return { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, w: b.x1 - b.x0, h: b.y1 - b.y0, cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2 }; }

  function structure(nodes, refH) {
    nodes = extractAccents(nodes, refH);
    nodes = extractFractions(nodes, refH);
    nodes = extractRoots(nodes, refH);
    nodes = extractIntegrals(nodes, refH);
    return linearize(nodes, refH);
  }

  // ---------- accents: v̄ (bar), F⃗ (arrow), î (hat), ẋ ẍ (dots) written just above one letter ----------
  function accentKind(n, refH) {
    if (n.label === '→') return 'vec';
    const ss = n.sym.strokes;
    if (ss.length === 2 && ss.every(s => Math.max(s.w, s.h) < 0.22 * refH)) return 'ddot';
    if (ss.length !== 1) return null;
    if (Math.max(n.w, n.h) < 0.22 * refH) return 'dot';
    if (n.label === '-' || n.h < 0.28 * n.w) return 'bar';
    // a hat: highest point in the middle, both ends lower
    const p = ss[0].pts; let iTop = 0;
    for (let i = 0; i < p.length; i++) if (p[i][1] < p[iTop][1]) iTop = i;
    const a = p[0], b = p[p.length - 1], t = p[iTop];
    if (iTop > 0 && iTop < p.length - 1 && a[1] - t[1] > 0.4 * n.h && b[1] - t[1] > 0.4 * n.h && Math.min(a[0], b[0]) < t[0] && Math.max(a[0], b[0]) > t[0] && n.h < 0.45 * refH) return 'hat';
    return null;
  }
  const ACCENTABLE = l => /^[a-zA-Z]$/.test(l) || (GREEK[l] !== undefined && l !== 'π') || l === '1';
  function extractAccents(nodes, refH) {
    const marks = nodes.filter(n => n.k === 'atom' && n.h < 0.5 * refH && n.w < 1.8 * refH && !n.sym.forced);
    const gone = new Set();
    for (const m of marks) {
      if (gone.has(m)) continue;
      let kind = accentKind(m, refH); if (!kind) continue;
      const base = nodes.filter(b => b !== m && b.k === 'atom' && !gone.has(b) && !marks.includes(b) && ACCENTABLE(b.label) &&
        b.cx > m.x0 - 0.2 * refH && b.cx < m.x1 + 0.2 * refH && b.y0 - m.y1 < 0.5 * refH && b.y0 - m.cy > -0.05 * refH)
        .sort((x, y) => x.y0 - y.y0)[0];
      if (!base) continue;
      if (base.label === '1' && kind !== 'hat') continue;              // î ĵ: a dotless stem under a hat
      if (m.w > 2.4 * Math.max(base.w, 0.35 * refH)) continue;         // much wider: an overline or a fraction bar
      // ink above the mark means it is a fraction bar, not an accent
      if (nodes.some(o => o !== m && o !== base && !gone.has(o) && o.y1 < m.y0 + 0.1 * refH && o.cx > m.x0 - 0.1 * refH && o.cx < m.x1 + 0.1 * refH && m.y0 - o.y1 < 0.9 * refH)) continue;
      // nothing else may sit under the mark at the base's height (that makes it a fraction too)
      if (kind === 'bar' && nodes.some(o => o !== m && o !== base && !gone.has(o) && o.cx > m.x0 && o.cx < m.x1 && o.y0 > m.y1 && o.y0 - m.y1 < 0.6 * refH && Math.abs(o.cy - base.cy) < 0.5 * refH)) continue;
      const parts = [m.sym.key];
      if (kind === 'dot') {
        const twin = marks.find(o => o !== m && !gone.has(o) && accentKind(o, refH) === 'dot' && Math.abs(o.cy - m.cy) < 0.2 * refH && Math.abs(o.cx - m.cx) < 0.6 * refH);
        if (twin) { kind = 'ddot'; gone.add(twin); parts.push(twin.sym.key); }
      }
      if (base.label === '1') base.label = 'i';
      base.accent = kind; base.accentParts = parts; gone.add(m);
    }
    return gone.size ? nodes.filter(n => !gone.has(n)) : nodes;
  }

  function extractRoots(nodes, refH) {
    const roots = nodes.filter(n => n.k === 'atom' && n.label === '√').sort((a, b) => b.w - a.w);
    const gone = new Set();
    for (const r of roots) {
      if (gone.has(r)) continue;
      const hookW = r.w > 1.15 * r.h ? Math.min(0.75 * r.h, 0.5 * r.w) : r.w;
      const inner = nodes.filter(n => n !== r && !gone.has(n) && n.x0 >= r.x0 + 0.4 * hookW && n.cx < r.x1 + 0.15 * refH && n.cy > r.y0 - 0.15 * refH && n.cy < r.y1 + 0.05 * refH);
      inner.forEach(n => gone.add(n));
      gone.add(r);
      const comp = Object.assign({ k: 'sqrt', sym: r.sym, body: inner.length ? structure(inner, refH) : [] }, pick(union([r].concat(inner))));
      nodes = nodes.filter(n => !gone.has(n)).concat([comp]);
    }
    return nodes;
  }

  function extractFractions(nodes, refH) {
    const bars = nodes.filter(n => n.k === 'atom' && n.label === '-' && n.w > 0.45 * refH).sort((a, b) => b.w - a.w);
    const gone = new Set();
    for (const bar of bars) {
      if (gone.has(bar)) continue;
      const inSpan = n => n !== bar && !gone.has(n) && n.cx > bar.x0 - 0.1 * bar.w && n.cx < bar.x1 + 0.1 * bar.w;
      const chain = (cands, up) => {
        const out = []; let edge = bar.cy;
        cands.sort((a, b) => up ? b.y1 - a.y1 : a.y0 - b.y0);
        for (const n of cands) {
          const gap = up ? edge - n.y1 : n.y0 - edge;
          if (gap < 1.0 * refH) { out.push(n); edge = up ? Math.min(edge, n.y0) : Math.max(edge, n.y1); }
        }
        return out;
      };
      const above = chain(nodes.filter(n => inSpan(n) && n.cy < bar.cy && n.y1 < bar.cy + 0.25 * refH), true);
      const below = chain(nodes.filter(n => inSpan(n) && n.cy > bar.cy && n.y0 > bar.cy - 0.25 * refH), false);
      if (!above.length || !below.length) continue;
      if (Math.max(union(above).w, union(below).w) > 2.6 * bar.w) continue;
      above.concat(below, [bar]).forEach(n => gone.add(n));
      const comp = Object.assign({ k: 'frac', sym: bar.sym, num: structure(above, refH), den: structure(below, refH), barY: bar.cy }, pick(union(above.concat(below, [bar]))));
      nodes = nodes.filter(n => !gone.has(n)).concat([comp]);
    }
    return nodes;
  }

  function extractIntegrals(nodes, refH) {
    const ints = nodes.filter(n => n.k === 'atom' && n.label === '∫');
    for (const s of ints) {
      const H = s.h;
      const central = n => Math.abs(n.cy - s.cy) < 0.3 * H;
      const isLimitCand = (n, top) => n !== s && n.k !== 'int' && n.h < 0.6 * H && n.x1 > s.x0 - 0.3 * refH && n.x0 < s.x1 + 0.9 * refH &&
        (top ? n.cy < s.y0 + 0.28 * H : n.cy > s.y1 - 0.28 * H);
      const hiC = nodes.filter(n => isLimitCand(n, true)), loC = nodes.filter(n => isLimitCand(n, false));
      const blocked = n => nodes.some(m => m !== s && m !== n && !hiC.includes(m) && !loC.includes(m) && central(m) && m.cx > s.x1 && m.cx < n.x0);
      const hi = hiC.filter(n => !blocked(n)), lo = loC.filter(n => !blocked(n));
      const taken = new Set(hi.concat(lo, [s]));
      const comp = Object.assign({ k: 'int', sym: s.sym, hi: hi.length ? structure(hi, refH) : null, lo: lo.length ? structure(lo, refH) : null }, pick(s));
      nodes = nodes.filter(n => !taken.has(n)).concat([comp]);
    }
    return nodes;
  }

  function metrics(n, size) {
    if (n.k !== 'atom') {
      if (n.k === 'frac') return { base: n.barY + 0.32 * size, size: null };
      if (n.k === 'sqrt') return { base: n.y1 - 0.04 * n.h, size: null };
      return { base: n.cy + 0.32 * size, size: null };
    }
    const cls = (META[n.label] || { cls: 'x' }).cls, h = n.h;
    if (n.label === 'i') return { base: n.y1, size: h, cls: 'full' };
    switch (cls) {
      case 'full': return { base: n.y1, size: h, cls };
      case 'x': return { base: n.y1, size: h / 0.7, cls };
      case 'desc': return { base: n.y0 + 0.58 * h, size: 0.58 * h / 0.7, cls };
      case 'tall': return { base: n.y1 - 0.1 * h, size: 0.8 * h, cls };
      default: return { base: n.cy + 0.32 * size, size: null, cls };
    }
  }

  function linearize(nodes, refH) {
    nodes = nodes.slice().sort((a, b) => (a.x0 - b.x0) || (a.cy - b.cy));
    if (!nodes.length) return [];
    // line size + baseline from the full-size ordinary symbols (exponents are smaller)
    const pre = nodes.filter(n => n.k === 'atom').map(n => ({ n, m: metrics(n, refH) })).filter(p => ['full', 'x', 'desc'].includes(p.m.cls));
    let size, lineBase;
    if (pre.length) {
      const maxS = Math.max.apply(null, pre.map(p => p.m.size));
      const big = pre.filter(p => p.m.size >= 0.78 * maxS);
      size = median(big.map(p => p.m.size));
      lineBase = median(big.map(p => p.m.base));
    } else {
      size = refH;
      lineBase = median(nodes.map(n => metrics(n, size).base));
    }
    const level = n => {
      if (n.k === 'frac' || n.k === 'int' || n.k === 'sqrt') return 0;
      const m = metrics(n, size);
      const r = (lineBase - m.base) / size;
      const small = n.h < 0.85 * size || (m.cls === 'x' && n.h < 0.75 * size / 0.7);
      if (r > 0.36 && n.y1 < lineBase - 0.22 * size && (small || r > 0.7)) return 1;
      if (m.cls !== 'op' && m.base > lineBase + 0.24 * size && n.y0 > lineBase - 0.62 * size && n.h < 0.85 * size) return -1;
      return 0;
    };
    // dots and commas get their meaning from height on the line
    for (const n of nodes) {
      if (n.k !== 'atom') continue;
      if (n.label === '.' || n.label === '·') n.label = n.cy > lineBase - 0.25 * size ? '.' : '·';
      else if (n.sym.strokes.length === 1 && Math.max(n.w, n.h) < 0.4 * size && n.y0 > lineBase - 0.35 * size && n.cy > lineBase - 0.2 * size && !n.sym.forced && n.label !== '-') {
        n.label = ','; n.sym.cands = [{ label: ',', cost: 0.3 }].concat(n.sym.cands.filter(c => c.label !== ','));
      }
    }
    // operators take the level of what they sit between
    const axis = lineBase - 0.4 * size;
    const lev = nodes.map(n => (n.label === '.' || n.label === ',') ? 0 : (n.k === 'atom' && (META[n.label] || {}).cls === 'op') ? null : level(n));
    for (let k = 0; k < nodes.length; k++) {
      if (lev[k] !== null) continue;
      const n = nodes[k], up = (axis - n.cy) / size;
      let nx = null; for (let j = k + 1; j < nodes.length; j++) if (lev[j] !== null) { nx = lev[j]; break; }
      let pv = null; for (let j = k - 1; j >= 0; j--) if (lev[j] !== null) { pv = lev[j]; break; }
      if (nx === 1 && (up > 0.18 || (pv === 1 && up > 0.08))) lev[k] = 1;
      else if (nx === -1 && pv === -1 && up < -0.2) lev[k] = -1;
      else lev[k] = 0;
    }
    // x written as tall as the digits or capitals beside it is X (same for C S U V W Z P Y K)
    const firmH = nodes.filter((n, k) => lev[k] === 0 && n.k === 'atom' && !CASE_UP[n.label] && !CASE_DOWN[n.label] && ((META[n.label] || {}).cls === 'full')).map(n => n.h);
    if (firmH.length) {
      const fullH = median(firmH);
      nodes.forEach((n, k) => {
        if (lev[k] !== 0 || n.k !== 'atom' || n.sym.forced) return;
        // and the other way: a C, S, P … written only as tall as the small letters is lowercase
        if (CASE_DOWN[n.label]) {
          const lo = CASE_DOWN[n.label], hangs = n.y1 > lineBase + 0.2 * fullH;
          if (CTX && CTX.has(n.label) && !CTX.has(lo)) return;
          if ((lo === 'p' || lo === 'y') ? hangs : n.h < 0.7 * fullH) n.label = lo;
          return;
        }
        if (!CASE_UP[n.label]) return;
        if (n.sym.cands.some(c => DIGIT.test(c.label) && c.cost - n.sym.cands[0].cost < 0.5)) return;   // s or 5? leave it to the context rules
        const desc = n.label === 'p' || n.label === 'y';   // p and y hang below the line; P and Y sit on it
        if (CTX && CTX.has(n.label) && !CTX.has(CASE_UP[n.label])) return;   // the problem writes it lowercase
        if (n.h >= 0.82 * fullH && Math.abs(n.y1 - lineBase) < (desc ? 0.16 : 0.25) * fullH) n.label = CASE_UP[n.label];
      });
    }
    const out = [];
    let i = 0;
    while (i < nodes.length) {
      const n = nodes[i], l = lev[i];
      if (l === 0 || !out.length) { out.push(n); i++; continue; }
      const run = [];
      while (i < nodes.length && lev[i] === l) run.push(nodes[i++]);
      const base = out[out.length - 1];
      const key = l === 1 ? 'sup' : 'sub';
      base[key] = (base[key] || []).concat(linearize(run, refH * 0.7));
    }
    return out;
  }

  // ---------- tokens ----------
  const REL_OPS = ['<', '>', '≤', '≥', '≠', '≈'];
  const LOGIC_OPS = ['∴', '∵', '⇒', '→', '⇔'];
  const CASE_UP = { c: 'C', s: 'S', u: 'U', v: 'V', w: 'W', x: 'X', z: 'Z', p: 'P', y: 'Y', k: 'K' };
  const CASE_DOWN = { O: 'o' }; Object.keys(CASE_UP).forEach(k => { CASE_DOWN[CASE_UP[k]] = k; });
  const FNS = ['sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'log', 'exp', 'ln'];
  const ALIAS = {
    s: ['s', '5'], i: ['i', '1'], n: ['n', 'h', 'r', 'm', 'u', 'η'], c: ['c', '(', 'e', '0'], o: ['o', '0', 'a', 'c', '6', 'd', 'b', 'σ', 'α'],
    t: ['t', '+', 'f'], a: ['a', '9', 'd', '0', 'u', 'α'], e: ['e', 'c'], l: ['1', '('], g: ['g', '9', 'y'], x: ['x', 'y', 'k'], p: ['p'], ' ': []
  };
  const DIGIT = /^[0-9]$/;
  const GREEK = (GL && GL.GREEK) || { 'θ': 'theta', 'π': 'pi' };
  const isLetter = l => /^[a-zA-Zθ]$/.test(l) || (GREEK[l] !== undefined && l !== 'π');

  // ---------- words written in a line: "let x = 2", "where k is constant", "since a = b" ----------
  // A run of letters that spells one of these is prose, not a product of variables.
  const WORDS = ('let while since where when then thus hence therefore because so if iff and or for all any each such that is are be at of as to in on ' +
    'with given find show prove assume suppose solve sub into from by const constant implies not also same both gives using use apply recall define ' +
    'note check true false qed the per max min only both else other some every all where we have has get sets set at steady state ideal gas flow ' +
    'wall pipe fluid mass energy heat work power force rate total initial final inlet outlet surface system control volume through about plane linear ' +
    'small large about approx substitute rearrange integrate differentiate divide multiply cancel simplify expand factor taking take both sides').split(' ')
    .filter((w, k, a) => w && a.indexOf(w) === k);
  const WORD_SET = new Set(WORDS);
  // letters handwriting confuses (template label -> letters it may really be)
  const WALIAS = { '1': 'li', '0': 'o', '5': 's', '9': 'gqa', '6': 'b', '2': 'z', '(': 'cl', ')': 'j', '+': 't', '7': 'f', 'h': 'n', 'n': 'hru', 'r': 'nv', 'u': 'nvw',
    'v': 'ur', 'c': 'e', 'e': 'c', 'a': 'o', 'o': 'a', 'b': 'h', 'w': 'uv', 'y': 'g', 'g': 'yq', 'q': 'g', 'f': 't', 't': 'f', 'k': 'h', 'L': 'l', 'I': 'l', 'σ': 'o', 'α': 'a', 'ε': 'e', 'ω': 'w', 'η': 'n', 'ρ': 'p', 'ι': 'i' };
  function letterCost(n, ch) {
    if (n.k !== 'atom') return null;
    if (n.label === ch || n.label.toLowerCase() === ch) return 0;
    const c = acceptable(n.sym, ch);
    if (c !== null) return 0.15 + c;
    if ((WALIAS[n.label] || '').includes(ch)) return 0.45;
    return null;
  }
  function matchWord(nodes, i, unit) {
    const gapBefore = i === 0 ? Infinity : nodes[i].x0 - nodes[i - 1].x1;
    if (i > 0 && nodes[i - 1].k === 'atom' && isLetter(nodes[i - 1].label) && gapBefore < 0.45 * unit) return null; // starts mid-run
    let best = null;
    for (const w of WORDS) {
      const L = w.length;
      if (L < 2 || i + L > nodes.length || (best && L <= best.len)) continue;
      let pen = 0, exact = 0, ok = true;
      for (let k = 0; k < L; k++) {
        const n = nodes[i + k];
        if (n.k !== 'atom' || n.sup || n.sub || n.accent) { ok = false; break; }
        if (k > 0 && n.x0 - nodes[i + k - 1].x1 > 0.75 * unit) { ok = false; break; }
        const c = letterCost(n, w[k]);
        if (c === null) { ok = false; break; }
        if (c === 0) exact++;
        pen += c;
      }
      if (!ok) continue;
      const nxt = nodes[i + L], gapAfter = nxt ? nxt.x0 - nodes[i + L - 1].x1 : Infinity;
      if (nxt && nxt.k === 'atom' && isLetter(nxt.label) && gapAfter < 0.45 * unit) continue;   // the run goes on
      const apart = Math.min(gapBefore, gapAfter) > 0.4 * unit;
      if (L === 2 && (exact < 2 || !apart)) continue;      // "is", "at", "so": only standing apart and written clearly
      if (L === 3 && exact < 2 && !apart) continue;
      if (exact < Math.ceil(L / 2) || pen > 0.3 * L + 0.2) continue;
      best = { word: w, len: L };
    }
    return best;
  }

  // ---------- variable names ----------
  // Inside the app a variable is a name: x, theta, mu, Delta, vbar (v with a bar), Re (a named
  // quantity such as the Reynolds number), x_1. These helpers turn names into LaTeX and back to text.
  const GREEK_NAMES = new Set(Object.values(GREEK).concat((GL && GL.GREEK_EXTRA) || []));
  const ACCENT = /^(.+?)(bar|hat|ddot|dot|vec|tilde)$/;
  const accentBase = n => n.length === 1 || GREEK_NAMES.has(n);
  function symTex(name) {
    if (name === 'pi') return '\\pi ';
    if (name === 'inf') return '\\infty ';
    if (name === 'nabla') return '\\nabla ';
    const dv = DERIV_NAME.exec(name);
    if (dv) {
      const op = dv[1] === 'p' ? '\\partial' : 'd', o = dv[2] ? '^{2}' : '';
      return '\\frac{' + op + o + ' ' + symTex(dv[3]).trim() + '}{' + op + ' ' + symTex(dv[4]).trim() + o + '}';
    }
    if (name.startsWith('dd__')) return '\\partial ' + symTex(name.slice(4));
    const u = name.indexOf('_');
    if (u > 0) return '{' + symTex(name.slice(0, u)) + '}_{' + name.slice(u + 1).split('').map(c => /[A-Za-z0-9]/.test(c) ? c : '').join('') + '}';
    if (GREEK_NAMES.has(name)) return '\\' + name + ' ';
    const m = ACCENT.exec(name);
    if (m && accentBase(m[1])) return '\\' + m[2] + '{' + symTex(m[1]).trim() + '}';
    const d = /^Delta(.+)$/.exec(name);
    if (d && (d[1].length === 1 || GREEK_NAMES.has(d[1]) || ACCENT.test(d[1]))) return '\\Delta ' + symTex(d[1]);
    if (name.length > 1) return '\\mathrm{' + name + '}';
    return name;
  }
  function varText(name) { // inverse of textToTokens for one variable
    if (name === 'theta') return 'theta';
    if (name === 'inf') return '\\infty ';
    if (name === 'nabla') return '\\nabla ';
    const dv = DERIV_NAME.exec(name);
    if (dv) {
      const op = dv[1] === 'p' ? '\\partial ' : 'd ', o = dv[2] ? '^(2)' : '';
      return 'frac(' + op.trim() + o + ' ' + varText(dv[3]).trim() + ',' + op + varText(dv[4]).trim() + o + ')';
    }
    if (name.startsWith('dd__')) return '\\partial ' + varText(name.slice(4));
    if (GREEK_NAMES.has(name)) return '\\' + name + ' ';
    const m = ACCENT.exec(name);
    if (m && accentBase(m[1])) return '\\' + m[2] + '(' + varText(m[1]).trim() + ')';
    const d = /^Delta(.+)$/.exec(name);
    if (d && (d[1].length === 1 || GREEK_NAMES.has(d[1]) || ACCENT.test(d[1]))) return '\\Delta ' + varText(d[1]);
    const u = name.indexOf('_');
    if (u > 0) return varText(name.slice(0, u)).trim() + '_(' + name.slice(u + 1) + ')';
    if (name.length > 1) return '"' + name + '"';
    return name;
  }

  function acceptable(sym, label) {
    if (sym.forced) return sym.label === label ? 0 : null;
    const top = sym.cands[0] ? sym.cands[0].cost : 0;
    if (sym.label === label) return 0;
    const c = sym.cands.find(c => c.label === label);
    return c && c.cost - top < 1.1 ? c.cost - top : null;
  }

  function matchFn(nodes, i, noFn) {
    for (const name of FNS) {
      if (i + name.length > nodes.length) continue;
      let pen = 0, ok = true, exact = 0, letters = 0;
      const canon = { o: '0', l: '1' };
      for (let k = 0; k < name.length; k++) {
        const n = nodes[i + k];
        if (n.k !== 'atom' || (k < name.length - 1 && (n.sup || n.sub)) || noFn.has(n.sym.key)) { ok = false; break; }
        let best = null;
        for (const lab of ALIAS[name[k]] || [name[k]]) { const p = acceptable(n.sym, lab); if (p !== null && (best === null || p < best)) best = p; }
        if (best === null) { ok = false; break; }
        if (n.label === name[k] || n.label === canon[name[k]]) exact++;
        if (n.label === name[k] && /[a-z]/.test(n.label)) letters++;
        pen += best;
        if (k > 0 && nodes[i + k].x0 - nodes[i + k - 1].x1 > 1.2 * Math.max(nodes[i + k].h, nodes[i + k - 1].h)) { ok = false; break; }
      }
      const nxt = nodes[i + name.length];
      if (!ok || pen > 1.0 || !letters || !nxt) continue;
      // Mostly look-alikes ("(o5 x", "cc5 θ") still spell a 3-letter function when an argument clearly follows
      const argNext = nxt.label === '(' || isLetter(nxt.label) || nxt.k === 'frac' || nxt.k === 'sqrt';
      if (exact < Math.ceil(name.length / 2) && !(exact >= 1 && name.length === 3 && argNext && pen <= 0.8)) continue;
      if (name === 'ln' && !nxt) continue;
      // reject "1n" unless the first symbol looks more like a letter or an argument follows
      if (name === 'ln' && nodes[i].label === '1' && !(nxt && (nxt.label === '(' || isLetter(nxt.label) || nxt.k !== 'atom'))) continue;
      return { name, len: name.length };
    }
    return null;
  }

  let CTX = null;   // symbol labels the current problem uses (set by analyzeSymbols)
  function relabelContext(nodes) {
    const isNum = n => n && n.k === 'atom' && DIGIT.test(n.label);
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.k !== 'atom' || n.sym.forced || n.inFn) continue;
      const prev = nodes[i - 1], next = nodes[i + 1];
      if (CTX) {
        // the problem uses this letter: keep it. A lone digit that could be one of the problem's letters becomes it.
        if (CTX.has(n.label) && isLetter(n.label)) continue;
        if (DIGIT.test(n.label) && !isNum(prev) && !isNum(next) && !(prev && prev.label === '.') && !(next && next.label === '.')) {
          const top = n.sym.cands[0] ? n.sym.cands[0].cost : 0;
          const lc = n.sym.cands.find(c => CTX.has(c.label) && isLetter(c.label));
          if (lc && lc.cost - top < 0.45) { n.label = lc.label; continue; }
        }
      }
      const near = lab => { const p = acceptable(n.sym, lab); return p !== null && p < 0.5; };
      const PAIR = { s: '5', z: '2', g: '9', b: '6', q: '9' };
      if (PAIR[n.label] && !n.inFn) {
        const top = n.sym.cands[0] ? n.sym.cands[0].cost : 0;
        const dc = n.sym.cands.find(c => DIGIT.test(c.label));
        const p = dc ? dc.cost - top : null;
        if (p !== null && (p < 0.35 || ((isNum(prev) || isNum(next) || nodes.length === 1) && p < 0.6))) n.label = dc.label;
      }
      if (/^[a-zθ]$/.test(n.label) && !'xyztabcnkreiθ'.includes(n.label) && (isNum(prev) || isNum(next))) {
        const dc = n.sym.cands.find(c => DIGIT.test(c.label));
        if (dc && n.sym.cands[0] && dc.cost - n.sym.cands[0].cost < 0.45) n.label = dc.label;
      }
      if (n.label === 'o') n.label = '0';   // a small o outside cos/log is a zero
      if (n.label === 't' && prev && next && near('+') && !isLetter(prev.label)) n.label = '+';
      if (n.label === 'x' && isNum(prev) && isNum(next) && !prev.sup) n.label = '×';
      if ((n.label === 'x' || n.label === 'X') && prev && next && (prev.accent || prev.label === '∇') && next.accent) n.label = '×';   // r⃗ × F⃗
      if (n.label === '/' && n.h > 0 && prev && next) n.label = '/';
    }
  }

  // an unlisted word: five or more clearly written lowercase letters standing apart from the math
  function matchFreeWord(nodes, i, unit) {
    if (i > 0 && nodes[i].x0 - nodes[i - 1].x1 < 0.4 * unit) return null;
    let j = i;
    while (j < nodes.length && nodes[j].k === 'atom' && /^[a-z]$/.test(nodes[j].label) && !nodes[j].sup && !nodes[j].sub && !nodes[j].accent &&
      (j === i || nodes[j].x0 - nodes[j - 1].x1 < 0.75 * unit)) j++;
    const L = j - i;
    if (L < 5 || (j < nodes.length && nodes[j].x0 - nodes[j - 1].x1 < 0.4 * unit)) return null;
    const w = nodes.slice(i, j).map(n => n.label).join('');
    if (!/[aeiou]/.test(w) || /^(.)\1+$/.test(w)) return null;
    return { word: w, len: L };
  }

  function tokenize(nodes, noFn) {
    const fnAt = new Map(), wordAt = new Map();
    const hs = nodes.filter(n => n.k === 'atom').map(n => n.h);
    const unit = hs.length ? Math.max(4, median(hs)) : 20;
    for (let i = 0; i < nodes.length; i++) {
      const w = matchWord(nodes, i, unit) || matchFreeWord(nodes, i, unit);
      if (w) { wordAt.set(i, w); for (let k = 0; k < w.len; k++) nodes[i + k].inFn = true; i += w.len - 1; continue; }
      const fn = matchFn(nodes, i, noFn);
      if (fn) { fnAt.set(i, fn); for (let k = 0; k < fn.len; k++) nodes[i + k].inFn = true; i += fn.len - 1; }
    }
    relabelContext(nodes);
    const toks = [];
    const part = n => ({ sid: n.sym ? n.sym.key : null });
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const scripts = t => { if (n.sup) t.sup = tokenize(n.sup, noFn); if (n.sub) t.sub = tokenize(n.sub, noFn); return t; };
      const word = wordAt.get(i);
      if (word) {
        const t = { t: 'text', s: word.word, parts: nodes.slice(i, i + word.len).map(part) };
        // consecutive words join into one phrase: "for all", "such that"
        const prev = toks[toks.length - 1];
        if (prev && prev.t === 'text') { prev.s += ' ' + t.s; prev.parts = prev.parts.concat(t.parts); } else toks.push(t);
        i += word.len - 1; continue;
      }
      if (n.k === 'atom' && (n.label === '.' || n.label === '·') && nodes[i + 1] && nodes[i + 2] && [nodes[i + 1], nodes[i + 2]].every(m => m.k === 'atom' && (m.label === '.' || m.label === '·')) &&
          Math.abs(nodes[i + 2].cy - n.cy) < unit * 0.5) {
        toks.push({ t: 'dots', parts: nodes.slice(i, i + 3).map(part) }); i += 2; continue;   // three dots in a row: …
      }
      if (n.k === 'frac') { toks.push(scripts({ t: 'frac', num: tokenize(n.num, noFn), den: tokenize(n.den, noFn), parts: [part(n)] })); continue; }
      if (n.k === 'sqrt') { toks.push(scripts({ t: 'sqrt', body: tokenize(n.body, noFn), parts: [part(n)] })); continue; }
      if (n.k === 'int') { toks.push({ t: 'int', hi: n.hi ? tokenize(n.hi, noFn) : null, lo: n.lo ? tokenize(n.lo, noFn) : null, parts: [part(n)] }); continue; }
      const fn = fnAt.get(i);
      if (fn) {
        const last = nodes[i + fn.len - 1];
        const t = { t: 'fn', name: fn.name, parts: nodes.slice(i, i + fn.len).map(part) };
        if (last.sup) t.sup = tokenize(last.sup, noFn);
        toks.push(t); i += fn.len - 1; continue;
      }
      const L = n.label;
      if (DIGIT.test(L)) {
        // gather a number: digits and decimal points
        const parts = [{ sid: n.sym.key, tex: L }]; let text = L; let j = i; let cur = n;
        while (!cur.sup && !cur.sub && j + 1 < nodes.length) {
          const nx = nodes[j + 1];
          if (nx.k === 'atom' && DIGIT.test(nx.label)) { text += nx.label; parts.push({ sid: nx.sym.key, tex: nx.label }); j++; cur = nx; continue; }
          if (nx.k === 'atom' && nx.label === '.' && nodes[j + 2] && nodes[j + 2].k === 'atom' && DIGIT.test(nodes[j + 2].label) && !text.includes('.')) {
            text += '.'; parts.push({ sid: nx.sym.key, tex: '.' }); j++; cur = nx; continue;
          }
          break;
        }
        const t = { t: 'num', text, parts };
        if (cur.sup) t.sup = tokenize(cur.sup, noFn);
        if (cur.sub) t.sub = tokenize(cur.sub, noFn);
        toks.push(t); i = j; continue;
      }
      const p = [{ sid: n.sym.key, tex: L }].concat((n.accentParts || []).map(k => ({ sid: k })));
      let t;
      if (L === '✎') {   // joined-up handwriting: words we can't spell out, kept as prose
        const prev = toks[toks.length - 1];
        if (prev && prev.t === 'text') { prev.parts = prev.parts.concat(p); if (!/…$/.test(prev.s)) prev.s += ' …'; } else toks.push({ t: 'text', s: '…', parts: p, cursive: true });
        continue;
      }
      if (n.accent && isLetter(L)) t = { t: 'var', name: (GREEK[L] || L) + n.accent, parts: p };
      else if (L === 'π') t = { t: 'const', name: 'pi', parts: p };
      else if (L === 'e') t = { t: 'const', name: 'e', parts: p };
      else if (L === 'Σ' && (n.sub || n.sup)) t = { t: 'sum', parts: p };
      else if (L === '∂') t = { t: 'partial', parts: p };
      else if (L === '∇') t = { t: 'const', name: 'nabla', parts: p };
      else if (isLetter(L)) t = { t: 'var', name: GREEK[L] || L, parts: p };
      else if (L === '=') t = { t: 'rel', op: '=', parts: p };
      else if (REL_OPS.includes(L)) t = { t: 'rel', op: L, parts: p };
      else if (LOGIC_OPS.includes(L)) t = { t: 'logic', op: L, parts: p };
      else if (L === '…') t = { t: 'dots', parts: p };
      else if (L === '!') t = { t: 'fact', parts: p };
      else if ('+-×÷·/'.includes(L)) t = { t: 'op', op: L, parts: p };
      else if (L === '(') t = { t: 'lp', parts: p };
      else if (L === ')') t = { t: 'rp', parts: p };
      else if (L === ',') t = { t: 'comma', parts: p };
      else if (L === '.') t = { t: 'op', op: '·', parts: p, weak: true };
      else if (L === '√') t = { t: 'sqrt', body: [], parts: p };
      else if (L === '∫') t = { t: 'int', hi: null, lo: null, parts: p };
      else t = { t: 'var', name: '?', parts: p };
      toks.push(scripts(t));
    }
    return toks;
  }

  // ---------- LaTeX ----------
  const OPTEX = { '+': '+', '-': '-', '×': '\\times ', '÷': '\\div ', '·': '\\cdot ', '/': '/', '*': '\\cdot ' };
  const REL_TEX = { '=': '=', '<': '<', '>': '>', '≤': '\\le ', '≥': '\\ge ', '≠': '\\ne ', '≈': '\\approx ' };
  const LOGIC_TEX = { '∴': '\\therefore ', '∵': '\\because ', '⇒': '\\Rightarrow ', '→': '\\rightarrow ', '⇔': '\\Leftrightarrow ' };
  const FNTEX = { sin: '\\sin', cos: '\\cos', tan: '\\tan', sec: '\\sec', csc: '\\csc', cot: '\\cot', log: '\\log', ln: '\\ln', exp: '\\exp' };
  function wrap(tex, parts, ids) {
    if (!ids || !parts || !parts.length || !parts[0].sid) return tex;
    const cls = 'sid-' + parts.map(p => p.sid).join('-');
    return '\\htmlClass{' + cls + '}{' + tex + '}';
  }
  function toTex(toks, ids) {
    let s = '';
    for (const t of toks) {
      let x;
      switch (t.t) {
        case 'num': x = ids ? t.parts.map(p => wrap(p.tex === '.' ? '.' : p.tex, [p], true)).join('') : t.text; break;
        case 'var': x = (t.name === 'd' && toks[toks.indexOf(t) + 1] && toks[toks.indexOf(t) + 1].t === 'var' && toks.some(q => q.t === 'int') ? '\\,' : '') + wrap(t.name === '?' ? '\\boxed{?}' : symTex(t.name), t.parts, ids); break;
        case 'const': x = wrap(t.name === 'pi' ? '\\pi ' : t.name === 'inf' ? '\\infty ' : t.name === 'nabla' ? '\\nabla ' : 'e', t.parts, ids); break;
        case 'text': x = wrap(t.s === '…' ? '\\textcolor{gray}{\\textit{words}}' : '\\text{' + t.s.replace(/[{}\\$&#%_^~]/g, '') + '}', t.parts, ids); x = '\\;' + x + '\\;'; break;
        case 'logic': x = wrap(LOGIC_TEX[t.op] || t.op, t.parts, ids); x = '\\;' + x + '\\;'; break;
        case 'partial': x = wrap('\\partial ', t.parts, ids); break;
        case 'sum': x = '\\sum' + (t.sub ? '_{' + toTex(t.sub, ids) + '}' : '') + (t.sup ? '^{' + toTex(t.sup, ids) + '}' : '') + ' '; s += x; continue;
        case 'dots': x = '\\cdots '; break;
        case 'fact': x = '!'; break;
        case 'op': x = wrap(OPTEX[t.op] || t.op, t.parts, ids); break;
        case 'rel': x = wrap(REL_TEX[t.op] || '=', t.parts, ids); break;
        case 'lp': x = wrap('(', t.parts, ids); break;
        case 'rp': x = wrap(')', t.parts, ids); break;
        case 'comma': x = wrap(',\\;', t.parts, ids); break;
        case 'fn': x = wrap(FNTEX[t.name] + ' ', t.parts, ids); break;
        case 'frac': x = wrap('\\frac{' + (toTex(t.num, ids) || '\\square') + '}{' + (toTex(t.den, ids) || '\\square') + '}', t.parts, ids); break;
        case 'sqrt': x = wrap('\\sqrt{' + (toTex(t.body, ids) || '\\;') + '}', t.parts, ids); break;
        case 'int': x = wrap('\\int', t.parts, ids) + (t.lo ? '_{' + toTex(t.lo, ids) + '}' : '') + (t.hi ? '^{' + toTex(t.hi, ids) + '}' : '') + ' '; break;
        default: x = '?';
      }
      if (t.sub) x = '{' + x + '}_{' + toTex(t.sub, ids) + '}';
      if (t.sup) x = '{' + x + '}^{' + toTex(t.sup, ids) + '}';
      s += x;
    }
    return s;
  }

  // ---------- parser: tokens -> AST ----------
  function ParseError(msg) { this.message = msg; }
  const startsPrimary = t => t && (['num', 'var', 'const', 'lp', 'fn', 'frac', 'sqrt', 'int', 'sum', 'dots', 'partial'].includes(t.t));

  // dy/dx, ∂T/∂x, ∂²T/∂x²: a derivative of a single quantity is kept as one named quantity
  // (its formula is unknown), written d__y__x / p__T__x / p2__T__x. Derivatives of expressions are computed.
  const DERIV_NAME = /^(d|p)(2?)__(.+)__(.+)$/;
  function derivParts(t) {
    // t is a frac token; returns { kind:'d'|'p', order, num:[tokens], v } or null
    const op = x => x && (x.t === 'partial' || (x.t === 'var' && x.name === 'd'));
    const num = t.num, den = t.den;
    if (!num.length || !op(num[0]) || den.length !== 2 || !op(den[0]) || den[1].t !== 'var' || den[1].sup && !(den[1].sup.length === 1 && den[1].sup[0].text === '2')) return null;
    const kind = num[0].t === 'partial' ? 'p' : 'd';
    if ((den[0].t === 'partial') !== (kind === 'p')) return null;
    const order = num[0].sup && num[0].sup.length === 1 && num[0].sup[0].text === '2' ? 2 : 1;
    if ((den[1].sup ? 2 : 1) !== order) return null;
    if (num[0].sub || (kind === 'd' && num[0].sup && order === 1)) return null;
    return { kind, order, num: num.slice(1), v: den[1].name };
  }

  // Δ before a variable is "change in": Δp is one quantity, not Δ·p
  function mergeDelta(toks) {
    const out = [];
    for (let k = 0; k < toks.length; k++) {
      const t = toks[k], n = toks[k + 1];
      if (t.t === 'var' && t.name === 'Delta' && !t.sup && !t.sub && n && n.t === 'var' && n.name !== 'Delta' && (n.name.length === 1 || GREEK_NAMES.has(n.name))) {
        out.push(Object.assign({}, n, { name: 'Delta' + n.name, parts: (t.parts || []).concat(n.parts || []) })); k++;
      } else out.push(t);
    }
    return out;
  }
  function parseTokens(toks) {
    toks = mergeDelta(toks);
    // a stray dot next to an operator is noise, not multiplication
    toks = toks.filter((t, k) => {
      if (!(t.t === 'op' && t.weak)) return true;
      const a = toks[k - 1], b = toks[k + 1];
      return a && b && !['op', 'rel', 'comma', 'lp'].includes(a.t) && startsPrimary(b);
    });
    let i = 0;
    const peek = () => toks[i], next = () => toks[i++];
    const sub = list => parseTokens(list);
    const applyScripts = (node, t) => {
      if (t.sub && node.type === 'sym') node = { type: 'sym', name: node.name + '_' + subText(t.sub) };
      if (t.sup) node = { type: 'pow', a: node, b: sub(t.sup) };
      return node;
    };
    function expr() {
      let left = term();
      while (peek() && peek().t === 'op' && (peek().op === '+' || peek().op === '-')) {
        const op = next().op; const right = term();
        left = { type: op === '+' ? 'add' : 'sub', a: left, b: right };
      }
      return left;
    }
    function term() {
      let left = unary();
      for (;;) {
        const t = peek();
        if (t && t.t === 'op' && '×÷·/'.includes(t.op)) {
          next();
          // r î × F(cos θ î + sin θ ĵ): written products bind tighter than × and ·
          let right = unary();
          if (t.op === '×' || t.op === '·') while (startsPrimary(peek())) right = { type: 'mul', a: right, b: postfix(), implicit: true };
          left = { type: (t.op === '÷' || t.op === '/') ? 'div' : 'mul', a: left, b: right };
          if (t.op === '×' || t.op === '·') left.op = t.op;   // vectors: × is the cross product, · the dot product
        } else if (startsPrimary(t)) {
          left = { type: 'mul', a: left, b: postfix(), implicit: true };
        } else break;
      }
      return left;
    }
    function unary() {
      const t = peek();
      if (t && t.t === 'op' && t.op === '-') { next(); return { type: 'neg', a: unary() }; }
      if (t && t.t === 'op' && t.op === '+') { next(); return unary(); }
      return postfix();
    }
    function postfix() {
      let p = primary();
      while (peek() && peek().t === 'fact') { next(); p = { type: 'fact', a: p }; }
      return p;
    }
    function fnArg() {
      const t = peek();
      if (!t) throw new ParseError('missing function argument');
      if (t.t === 'lp') return primary();
      let a = postfix();
      while (startsPrimary(peek()) && peek().t !== 'fn') a = { type: 'mul', a, b: postfix(), implicit: true };
      return a;
    }
    function primary() {
      const t = next();
      if (!t) throw new ParseError('expression ends too early');
      switch (t.t) {
        case 'num': return applyScripts({ type: 'num', v: parseFloat(t.text), text: t.text }, t);
        case 'var': if (t.name === '?') throw new ParseError('unknown symbol'); return applyScripts({ type: 'sym', name: t.name }, t);
        case 'const': return applyScripts({ type: 'sym', name: t.name }, t);
        case 'lp': {
          const e = peek() && peek().t === 'rp' ? { type: 'num', v: 0, text: '0' } : expr();
          const r = peek();
          if (r && r.t === 'rp') { next(); return applyScripts({ type: 'group', a: e }, r); }
          return { type: 'group', a: e };
        }
        case 'fn': {
          let power = null, name = t.name;
          if (t.sup) {
            const sp = sub(t.sup);
            if (sp.type === 'neg' && sp.a.type === 'num' && sp.a.v === 1) name = 'a' + name; else power = sp;
          }
          let node = { type: 'fn', name, a: fnArg() };
          if (power) node = { type: 'pow', a: node, b: power };
          return node;
        }
        case 'frac': {
          const dp = derivParts(t);
          if (dp) {
            const v = dp.v, type = dp.kind === 'p' ? 'pderiv' : 'deriv';
            let node;
            if (!dp.num.length) {          // d/dx ( … ) and ∂/∂x ( … ): an operator on what follows
              if (!peek()) throw new ParseError('nothing to differentiate');
              // d/dx applies to the rest of the side (as before); ∂/∂x to the next term
              const body = type === 'deriv' ? expr() : term();
              node = { type, v, a: dp.order === 2 ? { type, v, a: body } : body };
              return node;
            } else if (dp.num.length === 1 && dp.num[0].t === 'var' && !dp.num[0].sup) {
              node = { type: 'sym', name: dp.kind + (dp.order === 2 ? '2' : '') + '__' + dp.num[0].name + (dp.num[0].sub ? '_' + subText(dp.num[0].sub) : '') + '__' + v };
            } else {
              const a = sub(dp.num);
              node = { type, v, a: dp.order === 2 ? { type, v, a } : a };
            }
            return applyScripts(node, t);
          }
          if (!t.num.length || !t.den.length) throw new ParseError('incomplete fraction');
          return applyScripts({ type: 'frac', a: sub(t.num), b: sub(t.den) }, t);
        }
        case 'sqrt': {
          const body = t.body.length ? sub(t.body) : postfix();
          return applyScripts({ type: 'fn', name: 'sqrt', a: body }, t);
        }
        case 'int': {
          // integrand runs until "d<var>"
          let j = i, end = -1;
          while (j < toks.length - 1) {
            if (toks[j].t === 'var' && toks[j].name === 'd' && toks[j + 1].t === 'var' && !toks[j].sup) { end = j; break; }
            if (toks[j].t === 'rel') break;
            j++;
          }
          let v = 'x', bodyToks;
          if (end >= 0) { bodyToks = toks.slice(i, end); v = toks[end + 1].name; i = end + 2; }
          else { let k = i; while (k < toks.length && toks[k].t !== 'rel') k++; bodyToks = toks.slice(i, k); i = k; }
          if (!bodyToks.length) throw new ParseError('empty integral');
          return { type: 'int', v, a: sub(bodyToks), lo: t.lo ? sub(t.lo) : null, hi: t.hi ? sub(t.hi) : null };
        }
        case 'sum': {
          // \sum_{k=0}^{n} term : the summand runs until the next + or - at this level
          const lo = t.sub || [], r = lo.findIndex(x => x.t === 'rel');
          if (r !== 1 || lo[0].t !== 'var') throw new ParseError('write the sum’s start as k = 0');
          if (!t.sup || !t.sup.length) throw new ParseError('the sum needs an upper limit');
          if (!startsPrimary(peek()) && !(peek() && peek().t === 'sum')) throw new ParseError('nothing to add up');
          return { type: 'sum', v: lo[0].name, lo: sub(lo.slice(2)), hi: sub(t.sup), a: term() };
        }
        case 'dots': return { type: 'dots' };
        case 'partial': {
          // ∂T ∂x written without a fraction bar reads as a product of differentials; keep it as one name
          const v = next();
          if (!v || v.t !== 'var') throw new ParseError('∂ needs a letter after it');
          return { type: 'sym', name: 'dd__' + v.name };
        }
        case 'fact': throw new ParseError('“!” needs a number before it');
        case 'text': case 'logic': throw new ParseError('words and ∴ go between statements');
        case 'op': throw new ParseError('operator "' + t.op + '" is missing a number');
        case 'rp': throw new ParseError('unmatched )');
        default: throw new ParseError('unexpected ' + t.t);
      }
    }
    const e = expr();
    if (i < toks.length) {
      const t = toks[i];
      throw new ParseError(t.t === 'rp' ? 'unmatched )' : 'could not read past "' + (t.op || t.name || t.text || t.t) + '"');
    }
    return e;
  }
  function subText(toks) { return toks.map(t => t.text || t.name || '').join(''); }

  // equation / list level
  // A line can mix words and math: "let x = 2", "∴ y = 4", "x = 0 at t = 0".
  // Words and logic marks (∴ ∵ ⇒ →) split it into clauses; the first clause with math is the main one
  // (sides/rels, as before). Every clause keeps the words that lead into it.
  function parseLine(toks) {
    const raw = []; let cur = { lead: [], toks: [] };
    for (const t of toks) {
      if (t.t === 'text' || t.t === 'logic') {
        if (cur.toks.length) { raw.push(cur); cur = { lead: [], toks: [] }; }
        cur.lead.push(t.t === 'text' ? t.s : t.op);
      } else cur.toks.push(t);
    }
    raw.push(cur);
    if (raw.length === 1 && !raw[0].lead.length) return Object.assign(parseRelations(raw[0].toks), { lead: '', clauses: null, words: [] });
    const clauses = [];
    let firstErr = null;
    for (const c of raw) {
      if (!c.toks.length) { if (c.lead.length) clauses.push({ lead: c.lead.join(' '), sides: [], rels: [], prose: true }); continue; }
      try { clauses.push(Object.assign(parseRelations(c.toks), { lead: c.lead.join(' ') })); }
      catch (e) { if (!firstErr) firstErr = e; clauses.push({ lead: c.lead.join(' '), sides: [], rels: [], error: e.message || String(e) }); }
    }
    const main = clauses.find(c => c.sides.length);
    if (!main && firstErr) throw firstErr;
    const words = raw.flatMap(c => c.lead);
    return { sides: main ? main.sides : [], rels: main ? main.rels : [], lead: main ? main.lead : words.join(' '), clauses, words, prose: !main };
  }
  function parseRelations(toks) {
    const sides = [[]]; const rels = [];
    for (const t of toks) { if (t.t === 'rel') { rels.push(t.op); sides.push([]); } else sides[sides.length - 1].push(t); }
    const parseSide = side => {
      if (!side.length) return null;
      const items = [[]];
      for (const t of side) { if (t.t === 'comma') items.push([]); else items[items.length - 1].push(t); }
      const asts = items.filter(x => x.length).map(parseTokens);
      return asts.length === 1 ? asts[0] : { type: 'list', items: asts };
    };
    return { sides: sides.map(parseSide), rels };
  }

  // ---------- AST output ----------
  const MJFN = { ln: 'log', log: 'log10', sqrt: 'sqrt', exp: 'exp', asin: 'asin', acos: 'acos', atan: 'atan' };
  // finite sums are expanded term by term; infinite ones and "…" can't be computed numerically
  function subst(n, v, val) {
    if (!n || typeof n !== 'object') return n;
    if (n.type === 'sym' && n.name === v) return { type: 'num', v: val, text: String(val) };
    const o = Object.assign({}, n);
    ['a', 'b', 'lo', 'hi'].forEach(k => { if (n[k]) o[k] = subst(n[k], v, val); });
    if (n.items) o.items = n.items.map(x => subst(x, v, val));
    return o;
  }
  function expandSum(n) {
    const lo = n.lo.type === 'num' ? n.lo.v : null, hi = n.hi.type === 'num' ? n.hi.v : null;
    if (n.hi.type === 'sym' && n.hi.name === 'inf') throw new ParseError('an infinite series can’t be computed directly');
    if (lo === null || hi === null || !Number.isInteger(lo) || !Number.isInteger(hi)) throw new ParseError('sum limits must be whole numbers to compute');
    if (hi - lo > 2000) throw new ParseError('that sum is too long to add term by term');
    const terms = []; for (let k = lo; k <= hi; k++) terms.push(subst(n.a, n.v, k));
    return terms.length ? terms.reduce((a, b) => ({ type: 'add', a, b })) : { type: 'num', v: 0, text: '0' };
  }
  const mathLib = () => root.math || (typeof require !== 'undefined' ? require('mathjs') : null);
  function differentiate(n, v, order) {
    const M = mathLib(); if (!M) throw new ParseError('derivatives need math.js');
    let s = toMath(n);
    try { for (let k = 0; k < order; k++) s = M.derivative(s, v).toString(); } catch (e) { throw new ParseError('can’t differentiate that here'); }
    return '(' + s + ')';
  }
  function toMath(n) {
    switch (n.type) {
      case 'num': return String(n.v);
      case 'sym':
        if (n.name === 'nabla') throw new ParseError('∇ is a vector operator; it can’t be computed with numbers');
        return n.name === 'inf' ? 'Infinity' : n.name;
      case 'deriv': case 'pderiv': return differentiate(n.a, n.v, 1);
      case 'fact': return 'factorial(' + toMath(n.a) + ')';
      case 'sum': return '(' + toMath(expandSum(n)) + ')';
      case 'dots': throw new ParseError('“…” stands for terms that aren’t written out');
      case 'add': return '(' + toMath(n.a) + ' + ' + toMath(n.b) + ')';
      case 'sub': return '(' + toMath(n.a) + ' - ' + toMath(n.b) + ')';
      case 'mul': return '(' + toMath(n.a) + ' * ' + toMath(n.b) + ')';
      case 'div': case 'frac': return '(' + toMath(n.a) + ') / (' + toMath(n.b) + ')';
      case 'pow': return '(' + toMath(n.a) + ')^(' + toMath(n.b) + ')';
      case 'neg': return '(-' + toMath(n.a) + ')';
      case 'group': return '(' + toMath(n.a) + ')';
      case 'fn': return (MJFN[n.name] || n.name) + '(' + toMath(n.a) + ')';
      default: throw new ParseError('cannot compute ' + n.type + ' directly');
    }
  }
  const NDFN = { ln: 'log', log: 'log10' };
  function toNerd(n) {
    switch (n.type) {
      case 'num': return n.text && /^[0-9.]+$/.test(n.text) ? n.text : String(n.v);
      case 'sym': if (n.name === 'inf') throw new ParseError('∞ can’t be used in algebra here'); if (n.name === 'nabla') throw new ParseError('∇ is a vector operator'); return n.name;
      case 'deriv': case 'pderiv': return 'diff(' + toNerd(n.a) + ',' + n.v + ')';
      case 'fact': return 'factorial(' + toNerd(n.a) + ')';
      case 'sum': return '(' + toNerd(expandSum(n)) + ')';
      case 'dots': throw new ParseError('“…” stands for terms that aren’t written out');
      case 'add': return '(' + toNerd(n.a) + '+' + toNerd(n.b) + ')';
      case 'sub': return '(' + toNerd(n.a) + '-' + toNerd(n.b) + ')';
      case 'mul': return '(' + toNerd(n.a) + '*' + toNerd(n.b) + ')';
      case 'div': case 'frac': return '((' + toNerd(n.a) + ')/(' + toNerd(n.b) + '))';
      case 'pow': return '((' + toNerd(n.a) + ')^(' + toNerd(n.b) + '))';
      case 'neg': return '(-' + toNerd(n.a) + ')';
      case 'group': return '(' + toNerd(n.a) + ')';
      case 'fn': return (NDFN[n.name] || n.name) + '(' + toNerd(n.a) + ')';
      default: throw new ParseError('cannot compute ' + n.type + ' directly');
    }
  }
  const TFN = { sin: '\\sin', cos: '\\cos', tan: '\\tan', sec: '\\sec', csc: '\\csc', cot: '\\cot', log: '\\log', ln: '\\ln', exp: '\\exp', asin: '\\sin^{-1}', acos: '\\cos^{-1}', atan: '\\tan^{-1}' };
  function prec(n) { return { add: 1, sub: 1, neg: 2, mul: 3, div: 3, pow: 5 }[n.type] || 9; }
  function astTex(n, p = 0) {
    let s;
    switch (n.type) {
      case 'num': s = n.text || String(n.v); break;
      case 'sym': s = n.name === 'e' ? 'e' : symTex(n.name).trim(); break;
      case 'fact': s = astTex(n.a, 9) + '!'; break;
      case 'sum': s = '\\sum_{' + n.v + '=' + astTex(n.lo) + '}^{' + astTex(n.hi) + '} ' + astTex(n.a, 3); break;
      case 'dots': s = '\\cdots'; break;
      case 'add': s = astTex(n.a, 1) + ' + ' + astTex(n.b, 2); break;
      case 'sub': s = astTex(n.a, 1) + ' - ' + astTex(n.b, 2); break;
      case 'mul': {
        const a = astTex(n.a, 3), b = astTex(n.b, 3);
        const needDot = /[0-9.]$/.test(a) && /^[0-9.]/.test(b);
        s = a + (n.op === '×' ? ' \\times ' : n.implicit && !needDot ? '' : ' \\cdot ') + b; break;
      }
      case 'div': s = astTex(n.a, 3) + ' \\div ' + astTex(n.b, 4); break;
      case 'frac': s = '\\frac{' + astTex(n.a) + '}{' + astTex(n.b) + '}'; break;
      case 'pow': s = astTex(n.a, 6) + '^{' + astTex(n.b) + '}'; break;
      case 'neg': s = '-' + astTex(n.a, 4); break;
      case 'group': s = '\\left(' + astTex(n.a) + '\\right)'; break;
      case 'fn': { const arg = n.a.type === 'group' ? n.a.a : n.a; s = n.name === 'sqrt' ? '\\sqrt{' + astTex(arg) + '}' : (TFN[n.name] || '\\operatorname{' + n.name + '}') + '\\left(' + astTex(arg) + '\\right)'; break; }
      case 'deriv': s = '\\frac{d}{d' + symTex(n.v).trim() + '}\\left(' + astTex(n.a) + '\\right)'; break;
      case 'pderiv': s = '\\frac{\\partial}{\\partial ' + symTex(n.v).trim() + '}\\left(' + astTex(n.a) + '\\right)'; break;
      case 'int': s = '\\int' + (n.lo ? '_{' + astTex(n.lo) + '}' : '') + (n.hi ? '^{' + astTex(n.hi) + '}' : '') + ' ' + astTex(n.a) + '\\,d' + n.v; break;
      case 'list': s = n.items.map(x => astTex(x)).join(',\\; '); break;
      default: s = '?';
    }
    return prec(n) < p ? '\\left(' + s + '\\right)' : s;
  }
  function freeVars(n, set = new Set()) {
    if (!n) return set;
    if (n.type === 'sym') { if (!['pi', 'e', 'i', 'inf', 'nabla'].includes(n.name)) set.add(n.name); return set; }
    if (n.type === 'pderiv') { freeVars(n.a, set); set.add(n.v); return set; }
    if (n.type === 'sum') { const inner = freeVars(n.a); inner.delete(n.v); inner.forEach(v => set.add(v)); freeVars(n.lo, set); freeVars(n.hi, set); return set; }
    if (n.type === 'deriv' || n.type === 'int') { const inner = freeVars(n.a); if (n.type === 'int' && n.lo) inner.delete(n.v); else if (n.type === 'int') { /* indefinite keeps var */ } if (n.type === 'deriv') { /* d/dx keeps x free */ } inner.forEach(v => set.add(v)); freeVars(n.lo, set); freeVars(n.hi, set); return set; }
    if (n.type === 'list') { n.items.forEach(x => freeVars(x, set)); return set; }
    if (n.a) freeVars(n.a, set); if (n.b) freeVars(n.b, set);
    return set;
  }
  function contains(n, type) { if (!n) return false; if (n.type === type) return true; if (n.type === 'list') return n.items.some(x => contains(x, type)); return contains(n.a, type) || contains(n.b, type) || contains(n.lo, type) || contains(n.hi, type); }


  // ---------- typed text -> tokens (for typing a fix, practice problems, tests) ----------
  const TEX_LOGIC = { therefore: '∴', because: '∵', implies: '⇒', Rightarrow: '⇒', to: '→', rightarrow: '→', iff: '⇔', Leftrightarrow: '⇔' };
  const TEX_REL = { le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', lt: '<', gt: '>' };
  const UNI = { '∴': ['logic', '∴'], '∵': ['logic', '∵'], '⇒': ['logic', '⇒'], '→': ['logic', '→'], '⇔': ['logic', '⇔'], '≤': ['rel', '≤'], '≥': ['rel', '≥'], '≠': ['rel', '≠'], '≈': ['rel', '≈'], '<': ['rel', '<'], '>': ['rel', '>'], '×': ['op', '×'], '·': ['op', '·'] };
  const ASCII_OPS = [['<=>', 'logic', '⇔'], ['=>', 'logic', '⇒'], ['->', 'logic', '→'], ['<=', 'rel', '≤'], ['>=', 'rel', '≥'], ['!=', 'rel', '≠'], ['~=', 'rel', '≈']];
  function textToTokens(str) {
    let i = 0; const src = str.replace(/\s+/g, ' ');
    const FN_RE = /^(arcsin|arccos|arctan|frac|sin|cos|tan|sec|csc|cot|ln|log|exp|sqrt|sum|int|infty|inf|pi|theta)/;
    const FNS_SET = new Set(['sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'ln', 'log', 'exp']);
    function atom() {
      while (src[i] === ' ') i++;
      const c = src[i];
      if (c === undefined) return null;
      // \mu  \Delta  \bar(v)  \infty  \cdots  \sum  \sin : LaTeX-style names
      if (c === '\\' && /[A-Za-z]/.test(src[i + 1] || '')) {
        let j = i + 1; while (j < src.length && /[A-Za-z]/.test(src[j])) j++;
        const w = src.slice(i + 1, j); i = j;
        if (w === 'pi') return [{ t: 'const', name: 'pi', parts: [] }];
        if (w === 'infty' || w === 'inf') return [{ t: 'const', name: 'inf', parts: [] }];
        if (w === 'cdots' || w === 'ldots' || w === 'dots') return [{ t: 'dots', parts: [] }];
        if (w === 'text') {     // \text(let) — words
          let k = i; while (src[k] === ' ') k++;
          const open = src[k], close = open === '(' ? ')' : open === '{' ? '}' : null;
          if (!close) throw new ParseError('write words as \\text(like this)');
          const e = src.indexOf(close, k + 1); if (e < 0) throw new ParseError('missing ' + close);
          const s = src.slice(k + 1, e).trim(); i = e + 1;
          return s ? [{ t: 'text', s, parts: [] }] : null;
        }
        if (TEX_LOGIC[w]) return [{ t: 'logic', op: TEX_LOGIC[w], parts: [] }];
        if (TEX_REL[w]) return [{ t: 'rel', op: TEX_REL[w], parts: [] }];
        if (w === 'partial') return [{ t: 'partial', parts: [] }];
        if (w === 'nabla') return [{ t: 'const', name: 'nabla', parts: [] }];
        if (w === 'times') return [{ t: 'op', op: '×', parts: [] }];
        if (w === 'cdot') return [{ t: 'op', op: '·', parts: [] }];
        if (w === 'sum') return [{ t: 'sum', parts: [] }];
        if (FNS_SET.has(w)) return [{ t: 'fn', name: w, parts: [] }];
        if (/^(bar|hat|ddot|dot|vec|tilde)$/.test(w)) {
          const a = flat(atom()); const base = a.length === 1 && a[0].t === 'var' ? a[0].name : null;
          if (!base) throw new ParseError('\\' + w + ' needs one letter, like \\' + w + '(v)');
          return [{ t: 'var', name: base + w, parts: [] }];
        }
        if (GREEK_NAMES.has(w)) return [{ t: 'var', name: w === 'vartheta' ? 'theta' : w, parts: [] }];
        throw new ParseError('unknown name \\' + w);
      }
      // "Re", "Nu": a named quantity written with several letters
      if (c === '"') { const j = src.indexOf('"', i + 1); if (j < 0) throw new ParseError('missing closing "'); const w = src.slice(i + 1, j).replace(/[^A-Za-z0-9]/g, ''); i = j + 1; if (!w) return null; return [{ t: 'var', name: w, parts: [] }]; }
      if (src.startsWith('...', i) || c === '…' || c === '⋯') { i += c === '.' ? 3 : 1; return [{ t: 'dots', parts: [] }]; }
      if (c === '∞') { i++; return [{ t: 'const', name: 'inf', parts: [] }]; }
      if (c === '(') { i++; const inner = seq(')'); if (src[i] === ')') i++; return { group: inner }; }
      if (/[0-9.]/.test(c)) { let t = ''; while (i < src.length && /[0-9.]/.test(src[i])) t += src[i++]; return [{ t: 'num', text: t, parts: [] }]; }
      // a word standing on its own ("let", "where", "since") is prose
      const wm = /^[A-Za-z]+/.exec(src.slice(i));
      if (wm && wm[0].length >= 2 && WORD_SET.has(wm[0].toLowerCase()) && (i === 0 || src[i - 1] === ' ') && /^[ ,]?$/.test(src[i + wm[0].length] || '') &&
          (wm[0] === wm[0].toLowerCase() || (i === 0 && wm[0].slice(1) === wm[0].slice(1).toLowerCase()))) {
        i += wm[0].length; return [{ t: 'text', s: wm[0], parts: [] }];
      }
      if (UNI[c]) { i++; return [{ t: UNI[c][0], op: UNI[c][1], parts: [] }]; }
      if (c === '∂') { i++; return [{ t: 'partial', parts: [] }]; }
      if (c === '∇') { i++; return [{ t: 'const', name: 'nabla', parts: [] }]; }
      if (src.startsWith('d/d', i) && /[a-z]/.test(src[i + 3] || '')) { const v = src[i + 3]; i += 4; return [{ t: 'frac', num: [{ t: 'var', name: 'd', parts: [] }], den: [{ t: 'var', name: 'd', parts: [] }, { t: 'var', name: v, parts: [] }], parts: [] }]; }
      const m = src.slice(i).match(FN_RE);
      if (m) {
        i += m[1].length; const w = m[1];
        if (w === 'pi') return [{ t: 'const', name: 'pi', parts: [] }];
        if (w === 'infty' || w === 'inf') return [{ t: 'const', name: 'inf', parts: [] }];
        if (w === 'sum') return [{ t: 'sum', parts: [] }];
        if (w === 'frac') {
          if (src[i] === '(') i++;
          const num = seq(','); if (src[i] === ',') i++;
          const den = seq(')'); if (src[i] === ')') i++;
          return [{ t: 'frac', num, den, parts: [] }];
        }
        if (w === 'theta') return [{ t: 'var', name: 'theta', parts: [] }];
        if (w === 'sqrt') { const a = atom(); return [{ t: 'sqrt', body: a && a.group ? a.group : (a || []), parts: [] }]; }
        if (w === 'int') {
          const t = { t: 'int', lo: null, hi: null, parts: [] };
          for (let k = 0; k < 2; k++) { if (src[i] === '_') { i++; t.lo = flat(atom()); } else if (src[i] === '^') { i++; t.hi = flat(atom()); } }
          return [t];
        }
        const name = { arcsin: 'sin', arccos: 'cos', arctan: 'tan' }[w];
        const t = { t: 'fn', name: name || w, parts: [] };
        if (name) t.sup = [{ t: 'op', op: '-', parts: [] }, { t: 'num', text: '1', parts: [] }];
        return [t];
      }
      if (/[a-zA-Z]/.test(c)) { i++; return [c === 'e' ? { t: 'const', name: 'e', parts: [] } : { t: 'var', name: c, parts: [] }]; }
      return null;
    }
    function flat(a) { return a ? (a.group || a) : []; }
    function seq(stop) {
      const out = [];
      while (i < src.length && src[i] !== stop) {
        const c = src[i];
        if (c === ' ') { i++; continue; }
        // "5!=120" is a factorial; "a != b" (with a space before) is ≠
        const ao = ASCII_OPS.find(o => src.startsWith(o[0], i) && !(o[0] === '!=' && /[A-Za-z0-9)]/.test(src[i - 1] || '')));
        if (ao) { out.push({ t: ao[1], op: ao[2], parts: [] }); i += ao[0].length; continue; }
        if (c === '^' || c === '_') {
          i++; let sc;
          if (src[i] === '-') { i++; sc = [{ t: 'op', op: '-', parts: [] }].concat(flat(atom())); } else sc = flat(atom());
          const last = out[out.length - 1];
          if (last) last[c === '^' ? 'sup' : 'sub'] = sc;
          continue;
        }
        if ('+-'.includes(c)) { out.push({ t: 'op', op: c, parts: [] }); i++; continue; }
        if (c === '!') { out.push({ t: 'fact', parts: [] }); i++; continue; }
        if (c === '.' && src.startsWith('...', i)) { out.push({ t: 'dots', parts: [] }); i += 3; continue; }
        if (c === '*') { out.push({ t: 'op', op: '·', parts: [] }); i++; continue; }
        if (c === '/') { out.push({ t: 'op', op: '/', parts: [] }); i++; continue; }
        if (c === '=') { out.push({ t: 'rel', op: '=', parts: [] }); i++; continue; }
        if (c === ',') { out.push({ t: 'comma', parts: [] }); i++; continue; }
        const a = atom();
        if (!a) { i++; continue; }
        if (a.group) { out.push({ t: 'lp', parts: [] }); a.group.forEach(t => out.push(t)); out.push({ t: 'rp', parts: [] }); }
        else a.forEach(t => out.push(t));
      }
      return out;
    }
    return seq(null);
  }

  // ---------- main entry ----------
  function analyzeOnce(symbols, refH, noFn) {
    const nodes = symbols.map(atom);
    const tree = structure(nodes, refH);
    const toks = tokenize(tree, noFn);
    const res = { tokens: toks, tex: toTex(toks, false), texIds: toTex(toks, true), parsed: null, error: null };
    try { res.parsed = parseLine(toks); } catch (e) { res.error = e.message || String(e); }
    return res;
  }
  // variables a reading uses that the problem doesn't know
  function strangers(res, vocab) {
    if (!vocab || !res.parsed) return 0;
    const vs = new Set();
    (res.parsed.clauses || [res.parsed]).forEach(c => (c.sides || []).forEach(s => { if (s) freeVars(s, vs); }));
    let n = 0; vs.forEach(v => { if (!vocab.has(v)) n++; });
    return n;
  }
  // opts: { noFn, vocab: Set of variable names the problem uses (e.g. 'mu', 'vbar', 'T_f') }
  // When the first reading doesn't parse, or uses symbols foreign to the problem, close second choices
  // are tried one symbol at a time and the reading that parses with the problem's symbols is kept.
  function analyzeSymbols(symbols, refH, opts) {
    opts = opts || {};
    const noFn = new Set(opts.noFn || []), vocab = opts.vocab || null;
    CTX = vocab ? labelsOfVars(vocab) : null;
    try { return rescore(symbols, refH, opts, noFn, vocab); } finally { CTX = null; }
  }
  // arrows and fraction bars look alike: an arrow that breaks the line is tried as a bar
  const STRUCT_ALT = { '→': '-', '⇒': '=' };
  function rescore(symbols, refH, opts, noFn, vocab) {
    let best = analyzeOnce(symbols, refH, noFn);
    const score = r => (r.error ? 10 : 0) + strangers(r, vocab);
    let bs = score(best);
    if (!bs || opts.rescore === false) return best;
    const amb = [];
    symbols.forEach((s, i) => {
      if (s.forced || !s.cands || !s.cands.length) return;
      const top = s.cands.find(c => c.label === s.label) || s.cands[0];
      s.cands.forEach(c => { const gap = c.cost - top.cost; if (c.label !== s.label && gap < 0.5 && gap > -0.5) amb.push({ i, label: c.label, gap: Math.max(0, gap) }); });
      if (STRUCT_ALT[s.label] && best.error) amb.push({ i, label: STRUCT_ALT[s.label], gap: 0.35 });
    });
    amb.sort((a, b) => a.gap - b.gap);
    let cur = symbols;
    for (let round = 0; round < (vocab ? 2 : 1) && bs; round++) {
      let pick = null;
      for (const a of amb.slice(0, 10)) {
        if (cur[a.i].label === a.label) continue;
        const trial = cur.slice(); trial[a.i] = Object.assign({}, cur[a.i], { label: a.label });
        const r = analyzeOnce(trial, refH, noFn), sc = score(r) + a.gap;
        if (sc < bs - 0.3 && (!pick || sc < pick.sc)) pick = { r, sc, trial };
      }
      if (!pick) break;
      best = pick.r; cur = pick.trial; bs = score(best);
    }
    if (cur !== symbols) best.relabeled = cur.map((s, i) => s.label !== symbols[i].label ? { key: s.key, label: s.label } : null).filter(Boolean);
    return best;
  }
  // the symbol labels that write a set of variable names: mu → μ, vbar → v, T_f → T f, Deltap → Δ p, Re → R e
  function labelsOfVars(names) {
    const out = new Set(), back = {};
    Object.keys(GREEK).forEach(k => { back[GREEK[k]] = k; });
    const add = part => {
      if (!part) return;
      part = part.replace(/(vec|hat|ddot|dot|bar|tilde)$/, '');
      if (back[part]) { out.add(back[part]); return; }
      const m = /^(Delta|nabla)(.*)$/.exec(part);
      if (m) { out.add(m[1] === 'Delta' ? 'Δ' : '∇'); add(m[2]); return; }
      for (const ch of part) if (/[A-Za-z0-9]/.test(ch)) out.add(ch);
    };
    for (const n of names) { if (/__/.test(n)) continue; n.split('_').forEach(add); }
    return out;
  }

  const api = { symTex, varText, GREEK_NAMES, textToTokens, analyzeSymbols, labelsOfVars, structure, tokenize, toTex, parseLine, parseTokens, toMath, toNerd, astTex, freeVars, contains, ParseError };
  root.MI_Layout = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
