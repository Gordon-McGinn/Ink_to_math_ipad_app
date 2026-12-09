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
    nodes = extractFractions(nodes, refH);
    nodes = extractRoots(nodes, refH);
    nodes = extractIntegrals(nodes, refH);
    return linearize(nodes, refH);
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
  const FNS = ['sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'log', 'exp', 'ln'];
  const ALIAS = {
    s: ['s', '5'], i: ['i', '1'], n: ['n', 'h', 'r', 'm', 'u', 'η'], c: ['c', '(', 'e', '0'], o: ['o', '0', 'a', 'c', '6', 'd', 'b', 'σ', 'α'],
    t: ['t', '+', 'f'], a: ['a', '9', 'd', '0', 'u', 'α'], e: ['e', 'c'], l: ['1', '('], g: ['g', '9', 'y'], x: ['x', 'y', 'k'], p: ['p'], ' ': []
  };
  const DIGIT = /^[0-9]$/;
  const GREEK = (GL && GL.GREEK) || { 'θ': 'theta', 'π': 'pi' };
  const isLetter = l => /^[a-zθ]$/.test(l) || l === 'i' || (GREEK[l] !== undefined && l !== 'π');

  // ---------- variable names ----------
  // Inside the app a variable is a name: x, theta, mu, Delta, vbar (v with a bar), Re (a named
  // quantity such as the Reynolds number), x_1. These helpers turn names into LaTeX and back to text.
  const GREEK_NAMES = new Set(Object.values(GREEK).concat((GL && GL.GREEK_EXTRA) || []));
  const ACCENT = /^(.+?)(bar|hat|ddot|dot|vec|tilde)$/;
  const accentBase = n => n.length === 1 || GREEK_NAMES.has(n);
  function symTex(name) {
    if (name === 'pi') return '\\pi ';
    if (name === 'inf') return '\\infty ';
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
    if (GREEK_NAMES.has(name)) return '\\' + name + ' ';
    const m = ACCENT.exec(name);
    if (m && accentBase(m[1])) return '\\' + m[2] + '(' + varText(m[1]).trim() + ')';
    const d = /^Delta(.+)$/.exec(name);
    if (d && (d[1].length === 1 || GREEK_NAMES.has(d[1]) || ACCENT.test(d[1]))) return '\\Delta ' + varText(d[1]);
    if (name.length > 1 && !name.includes('_')) return '"' + name + '"';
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

  function relabelContext(nodes) {
    const isNum = n => n && n.k === 'atom' && DIGIT.test(n.label);
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.k !== 'atom' || n.sym.forced || n.inFn) continue;
      const prev = nodes[i - 1], next = nodes[i + 1];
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
      if (n.label === '/' && n.h > 0 && prev && next) n.label = '/';
    }
  }

  function tokenize(nodes, noFn) {
    const fnAt = new Map();
    for (let i = 0; i < nodes.length; i++) {
      const fn = matchFn(nodes, i, noFn);
      if (fn) { fnAt.set(i, fn); for (let k = 0; k < fn.len; k++) nodes[i + k].inFn = true; i += fn.len - 1; }
    }
    relabelContext(nodes);
    const toks = [];
    const part = n => ({ sid: n.sym ? n.sym.key : null });
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const scripts = t => { if (n.sup) t.sup = tokenize(n.sup, noFn); if (n.sub) t.sub = tokenize(n.sub, noFn); return t; };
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
      const p = [{ sid: n.sym.key, tex: L }];
      let t;
      if (L === 'π') t = { t: 'const', name: 'pi', parts: p };
      else if (L === 'e') t = { t: 'const', name: 'e', parts: p };
      else if (isLetter(L)) t = { t: 'var', name: GREEK[L] || L, parts: p };
      else if (L === '=') t = { t: 'rel', op: '=', parts: p };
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
        case 'const': x = wrap(t.name === 'pi' ? '\\pi ' : t.name === 'inf' ? '\\infty ' : 'e', t.parts, ids); break;
        case 'sum': x = '\\sum' + (t.sub ? '_{' + toTex(t.sub, ids) + '}' : '') + (t.sup ? '^{' + toTex(t.sup, ids) + '}' : '') + ' '; s += x; continue;
        case 'dots': x = '\\cdots '; break;
        case 'fact': x = '!'; break;
        case 'op': x = wrap(OPTEX[t.op] || t.op, t.parts, ids); break;
        case 'rel': x = wrap('=', t.parts, ids); break;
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
  const startsPrimary = t => t && (['num', 'var', 'const', 'lp', 'fn', 'frac', 'sqrt', 'int', 'sum', 'dots'].includes(t.t));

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
          next(); const right = unary();
          left = { type: (t.op === '÷' || t.op === '/') ? 'div' : 'mul', a: left, b: right };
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
          const isD = l => l.length === 1 && l[0].t === 'var' && l[0].name === 'd' && !l[0].sup;
          if (isD(t.num) && t.den.length === 2 && t.den[0].t === 'var' && t.den[0].name === 'd' && t.den[1].t === 'var') {
            const v = t.den[1].name;
            if (!peek()) throw new ParseError('nothing to differentiate');
            return { type: 'deriv', v, a: expr() };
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
        case 'fact': throw new ParseError('“!” needs a number before it');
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
  function parseLine(toks) {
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
  function toMath(n) {
    switch (n.type) {
      case 'num': return String(n.v);
      case 'sym': return n.name === 'inf' ? 'Infinity' : n.name;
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
      case 'sym': if (n.name === 'inf') throw new ParseError('∞ can’t be used in algebra here'); return n.name;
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
        s = a + (n.implicit && !needDot ? '' : ' \\cdot ') + b; break;
      }
      case 'div': s = astTex(n.a, 3) + ' \\div ' + astTex(n.b, 4); break;
      case 'frac': s = '\\frac{' + astTex(n.a) + '}{' + astTex(n.b) + '}'; break;
      case 'pow': s = astTex(n.a, 6) + '^{' + astTex(n.b) + '}'; break;
      case 'neg': s = '-' + astTex(n.a, 4); break;
      case 'group': s = '\\left(' + astTex(n.a) + '\\right)'; break;
      case 'fn': { const arg = n.a.type === 'group' ? n.a.a : n.a; s = n.name === 'sqrt' ? '\\sqrt{' + astTex(arg) + '}' : (TFN[n.name] || '\\operatorname{' + n.name + '}') + '\\left(' + astTex(arg) + '\\right)'; break; }
      case 'deriv': s = '\\frac{d}{d' + n.v + '}\\left(' + astTex(n.a) + '\\right)'; break;
      case 'int': s = '\\int' + (n.lo ? '_{' + astTex(n.lo) + '}' : '') + (n.hi ? '^{' + astTex(n.hi) + '}' : '') + ' ' + astTex(n.a) + '\\,d' + n.v; break;
      case 'list': s = n.items.map(x => astTex(x)).join(',\\; '); break;
      default: s = '?';
    }
    return prec(n) < p ? '\\left(' + s + '\\right)' : s;
  }
  function freeVars(n, set = new Set()) {
    if (!n) return set;
    if (n.type === 'sym') { if (!['pi', 'e', 'i', 'inf'].includes(n.name)) set.add(n.name); return set; }
    if (n.type === 'sum') { const inner = freeVars(n.a); inner.delete(n.v); inner.forEach(v => set.add(v)); freeVars(n.lo, set); freeVars(n.hi, set); return set; }
    if (n.type === 'deriv' || n.type === 'int') { const inner = freeVars(n.a); if (n.type === 'int' && n.lo) inner.delete(n.v); else if (n.type === 'int') { /* indefinite keeps var */ } if (n.type === 'deriv') { /* d/dx keeps x free */ } inner.forEach(v => set.add(v)); freeVars(n.lo, set); freeVars(n.hi, set); return set; }
    if (n.type === 'list') { n.items.forEach(x => freeVars(x, set)); return set; }
    if (n.a) freeVars(n.a, set); if (n.b) freeVars(n.b, set);
    return set;
  }
  function contains(n, type) { if (!n) return false; if (n.type === type) return true; if (n.type === 'list') return n.items.some(x => contains(x, type)); return contains(n.a, type) || contains(n.b, type) || contains(n.lo, type) || contains(n.hi, type); }


  // ---------- typed text -> tokens (for typing a fix, practice problems, tests) ----------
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
  function analyzeSymbols(symbols, refH, opts) {
    opts = opts || {};
    const noFn = new Set(opts.noFn || []);
    const nodes = symbols.map(atom);
    const tree = structure(nodes, refH);
    const toks = tokenize(tree, noFn);
    const res = { tokens: toks, tex: toTex(toks, false), texIds: toTex(toks, true), parsed: null, error: null };
    try { res.parsed = parseLine(toks); } catch (e) { res.error = e.message || String(e); }
    return res;
  }

  const api = { symTex, varText, GREEK_NAMES, textToTokens, analyzeSymbols, structure, tokenize, toTex, parseLine, parseTokens, toMath, toNerd, astTex, freeVars, contains, ParseError };
  root.MI_Layout = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
