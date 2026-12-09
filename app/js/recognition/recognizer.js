/* Math Ink — model-free symbol recognizer.
 *
 * 1. $P point-cloud matching (Vatavu, Anthony & Wobbrock 2012) against the
 *    built-in glyph templates (augmented with slant/scale/rotation) and any
 *    samples you trained yourself.
 * 2. Stroke grouping: strokes that touch or stack are candidates for one
 *    symbol; the cheapest partition (sum of match costs + a per-symbol cost)
 *    wins.
 * 3. Rules for things point clouds handle badly: dots (i, ÷, decimal point),
 *    straight lines (-, =), square-root overbars.
 *
 * A future model can replace step 1 through MathInk.registerSymbolClassifier.
 */
(function (root) {
  'use strict';
  const GL = root.MI_Glyphs || (typeof require !== 'undefined' ? require('./glyphs.js') : null);
  const NP = 32;
  const LAMBDA = 0.4;          // cost of starting a new symbol
  const USER_BONUS = 0.8;      // user-trained templates are trusted more

  // ---------- point clouds ----------
  function toCloud(strokes) {
    let len = 0;
    for (const s of strokes) for (let i = 1; i < s.length; i++) len += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
    const out = [];
    if (len < 1e-9) {
      let cx = 0, cy = 0, n = 0;
      for (const s of strokes) for (const p of s) { cx += p[0]; cy += p[1]; n++; }
      for (let i = 0; i < NP; i++) out.push([cx / n, cy / n]);
    } else {
      const I = len / (NP - 1);
      let D = 0;
      out.push([strokes[0][0][0], strokes[0][0][1]]);
      for (const s of strokes) {
        let px = s[0][0], py = s[0][1];
        for (let i = 1; i < s.length; i++) {
          const cx = s[i][0], cy = s[i][1];
          let d = Math.hypot(cx - px, cy - py);
          while (d > 0 && D + d >= I && out.length < NP) {
            const t = (I - D) / d;
            const qx = px + t * (cx - px), qy = py + t * (cy - py);
            out.push([qx, qy]);
            d -= (I - D); px = qx; py = qy; D = 0;
          }
          D += d; px = cx; py = cy;
        }
      }
      const last = strokes[strokes.length - 1];
      while (out.length < NP) out.push([last[last.length - 1][0], last[last.length - 1][1]]);
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, mx = 0, my = 0;
    for (const p of out) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); mx += p[0]; my += p[1]; }
    mx /= NP; my /= NP;
    const sc = Math.max(x1 - x0, y1 - y0) || 1;
    const arr = new Float64Array(NP * 2);
    out.forEach((p, i) => { arr[2 * i] = (p[0] - mx) / sc; arr[2 * i + 1] = (p[1] - my) / sc; });
    return arr;
  }

  function cloudDist(a, b, start, limit) {
    const matched = new Uint8Array(NP);
    let sum = 0, i = start;
    do {
      let min = Infinity, idx = -1;
      const ax = a[2 * i], ay = a[2 * i + 1];
      for (let j = 0; j < NP; j++) {
        if (matched[j]) continue;
        const dx = ax - b[2 * j], dy = ay - b[2 * j + 1], d = dx * dx + dy * dy;
        if (d < min) { min = d; idx = j; }
      }
      matched[idx] = 1;
      sum += (1 - ((i - start + NP) % NP) / NP) * Math.sqrt(min);
      if (sum >= limit) return sum;
      i = (i + 1) % NP;
    } while (i !== start);
    return sum;
  }

  function greedyMatch(a, b, limit) {
    const step = Math.floor(Math.sqrt(NP));
    let best = limit;
    for (let i = 0; i < NP; i += step) {
      best = Math.min(best, cloudDist(a, b, i, best));
      best = Math.min(best, cloudDist(b, a, i, best));
    }
    return best;
  }

  function bboxOf(strokes) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of strokes) for (const p of s) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  }
  function aspect(b) { const e = 0.2 * Math.max(b.w, b.h, 1e-6); return Math.log((b.h + e) / (b.w + e)); }

  // ---------- templates ----------
  const templates = [];
  let enabled = null; // Set of enabled labels (null = all)

  function transform(variant, kind, k) {
    return variant.map(s => s.map(p => {
      let x = p[0], y = p[1];
      if (kind === 'slant') x += k * (1 - y);
      else if (kind === 'sx') x *= k;
      else if (kind === 'rot') { const c = Math.cos(k), sn = Math.sin(k); const nx = 0.5 + (x - 0.5) * c - (y - 0.5) * sn; y = 0.5 + (x - 0.5) * sn + (y - 0.5) * c; x = nx; }
      return [x, y];
    }));
  }
  const AUG = [['id', 0], ['slant', 0.22], ['slant', -0.12], ['sx', 0.78], ['sx', 1.25], ['rot', 0.12], ['rot', -0.12]];

  function addTemplate(label, strokes, user, sampleId) {
    const b = bboxOf(strokes);
    templates.push({ label, cloud: toCloud(strokes), ar: aspect(b), ns: strokes.length, user: !!user, sampleId: sampleId || null });
  }
  const strokeRange = {};
  function buildBuiltins() {
    for (const label of Object.keys(GL.G)) {
      const ns = GL.G[label].map(v => v.length);
      if ((GL.TWINS || []).includes(label)) { strokeRange[label] = [Math.min.apply(null, ns), Math.max.apply(null, ns)]; continue; }   // scored from their lowercase twin
      strokeRange[label] = [Math.min.apply(null, ns), Math.max.apply(null, ns)];
      for (const v of GL.G[label]) {
        for (const [kind, k] of AUG) addTemplate(label, kind === 'id' ? v : transform(v, kind, k), false);
      }
    }
  }
  function setUserSamples(samples) { // [{id,label,strokes:[[[x,y],...]]}]
    for (let i = templates.length - 1; i >= 0; i--) if (templates[i].user) templates.splice(i, 1);
    for (const s of samples || []) if (s && s.strokes && s.strokes.length) addTemplate(s.label, s.strokes, true, s.id);
  }
  function setEnabled(labels) { enabled = labels ? new Set(labels) : null; }
  // Context: the symbols the current problem uses (e.g. μ ρ v D L in a pipe-flow problem). They are always
  // readable, even when switched off in Settings, and win close calls; other letters lose close calls.
  let context = null;
  const LETTERISH = l => /^[A-Za-z]$/.test(l) || GL.GREEK_LOWER.includes(l) || GL.GREEK_UPPER.includes(l);
  function setContext(labels) { context = labels && labels.size !== undefined ? labels : labels ? new Set(labels) : null; }
  function contextCost(label) { if (!context) return 0; if (context.has(label)) return -0.22; return LETTERISH(label) ? 0.14 : 0; }

  // optional external classifier (future model hook)
  let external = null;
  function setExternalClassifier(fn) { external = fn; }

  // ---------- single-group classification ----------
  function classify(strokes) {
    if (external) {
      try { const r = external(strokes); if (r && r.length) return r; } catch (e) { /* fall back */ }
    }
    const b = bboxOf(strokes), ar = aspect(b), ns = strokes.length;
    const cloud = toCloud(strokes);
    const best = {};
    let bestAll = Infinity;
    for (const t of templates) {
      if (enabled && !enabled.has(t.label) && !t.user && !(context && context.has(t.label))) continue;
      const dar = Math.abs(ar - t.ar);
      if (dar > 1.5) continue;
      if (t.user ? ns !== t.ns && Math.abs(ns - t.ns) > 1 : (ns > strokeRange[t.label][1] || ns < strokeRange[t.label][0] - 1 || Math.abs(ns - t.ns) > 1)) continue;
      const extra = 0.4 * dar + 0.3 * Math.abs(ns - t.ns) + (GL.PRIOR[t.label] || 0.2) + contextCost(t.label);
      const limit = Math.min(best[t.label] === undefined ? Infinity : best[t.label], bestAll + 3) ;
      let d = greedyMatch(cloud, t.cloud, (limit - extra) / (t.user ? USER_BONUS : 1));
      if (t.user) d *= USER_BONUS;
      const tot = d + extra;
      if (best[t.label] === undefined || tot < best[t.label]) best[t.label] = tot;
      if (tot < bestAll) bestAll = tot;
    }
    // C S U V W X Z O have the same shape as c s u … : their cost is the lowercase cost plus their own prior
    for (const U of GL.TWINS || []) {
      const lo = U.toLowerCase();
      if (best[lo] === undefined || (enabled && !enabled.has(U) && !(context && context.has(U)))) continue;
      const v = best[lo] - (GL.PRIOR[lo] || 0.2) + (GL.PRIOR[U] || 0.2) + contextCost(U) - contextCost(lo);
      if (best[U] === undefined || v < best[U]) best[U] = v;
    }
    return Object.keys(best).map(k => ({ label: k, cost: best[k] })).filter(c => isFinite(c.cost)).sort((a, b) => a.cost - b.cost).slice(0, 8);
  }

  // ---------- stroke geometry ----------
  function info(s) {
    const pts = s.pts;
    const b = bboxOf([pts]);
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const chord = Math.hypot(pts[pts.length - 1][0] - pts[0][0], pts[pts.length - 1][1] - pts[0][1]);
    return Object.assign(b, { id: s.id, pts, len, straight: len > 0 ? chord / len : 1 });
  }
  function minDist(a, b, cap) {
    if (a.x0 - b.x1 > cap || b.x0 - a.x1 > cap || a.y0 - b.y1 > cap || b.y0 - a.y1 > cap) return Infinity;
    let m = Infinity;
    const sa = Math.max(1, Math.floor(a.pts.length / 40)), sb = Math.max(1, Math.floor(b.pts.length / 40));
    for (let i = 0; i < a.pts.length; i += sa) for (let j = 0; j < b.pts.length; j += sb) {
      const d = Math.hypot(a.pts[i][0] - b.pts[j][0], a.pts[i][1] - b.pts[j][1]);
      if (d < m) m = d;
    }
    return m;
  }
  function overlap(a0, a1, b0, b1) { return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0)); }
  function vgap(a, b) { return Math.max(0, Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1)); }

  function estimateRefH(infos) {
    const hs = infos.filter(s => s.h > 0.35 * s.w).map(s => s.h).sort((a, b) => a - b);
    let h;
    if (hs.length) h = hs[Math.floor(hs.length / 2)];
    else { const ws = infos.map(s => s.w).sort((a, b) => a - b); h = (ws[Math.floor(ws.length / 2)] || 20) * 0.6; }
    return Math.max(h, 8);
  }
  const isFlat = (s, refH) => s.h < 0.28 * s.w && s.straight > 0.82 && s.w > 0.25 * refH;
  const isDot = (s, refH) => Math.max(s.w, s.h) < 0.2 * refH && s.len < 0.55 * refH;

  function sqrtShape(s) {
    // hook going down then up to a top point, then (optionally) right along an overbar
    const p = s.pts; if (p.length < 6) return false;
    let iBot = 0, iTop = 0;
    for (let i = 0; i < p.length; i++) { if (p[i][1] > p[iBot][1]) iBot = i; }
    for (let i = iBot; i < p.length; i++) { if (p[i][1] < p[iTop][1] || iTop < iBot) iTop = i; }
    if (iBot < 1 || iTop <= iBot) return false;
    const h = s.h; if (h <= 0) return false;
    const rise = p[iBot][1] - p[iTop][1];
    if (rise < 0.75 * h) return false;
    if (p[iBot][0] <= p[0][0] || p[iTop][0] <= p[iBot][0]) return false;
    const drop = p[iBot][1] - p[0][1];
    if (drop < 0.25 * h || p[0][1] < s.y0 + 0.3 * h) return false;
    if (p[iTop][0] - p[iBot][0] < 0.15 * h) return false;
    if (rise < 0.8 * (p[iTop][0] - p[0][0])) return false;
    const tail = p.slice(iTop);
    const tailDx = tail[tail.length - 1][0] - tail[0][0];
    let maxDy = 0; for (const q of tail) maxDy = Math.max(maxDy, Math.abs(q[1] - tail[0][1]));
    return { bar: tailDx > 0.3 * h && maxDy < 0.3 * h, barX1: p[p.length - 1][0] };
  }

  // A word written joined-up ("let", "while") is one long wavy stroke. It is read as prose, not math.
  function cursiveWord(s, refH) {
    if (s.w < 2.2 * refH || s.h > 1.8 * refH || s.h < 0.25 * refH || sqrtShape(s)) return false;
    const p = s.pts; let ext = 0, dir = 0, last = p[0][1];
    for (let i = 1; i < p.length; i++) {
      const dy = p[i][1] - last;
      if (Math.abs(dy) < 0.12 * refH) continue;
      const d = Math.sign(dy);
      if (dir && d !== dir) ext++;
      dir = d; last = p[i][1];
    }
    return ext >= 5;
  }

  let curAll = null;
  // ---------- row segmentation ----------
  // strokes: [{id, pts:[[x,y,...]]}]; overrides: {groups:[{ids,label}]}
  function segment(strokes, overrides, cache) {
    cache = cache || new Map();
    const infos = strokes.map(info);
    const refH = estimateRefH(infos);
    const byId = new Map(infos.map(s => [s.id, s]));
    const symbols = [];
    const used = new Set();

    // forced groups from corrections
    for (const g of (overrides && overrides.groups) || []) {
      if (!g.ids.every(id => byId.has(id)) || g.ids.some(id => used.has(id))) continue;
      const ss = g.ids.map(id => byId.get(id));
      const sym = makeSymbol(ss, refH, cache);
      sym.label = g.label; sym.forced = true;
      if (!sym.cands.some(c => c.label === g.label)) sym.cands.unshift({ label: g.label, cost: 0 });
      g.ids.forEach(id => used.add(id));
      symbols.push(sym);
    }

    const free = infos.filter(s => !used.has(s.id));
    const dots = free.filter(s => isDot(s, refH));
    const main = free.filter(s => !isDot(s, refH)).sort((a, b) => a.x0 - b.x0);

    // link graph
    const n = main.length, adj = main.map(() => []);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      if (linked(main[i], main[j], refH)) { adj[i].push(j); adj[j].push(i); }
    }
    // components
    const comp = new Array(n).fill(-1); let nc = 0;
    for (let i = 0; i < n; i++) if (comp[i] < 0) {
      const st = [i]; comp[i] = nc;
      while (st.length) { const u = st.pop(); for (const v of adj[u]) if (comp[v] < 0) { comp[v] = nc; st.push(v); } }
      nc++;
    }
    curAll = main;
    for (let c = 0; c < nc; c++) {
      const idx = []; for (let i = 0; i < n; i++) if (comp[i] === c) idx.push(i);
      const groups = idx.length > 18 ? greedyGroups(idx, adj, main, refH, cache) : bestPartition(idx, adj, main, refH, cache);
      for (const g of groups) symbols.push(makeSymbol(g.map(i => main[i]), refH, cache));
    }

    // dots: i, ÷, decimal point / multiplication dot
    const looseDots = [];
    for (const d of dots) {
      let done = false;
      // ÷ : dot above and below a short line
      for (const s of symbols) {
        if (s.label !== '-' || s.strokes.length !== 1) continue;
        if (d.cx < s.x0 - 0.1 * refH || d.cx > s.x1 + 0.1 * refH) continue;
        const gap = Math.abs(d.cy - s.cy);
        if (gap < 0.9 * refH && gap > 0.1 * refH) { (s._dots = s._dots || []).push(d); done = true; break; }
      }
      if (done) continue;
      // i : dot over a short stem
      let bestS = null, bestG = Infinity;
      for (const s of symbols) {
        if (s.strokes.length !== 1 || s.h < 1.5 * s.w || s.h > 1.6 * refH) continue;
        const one = s.cands.find(c => c.label === '1');
        if (!(s.label === '1' || (one && s.cands[0] && one.cost - s.cands[0].cost < 0.6))) continue;
        if (d.cx < s.x0 - 0.35 * refH || d.cx > s.x1 + 0.35 * refH) continue;
        const gap = s.y0 - d.cy;
        if (gap > -0.05 * refH && gap < 0.95 * refH && gap < bestG) { bestG = gap; bestS = s; }
      }
      if (bestS && !bestS.forced) { mergeInto(bestS, d, 'i'); continue; }
      // j : dot over a hooked stem
      const jS = symbols.find(s => !s.forced && s.strokes.length === 1 && s.h > 1.2 * s.w && (s.label === 'j' || s.label === ')' || s.label === 'J' || (s.cands.find(c => c.label === 'j') || { cost: 9 }).cost - (s.cands[0] || { cost: 0 }).cost < 0.6) &&
        d.cx > s.x0 - 0.2 * refH && d.cx < s.x1 + 0.3 * refH && s.y0 - d.cy > -0.05 * refH && s.y0 - d.cy < 0.8 * refH);
      if (jS) { mergeInto(jS, d, 'j'); continue; }
      // ! : dot just under a short stem
      const bang = symbols.find(s => !s.forced && s.strokes.length === 1 && s.h > 2 * s.w && (s.label === '1' || s.label === 'l' || s.label === '/') &&
        d.cx > s.x0 - 0.15 * refH && d.cx < s.x1 + 0.15 * refH && d.cy > s.y1 && d.cy - s.y1 < 0.5 * refH);
      if (bang) { mergeInto(bang, d, '!'); continue; }
      looseDots.push(d);
    }
    for (const s of symbols) {
      if (s._dots) {
        const up = s._dots.some(d => d.cy < s.cy), dn = s._dots.some(d => d.cy > s.cy);
        if (up && dn) { s._dots.forEach(d => mergeInto(s, d, '÷')); }
        else s._dots.forEach(d => looseDots.push(d));
        delete s._dots;
      }
    }
    // three dots in a triangle: ∴ (therefore, point up) or ∵ (since, point down)
    const used3 = new Set();
    const ld = looseDots.slice().sort((a, b) => a.cx - b.cx);
    for (let a = 0; a < ld.length; a++) for (let b = a + 1; b < ld.length; b++) for (let c = b + 1; c < ld.length; c++) {
      const tri = [ld[a], ld[b], ld[c]];
      if (tri.some(d => used3.has(d))) continue;
      const bx = bboxOf(tri.map(d => d.pts));
      if (bx.w > 1.1 * refH || bx.h > 1.0 * refH || bx.w < 0.12 * refH || bx.h < 0.12 * refH) continue;
      // two dots level with each other, the third between them in x and clearly above or below
      for (let k = 0; k < 3; k++) {
        const odd = tri[k], pair = tri.filter((_, q) => q !== k);
        if (Math.abs(pair[0].cy - pair[1].cy) > 0.45 * bx.h) continue;
        const lo = Math.min(pair[0].cx, pair[1].cx), hi = Math.max(pair[0].cx, pair[1].cx);
        if (odd.cx < lo - 0.1 * (hi - lo) || odd.cx > hi + 0.1 * (hi - lo) || hi - lo < 0.15 * refH) continue;
        const pairY = (pair[0].cy + pair[1].cy) / 2;
        if (Math.abs(odd.cy - pairY) < 0.6 * bx.h) continue;
        const sym = makeSymbolRaw(tri, refH);
        sym.label = odd.cy < pairY ? '∴' : '∵';
        sym.cands = [{ label: sym.label, cost: 0.2 }, { label: sym.label === '∴' ? '∵' : '∴', cost: 1.5 }];
        symbols.push(sym); tri.forEach(d => used3.add(d));
        break;
      }
    }
    for (const d of looseDots) {
      if (used3.has(d)) continue;
      const sym = makeSymbolRaw([d], refH);
      sym.label = '.'; sym.cands = [{ label: '.', cost: 0.2 }, { label: '·', cost: 0.3 }];
      symbols.push(sym);
    }
    symbols.sort((a, b) => a.x0 - b.x0);
    return { symbols, refH };
  }

  function mergeInto(sym, dot, label) {
    sym.strokes.push(dot); sym.ids.push(dot.id); sym.ids.sort();
    sym.key = 'g' + sym.ids.join('_');
    Object.assign(sym, bboxOf(sym.strokes.map(s => s.pts)));
    if (!sym.forced) { sym.label = label; sym.cands = [{ label, cost: 0.2 }].concat(sym.cands.filter(c => c.label !== label)); }
  }

  function linked(a, b, refH) {
    const cap = 0.9 * refH;
    const md = minDist(a, b, cap);
    if (md === Infinity) return false;
    if (md < Math.max(0.14 * refH, 3)) return true;
    const wa = Math.max(a.w, 0.25 * refH), wb = Math.max(b.w, 0.25 * refH);
    const xo = overlap(a.cx - wa / 2, a.cx + wa / 2, b.cx - wb / 2, b.cx + wb / 2);
    const gap = vgap(a, b);
    if (isFlat(a, refH) && isFlat(b, refH)) return xo > 0.5 * Math.min(a.w, b.w) && gap < 0.85 * refH;
    if (md < 0.32 * refH && xo > 0.3 * Math.min(wa, wb)) return true;
    if (xo > 0.6 * Math.min(wa, wb) && gap < 0.3 * refH && md < 0.5 * refH) return true;
    return false;
  }

  function groupCost(ss, refH, cache) {
    const key = ss.map(s => s.id).sort().join('_') + (context ? '|' + [...context].sort().join('') : '');   // costs depend on the context
    let r = cache.get(key);
    if (!r) { r = classifyStrokes(ss, refH); cache.set(key, r); }
    let pen = 0;
    if (ss.length === 2 && r[0] && r[0].label === '=' && curAll) {
      // a line that another stroke touches is probably part of that symbol (a 1 with a foot, a 7 bar...)
      for (const o of curAll) if (!ss.includes(o) && ss.some(f => minDist(o, f, refH) < 0.12 * refH)) { pen += 1.2; break; }
    }
    if (ss.length > 1) {
      // a wide line merged with things only above or only below it looks like a fraction bar, not one symbol
      const flats = ss.filter(s => isFlat(s, refH));
      for (const f of flats) {
        const others = ss.filter(s => s !== f);
        if (!others.length || flats.length === ss.length) continue;
        const sep = others.every(o => (o.y1 < f.cy - 0.05 * refH || o.y0 > f.cy + 0.12 * refH) && minDist(o, f, refH) > 0.18 * refH);
        const maxW = Math.max.apply(null, others.map(o => o.w));
        if (sep && f.w > 1.3 * maxW) pen += 2.5;
      }
      const b = bboxOf(ss.map(s => s.pts));
      if (b.h > 2.4 * refH || b.w > 3.2 * refH) pen += 1.5;
      if (ss.some(s => { const q = sqrtShape(s); return q && q.bar; })) pen += 3;
      const best = r[0] ? r[0].cost : 9;
      if (best > 1.3) pen += 2 * (best - 1.3);   // multi-stroke symbols need a convincing match
    }
    return { cands: r, cost: (r[0] ? r[0].cost : 9) + pen + LAMBDA };
  }

  function classifyStrokes(ss, refH) {
    const strokes = ss.map(s => s.pts);
    if (ss.length === 1 && isFlat(ss[0], refH)) return [{ label: '-', cost: 0.5 }, { label: '1', cost: 3 }];
    if (ss.length === 2 && isFlat(ss[0], refH) && isFlat(ss[1], refH)) {
      const [a, b] = ss, r = Math.max(a.w, b.w) / Math.max(1, Math.min(a.w, b.w));
      if (r < 2.2 && overlap(a.x0, a.x1, b.x0, b.x1) > 0.5 * Math.min(a.w, b.w)) return [{ label: '=', cost: 0.2 }, { label: '-', cost: 3 }];
    }
    if (ss.length === 1 && cursiveWord(ss[0], refH)) return [{ label: '✎', cost: 0.3 }];
    let c = classify(strokes);
    // symbols built from straight lines need those lines: ≠ ⇒ have two, ≤ ≥ → one
    const flats = ss.filter(s => isFlat(s, refH)).length;
    const NEED_FLAT = { '≠': 2, '⇒': 2, 'Ξ': 2, '≤': 1, '≥': 1, '→': ss.length > 1 ? 1 : 0, 'H': ss.length > 2 ? 1 : 0, 'T': ss.length > 1 ? 1 : 0, 'E': 1, 'F': 1 };
    c = c.filter(x => !(NEED_FLAT[x.label] > flats));
    if (ss.length === 1) {
      const sq = sqrtShape(ss[0]);
      if (sq) {
        const cur = c.find(x => x.label === '√');
        const cost = Math.min(cur ? cur.cost : 9, sq.bar ? 0.4 : 0.9);
        c = [{ label: '√', cost }].concat(c.filter(x => x.label !== '√')).sort((a, b) => a.cost - b.cost);
      }
      // a slash must actually lean
      const s = ss[0];
      if (c[0] && c[0].label === '/' && s.w < 0.5 * s.h) c = c.filter(x => x.label !== '/').concat([{ label: '/', cost: c[0].cost + 1 }]);
    }
    return c;
  }

  function bestPartition(idx, adj, main, refH, cache) {
    const k = idx.length, local = new Map(idx.map((g, i) => [g, i]));
    const nb = idx.map(g => adj[g].filter(v => local.has(v)).map(v => local.get(v)));
    const memo = new Map();
    const subsetsWith = (first, mask) => {
      const res = new Set(), out = [];
      const rec = (set) => {
        const key = set.slice().sort((a, b) => a - b).join(',');
        if (res.has(key)) return; res.add(key); out.push(set.slice());
        if (set.length >= 4) return;
        for (const u of set) for (const v of nb[u]) if ((mask >> v) & 1 && !set.includes(v)) rec(set.concat([v]));
      };
      rec([first]);
      return out;
    };
    const f = (mask) => {
      if (mask === 0) return { cost: 0, groups: [] };
      if (memo.has(mask)) return memo.get(mask);
      let first = 0; while (!((mask >> first) & 1)) first++;
      let best = { cost: Infinity, groups: [] };
      for (const set of subsetsWith(first, mask)) {
        let m = mask; for (const u of set) m &= ~(1 << u);
        const gc = groupCost(set.map(u => main[idx[u]]), refH, cache).cost;
        if (gc >= best.cost) continue;
        const rest = f(m);
        if (gc + rest.cost < best.cost) best = { cost: gc + rest.cost, groups: [set.map(u => idx[u])].concat(rest.groups) };
      }
      memo.set(mask, best);
      return best;
    };
    return f((1 << k) - 1).groups;
  }

  function greedyGroups(idx, adj, main, refH, cache) {
    // very large clusters: merge pairs only when it clearly helps
    const groups = idx.map(i => [i]);
    let improved = true;
    while (improved) {
      improved = false;
      for (let a = 0; a < groups.length; a++) for (let b = a + 1; b < groups.length; b++) {
        if (groups[a].length + groups[b].length > 4) continue;
        if (!groups[a].some(u => groups[b].some(v => adj[u].includes(v)))) continue;
        const ca = groupCost(groups[a].map(i => main[i]), refH, cache).cost;
        const cb = groupCost(groups[b].map(i => main[i]), refH, cache).cost;
        const cab = groupCost(groups[a].concat(groups[b]).map(i => main[i]), refH, cache).cost;
        if (cab < ca + cb - 0.1) { groups[a] = groups[a].concat(groups[b]); groups.splice(b, 1); improved = true; break; }
      }
    }
    return groups;
  }

  function makeSymbolRaw(ss, refH) {
    const ids = ss.map(s => s.id).sort();
    return Object.assign(bboxOf(ss.map(s => s.pts)), { ids, key: 'g' + ids.join('_'), strokes: ss.slice(), label: '?', cands: [], refH });
  }
  function makeSymbol(ss, refH, cache) {
    const sym = makeSymbolRaw(ss, refH);
    const g = groupCost(ss, refH, cache);
    sym.cands = g.cands.slice();
    sym.label = sym.cands[0] ? sym.cands[0].label : '?';
    sym.cost = sym.cands[0] ? sym.cands[0].cost : 9;
    return sym;
  }

  if (GL) buildBuiltins();

  const api = { toCloud, classify, segment, setUserSamples, setEnabled, setContext, setExternalClassifier, templates, bboxOf, info, isDot, isFlat, estimateRefH, labels: () => Object.keys(GL.G) };
  root.MI_Recognizer = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
