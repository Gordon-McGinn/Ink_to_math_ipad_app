/* Math Ink — app shell: ink capture, notebook rows, Math Assistant pane,
 * graphing, practice and training screens.
 *
 * Model hook (for later):
 *   MathInk.registerSymbolClassifier(fn)  fn(strokes) -> [{label, cost}] (lower cost = better)
 *   MathInk.registerLineRecognizer(name, fn)  fn({strokes, image}) -> Promise<{text}>  (text like "x^2-5x+6=0")
 *   MathInk.getDataset()  -> your labelled ink (training samples, corrections, lines) for fitting a model
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const R = window.MI_Recognizer, LY = window.MI_Layout, SV = window.MI_Solver, PR = window.MI_Practice, GL = window.MI_Glyphs;
  const libsOK = !!(window.katex && window.math && window.nerdamer);

  // ---------- storage ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem('mathink.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('mathink.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  };
  const S = {
    view: 'nb', tool: 'pen',
    settings: Object.assign({ pencilOnly: false, pencilAsked: false, scratch: true, learn: true, disabled: [], engine: 'templates', greek: false, assist: false }, store.get('settings', {})),
    nb: store.get('notebook', null),
    samples: store.get('samples', []),
    stats: Object.assign({ topics: {}, streak: 0, best: 0 }, store.get('stats', {})),
    hist: [], fut: [], active: null, sel: null, action: null
  };
  if (!S.nb) S.nb = { strokes: [], typed: [], ov: { groups: [], noFn: [] }, seq: 1 };
  if (!S.nb.notes) S.nb.notes = [];   // text written with the Text tool: { id, x, y, w, text }
  const saveSettings = () => store.set('settings', S.settings);
  let saveT = 0;
  const saveNb = () => { clearTimeout(saveT); saveT = setTimeout(() => { if (!store.set('notebook', S.nb)) toast('Storage is full — older pages may not be kept'); }, 400); };
  const newId = () => 'k' + (S.nb.seq++).toString(36);

  const KOPT = { throwOnError: false, displayMode: true, trust: c => c.command === '\\htmlClass', strict: 'ignore' };
  function kt(el, tex, opts) {
    if (!window.katex) { el.textContent = tex; return; }
    try { katex.render(tex, el, Object.assign({}, KOPT, opts || {})); } catch (e) { el.textContent = tex; }
  }
  function toast(msg, ms) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms || 2200); }
  async function copy(text, what) {
    try { await navigator.clipboard.writeText(text); toast(what + ' copied'); }
    catch (e) { openSheet('<h2>' + esc(what) + '</h2><p>Copying was blocked here. Select the text below and copy it.</p><textarea readonly>' + esc(text) + '</textarea><div class="row"><button class="btn" data-close>Close</button></div>'); }
  }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // resolve theme colours (light-dark() custom properties) for canvas drawing
  const probe = document.createElement('i'); probe.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden';
  document.body.appendChild(probe);
  let colorCache = {};
  const css = name => { if (colorCache[name]) return colorCache[name]; probe.style.color = 'var(' + name + ')'; const c = getComputedStyle(probe).color || '#000'; colorCache[name] = c; return c; };
  const resetColors = () => { colorCache = {}; };

  // ---------- recognizer setup ----------
  const groupCache = new Map();
  function applySamples() { R.setUserSamples(S.samples); groupCache.clear(); }
  // Greek letters (other than θ and π) are read only when turned on: Settings, or Greek in Quick calibration
  const isGreekOpt = l => (GL.GREEK_LOWER.includes(l) || GL.GREEK_UPPER.includes(l)) && !GL.ALWAYS.includes(l);
  function applyEnabled() {
    const all = R.labels();
    const on = all.filter(l => !S.settings.disabled.includes(l) && (S.settings.greek || !isGreekOpt(l)));
    R.setEnabled(on.length === all.length ? null : on);
    groupCache.clear();
  }
  applySamples(); applyEnabled();
  const engines = [{ name: 'templates', label: 'Built-in templates (no model)' }];

  // ---------- geometry ----------
  const bbCache = new WeakMap();
  function bb(s) {
    let b = bbCache.get(s);
    if (!b) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of s.pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
      b = { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 }; bbCache.set(s, b);
    }
    return b;
  }
  function unionBB(list) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of list) { x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1); }
    return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
  }
  const strokeById = () => new Map(S.nb.strokes.map(s => [s.id, s]));

  // ---------- undo ----------
  const snap = () => ({ strokes: S.nb.strokes.slice(), typed: S.nb.typed.slice(), notes: S.nb.notes.slice(), ov: JSON.parse(JSON.stringify(S.nb.ov)), active: S.active ? JSON.parse(JSON.stringify(S.active)) : null });
  function commit() { S.hist.push(snap()); if (S.hist.length > 100) S.hist.shift(); S.fut = []; updUndo(); }
  function restore(sn) { closeNoteEditor(false); S.nb.strokes = sn.strokes; S.nb.typed = sn.typed; S.nb.notes = sn.notes || []; S.nb.ov = sn.ov; S.active = sn.active; groupCache.clear(); rowCache.clear(); clearSel(); changed(); }
  function undo() { if (!S.hist.length) return; S.fut.push(snap()); restore(S.hist.pop()); updUndo(); }
  function redo() { if (!S.fut.length) return; S.hist.push(snap()); restore(S.fut.pop()); updUndo(); }
  function updUndo() { $('tUndo').disabled = !S.hist.length; $('tRedo').disabled = !S.fut.length; }

  // ---------- rows ----------
  let rows = [];
  const rowCache = new Map();
  function computeRows() { rows = rowsOf(S.nb.strokes); }
  // strokes -> writing lines (also used by the practice pad for multi-line working)
  function rowsOf(ss) {
    if (!ss.length) return [];
    const hs = ss.map(s => bb(s).h).filter(h => h > 4).sort((a, b) => a - b);
    const mh = Math.max(14, hs.length ? hs[Math.floor(hs.length / 2)] : 30);
    const tol = 0.42 * mh, far = 7 * mh;
    let rs = [];
    for (const s of ss) {
      const b = bb(s);
      const hit = rs.filter(r => b.y0 < r.y1 + tol && b.y1 > r.y0 - tol && b.x0 < r.x1 + far && b.x1 > r.x0 - far);
      const r = { ids: [s.id], x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 };
      for (const h of hit) { r.ids = h.ids.concat(r.ids); r.x0 = Math.min(r.x0, h.x0); r.y0 = Math.min(r.y0, h.y0); r.x1 = Math.max(r.x1, h.x1); r.y1 = Math.max(r.y1, h.y1); }
      rs = rs.filter(x => !hit.includes(x)); rs.push(r);
    }
    // merge rows that grew into each other
    let merged = true;
    while (merged) {
      merged = false;
      for (let i = 0; i < rs.length && !merged; i++) for (let j = i + 1; j < rs.length && !merged; j++) {
        const a = rs[i], c = rs[j];
        if (a.y0 < c.y1 + tol && a.y1 > c.y0 - tol && a.x0 < c.x1 + far && a.x1 > c.x0 - far) {
          rs[i] = { ids: a.ids.concat(c.ids), x0: Math.min(a.x0, c.x0), y0: Math.min(a.y0, c.y0), x1: Math.max(a.x1, c.x1), y1: Math.max(a.y1, c.y1) };
          rs.splice(j, 1); merged = true;
        }
      }
    }
    rs.forEach(r => { r.key = r.ids.slice().sort().join(','); });
    return rs.sort((a, b) => a.y0 - b.y0);
  }
  const ovKey = () => JSON.stringify(S.nb.ov);
  function recognize(ids) {
    const key = ids.slice().sort().join(',') + '|' + ovKey() + '|' + S.settings.engine;
    let r = rowCache.get(key);
    if (r) return r;
    const map = strokeById();
    const strokes = ids.map(id => map.get(id)).filter(Boolean);
    r = recognizeStrokes(strokes, S.nb.ov);
    rowCache.set(key, r);
    if (rowCache.size > 300) rowCache.delete(rowCache.keys().next().value);
    return r;
  }
  // ctx (practice): { labels: Set of symbol labels, vocab: Set of variable names } the problem uses
  function recognizeStrokes(strokes, ov, ctx) {
    if (!strokes.length) return null;
    let seg;
    R.setContext(ctx ? ctx.labels : null);
    try { seg = R.segment(strokes, ov || { groups: [], noFn: [] }, groupCache); } finally { R.setContext(null); }
    const lay = LY.analyzeSymbols(seg.symbols, seg.refH, { noFn: (ov && ov.noFn) || [], vocab: ctx ? ctx.vocab : null });
    return { seg, lay, symByKey: new Map(seg.symbols.map(s => [s.key, s])), ids: strokes.map(s => s.id) };
  }
  const rowOf = id => rows.find(r => r.ids.includes(id));

  // ---------- notebook canvas ----------
  const paper = $('paper'), stick = $('stick'), cvBase = $('cvBase'), cvLive = $('cvLive'), typedEl = $('typed');
  let W = 0, H = 0, DPR = 1;
  function sizeCanvas(c, w, h) { c.width = Math.round(w * DPR); c.height = Math.round(h * DPR); }
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = stick.clientWidth; H = stick.clientHeight;
    [cvBase, cvLive].forEach(c => sizeCanvas(c, W, H));
    updatePageHeight(); drawBase();
    if (graph) graph.resize();
    padResize(); trResize();
  }
  function updatePageHeight() {
    let maxY = 0;
    for (const s of S.nb.strokes) maxY = Math.max(maxY, bb(s).y1);
    for (const t of S.nb.typed) maxY = Math.max(maxY, t.y + t.h);
    for (const n of S.nb.notes) maxY = Math.max(maxY, n.y + 40);
    const pageH = Math.max(maxY + H * 1.2, H * 2.5);
    $('spacer').style.height = Math.max(0, pageH - H) + 'px';
  }
  function strokePath(ctx, pts, oy) {
    if (pts.length === 1) { ctx.beginPath(); ctx.arc(pts[0][0], pts[0][1] - oy, ctx.lineWidth * 0.7, 0, 7); ctx.fill(); return; }
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1] - oy);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1] - oy, mx, my - oy);
    }
    const l = pts[pts.length - 1]; ctx.lineTo(l[0], l[1] - oy); ctx.stroke();
  }
  function strokeWidth(s) { let p = 0; for (const q of s.pts) p += (q[2] || 0.5); p /= s.pts.length; return 1.6 + 1.9 * Math.min(1, p * 1.4); }
  function drawStroke(ctx, s, color, oy) {
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = strokeWidth(s);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    strokePath(ctx, s.pts, oy);
  }
  let drawQ = false;
  function requestDraw() { if (!drawQ) { drawQ = true; requestAnimationFrame(() => { drawQ = false; drawBase(); }); } }
  function drawBase() {
    const ctx = cvBase.getContext('2d'), oy = paper.scrollTop;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.clearRect(0, 0, W, H);
    const g = 26, g1 = css('--grid'), g2 = css('--grid2');
    ctx.lineWidth = 1;
    for (let x = g - 0.5; x < W; x += g) { ctx.strokeStyle = Math.round((x + 0.5) / g) % 5 === 0 ? g2 : g1; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    const yStart = Math.floor(oy / g) * g;
    for (let y = yStart; y < oy + H; y += g) { const yy = y - oy - 0.5; ctx.strokeStyle = Math.round(y / g) % 5 === 0 ? g2 : g1; ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W, yy); ctx.stroke(); }
    // active row band
    const act = activeRowBox();
    if (act) {
      ctx.fillStyle = css('--accent-soft'); ctx.globalAlpha = 0.55;
      roundRect(ctx, act.x0 - 14, act.y0 - 12 - oy, act.w + 28, act.h + 24, 12); ctx.fill(); ctx.globalAlpha = 1;
    }
    const ink = css('--ink'), acc = css('--accent');
    const selIds = S.sel ? S.sel.ids : null;
    for (const s of S.nb.strokes) {
      const b = bb(s);
      if (b.y1 < oy - 10 || b.y0 > oy + H + 10) continue;
      drawStroke(ctx, s, selIds && selIds.has(s.id) ? acc : ink, oy);
    }
    if (S.sel) {
      ctx.setLineDash([6, 5]); ctx.strokeStyle = acc; ctx.lineWidth = 1.5;
      const b = S.sel.bbox; ctx.strokeRect(b.x0 - 8, b.y0 - 8 - oy, b.w + 16, b.h + 16); ctx.setLineDash([]);
    }
    typedEl.style.transform = 'translateY(' + (-oy) + 'px)';
    positionSelbar();
  }
  function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function activeRowBox() {
    if (!S.active) return null;
    if (S.active.kind === 'row') { const r = rows.find(r => r.key === S.active.key) || (S.active.ids && rowOf(S.active.ids[S.active.ids.length - 1])); return r ? { x0: r.x0, y0: r.y0, w: r.x1 - r.x0, h: r.y1 - r.y0 } : null; }
    if (S.active.kind === 'sel') { const map = strokeById(); const bs = S.active.ids.map(id => map.get(id)).filter(Boolean).map(bb); return bs.length ? unionBB(bs) : null; }
    return null;
  }
  paper.addEventListener('scroll', requestDraw, { passive: true });

  // ---------- pointer input (shared by notebook, practice pad, train box) ----------
  // Gestures: two-finger tap = undo, three-finger tap = redo (anywhere you write). One finger never undoes.
  function attachInk(el, cfg) {
    let cur = null, touches = new Map(), pan = null, gest = null;
    const live = cfg.live.getContext('2d');
    const pt = e => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top + (cfg.scrollTop ? cfg.scrollTop() : 0)]; };
    const fingersScroll = () => cfg.pencilOnly && S.settings.pencilOnly;
    el.addEventListener('touchstart', e => {
      for (const t of e.changedTouches) if (t.touchType === 'stylus') { e.preventDefault(); return; }
      if (!fingersScroll()) e.preventDefault();
    }, { passive: false });
    el.addEventListener('touchmove', e => {
      for (const t of e.touches) if (t.touchType === 'stylus') { e.preventDefault(); return; }
      if (!fingersScroll()) e.preventDefault();
    }, { passive: false });
    function liveDraw() {
      const oy = cfg.scrollTop ? cfg.scrollTop() : 0;
      live.setTransform(DPR, 0, 0, DPR, 0, 0); live.clearRect(0, 0, cfg.live.width, cfg.live.height);
      if (!cur) return;
      if (cur.kind === 'pen') drawStroke(live, cur.s, css('--ink'), oy);
      else if (cur.kind === 'lasso') { live.setLineDash([5, 5]); live.strokeStyle = css('--accent'); live.lineWidth = 1.6; live.beginPath(); cur.path.forEach((p, i) => i ? live.lineTo(p[0], p[1] - oy) : live.moveTo(p[0], p[1] - oy)); live.stroke(); live.setLineDash([]); }
      else if (cur.kind === 'eraser' && cur.last) { live.strokeStyle = css('--muted'); live.lineWidth = 1.5; live.beginPath(); live.arc(cur.last[0], cur.last[1] - oy, 12, 0, 7); live.stroke(); }
    }
    el.addEventListener('pointerdown', e => {
      if (e.pointerType === 'pen') onPenSeen();
      if (e.pointerType === 'touch') {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now() });
        if (touches.size === 1) gest = { max: 1, t: performance.now(), moved: false }; else if (gest) gest.max = Math.max(gest.max, touches.size);
        if (fingersScroll()) return;
        if (touches.size >= 2) { cur = null; liveDraw(); if (cfg.scroller) pan = { y: avgY(touches) }; return; }
      }
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
      const p = pt(e), tool = (e.buttons & 32) ? 'eraser' : (cfg.tool ? cfg.tool() : 'pen');
      if (tool === 'text') { if (cfg.onTextAt) cfg.onTextAt(p); return; }
      const t0 = performance.now();
      if (tool === 'pen') cur = { kind: 'pen', pid: e.pointerId, t0, s: { id: null, pts: [[r1(p[0]), r1(p[1]), r2(e.pressure || 0.5), 0]] } };
      else if (tool === 'eraser') { cur = { kind: 'eraser', pid: e.pointerId, last: p }; cfg.onEraseStart && cfg.onEraseStart(); cfg.onErase && cfg.onErase(p); }
      else if (tool === 'lasso') cur = cfg.onLassoDown ? cfg.onLassoDown(p, e.pointerId) : { kind: 'lasso', pid: e.pointerId, path: [p] };
      liveDraw();
    });
    el.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
        const t = touches.get(e.pointerId); t.x = e.clientX; t.y = e.clientY;
        if (gest && Math.hypot(t.x - t.x0, t.y - t.y0) > 14) gest.moved = true;
        if (pan && cfg.scroller) { const y = avgY(touches); cfg.scroller.scrollTop -= (y - pan.y); pan.y = y; return; }
      }
      if (!cur || e.pointerId !== cur.pid) return;
      e.preventDefault();
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of (evs.length ? evs : [e])) {
        const p = pt(ev);
        if (cur.kind === 'pen') {
          const l = cur.s.pts[cur.s.pts.length - 1];
          if (Math.hypot(p[0] - l[0], p[1] - l[1]) >= 0.8) cur.s.pts.push([r1(p[0]), r1(p[1]), r2(ev.pressure || 0.5), Math.round(performance.now() - cur.t0)]);
        } else if (cur.kind === 'eraser') { cur.last = p; cfg.onErase && cfg.onErase(p); }
        else if (cur.kind === 'lasso') cur.path.push(p);
        else if (cur.kind === 'move') cfg.onMove && cfg.onMove(cur, p);
      }
      liveDraw();
    });
    const end = e => {
      if (e.pointerType === 'touch') {
        const t = touches.get(e.pointerId); touches.delete(e.pointerId);
        if (touches.size < 2) pan = null;
        if (!touches.size && gest && gest.max >= 2) {
          const g = gest; gest = null;
          const fn = g.max === 2 ? cfg.onUndo : cfg.onRedo;
          if (!g.moved && performance.now() - g.t < 400 && fn) { fn(); toast(g.max === 2 ? 'Undo' : 'Redo', 700); }
          cur = null; liveDraw(); return;
        }
        if (t && fingersScroll()) {
          const now = performance.now();
          if (Math.hypot(t.x - t.x0, t.y - t.y0) < 10 && now - t.t < 350 && cfg.onTap) cfg.onTap(pt(e));
          return;
        }
      }
      if (!cur || e.pointerId !== cur.pid) return;
      const c = cur; cur = null; liveDraw();
      if (e.type === 'pointercancel' && c.kind === 'pen' && c.s.pts.length < 3) return;
      if (c.kind === 'pen') { c.s.id = cfg.newId ? cfg.newId() : 'p' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36); cfg.onStroke(c.s); }
      else if (c.kind === 'eraser') cfg.onEraseEnd && cfg.onEraseEnd();
      else if (c.kind === 'lasso') cfg.onLasso && cfg.onLasso(c.path);
      else if (c.kind === 'move') cfg.onMoveEnd && cfg.onMoveEnd(c);
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    return { redrawLive: liveDraw };
  }
  const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;
  const avgY = m => { let s = 0; m.forEach(t => { s += t.y; }); return s / m.size; };
  function onPenSeen() {
    if (S.settings.pencilAsked) return;
    S.settings.pencilAsked = true; S.settings.pencilOnly = true; saveSettings(); applyPencilMode();
    toast('Apple Pencil found: fingers now scroll and tap. Switch this off in the toolbar.', 3600);
  }
  function applyPencilMode() { $('tPencil').setAttribute('aria-pressed', S.settings.pencilOnly); paper.classList.toggle('fingerScroll', S.settings.pencilOnly); }

  // ---------- notebook tools ----------
  let erasedAny = false;
  attachInk(cvLive, {
    live: cvLive, scroller: paper, scrollTop: () => paper.scrollTop, pencilOnly: true, newId,
    tool: () => S.tool,
    onStroke(s) {
      if (S.settings.scratch && scratchOut(s)) return;
      commit();
      S.nb.strokes.push(s);
      S.active = { kind: 'row', ids: [s.id] };
      $('hint').hidden = true;
      changed(true);
    },
    onEraseStart() { commit(); erasedAny = false; },
    onErase(p) {
      const r = 12;
      const keep = S.nb.strokes.filter(s => { const b = bb(s); if (p[0] < b.x0 - r || p[0] > b.x1 + r || p[1] < b.y0 - r || p[1] > b.y1 + r) return true; return !s.pts.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < r); });
      if (keep.length !== S.nb.strokes.length) { S.nb.strokes = keep; erasedAny = true; changed(false, true); }
    },
    onEraseEnd() { if (!erasedAny) { S.hist.pop(); updUndo(); } },
    onLassoDown(p, pid) {
      if (S.sel && p[0] > S.sel.bbox.x0 - 10 && p[0] < S.sel.bbox.x1 + 10 && p[1] > S.sel.bbox.y0 - 10 && p[1] < S.sel.bbox.y1 + 10) {
        commit(); return { kind: 'move', pid, start: p, base: S.nb.strokes.filter(s => S.sel.ids.has(s.id)) };
      }
      clearSel(); return { kind: 'lasso', pid, path: [p] };
    },
    onLasso(path) {
      if (path.length < 5) { clearSel(); requestDraw(); return; }
      const ids = new Set();
      for (const s of S.nb.strokes) { const n = s.pts.filter(q => inPoly(q, path)).length; if (n >= 0.6 * s.pts.length) ids.add(s.id); }
      if (!ids.size) { clearSel(); requestDraw(); return; }
      S.sel = { ids, bbox: unionBB(S.nb.strokes.filter(s => ids.has(s.id)).map(bb)) };
      $('selbar').hidden = false; requestDraw();
    },
    onMove(c, p) {
      const dx = p[0] - c.start[0], dy = p[1] - c.start[1];
      const moved = new Map(c.base.map(s => [s.id, { id: s.id, pts: s.pts.map(q => [r1(q[0] + dx), r1(q[1] + dy), q[2], q[3]]) }]));
      S.nb.strokes = S.nb.strokes.map(s => moved.get(s.id) || s);
      S.sel.bbox = unionBB(Array.from(moved.values()).map(bb));
      requestDraw();
    },
    onMoveEnd() { groupCache.clear(); rowCache.clear(); changed(); },
    onTap(p) { tapAt(p); },
    onTextAt(p) { const hit = noteAt(p); if (hit) editNote(hit); else editNote(null, p); },
    onUndo: () => undo(), onRedo: () => redo()
  });
  function inPoly(q, poly) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < (b[0] - a[0]) * (q[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  function scratchOut(s) {
    const b = bb(s); if (b.w < 24 || s.pts.length < 12) return false;
    let rev = 0, dir = 0, acc = 0, len = 0;
    for (let i = 1; i < s.pts.length; i++) {
      const dx = s.pts[i][0] - s.pts[i - 1][0]; len += Math.hypot(dx, s.pts[i][1] - s.pts[i - 1][1]);
      if (Math.abs(dx) < 0.4) continue;
      const d = Math.sign(dx);
      if (dir && d !== dir) { if (acc > b.w * 0.3) rev++; acc = 0; }
      dir = d; acc += Math.abs(dx);
    }
    if (rev < 4 || len < 3.2 * b.w || b.h > 1.3 * b.w) return false;
    const victims = S.nb.strokes.filter(t => { const tb = bb(t); const inside = t.pts.filter(q => q[0] > b.x0 - 6 && q[0] < b.x1 + 6 && q[1] > b.y0 - 8 && q[1] < b.y1 + 8).length; return inside >= 0.5 * t.pts.length && tb.w < b.w * 1.6 + 20; });
    if (!victims.length) return false;
    commit();
    const kill = new Set(victims.map(v => v.id));
    S.nb.strokes = S.nb.strokes.filter(t => !kill.has(t.id));
    changed();
    toast('Erased');
    return true;
  }
  function clearSel() { S.sel = null; $('selbar').hidden = true; }
  function positionSelbar() {
    const bar = $('selbar'); if (!S.sel) { bar.hidden = true; return; }
    const b = S.sel.bbox, oy = paper.scrollTop;
    bar.hidden = false;
    const bw = bar.offsetWidth || 300, bh = bar.offsetHeight || 50;
    const r = rows.find(r => r.ids.some(id => S.sel.ids.has(id)));
    const top = Math.min(b.y0, r ? r.y0 : b.y0), bot = Math.max(b.y1, r ? r.y1 : b.y1);
    let x = Math.min(Math.max(8, b.x0), W - bw - 8), y = top - oy - bh - 18;
    if (y < 8) y = bot - oy + 18;
    bar.style.left = x + 'px'; bar.style.top = y + 'px';
  }
  $('selbar').addEventListener('click', e => {
    const a = e.target.closest('button'); if (!a || !S.sel) return;
    const ids = Array.from(S.sel.ids);
    if (a.dataset.sel === 'del') { commit(); S.nb.strokes = S.nb.strokes.filter(s => !S.sel.ids.has(s.id)); clearSel(); changed(); }
    else if (a.dataset.sel === 'done') { clearSel(); requestDraw(); }
    else if (a.dataset.sel === 'math') { S.active = { kind: 'sel', ids }; clearSel(); requestDraw(); openAssist(); }
    else if (a.dataset.sel === 'fix') {
      const map = strokeById(); const strokes = ids.map(id => map.get(id)).filter(Boolean);
      const cands = R.classify(strokes.map(s => s.pts));
      const r = a.getBoundingClientRect();
      openFix({ ids, cands, strokes, label: cands[0] && cands[0].label }, r, (label) => { S.active = { kind: 'row', ids: ids.slice() }; applyFix(ids, label, strokes); });
    }
  });
  function tapAt(p) {
    for (const t of S.nb.typed) if (p[0] > t.x - 6 && p[0] < t.x + (t.w || 200) + 6 && p[1] > t.y - 6 && p[1] < t.y + t.h + 6) { S.active = { kind: 'typed', id: t.id }; requestDraw(); openAssist(); renderTyped(); return; }
    const r = rows.find(r => p[1] > r.y0 - 16 && p[1] < r.y1 + 16 && p[0] > r.x0 - 40 && p[0] < r.x1 + 120);
    if (r) { S.active = { kind: 'row', key: r.key, ids: r.ids.slice() }; requestDraw(); openAssist(); }
  }

  // ---------- change pipeline ----------
  let paneT = 0, inlineT = 0;
  function changed(fromStroke, quick) {
    computeRows();
    if (S.active && S.active.kind === 'row') {
      const last = S.active.ids[S.active.ids.length - 1];
      const r = rowOf(last) || (S.active.key && rows.find(x => x.key === S.active.key));
      if (r) { S.active.key = r.key; S.active.ids = r.ids.slice(); }
      else if (rows.length) { const r2 = rows[rows.length - 1]; S.active = { kind: 'row', key: r2.key, ids: r2.ids.slice() }; }
      else S.active = null;
    }
    if (S.active && S.active.kind === 'sel') { const map = strokeById(); S.active.ids = S.active.ids.filter(id => map.has(id)); if (!S.active.ids.length) S.active = null; }
    if (S.active && S.active.kind === 'typed' && !S.nb.typed.some(t => t.id === S.active.id)) S.active = null;
    updatePageHeight(); requestDraw(); saveNb();
    $('hint').hidden = !!(S.nb.strokes.length || S.nb.typed.length);
    // the assistant reads only when it is open, and waits for a pause in the writing
    clearTimeout(paneT); clearTimeout(inlineT);
    if (S.settings.assist) { paneT = setTimeout(renderPane, fromStroke ? 700 : quick ? 200 : 60); inlineT = setTimeout(refreshInline, fromStroke ? 900 : 300); }
    else if (inlineResults.length) { inlineResults = []; }
    renderTyped();
  }

  // ---------- text notes: write in cursive (iPad turns it into text with Scribble) or type ----------
  let noteEd = null;   // { el, note, x, y }
  const noteAt = p => S.nb.notes.find(n => p[0] > n.x - 8 && p[0] < n.x + (n.w || 320) + 8 && p[1] > n.y - 8 && p[1] < n.y + 44);
  function editNote(note, p) {
    closeNoteEditor(true);
    const x = note ? note.x : Math.max(8, p[0] - 6), y = note ? note.y : Math.max(4, p[1] - 22);
    const ta = document.createElement('textarea');
    ta.className = 'noteed'; ta.rows = 1; ta.value = note ? note.text : '';
    ta.placeholder = 'Write here in cursive with Apple Pencil, or type';
    ta.setAttribute('autocapitalize', 'sentences'); ta.spellcheck = true;
    ta.style.left = x + 'px'; ta.style.top = y + 'px'; ta.style.width = Math.max(220, Math.min(620, W - x - 16)) + 'px';
    const grow = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
    ta.addEventListener('input', grow);
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); closeNoteEditor(true); } else if (e.key === 'Escape') { e.preventDefault(); closeNoteEditor(false); } });
    ta.addEventListener('blur', () => setTimeout(() => { if (noteEd && noteEd.el === ta) closeNoteEditor(true); }, 150));
    noteEd = { el: ta, note, x, y };
    renderTyped(); grow();
    setTimeout(() => ta.focus(), 0);
  }
  function closeNoteEditor(save) {
    if (!noteEd) return;
    const { el, note, x, y } = noteEd; noteEd = null;
    const text = el.value.replace(/\s+/g, ' ').trim();
    if (save && text !== (note ? note.text : '')) {
      commit();
      if (note) S.nb.notes = text ? S.nb.notes.map(n => n.id === note.id ? Object.assign({}, n, { text }) : n) : S.nb.notes.filter(n => n.id !== note.id);
      else if (text) S.nb.notes = S.nb.notes.concat([{ id: newId(), x, y, w: Math.max(220, Math.min(620, W - x - 16)), text }]);
      changed();
    } else renderTyped();
  }

  // ---------- typed math + inline answers ----------
  function renderTyped() {
    const frag = document.createDocumentFragment();
    for (const t of S.nb.typed) {
      const d = document.createElement('div');
      d.className = 'tmath' + (S.active && S.active.kind === 'typed' && S.active.id === t.id ? ' sel' : '');
      d.style.left = t.x + 'px'; d.style.top = t.y + 'px';
      d.style.fontSize = Math.max(16, Math.min(60, t.h / (/\\frac|\\int|\\sqrt/.test(t.tex) ? 2.3 : 1.25))) + 'px';
      kt(d, t.tex, { displayMode: false });
      d.addEventListener('click', () => { S.active = { kind: 'typed', id: t.id }; renderTyped(); requestDraw(); openAssist(); });
      frag.appendChild(d);
    }
    for (const r of inlineResults) {
      const d = document.createElement('div'); d.className = 'iresult';
      d.style.left = r.x + 'px'; d.style.top = r.y + 'px'; d.style.fontSize = r.size + 'px';
      kt(d, r.tex, { displayMode: false }); frag.appendChild(d);
    }
    for (const n of S.nb.notes) {
      if (noteEd && noteEd.note && noteEd.note.id === n.id) continue;
      const d = document.createElement('div'); d.className = 'tnote';
      d.style.left = n.x + 'px'; d.style.top = n.y + 'px'; if (n.w) d.style.width = n.w + 'px';
      d.textContent = n.text;
      d.addEventListener('click', () => editNote(n));
      frag.appendChild(d);
    }
    if (noteEd) frag.appendChild(noteEd.el);
    typedEl.replaceChildren(frag);
    const els = typedEl.querySelectorAll('.tmath');
    S.nb.typed.forEach((t, i) => { if (els[i]) t.w = els[i].offsetWidth; });
  }
  let inlineResults = [];
  function lines() { // rows + typed items, top to bottom, with parsed content
    const out = rows.map(r => ({ y: r.y0, row: r }));
    for (const t of S.nb.typed) out.push({ y: t.y, typed: t });
    return out.sort((a, b) => a.y - b.y);
  }
  function parsedOf(line) {
    if (line.row) { const rec = recognize(line.row.ids); return rec && rec.lay.parsed; }
    try { return LY.parseLine(LY.textToTokens(line.typed.text)); } catch (e) { return null; }
  }
  function scopeBefore(y) {
    const scope = {};
    for (const ln of lines()) {
      if (ln.y >= y) break;
      const p = parsedOf(ln); if (!p || !libsOK) continue;
      try { const an = SV.analyze(p, scope); if (an.assign) { const v = SV.realOf(math.evaluate(LY.toMath(p.sides[1]), Object.assign({}, scope))); if (isFinite(v)) scope[an.assign] = v; } } catch (e) { /* skip */ }
    }
    return scope;
  }
  function refreshInline() {
    if (!libsOK) return;
    const res = []; const scope = {};
    let budget = 40;
    for (const ln of lines()) {
      if (ln.row && budget-- <= 0) break;
      const p = parsedOf(ln); if (!p) continue;
      try {
        const an = SV.analyze(p, scope);
        if (an.assign) { const v = SV.realOf(math.evaluate(LY.toMath(p.sides[1]), Object.assign({}, scope))); if (isFinite(v)) scope[an.assign] = v; }
        if (an.inline) {
          const L = p.sides[0]; let tex = null;
          if (L.type === 'deriv' || L.type === 'int') { const r = SV.run(L.type === 'deriv' ? 'derivative' : 'integral', p, scope, an); if (!r.error) tex = r.answerTex; }
          else { const v = SV.realOf(math.evaluate(LY.toMath(L), Object.assign({}, scope))); if (isFinite(v)) tex = /\./.test(JSON.stringify(L)) && /"text":"[0-9]*\.[0-9]/.test(JSON.stringify(L)) ? SV.dec(v) : SV.numTex(v); }
          if (tex) {
            const r = ln.row || { x0: ln.typed.x, y0: ln.typed.y, x1: ln.typed.x + (ln.typed.w || 160), y1: ln.typed.y + ln.typed.h }, h = r.y1 - r.y0;
            const size = Math.max(18, Math.min(44, h * 0.62 / (/\\frac/.test(tex) ? 1.9 : 1)));
            res.push({ x: r.x1 + 12, y: (r.y0 + r.y1) / 2 - size * (/\\frac/.test(tex) ? 1.1 : 0.62), size, tex });
          }
        }
      } catch (e) { /* skip line */ }
    }
    inlineResults = res; renderTyped();
  }

  // ---------- Math Assistant pane ----------
  // Off by default: nothing is read or solved while you write. Tap a line with a finger, lasso → Math,
  // or the toolbar button opens it on that line; while open it follows the line after a pause.
  function setAssist(on) {
    S.settings.assist = !!on; saveSettings();
    $('nb').classList.toggle('noassist', !on); $('tAssist').setAttribute('aria-pressed', !!on);
    requestAnimationFrame(resize);
    if (on) { renderPane(); refreshInline(); } else { inlineResults = []; renderTyped(); }
  }
  function openAssist() { if (!S.settings.assist) setAssist(true); else renderPane(); }
  let cur = null; // {rec, tokens, parsed, tex, texIds, scope, an}
  function currentLine() {
    if (!S.active) return null;
    if (S.active.kind === 'typed') {
      const t = S.nb.typed.find(x => x.id === S.active.id); if (!t) return null;
      const tokens = LY.textToTokens(t.text);
      let parsed = null, error = null; try { parsed = LY.parseLine(tokens); } catch (e) { error = e.message; }
      return { typed: t, tokens, parsed, error, tex: t.tex, texIds: t.tex, y: t.y, where: 'Typed line' };
    }
    const ids = S.active.ids; if (!ids || !ids.length) return null;
    const rec = recognize(ids); if (!rec) return null;
    const map = strokeById(); const ys = ids.map(id => map.get(id)).filter(Boolean).map(s => bb(s).y0);
    return { rec, tokens: rec.lay.tokens, parsed: rec.lay.parsed, error: rec.lay.error, tex: rec.lay.tex, texIds: rec.lay.texIds, y: Math.min.apply(null, ys), where: S.active.kind === 'sel' ? 'Selection' : 'Line ' + (rows.findIndex(r => r.key === S.active.key) + 1) };
  }
  function renderPane() {
    const L = currentLine();
    cur = L;
    const pv = $('preview');
    $('typefix').hidden = true;
    if (!L || !L.tex) {
      pv.innerHTML = '<div class="empty">The typed version of the line you are writing shows here.</div>';
      ['perr', 'convRow', 'result', 'graph', 'moreRow', 'known'].forEach(id => { $(id).hidden = true; }); $('acts').innerHTML = ''; $('feat').innerHTML = ''; $('paneWhere').textContent = ''; return;
    }
    $('paneWhere').textContent = L.where;
    kt(pv, L.texIds);
    $('convRow').hidden = false;
    $('bInk2Math').hidden = !!L.typed;
    $('perr').hidden = !L.error;
    if (L.error) $('perr').textContent = 'Can’t compute yet: ' + L.error + (L.rec && L.rec.lay.source ? '. Type a fix, or rewrite the line.' : '. Tap a symbol above to fix it, or type a fix.');
    if (!libsOK) { $('perr').hidden = false; $('perr').textContent = 'The math libraries did not load (offline?). Recognition still works; solving needs them.'; }
    renderKnown(L);
    L.scope = scopeBefore(L.y);
    L.an = L.parsed && libsOK ? SV.analyze(L.parsed, L.scope) : { actions: [] };
    const acts = $('acts'); acts.innerHTML = '';
    if (!L.an.actions.some(a => a.id === S.action)) S.action = L.an.primary;
    for (const a of L.an.actions) {
      const b = document.createElement('button'); b.className = 'chip'; b.textContent = a.id === 'solve' && L.an.solveFor ? 'Solve for ' + L.an.solveFor : a.label;
      b.setAttribute('aria-pressed', a.id === S.action); b.addEventListener('click', () => { S.action = a.id; renderPane(); });
      acts.appendChild(b);
    }
    $('moreRow').hidden = !(L.parsed && libsOK && L.an.actions.length && L.an.kind !== 'check');
    runAction(L);
  }
  // "Known formula" card: name, subject, what each symbol means, when to use it (MI_Formulas library)
  const knownCache = new Map();
  function renderKnown(L) {
    const box = $('known'), FM = window.MI_Formulas;
    if (!FM || !libsOK) { box.hidden = true; return; }
    const text = PR.tokensToText(L.tokens || []).trim();
    let hits = knownCache.get(L.tex);
    if (!hits) { try { hits = FM.identify(L.parsed, text); } catch (e) { hits = []; } knownCache.set(L.tex, hits); if (knownCache.size > 100) knownCache.delete(knownCache.keys().next().value); }
    box.hidden = !hits.length; box.innerHTML = '';
    for (const h of hits.slice(0, 2)) {
      const f = h.formula, d = document.createElement('div'); d.className = 'known-card';
      d.innerHTML = '<div class="eyebrow"><span class="blue-dot"></span>Known formula · ' + esc(f.subject) + '</div><h4>' + esc(f.name) + '</h4><div class="kf"></div>' +
        '<dl>' + Object.entries(f.vars).map(([k, v]) => '<dt></dt><dd>' + esc(v) + '</dd>').join('') + '</dl><p class="note">' + esc(f.usage) + '</p>';
      kt(d.querySelector('.kf'), f.latex);
      const dts = d.querySelectorAll('dt'); Object.keys(f.vars).forEach((k, i) => kt(dts[i], LY.symTex(k), { displayMode: false }));
      box.appendChild(d);
    }
  }
  const resultCache = new Map();
  function runAction(L) {
    const box = $('result'), gw = $('graph');
    if (!L.parsed || !S.action || !libsOK) { box.hidden = true; gw.hidden = true; $('feat').innerHTML = ''; return; }
    const key = L.tex + '|' + S.action + '|' + JSON.stringify(L.scope);
    let r = resultCache.get(key);
    if (!r) { r = SV.run(S.action, L.parsed, L.scope, L.an); resultCache.set(key, r); if (resultCache.size > 80) resultCache.delete(resultCache.keys().next().value); }
    box.hidden = false; box.innerHTML = '';
    const h = document.createElement('h3'); h.textContent = r.title || ''; box.appendChild(h);
    if (r.error) { const p = document.createElement('p'); p.className = 'err'; p.textContent = 'Could not do that: ' + r.error; box.appendChild(p); }
    else if (r.answerTex) {
      const a = document.createElement('div'); a.className = 'answer';
      kt(a, (r.prefixTex ? r.prefixTex + ' ' : '') + r.answerTex); box.appendChild(a);
      if (L.an.assign && isFinite(r.value)) { const n = document.createElement('p'); n.className = 'note'; n.textContent = L.an.assign + ' is now ' + SV.dec(r.value) + ' for the lines below.'; box.appendChild(n); }
    }
    if (r.note) { const n = document.createElement('p'); n.className = 'note'; n.textContent = r.note; box.appendChild(n); }
    if (r.steps && r.steps.length) {
      const ol = document.createElement('ol'); ol.className = 'steps';
      for (const s of r.steps) { const li = document.createElement('li'); const sn = document.createElement('div'); sn.className = 'sn'; sn.textContent = s.note; const st = document.createElement('div'); st.className = 'st'; kt(st, s.tex); li.append(sn, st); ol.appendChild(li); }
      box.appendChild(ol);
    }
    let plot = r.plot;
    if (!plot && L.an.vars && L.an.vars.length === 1 && L.parsed.sides.length === 1 && L.parsed.sides[0].type !== 'int') { try { plot = { v: L.an.vars[0], curves: [{ str: LY.toMath(L.parsed.sides[0]), label: 'f' }] }; } catch (e) { plot = null; } }
    if (!plot && S.action === 'solve' && L.parsed.sides.length === 2 && L.an.vars.length === 1) { try { const [A, B] = L.parsed.sides; const bConst = !LY.freeVars(B).size; plot = { v: L.an.vars[0], curves: bConst ? [{ str: '(' + LY.toMath(A) + ') - (' + LY.toMath(B) + ')', label: 'f' }] : [{ str: LY.toMath(A), label: 'left' }, { str: LY.toMath(B), label: 'right' }] }; } catch (e) { plot = null; } }
    if (plot) { gw.hidden = false; graph.set(plot, L.scope, r.roots); } else { gw.hidden = true; $('feat').innerHTML = ''; }
  }

  // correction popover
  const LTEX = { 'π': '\\pi', '√': '\\sqrt{\\;}', '∫': '\\int', '·': '\\cdot', '×': '\\times', '÷': '\\div', 'θ': '\\theta', '.': '.', ',': ',', '-': '-', '=': '=', '+': '+', '(': '(', ')': ')', '/': '/' };
  Object.keys(GL.GREEK).forEach(g => { if (!LTEX[g]) LTEX[g] = '\\' + GL.GREEK[g]; });
  const labTex = l => LTEX[l] || l;
  function openFix(sym, rect, onPick, extra) {
    const pop = $('pop');
    const seen = new Set(), list = [];
    for (const c of sym.cands || []) if (!seen.has(c.label)) { seen.add(c.label); list.push(c.label); }
    for (const l of ['1', '7', '2', 'z', 'x', '+', 't', '4', '9', 'g', '5', 's', '0', 'o', '-', '=', '(', ')']) { if (list.length >= 12) break; if (!seen.has(l) && (GL.G[l] || l === 'o')) { seen.add(l); list.push(l === 'o' ? '0' : l); } }
    pop.innerHTML = '<p class="lbl">It reads this as <b>' + esc(sym.label || '?') + '</b>. Pick what you meant:</p><div class="cands"></div><details style="margin-top:8px"><summary class="note">All symbols</summary><div class="cands" id="allc" style="margin-top:6px"></div></details><div class="row"></div>';
    const box = pop.querySelector('.cands'), all = pop.querySelector('#allc'), row = pop.querySelector('.row');
    const add = (host, l) => { const b = document.createElement('button'); kt(b, labTex(l), { displayMode: false }); b.setAttribute('aria-label', l); b.addEventListener('click', () => { closePop(); onPick(l); }); host.appendChild(b); };
    list.slice(0, 12).forEach(l => add(box, l));
    R.labels().concat(['i', '÷', '·', ',', '.']).filter((l, i, a) => a.indexOf(l) === i).forEach(l => add(all, l));
    (extra || []).forEach(x => { const b = document.createElement('button'); b.className = 'btn'; b.textContent = x.label; b.addEventListener('click', () => { closePop(); x.fn(); }); row.appendChild(b); });
    const cancel = document.createElement('button'); cancel.className = 'btn ghost'; cancel.textContent = 'Cancel'; cancel.addEventListener('click', closePop); row.appendChild(cancel);
    pop.hidden = false;
    const pw = pop.offsetWidth, ph = pop.offsetHeight;
    let x = Math.min(window.innerWidth - pw - 8, Math.max(8, rect.left + rect.width / 2 - pw / 2));
    let y = rect.bottom + 10; if (y + ph > window.innerHeight - 8) y = Math.max(8, rect.top - ph - 10);
    pop.style.left = x + 'px'; pop.style.top = y + 'px';
  }
  function closePop() { $('pop').hidden = true; document.querySelectorAll('.pick').forEach(e => e.classList.remove('pick')); }
  document.addEventListener('pointerdown', e => { if (!$('pop').hidden && !e.target.closest('#pop') && !e.target.closest('[class*="sid-"]')) closePop(); }, true);

  function learnFrom(strokes, label) {
    if (!S.settings.learn || !GL.G[label]) return;
    const ss = strokes.filter(s => s.pts.length > 1 || strokes.length === 1);
    if (!ss.length) return;
    addSample(label, ss.map(s => s.pts));
  }
  function applyFix(ids, label, strokes, ov) {
    ov = ov || S.nb.ov;
    if (ov === S.nb.ov) commit();
    ov.groups = ov.groups.filter(g => !g.ids.some(id => ids.includes(id)));
    ov.groups.push({ ids: ids.slice(), label });
    if (strokes) learnFrom(strokes, label);
    groupCache.clear(); rowCache.clear(); resultCache.clear(); clearSel();
    if (ov === S.nb.ov) { changed(); toast('Fixed' + (S.settings.learn && GL.G[label] ? ' — and learned from it' : '')); }
  }
  function previewTap(e, getRec, ov, after) {
    const el = e.target.closest('[class*="sid-"]'); if (!el) return;
    const cls = Array.from(el.classList).find(c => c.startsWith('sid-')); if (!cls) return;
    const keys = cls.slice(4).split('-');
    const rec = getRec(); if (!rec) return;
    document.querySelectorAll('.pick').forEach(x => x.classList.remove('pick')); el.classList.add('pick');
    const rect = el.getBoundingClientRect();
    const map = new Map(rec.seg.symbols.flatMap(s => s.strokes.map(st => [st.id, st])));
    if (keys.length > 1) {
      const syms = keys.map(k => rec.symByKey.get(k)).filter(Boolean);
      openFix({ label: syms.map(s => s.label).join(''), cands: [] }, rect, () => { }, [{ label: 'Read as separate letters', fn: () => { if (ov === S.nb.ov) commit(); ov.noFn.push.apply(ov.noFn, keys); rowCache.clear(); after(); } }]);
      $('pop').querySelector('.cands').innerHTML = '<p class="note" style="grid-column:1/-1">This was read as a function name.</p>';
      return;
    }
    const sym = rec.symByKey.get(keys[0]); if (!sym) return;
    const strokes = sym.ids.map(id => map.get(id)).filter(Boolean).map(st => ({ id: st.id, pts: st.pts }));
    openFix(sym, rect, label => { applyFix(sym.ids, label, strokes, ov); after(); }, [{ label: 'Erase it', fn: () => { if (ov === S.nb.ov) { commit(); S.nb.strokes = S.nb.strokes.filter(s => !sym.ids.includes(s.id)); changed(); } else after(sym.ids); } }]);
  }
  $('preview').addEventListener('click', e => previewTap(e, () => cur && cur.rec, S.nb.ov, () => changed()));

  // pane buttons
  $('bInk2Math').addEventListener('click', () => {
    const L = currentLine(); if (!L || L.typed || !L.rec) return;
    if (!L.tokens.length) { toast('This line uses notation the solver can’t store yet — type a fix first'); return; }
    commit();
    const map = strokeById();
    const bs = L.rec.ids.map(id => map.get(id)).filter(Boolean).map(bb); const b = unionBB(bs);
    const t = { id: newId(), x: b.x0, y: b.y0, h: Math.max(28, b.h), tex: L.tex, text: PR.tokensToText(L.tokens) };
    const kill = new Set(L.rec.ids);
    S.nb.strokes = S.nb.strokes.filter(s => !kill.has(s.id));
    S.nb.typed.push(t);
    S.active = { kind: 'typed', id: t.id };
    changed(); toast('Converted to typed math');
  });
  $('bCopyTex').addEventListener('click', () => { if (cur) copy(cur.tex, 'LaTeX'); });
  $('bCopyML').addEventListener('click', () => { if (!cur || !window.katex) return; const s = katex.renderToString(cur.tex, { output: 'mathml', throwOnError: false }); const m = s.match(/<math[\s\S]*<\/math>/); copy(m ? m[0] : s, 'MathML'); });
  $('bType').addEventListener('click', () => { if (!cur) return; $('typefix').hidden = false; const i = $('typeIn'); i.value = PR.tokensToText(cur.tokens).trim(); i.focus(); });
  function useTyped() {
    const text = $('typeIn').value.trim(); if (!text) return;
    let toks; try { toks = LY.textToTokens(text); LY.parseLine(toks); } catch (e) { toast('That did not parse: ' + e.message); return; }
    const tex = LY.toTex(toks, false);
    commit();
    if (cur && cur.typed) { const t = S.nb.typed.find(x => x.id === cur.typed.id); if (t) { t.text = text; t.tex = tex; } }
    else if (cur && cur.rec) {
      const map = strokeById(); const b = unionBB(cur.rec.ids.map(id => map.get(id)).filter(Boolean).map(bb));
      const t = { id: newId(), x: b.x0, y: b.y0, h: Math.max(28, b.h), tex, text };
      const kill = new Set(cur.rec.ids); S.nb.strokes = S.nb.strokes.filter(s => !kill.has(s.id)); S.nb.typed.push(t); S.active = { kind: 'typed', id: t.id };
    }
    resultCache.clear(); changed();
  }
  $('typeGo').addEventListener('click', useTyped);
  $('typeIn').addEventListener('keydown', e => { if (e.key === 'Enter') useTyped(); });
  $('bSimilar').addEventListener('click', () => {
    if (!cur) return;
    const p = PR.similar(cur.tokens);
    if (!p) { toast('Could not make variations of this one'); return; }
    PRS.mode = 'alg'; PRS.topic = 'similar'; PRS.base = cur.tokens; setView('pr'); showProblem(p);
  });

  // ---------- graph ----------
  function Graph(wrap, canvas) {
    this.wrap = wrap; this.cv = canvas; this.view = { x0: -10, x1: 10, y0: -7, y1: 7 }; this.curves = [];
    let drag = null;
    canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, v: Object.assign({}, this.view) }; try { canvas.setPointerCapture(e.pointerId); } catch (x) { /* */ } });
    canvas.addEventListener('pointermove', e => {
      if (!drag) return;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      const dx = (e.clientX - drag.x) / w * (drag.v.x1 - drag.v.x0), dy = (e.clientY - drag.y) / h * (drag.v.y1 - drag.v.y0);
      this.view = { x0: drag.v.x0 - dx, x1: drag.v.x1 - dx, y0: drag.v.y0 + dy, y1: drag.v.y1 + dy }; this.draw();
    });
    const up = () => { if (drag) { drag = null; this.features(); } };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    $('gIn').addEventListener('click', () => this.zoom(0.6)); $('gOut').addEventListener('click', () => this.zoom(1.6)); $('gFit').addEventListener('click', () => { this.fit(); this.draw(); this.features(); });
    new ResizeObserver(() => this.resize()).observe(wrap);
  }
  Graph.prototype.resize = function () { const w = this.cv.clientWidth, h = this.cv.clientHeight; if (!w) return; this.cv.width = Math.round(w * DPR); this.cv.height = Math.round(h * DPR); this.draw(); };
  Graph.prototype.zoom = function (k) { const v = this.view, cx = (v.x0 + v.x1) / 2, cy = (v.y0 + v.y1) / 2; this.view = { x0: cx + (v.x0 - cx) * k, x1: cx + (v.x1 - cx) * k, y0: cy + (v.y0 - cy) * k, y1: cy + (v.y1 - cy) * k }; this.draw(); this.features(); };
  Graph.prototype.set = function (plot, scope, roots) {
    this.v = plot.v; this.shade = plot.shade || null; this.roots = roots || null;
    this.curves = plot.curves.map(c => { try { return { f: SV.compile(c.str, plot.v, scope || {}), label: c.label }; } catch (e) { return null; } }).filter(Boolean);
    this.fit(); this.resize(); this.features();
  };
  Graph.prototype.fit = function () {
    // frame the interesting part: roots, crossings and turning points
    const xs = [].concat(this.roots || [], this.shade || []).filter(isFinite);
    if (this.curves.length === 1) {
      const f = this.curves[0].f;
      SV.findRoots(f, -12, 12, 600).forEach(x => xs.push(x));
      SV.findExtrema(f, -12, 12, 400).forEach(e => xs.push(e.x));
    } else if (this.curves.length === 2) {
      const a = this.curves[0].f, b = this.curves[1].f;
      SV.findRoots(x => a(x) - b(x), -12, 12, 600).forEach(x => xs.push(x));
    }
    let x0 = -10, x1 = 10;
    const pts = xs.filter(x => Math.abs(x) < 1e4);
    if (pts.length) {
      let lo = Math.min.apply(null, pts), hi = Math.max.apply(null, pts);
      if (lo > 0 && lo < 15) lo = 0; if (hi < 0 && hi > -15) hi = 0;
      const pad = Math.max(2, (hi - lo) * 0.3);
      x0 = lo - pad; x1 = hi + pad;
    }
    const ys = [];
    for (const c of this.curves) for (let i = 0; i <= 240; i++) { const y = c.f(x0 + (x1 - x0) * i / 240); if (isFinite(y)) ys.push(y); }
    ys.sort((a, b) => a - b);
    let y0 = -5, y1 = 5;
    if (ys.length > 4) { y0 = ys[Math.floor(ys.length * 0.03)]; y1 = ys[Math.floor(ys.length * 0.97)]; }
    if (y1 - y0 < 1e-6) { y0 -= 1; y1 += 1; }
    const pad = (y1 - y0) * 0.15; y0 -= pad; y1 += pad;
    if (y0 > 0 && y0 < (y1 - y0) * 0.6) y0 = -(y1 - y0) * 0.08;
    if (y1 < 0 && -y1 < (y1 - y0) * 0.6) y1 = (y1 - y0) * 0.08;
    this.view = { x0, x1, y0, y1 };
  };
  function niceStep(span) { const raw = span / 8, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; }
  Graph.prototype.draw = function () {
    const cv = this.cv, ctx = cv.getContext('2d'), w = cv.clientWidth, h = cv.clientHeight, v = this.view;
    if (!w) return;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.clearRect(0, 0, w, h);
    const X = x => (x - v.x0) / (v.x1 - v.x0) * w, Y = y => h - (y - v.y0) / (v.y1 - v.y0) * h;
    const sx = niceStep(v.x1 - v.x0), sy = niceStep(v.y1 - v.y0);
    ctx.lineWidth = 1; ctx.strokeStyle = css('--grid'); ctx.fillStyle = css('--muted'); ctx.font = '11px "IBM Plex Mono", ui-monospace, monospace';
    for (let x = Math.ceil(v.x0 / sx) * sx; x <= v.x1; x += sx) { ctx.beginPath(); ctx.moveTo(X(x), 0); ctx.lineTo(X(x), h); ctx.stroke(); if (w > 260 && Math.abs(x) > sx / 2) ctx.fillText(+x.toPrecision(6) + '', X(x) + 3, Math.min(h - 4, Math.max(14, Y(0) + 14))); }
    for (let y = Math.ceil(v.y0 / sy) * sy; y <= v.y1; y += sy) { ctx.beginPath(); ctx.moveTo(0, Y(y)); ctx.lineTo(w, Y(y)); ctx.stroke(); if (Math.abs(y) > sy / 2) ctx.fillText(+y.toPrecision(6) + '', Math.min(w - 30, Math.max(3, X(0) + 4)), Y(y) - 3); }
    ctx.strokeStyle = css('--muted'); ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, Y(0)); ctx.lineTo(w, Y(0)); ctx.moveTo(X(0), 0); ctx.lineTo(X(0), h); ctx.stroke();
    if (this.shade && this.curves[0]) {
      const [a, b] = this.shade, f = this.curves[0].f;
      ctx.fillStyle = css('--accent-soft'); ctx.beginPath(); ctx.moveTo(X(a), Y(0));
      for (let i = 0; i <= 120; i++) { const x = a + (b - a) * i / 120, y = f(x); ctx.lineTo(X(x), Y(isFinite(y) ? y : 0)); }
      ctx.lineTo(X(b), Y(0)); ctx.closePath(); ctx.fill();
    }
    const cols = [css('--ink'), css('--accent'), css('--green')];
    this.curves.forEach((c, k) => {
      ctx.strokeStyle = cols[k % 3]; ctx.lineWidth = 2.4; ctx.beginPath();
      let pen = false, py = null;
      const n = Math.max(200, Math.round(w * 1.5));
      for (let i = 0; i <= n; i++) {
        const x = v.x0 + (v.x1 - v.x0) * i / n, y = c.f(x);
        if (!isFinite(y) || (py !== null && Math.abs(Y(y) - Y(py)) > h * 1.5)) { pen = false; py = isFinite(y) ? y : null; continue; }
        if (!pen) { ctx.moveTo(X(x), Y(y)); pen = true; } else ctx.lineTo(X(x), Y(y));
        py = y;
      }
      ctx.stroke();
    });
    for (const p of this.pts || []) {
      if (p.x < v.x0 || p.x > v.x1 || p.y < v.y0 || p.y > v.y1) continue;
      ctx.fillStyle = css('--card'); ctx.strokeStyle = css('--accent'); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), 4.5, 0, 7); ctx.fill(); ctx.stroke();
    }
  };
  Graph.prototype.features = function () {
    const v = this.view, out = [], pts = [];
    const f = SV.dec;
    if (this.curves.length === 2) {
      const a = this.curves[0].f, b = this.curves[1].f;
      const xs = SV.findRoots(x => a(x) - b(x), v.x0, v.x1, 1200).slice(0, 6);
      xs.forEach(x => pts.push({ x, y: a(x) }));
      out.push('<span><b>Crossings</b> ' + (xs.length ? xs.map(x => 'x = ' + f(x)).join(', ') : 'none in view') + '</span>');
    } else if (this.curves.length) {
      const c = this.curves[0].f;
      const z = SV.findRoots(c, v.x0, v.x1, 1200).slice(0, 6);
      z.forEach(x => pts.push({ x, y: 0 }));
      out.push('<span><b>Zeros</b> ' + (z.length ? z.map(x => f(x)).join(', ') : 'none in view') + '</span>');
      const y0 = c(0); if (isFinite(y0)) { pts.push({ x: 0, y: y0 }); out.push('<span><b>y-intercept</b> ' + f(y0) + '</span>'); }
      const ex = SV.findExtrema(c, v.x0, v.x1).slice(0, 4);
      ex.forEach(e => { pts.push(e); out.push('<span><b>' + (e.kind === 'min' ? 'Min' : 'Max') + '</b> (' + f(e.x) + ', ' + f(e.y) + ')</span>'); });
    }
    this.pts = pts; this.draw();
    $('feat').innerHTML = out.join('');
  };
  const graph = new Graph($('graph'), $('cvGraph'));

  // ---------- toolbar ----------
  function setTool(t) { S.tool = t; ['Pen', 'Eraser', 'Lasso', 'Text'].forEach(n => $('t' + n).setAttribute('aria-pressed', t === n.toLowerCase())); if (t !== 'lasso') { clearSel(); requestDraw(); } }
  $('tPen').addEventListener('click', () => setTool('pen'));
  $('tEraser').addEventListener('click', () => setTool('eraser'));
  $('tLasso').addEventListener('click', () => setTool('lasso'));
  $('tText').addEventListener('click', () => setTool('text'));
  $('tUndo').addEventListener('click', undo); $('tRedo').addEventListener('click', redo);
  $('tClear').addEventListener('click', () => {
    if (!S.nb.strokes.length && !S.nb.typed.length && !S.nb.notes.length) return;
    commit(); closeNoteEditor(false); S.nb.strokes = []; S.nb.typed = []; S.nb.notes = []; S.nb.ov = { groups: [], noFn: [] }; S.active = null; inlineResults = []; changed(); toast('Page cleared — Undo brings it back');
  });
  $('tPencil').addEventListener('click', () => { S.settings.pencilOnly = !S.settings.pencilOnly; S.settings.pencilAsked = true; saveSettings(); applyPencilMode(); toast(S.settings.pencilOnly ? 'Only Apple Pencil draws; fingers scroll' : 'Fingers draw too; scroll with two fingers'); });
  document.addEventListener('keydown', e => {
    if (e.target.closest('input,textarea')) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (S.view === 'nb' && !e.metaKey && !e.ctrlKey) { if (e.key === 'p') setTool('pen'); if (e.key === 'e') setTool('eraser'); if (e.key === 'l') setTool('lasso'); }
  });

  // ---------- views ----------
  function setView(v) {
    S.view = v;
    ['nb', 'pr', 'tr'].forEach(x => { $(x).hidden = x !== v; $('tab-' + x).setAttribute('aria-selected', x === v); });
    $('nbTools').style.visibility = v === 'nb' ? 'visible' : 'hidden';
    if (location.hash !== '#' + ({ nb: 'notebook', pr: 'practice', tr: 'train' })[v]) try { history.replaceState(null, '', '#' + ({ nb: 'notebook', pr: 'practice', tr: 'train' })[v]); } catch (e) { /* sandboxed */ }
    closePop();
    requestAnimationFrame(resize);
    if (v === 'pr' && !PRS.problem && !PRS.task) nextProblem();
    if (v === 'tr') renderTrain();
  }
  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));

  // ---------- practice ----------
  // Algebra: one-answer drill problems. Derive / Recall / Apply: subject packs (or an equation from McGinn's Desk),
  // written over several lines and graded on the steps, not only the answer.
  const FM = window.MI_Formulas;
  const MODES = [{ id: 'alg', name: 'Algebra' }, { id: 'derive', name: 'Derive' }, { id: 'recall', name: 'Recall' }, { id: 'apply', name: 'Apply' }];
  const PRS = Object.assign({ mode: 'alg', subject: '', pick: '', topic: 'linear', level: 1, problem: null, strokes: [], ov: { groups: [], noFn: [] }, rec: null, answered: false, base: null },
    store.get('practice', {}), { problem: null, task: null, desk: null, strokes: [], notes: [], rec: null, lines: [], lineY: [], lineCache: new Map() });
  if (!MODES.some(m => m.id === PRS.mode)) PRS.mode = 'alg';
  const sci = () => PRS.mode !== 'alg';
  const LINE = 64;   // ruled line spacing on the working pad
  const cvPad = $('cvPad'), cvPadLive = $('cvPadLive');
  function padResize() { if (S.view !== 'pr') return; const w = cvPad.clientWidth, h = cvPad.clientHeight; [cvPad, cvPadLive].forEach(c => sizeCanvas(c, w, h)); drawPad(); }
  function drawPad() {
    const ctx = cvPad.getContext('2d'), w = cvPad.clientWidth, h = cvPad.clientHeight;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = css('--grid2'); ctx.setLineDash([4, 6]); ctx.beginPath();
    if (sci()) for (let y = LINE; y < h - 8; y += LINE) { ctx.moveTo(20, y); ctx.lineTo(w - 20, y); }
    else { ctx.moveTo(20, h * 0.66); ctx.lineTo(w - 20, h * 0.66); }
    ctx.stroke(); ctx.setLineDash([]);
    for (const s of PRS.strokes) drawStroke(ctx, s, css('--ink'), 0);
    $('pHint').hidden = PRS.strokes.length > 0 || PRS.notes.length > 0;
  }
  attachInk(cvPadLive, {
    live: cvPadLive, tool: () => 'pen', pencilOnly: true,
    onStroke(s) {
      if (scratchPad(PRS, s)) { padChanged(); return; }
      PRS.strokes.push(s); PRS.redo = []; padChanged();
    },
    onUndo() { const s = PRS.strokes.pop(); if (s) { (PRS.redo = PRS.redo || []).push(s); padChanged(); } },
    onRedo() { const s = PRS.redo && PRS.redo.pop(); if (s) { PRS.strokes.push(s); padChanged(); } }
  });
  function scratchPad(st, s) {
    if (!S.settings.scratch) return false;
    const b = bb(s); if (b.w < 24 || s.pts.length < 12) return false;
    let rev = 0, dir = 0, acc = 0, len = 0;
    for (let i = 1; i < s.pts.length; i++) { const dx = s.pts[i][0] - s.pts[i - 1][0]; len += Math.hypot(dx, s.pts[i][1] - s.pts[i - 1][1]); if (Math.abs(dx) < 0.4) continue; const d = Math.sign(dx); if (dir && d !== dir) { if (acc > b.w * 0.3) rev++; acc = 0; } dir = d; acc += Math.abs(dx); }
    if (rev < 4 || len < 3.2 * b.w || b.h > 1.3 * b.w) return false;
    const before = st.strokes.length;
    st.strokes = st.strokes.filter(t => t.pts.filter(q => q[0] > b.x0 - 6 && q[0] < b.x1 + 6 && q[1] > b.y0 - 8 && q[1] < b.y1 + 8).length < 0.5 * t.pts.length);
    return st.strokes.length !== before;
  }
  function padChanged() {
    drawPad();
    const ids = new Set(PRS.strokes.map(s => s.id));
    PRS.ov.groups = PRS.ov.groups.filter(g => g.ids.every(id => ids.has(id)));
    const el = $('pRead'); el.innerHTML = '';
    if (!sci()) {
      PRS.lines = [];
      PRS.rec = PRS.strokes.length ? recognizeStrokes(PRS.strokes, PRS.ov) : null;
      if (!PRS.rec) el.innerHTML = '<span class="empty">—</span>'; else kt(el, PRS.rec.lay.texIds, { displayMode: false });
      return;
    }
    // one recognised line per written line
    const byId = new Map(PRS.strokes.map(s => [s.id, s]));
    const vocab = new Set(PRS.vocab || []);
    PRS.lines = rowsOf(PRS.strokes).map(r => {
      const ck = r.key + '#' + vocab.size;
      let rec = PRS.lineCache.get(ck);
      if (!rec) { rec = recognizeStrokes(r.ids.map(id => byId.get(id)), PRS.ov, PRS.vocab ? { vocab, labels: LY.labelsOfVars(vocab) } : null); PRS.lineCache.set(ck, rec); }
      const p = rec && rec.lay.parsed;
      if (p) (p.clauses || [p]).forEach(c => { if (c.sides && c.sides[0] && c.sides[0].type === 'sym' && c.sides.length === 2 && /let|define|where|set/i.test(c.lead || p.lead || '')) vocab.add(c.sides[0].name); });
      return rec;
    }).filter(Boolean);
    PRS.lineY = rowsOf(PRS.strokes).map(r => r.y0);
    PRS.rec = PRS.lines[0] || null;
    renderPadNotes();
    if (!PRS.lines.length) { el.innerHTML = '<span class="empty">—</span>'; return; }
    PRS.lines.forEach((rec, i) => { const d = document.createElement('div'); d.className = 'rline'; d.dataset.i = i; kt(d, rec.lay.texIds, { displayMode: false }); el.appendChild(d); });
  }
  $('pRead').addEventListener('click', e => {
    const ln = e.target.closest('.rline');
    previewTap(e, () => ln ? PRS.lines[+ln.dataset.i] : PRS.rec, PRS.ov, (erase) => { if (erase) PRS.strokes = PRS.strokes.filter(s => !erase.includes(s.id)); PRS.lineCache.clear(); padChanged(); });
  });
  $('pUndo').addEventListener('click', () => { const s = PRS.strokes.pop(); if (s) (PRS.redo = PRS.redo || []).push(s); padChanged(); });
  $('pClear').addEventListener('click', () => { PRS.strokes = []; PRS.notes = []; PRS.ov = { groups: [], noFn: [] }; PRS.lineCache.clear(); padChanged(); });
  // text lines on the pad: reasons in words ("since the flow is laminar"), written in cursive or typed
  function renderPadNotes() {
    const box = $('pNotes'); if (!box) return;
    const open = box.querySelector('textarea');
    box.querySelectorAll('.tnote').forEach(e => e.remove());
    for (const n of PRS.notes) {
      if (open && open.dataset.id === n.id) continue;
      const d = document.createElement('div'); d.className = 'tnote'; d.style.left = n.x + 'px'; d.style.top = n.y + 'px'; d.textContent = n.text;
      d.addEventListener('click', () => padNoteEdit(n)); box.appendChild(d);
    }
  }
  function padNoteEdit(note) {
    const box = $('pNotes'); box.querySelectorAll('textarea').forEach(t => t.blur());
    const rows = rowsOf(PRS.strokes), bottom = Math.max(LINE * 0.35, ...rows.map(r => r.y1), ...PRS.notes.map(n => n.y + 34));
    const x = note ? note.x : 24, y = note ? note.y : Math.round((Math.floor(bottom / LINE) + 1) * LINE - 34);
    const ta = document.createElement('textarea'); ta.className = 'noteed'; ta.rows = 1; ta.value = note ? note.text : '';
    ta.placeholder = 'Write a reason in cursive, or type'; ta.dataset.id = note ? note.id : '';
    ta.style.left = x + 'px'; ta.style.top = y + 'px'; ta.style.width = Math.max(220, cvPad.clientWidth - x - 120) + 'px';
    const done = save => {
      if (!ta.isConnected) return;
      const text = ta.value.replace(/\s+/g, ' ').trim(); ta.remove();
      if (save) {
        if (note) PRS.notes = text ? PRS.notes.map(n => n.id === note.id ? Object.assign({}, n, { text }) : n) : PRS.notes.filter(n => n.id !== note.id);
        else if (text) PRS.notes = PRS.notes.concat([{ id: 'n' + Date.now().toString(36), x, y, text }]);
      }
      renderPadNotes(); $('pHint').hidden = PRS.strokes.length > 0 || PRS.notes.length > 0;
    };
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); done(true); } else if (e.key === 'Escape') { e.preventDefault(); done(false); } });
    ta.addEventListener('blur', () => setTimeout(() => done(true), 150));
    box.appendChild(ta); renderPadNotes(); $('pHint').hidden = true;
    setTimeout(() => ta.focus(), 0);
  }
  $('pText').addEventListener('click', () => padNoteEdit(null));
  function savePr() { store.set('practice', { mode: PRS.mode, subject: PRS.subject, pick: PRS.pick, topic: PRS.topic, level: PRS.level }); }
  const chip = (label, on, fn, title) => { const b = document.createElement('button'); b.className = 'chip'; b.textContent = label; b.setAttribute('aria-pressed', !!on); if (title) b.title = title; b.addEventListener('click', fn); return b; };
  function renderTopics() {
    const m = $('pModes'); m.innerHTML = '';
    MODES.forEach(x => m.appendChild(chip(x.name, PRS.mode === x.id, () => { if (PRS.mode === x.id) return; PRS.mode = x.id; PRS.pick = ''; savePr(); nextProblem(); }, {
      alg: 'Solve and simplify: one answer', derive: 'Prove a result step by step', recall: 'Write a formula from its name', apply: 'Use a formula with numbers' }[x.id])));
    $('pAlg').hidden = sci(); $('pSci').hidden = !sci(); $('pText').hidden = !sci();
    $('pPad').classList.toggle('tall', sci());
    $('pHint').textContent = sci() ? 'Work line by line. Write words like “let”, “since”, “using”, or ∴ ∵ to give your reasons.' : 'Write your answer here. For two answers, separate them with a comma.';
    if (sci()) { renderSci(); return; }
    const t = $('pTopics'); t.innerHTML = '';
    const list = PR.TOPICS.concat(PRS.base ? [{ id: 'similar', name: 'Like my equation' }] : []);
    for (const tp of list) t.appendChild(chip(tp.name, PRS.topic === tp.id, () => { PRS.topic = tp.id; savePr(); nextProblem(); }));
    const l = $('pLevels'); l.innerHTML = '';
    ['Warm-up', 'Standard', 'Stretch'].forEach((n, i) => { const b = chip(n, PRS.level === i + 1, () => { PRS.level = i + 1; savePr(); nextProblem(); }); b.disabled = PRS.topic === 'similar'; l.appendChild(b); });
  }
  // the problems one mode can give for the chosen subject
  function sciPool(mode, subject) {
    mode = mode || PRS.mode; subject = subject === undefined ? PRS.subject : subject;
    if (subject === 'Saved' && PRS.desk) return mode === 'derive' ? [] : [PRS.desk];
    const inSub = x => !subject || x.subject === subject;
    if (mode === 'derive') return FM.DERIVATIONS.filter(inSub);
    return FM.LIBRARY.filter(f => inSub(f) && f.subject && !f.pattern && !f.identity && (mode === 'recall' || !Object.keys(f.vars).some(v => /vec|hat/.test(v))));
  }
  function renderSci() {
    const s = $('pSubjects'); s.innerHTML = '';
    const subs = [''].concat(FM.SUBJECTS).concat(PRS.desk ? ['Saved'] : []);
    subs.forEach(n => { if (n && !sciPool(PRS.mode, n).length) return; s.appendChild(chip(n === '' ? 'All' : n === 'Saved' ? 'My equation' : n, PRS.subject === n, () => { PRS.subject = n; PRS.pick = ''; savePr(); nextProblem(); })); });
    const sel = $('pPick'); sel.innerHTML = '';
    $('pPickLbl').textContent = PRS.mode === 'derive' ? 'Derivation' : 'Formula';
    const any = document.createElement('option'); any.value = ''; any.textContent = 'Any — pick one for me'; sel.appendChild(any);
    sciPool().forEach(x => { const o = document.createElement('option'); o.value = x.id; o.textContent = x.name + (PRS.subject ? '' : ' · ' + x.subject); sel.appendChild(o); });
    sel.value = PRS.pick && sciPool().some(x => x.id === PRS.pick) ? PRS.pick : '';
  }
  $('pPick').addEventListener('change', e => { PRS.pick = e.target.value; savePr(); nextProblem(); });
  function nextProblem() {
    if (!libsOK) { $('pQ').textContent = 'The math libraries did not load, so practice is unavailable offline.'; return; }
    if (sci()) { nextSci(); return; }
    let p = null;
    if (PRS.topic === 'similar' && PRS.base) p = PR.similar(PRS.base);
    if (!p) { if (PRS.topic === 'similar') PRS.topic = 'linear'; p = PR.generate(PRS.topic, PRS.level); }
    showProblem(p);
  }
  function showProblem(p) {
    renderTopics();
    PRS.problem = p; PRS.task = null; PRS.vocab = null; PRS.answered = false; PRS.strokes = []; PRS.notes = []; PRS.ov = { groups: [], noFn: [] }; PRS.lineCache.clear();
    $('pPrompt').textContent = p ? p.prompt : 'Practice';
    $('pQ').classList.remove('text'); $('pGiven').hidden = true;
    if (p) kt($('pQ'), p.tex);
    $('pFb').innerHTML = ''; padChanged(); renderStats();
  }
  const texOf = t => { try { return LY.toTex(LY.textToTokens(t)); } catch (e) { return '\\text{' + t + '}'; } };
  const plain = s => String(s).replace(/_\{?([^{}\s,]+)\}?/g, '$1').replace(/\\/g, '');
  function nextSci(item) {
    let pool = sciPool();
    if (!pool.length) { PRS.subject = ''; pool = sciPool(); }
    if (!item) item = (PRS.pick && pool.find(x => x.id === PRS.pick)) || null;
    let task = null;
    for (let tries = 0; !task && tries < 12; tries++) {
      const it = item || pool[Math.floor(Math.random() * pool.length)];
      if (!it) break;
      if (PRS.mode === 'derive') task = Object.assign({ kind: 'derive' }, it);
      else if (PRS.mode === 'recall') task = { kind: 'recall', formula: it, id: 'recall_' + it.id, name: it.name, subject: it.subject };
      else { task = FM.makeApply(it); if (task) task.name = it.name; }
      if (!task && item) { toast('That formula can’t make a numbers problem, so here it is to recall'); PRS.mode = 'recall'; savePr(); }
    }
    showTask(task);
  }
  function showTask(t) {
    renderTopics();
    PRS.task = t; PRS.vocab = t ? FM.vocabOf(t) : null; PRS.problem = null; PRS.answered = false; PRS.strokes = []; PRS.notes = []; PRS.ov = { groups: [], noFn: [] }; PRS.lineCache.clear();
    const q = $('pQ'), gv = $('pGiven'); q.classList.add('text'); q.innerHTML = ''; gv.innerHTML = ''; gv.hidden = !t;
    $('pFb').innerHTML = '';
    if (!t) { $('pPrompt').textContent = 'Practice'; q.textContent = 'Nothing to practise here yet.'; padChanged(); return; }
    $('pPrompt').textContent = ({ derive: 'Derive', recall: 'Recall', apply: 'Apply' })[t.kind] + ' · ' + (t.subject || '') + ' · ' + t.name;
    const block = (label, texs) => { const d = document.createElement('div'); d.className = 'gblock'; d.innerHTML = '<p class="lbl">' + esc(label) + '</p>'; texs.forEach(x => { const e = document.createElement('div'); e.className = 'gl'; kt(e, '\\displaystyle ' + x, { displayMode: false }); d.appendChild(e); }); gv.appendChild(d); };
    if (t.kind === 'derive') {
      q.textContent = t.prompt;
      block('Given', t.givens.map(texOf));
      block('Show that', [texOf(t.target)]);
    } else if (t.kind === 'recall') {
      const f = t.formula;
      q.textContent = 'Write ' + f.name + '.';
      const d = document.createElement('div'); d.className = 'gblock'; d.innerHTML = '<p class="lbl">Symbols</p>';
      Object.entries(f.vars).forEach(([k, v]) => { const e = document.createElement('div'); e.className = 'gl var'; const s = document.createElement('span'); kt(s, LY.symTex(k).trim(), { displayMode: false }); const m = document.createElement('span'); m.textContent = ' ' + v; e.append(s, m); d.appendChild(e); });
      gv.appendChild(d);
    } else {
      q.textContent = t.prompt;
      block('Given', t.givensTex);
      block('Find', [t.askTex]);
    }
    padChanged(); renderStats();
  }
  function stepsHtml(sol) {
    const box = document.createElement('div');
    if (sol.answerTex) { const a = document.createElement('div'); a.className = 'answer'; kt(a, (sol.prefixTex ? sol.prefixTex + ' ' : '') + sol.answerTex); box.appendChild(a); }
    if (sol.steps && sol.steps.length) { const ol = document.createElement('ol'); ol.className = 'steps'; for (const s of sol.steps) { const li = document.createElement('li'); const sn = document.createElement('div'); sn.className = 'sn'; sn.textContent = s.note; const st = document.createElement('div'); st.className = 'st'; kt(st, s.tex); li.append(sn, st); ol.appendChild(li); } box.appendChild(ol); }
    return box;
  }
  function record(ok, topic) {
    const t = S.stats.topics[topic] = S.stats.topics[topic] || { n: 0, ok: 0 };
    t.n++; if (ok) t.ok++;
    S.stats.streak = ok ? S.stats.streak + 1 : 0; S.stats.best = Math.max(S.stats.best, S.stats.streak);
    store.set('stats', S.stats); renderStats();
  }
  const taskTopic = t => ({ derive: 'Derive', recall: 'Recall', apply: 'Apply' })[t.kind] + ' · ' + (t.subject || 'General');
  function renderStats() {
    $('sStreak').textContent = S.stats.streak;
    let n = 0, ok = 0; Object.values(S.stats.topics).forEach(t => { n += t.n; ok += t.ok; });
    $('sAcc').textContent = n ? Math.round(100 * ok / n) + '%' : '–';
    const names = Object.fromEntries(PR.TOPICS.map(t => [t.id, t.name]).concat([['similar', 'Like mine']]));
    $('sBars').innerHTML = Object.keys(S.stats.topics).length ? Object.entries(S.stats.topics).map(([k, t]) => '<div class="b"><span>' + esc(names[k] || k) + '</span><span class="t"><i style="width:' + Math.round(100 * t.ok / Math.max(1, t.n)) + '%"></i></span><em>' + t.ok + '/' + t.n + '</em></div>').join('') : '<span class="note">Your results by topic show up here.</span>';
  }
  function parsedLines() {
    const items = PRS.lines.map((rec, i) => ({ y: PRS.lineY[i] || 0, p: (() => { try { return LY.parseLine(rec.lay.tokens); } catch (e) { return { error: e.message || String(e) }; } })() }))
      .concat(PRS.notes.map(n => ({ y: n.y, p: { sides: [], lead: n.text } })));
    return items.sort((a, b) => a.y - b.y).map(it => it.p);
  }
  function gradeTask() {
    const t = PRS.task, lines = parsedLines();
    if (t.kind === 'derive') return FM.gradeWork(t, lines);
    if (t.kind === 'apply') return FM.gradeApply(t, lines);
    return FM.gradeRecall(t.formula, lines);
  }
  function renderReport(g) {
    const box = document.createElement('div'); box.className = 'report';
    const head = document.createElement('div'); head.className = 'rhead';
    head.innerHTML = '<div class="grade g-' + g.grade + '"><b>' + g.grade + '</b><span>' + g.score + '/100</span></div>';
    const fb = document.createElement('ul'); fb.className = 'rfb'; g.feedback.forEach(x => { const li = document.createElement('li'); li.textContent = x; fb.appendChild(li); });
    head.appendChild(fb); box.appendChild(head);
    if (g.steps && g.steps.length) {
      const ol = document.createElement('ol'); ol.className = 'rsteps';
      g.steps.forEach(s => {
        const li = document.createElement('li'); li.className = s.ok === true ? 'ok' : s.ok === false ? 'no' : 'skip';
        const mk = document.createElement('span'); mk.className = 'mk'; mk.textContent = s.ok === true ? '✓' : s.ok === false ? '✗' : '–';
        const body = document.createElement('div');
        const ln = document.createElement('span'); ln.className = 'ln'; ln.textContent = 'line ' + (s.line + 1); body.appendChild(ln);
        if (s.tex) { const tx = document.createElement('div'); tx.className = 'st'; kt(tx, s.tex, { displayMode: false }); body.appendChild(tx); }
        if (s.note) { const nt = document.createElement('div'); nt.className = 'sn'; nt.textContent = s.note; body.appendChild(nt); }
        li.append(mk, body); ol.appendChild(li);
      });
      box.appendChild(ol);
    }
    if (g.milestones && g.milestones.length) {
      const d = document.createElement('div'); d.className = 'rms'; d.innerHTML = '<p class="lbl">Key steps</p>';
      g.milestones.forEach(m => { const e = document.createElement('div'); e.className = m.hit ? 'hit' : 'miss'; e.textContent = (m.hit ? '✓ ' : '○ ') + m.label; d.appendChild(e); });
      box.appendChild(d);
    }
    if (g.suggest && g.suggest.length) {
      const d = document.createElement('div'); d.className = 'rsug'; d.innerHTML = '<p class="lbl">Suggestions</p>';
      g.suggest.forEach(x => { const p = document.createElement('p'); p.textContent = x; d.appendChild(p); });
      box.appendChild(d);
    }
    return box;
  }
  $('pCheck').addEventListener('click', () => {
    const fb = $('pFb'); fb.innerHTML = '';
    if (sci()) {
      const t = PRS.task; if (!t) return;
      if (!PRS.lines.length && !PRS.notes.length) { fb.innerHTML = '<div class="fb no">Write your working on the pad first.</div>'; return; }
      let g; try { g = gradeTask(); } catch (e) { console.error(e); fb.innerHTML = '<div class="fb no">Couldn’t grade that: ' + esc(e.message || e) + '</div>'; return; }
      fb.appendChild(renderReport(g));
      if (!PRS.answered) record(g.score >= 70, taskTopic(t));
      PRS.answered = true; emitGrade(g);
      return;
    }
    const p = PRS.problem; if (!p) return;
    if (!PRS.rec) { fb.innerHTML = '<div class="fb no">Write an answer in the box first.</div>'; return; }
    const r = PR.check(p, PRS.rec.lay.tokens);
    const d = document.createElement('div');
    if (r.ok) { d.className = 'fb ok'; d.textContent = 'Correct.'; if (!PRS.answered) record(true, p.topic); }
    else {
      d.className = 'fb no';
      d.innerHTML = '<strong>' + (r.partial ? 'Almost.' : 'Not quite.') + '</strong> ' + esc(r.reason || 'Here is the worked answer. If the reader got your writing wrong, tap the symbol under “Reads as” to fix it and check again.');
      if (!r.reason || r.partial || !/could not read|Write an answer/.test(r.reason)) d.appendChild(stepsHtml(p.sol));
      if (!PRS.answered) record(false, p.topic);
    }
    PRS.answered = true; fb.appendChild(d);
    emitGrade({ score: r.ok ? 100 : r.partial ? 50 : 0, grade: r.ok ? 'A' : 'F', feedback: [r.ok ? 'Correct.' : (r.reason || 'Not quite.')], suggest: [], steps: [] });
  });
  $('pNext').addEventListener('click', nextProblem);
  function solutionHtml(t) {
    const box = document.createElement('div');
    const add = (label, tex) => { if (label) { const p = document.createElement('p'); p.className = 'sn'; p.textContent = label; box.appendChild(p); } if (tex) { const e = document.createElement('div'); e.className = 'answer'; kt(e, tex); box.appendChild(e); } };
    if (t.kind === 'derive') {
      add('Start from', t.givens.map(texOf).join(',\\quad '));
      t.milestones.forEach(m => add(m.label.replace(/^./, c => c.toUpperCase()), texOf(m.text)));
      add('Result', texOf(t.target));
      (t.hints || []).forEach(h => add('Hint: ' + h));
    } else if (t.kind === 'recall') {
      add(t.formula.name, t.formula.latex || texOf(t.formula.text));
      if (t.formula.usage) add(t.formula.usage);
    } else {
      add('Formula', t.formula.latex || texOf(t.formula.text));
      add('Answer', t.askTex + ' = ' + (Math.abs(t.answer) < 1e-3 || Math.abs(t.answer) >= 1e5 ? t.answer.toExponential(3).replace(/e([+-]\d+)/, (m, x) => '\\times 10^{' + (+x) + '}') : +t.answer.toPrecision(4)));
    }
    return box;
  }
  $('pShow').addEventListener('click', () => {
    const fb = $('pFb'); fb.innerHTML = '';
    const d = document.createElement('div'); d.className = 'fb no'; d.innerHTML = '<strong>Solution</strong>';
    if (sci()) { const t = PRS.task; if (!t) return; d.appendChild(solutionHtml(t)); if (!PRS.answered) { PRS.answered = true; record(false, taskTopic(t)); } }
    else { const p = PRS.problem; if (!p) return; d.appendChild(stepsHtml(p.sol)); if (!PRS.answered) { PRS.answered = true; record(false, p.topic); } }
    fb.appendChild(d);
  });

  // ---------- McGinn's Desk hook ----------
  // In the page:  MathInk.practice.start({ equation: { title, subject, formula, variables, guidance }, mode: 'apply' })
  //               MathInk.practice.start({ subject: 'Thermodynamics', mode: 'derive' });  MathInk.practice.onGrade(fn)
  // In an iframe: postMessage({ type: 'mathink:practice', ... same options }) in, { type: 'mathink:grade', ... } back out.
  // By URL:       index.html?practice=derive&subject=Heat%20transfer   or   ?practice=apply&eq=<JSON of the equation>
  const DESK = { onGrade: null, origin: null };
  function matchSubject(s) {
    if (!s) return '';
    const l = String(s).toLowerCase();
    return FM.SUBJECTS.find(x => x.toLowerCase() === l) || FM.SUBJECTS.find(x => l.includes(x.toLowerCase().split(' ')[0]) || x.toLowerCase().includes(l)) || '';
  }
  function startPractice(o) {
    o = o || {};
    const mode = MODES.some(m => m.id === o.mode) ? o.mode : null;
    if (S.view !== 'pr') { S.view = 'pr'; ['nb', 'pr', 'tr'].forEach(x => { $(x).hidden = x !== 'pr'; $('tab-' + x).setAttribute('aria-selected', x === 'pr'); }); $('nbTools').style.visibility = 'hidden'; requestAnimationFrame(resize); }
    if (o.equation) {
      const f = FM.formulaFromDesk(o.equation);
      if (!f) { toast('That equation couldn’t be read for practice'); return false; }
      PRS.desk = f; PRS.subject = 'Saved'; PRS.pick = '';
      PRS.mode = mode && mode !== 'alg' && mode !== 'derive' ? mode : 'apply';
      nextSci(f);
      return true;
    }
    PRS.mode = mode || 'derive';
    if (sci()) { PRS.subject = matchSubject(o.subject); PRS.pick = o.id || ''; }
    savePr(); nextProblem();
    return true;
  }
  function emitGrade(g) {
    const t = PRS.task, p = PRS.problem;
    const msg = {
      type: 'mathink:grade', mode: PRS.mode,
      task: t ? { id: t.id, kind: t.kind, name: t.name, subject: t.subject } : p ? { topic: p.topic, prompt: p.prompt } : null,
      score: g.score, grade: g.grade, feedback: g.feedback, suggestions: g.suggest || [],
      steps: (g.steps || []).map(s => ({ line: s.line + 1, ok: s.ok, tex: s.tex || null, note: s.note || null })),
      keySteps: (g.milestones || []).map(m => ({ label: m.label, shown: m.hit })),
      work: (sci() ? PRS.lines : PRS.rec ? [PRS.rec] : []).map(r => r.lay.tex)
    };
    if (DESK.onGrade) try { DESK.onGrade(msg); } catch (e) { console.error(e); }
    if (DESK.origin && window.parent !== window) window.parent.postMessage(msg, DESK.origin);
  }
  window.addEventListener('message', e => {
    const d = e.data;
    if (!d || d.type !== 'mathink:practice' || e.source !== window.parent) return;
    DESK.origin = e.origin; startPractice(d);
  });
  setTimeout(() => {
    let q; try { q = new URLSearchParams(location.search); } catch (e) { return; }
    if (!q.get('practice') && !q.get('eq')) return;
    let eq = null; if (q.get('eq')) { try { eq = JSON.parse(q.get('eq')); } catch (e) { eq = { formula: q.get('eq') }; } }
    if (window.parent !== window && document.referrer) try { DESK.origin = new URL(document.referrer).origin; } catch (e) { /* none */ }
    startPractice({ mode: q.get('practice'), subject: q.get('subject'), id: q.get('id'), equation: eq });
  });

  // ---------- training ----------
  const TR = { label: null, strokes: [], timer: 0, queue: null };
  const cvTr = $('cvTr'), cvTrLive = $('cvTrLive');
  function trResize() { if (S.view !== 'tr') return; const w = cvTr.clientWidth, h = cvTr.clientHeight; [cvTr, cvTrLive].forEach(c => sizeCanvas(c, w, h)); drawTr(); }
  function drawTr() { const ctx = cvTr.getContext('2d'); ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.clearRect(0, 0, cvTr.clientWidth, cvTr.clientHeight); for (const s of TR.strokes) drawStroke(ctx, s, css('--ink'), 0); }
  function normStrokes(strokes) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    strokes.forEach(s => s.forEach(p => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }));
    const k = 100 / Math.max(1, x1 - x0, y1 - y0);
    return strokes.map(s => s.map(p => [Math.round((p[0] - x0) * k * 10) / 10, Math.round((p[1] - y0) * k * 10) / 10]));
  }
  function addSample(label, strokes) {
    S.samples.push({ id: 'u' + Date.now().toString(36) + Math.floor(Math.random() * 1e3), label, strokes: normStrokes(strokes) });
    if (S.samples.length > 1500) S.samples.shift();
    store.set('samples', S.samples); applySamples(); rowCache.clear(); resultCache.clear();
  }
  attachInk(cvTrLive, {
    live: cvTrLive, tool: () => 'pen', pencilOnly: true,
    onStroke(s) {
      if (!TR.label) { toast('Pick a symbol first'); return; }
      TR.strokes.push(s); drawTr();
      const c = R.classify(TR.strokes.map(x => x.pts));
      $('trRead').textContent = 'Reads as ' + (c[0] ? c[0].label : '?') + (c[0] && c[0].label === TR.label ? ' — already right' : '') + '. Saving when you pause…';
      clearTimeout(TR.timer); TR.timer = setTimeout(saveTr, 950);
    },
    onUndo() { if (TR.strokes.length) { TR.strokes.pop(); clearTimeout(TR.timer); if (TR.strokes.length) TR.timer = setTimeout(saveTr, 950); drawTr(); } }
  });
  function saveTr() {
    if (!TR.strokes.length || !TR.label) return;
    addSample(TR.label, TR.strokes.map(s => s.pts));
    TR.strokes = []; drawTr();
    $('trRead').textContent = 'Saved. Write it again, or pick another symbol.';
    renderTrain();
    if (TR.queue) { TR.queue.shift(); if (TR.queue.length) pickTr(TR.queue[0]); else { TR.queue = null; $('trSkip').hidden = true; toast('Calibration done — recognition now uses your handwriting'); } }
  }
  function pickTr(l) { TR.label = l; TR.strokes = []; drawTr(); renderTrain(); kt($('trGhost'), labTex(l), { displayMode: false }); }
  function renderTrain() {
    const grid = $('trSyms'); grid.innerHTML = '';
    const counts = {}; S.samples.forEach(s => { counts[s.label] = (counts[s.label] || 0) + 1; });
    // symbols grouped like the calibration sets; anything else goes under "More"
    const shown = new Set(), groups = GL.SETS.map(s => ({ label: s.label, list: s.symbols.filter(l => GL.G[l]) }));
    groups.forEach(g => g.list.forEach(l => shown.add(l)));
    groups.push({ label: 'More', list: R.labels().filter(l => l !== '-' && l !== '=' && !shown.has(l)) });
    for (const g of groups) {
      if (!g.list.length) continue;
      const h = document.createElement('p'); h.className = 'lbl sym-group'; h.textContent = g.label + (g.label.startsWith('Greek') && !S.settings.greek ? ' · off (turn on in Settings or calibrate)' : '');
      grid.appendChild(h);
      for (const l of g.list) {
      const b = document.createElement('button'); b.className = 'sym' + (counts[l] ? ' has' : '') + (S.settings.disabled.includes(l) || (isGreekOpt(l) && !S.settings.greek) ? ' off' : '');
      b.setAttribute('aria-pressed', TR.label === l); b.setAttribute('aria-label', 'Train ' + l);
      const sp = document.createElement('span'); kt(sp, labTex(l), { displayMode: false }); b.appendChild(sp);
      const i = document.createElement('i'); i.textContent = counts[l] || ''; b.appendChild(i);
      b.addEventListener('click', () => { TR.queue = null; $('trSkip').hidden = true; pickTr(l); });
      grid.appendChild(b);
      }
    }
    $('trTitle').textContent = TR.label ? (TR.queue ? 'Calibrating: write ' : 'Write ') + TR.label : 'Pick a symbol';
    $('trCount').textContent = TR.label ? (counts[TR.label] || 0) + ' saved' : '';
    const th = $('trThumbs'); th.innerHTML = '';
    S.samples.filter(s => s.label === TR.label).slice(-24).forEach(s => {
      const d = document.createElement('div'); d.className = 'thumb'; const c = document.createElement('canvas'); c.width = 112; c.height = 112; d.appendChild(c);
      const ctx = c.getContext('2d'); ctx.strokeStyle = css('--ink'); ctx.lineWidth = 3; ctx.lineCap = 'round';
      s.strokes.forEach(st => { ctx.beginPath(); st.forEach((p, i) => { const x = 10 + p[0] * 0.92, y = 10 + p[1] * 0.92; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke(); });
      const x = document.createElement('button'); x.textContent = '×'; x.setAttribute('aria-label', 'Delete sample');
      x.addEventListener('click', () => { S.samples = S.samples.filter(q => q.id !== s.id); store.set('samples', S.samples); applySamples(); rowCache.clear(); renderTrain(); });
      d.appendChild(x); th.appendChild(d);
    });
  }
  $('trUndo').addEventListener('click', () => { const i = S.samples.map(s => s.label).lastIndexOf(TR.label); if (i >= 0) { S.samples.splice(i, 1); store.set('samples', S.samples); applySamples(); rowCache.clear(); renderTrain(); } });
  $('trClearBox').addEventListener('click', () => { clearTimeout(TR.timer); TR.strokes = []; drawTr(); });
  $('trSkip').addEventListener('click', () => { if (TR.queue) { TR.queue.shift(); if (TR.queue.length) pickTr(TR.queue[0]); else { TR.queue = null; $('trSkip').hidden = true; } } });
  // Quick calibration: pick which symbol sets to write; each symbol is asked for twice
  $('trQuick').addEventListener('click', () => {
    const picked = store.get('calibSets', ['basics']);
    openSheet('<h2>Quick calibration</h2><p>Write each symbol as it appears, twice through. Pick the sets you use; about 4 seconds a symbol.</p>' +
      GL.SETS.map(s => '<label class="tg"><span>' + esc(s.label) + '<br><small class="note calib-preview">' + s.symbols.map(esc).join(' ') + ' · ' + s.symbols.length + ' symbols, ~' + Math.max(1, Math.round(s.symbols.length * 2 * 4 / 60)) + ' min</small></span><input type="checkbox" data-set="' + s.id + '"' + (picked.includes(s.id) ? ' checked' : '') + '></label>').join('') +
      '<p>Choosing a Greek set turns on Greek letter reading.</p>' +
      '<div class="row" style="margin-top:14px"><button class="btn primary" id="calGo">Start</button><button class="btn" data-close>Cancel</button></div>');
    $('calGo').addEventListener('click', () => {
      const ids = Array.from(document.querySelectorAll('[data-set]')).filter(c => c.checked).map(c => c.dataset.set);
      if (!ids.length) { toast('Pick at least one set'); return; }
      store.set('calibSets', ids);
      const seq = GL.SETS.filter(s => ids.includes(s.id)).flatMap(s => s.symbols).filter(l => GL.G[l]);
      if (ids.some(id => id.startsWith('greek')) && !S.settings.greek) { S.settings.greek = true; saveSettings(); applyEnabled(); rowCache.clear(); }
      closeSheet();
      TR.queue = seq.concat(seq); $('trSkip').hidden = false; pickTr(TR.queue[0]);
      toast(seq.length + ' symbols, twice through — write each as it appears');
    });
  });
  $('trExport').addEventListener('click', () => copy(JSON.stringify({ mathInkSamples: 1, samples: S.samples }), 'Samples'));
  $('trData').addEventListener('click', () => copy(JSON.stringify(dataset()), 'Ink dataset'));
  $('trImport').addEventListener('click', () => {
    openSheet('<h2>Paste samples</h2><p>Paste the text from “Copy my samples” on another device.</p><textarea id="impT"></textarea><div class="row" style="margin-top:10px"><button class="btn primary" id="impGo">Add samples</button><button class="btn" data-close>Cancel</button></div>');
    $('impGo').addEventListener('click', () => {
      try { const d = JSON.parse($('impT').value); const list = (d.samples || d).filter(s => s && s.label && Array.isArray(s.strokes)); const have = new Set(S.samples.map(s => s.id)); list.forEach(s => { if (!have.has(s.id)) S.samples.push(s); }); store.set('samples', S.samples); applySamples(); rowCache.clear(); closeSheet(); renderTrain(); toast(list.length + ' samples added'); }
      catch (e) { toast('That text is not a samples export'); }
    });
  });
  function dataset() {
    const map = strokeById();
    return {
      format: 'math-ink-dataset-1', created: new Date().toString(),
      symbols: S.samples.map(s => ({ label: s.label, strokes: s.strokes })),
      lines: rows.map(r => { const rec = recognize(r.ids); return { text: rec ? PR.tokensToText(rec.lay.tokens).trim() : '', latex: rec ? rec.lay.tex : '', strokes: r.ids.map(id => map.get(id)).filter(Boolean).map(s => s.pts) }; })
    };
  }

  // ---------- settings ----------
  function openSheet(html) { $('sheetBody').innerHTML = html; $('sheet').hidden = false; }
  function closeSheet() { $('sheet').hidden = true; }
  $('sheet').addEventListener('click', e => { if (e.target === $('sheet') || e.target.closest('[data-close]')) closeSheet(); });
  $('tSettings').addEventListener('click', () => {
    const letters = R.labels().filter(l => /^[a-zA-Zθπ]$/.test(l) && l !== 'o' && l !== 'O' || (S.settings.greek && isGreekOpt(l)));
    openSheet('<h2>Settings</h2>' +
      '<label class="tg"><span>Only draw with Apple Pencil<br><small class="note">Fingers scroll and tap; your palm never leaves marks.</small></span><input type="checkbox" id="sPen"' + (S.settings.pencilOnly ? ' checked' : '') + '></label>' +
      '<label class="tg"><span>Scribble over ink to erase it</span><input type="checkbox" id="sScr"' + (S.settings.scratch ? ' checked' : '') + '></label>' +
      '<label class="tg"><span>Learn from my corrections<br><small class="note">A fixed symbol is saved as a sample of your handwriting.</small></span><input type="checkbox" id="sLearn"' + (S.settings.learn ? ' checked' : '') + '></label>' +
      '<label class="tg"><span>Read Greek letters<br><small class="note">α β γ δ … Δ Σ Ω. Off by default so they don’t steal x, a, p, 0. Quick calibration with a Greek set turns this on. θ and π are always read.</small></span><input type="checkbox" id="sGreek"' + (S.settings.greek ? ' checked' : '') + '></label>' +
      '<h3>Letters it should look for</h3><p>Turning off letters you never use makes digits easier to read.</p><div class="letters">' + letters.map(l => '<label><input type="checkbox" data-l="' + esc(l) + '"' + (S.settings.disabled.includes(l) ? '' : ' checked') + '>' + esc(l) + '</label>').join('') + '</div>' +
      '<h3>Recognizer</h3>' + engines.map(e => '<label class="tg"><span>' + esc(e.label || e.name) + (e.note ? '<br><small class="note">' + esc(e.note) + '</small>' : '') + '</span><input type="radio" name="eng" value="' + esc(e.name) + '"' + (S.settings.engine === e.name ? ' checked' : '') + '></label>').join('') +
      '<p>Built-in templates match your strokes against symbol shapes and your own samples, then read the layout with rules: instant, no download, and they learn from your fixes. A model engine reads the whole line at once and handles messier writing and more notation; the template reading still shows while it works.</p>' +
      '<h3>Data</h3><div class="row"><button class="btn" id="sResetT">Delete my samples (' + S.samples.length + ')</button><button class="btn" id="sResetS">Reset practice stats</button></div>' +
      '<div class="row" style="margin-top:16px"><button class="btn primary" data-close>Done</button></div>');
    $('sPen').addEventListener('change', e => { S.settings.pencilOnly = e.target.checked; S.settings.pencilAsked = true; saveSettings(); applyPencilMode(); });
    $('sScr').addEventListener('change', e => { S.settings.scratch = e.target.checked; saveSettings(); });
    $('sLearn').addEventListener('change', e => { S.settings.learn = e.target.checked; saveSettings(); });
    $('sGreek').addEventListener('change', e => { S.settings.greek = e.target.checked; saveSettings(); applyEnabled(); rowCache.clear(); changed(); if (S.view === 'tr') renderTrain(); $('tSettings').click(); });
    document.querySelectorAll('[data-l]').forEach(cb => cb.addEventListener('change', () => { const l = cb.dataset.l; S.settings.disabled = S.settings.disabled.filter(x => x !== l); if (!cb.checked) S.settings.disabled.push(l); saveSettings(); applyEnabled(); rowCache.clear(); changed(); }));
    document.querySelectorAll('[name=eng]').forEach(r => r.addEventListener('change', () => selectEngine(r.value)));
    $('sResetT').addEventListener('click', () => { S.samples = []; store.set('samples', []); applySamples(); rowCache.clear(); changed(); closeSheet(); toast('Samples deleted'); });
    $('sResetS').addEventListener('click', () => { S.stats = { topics: {}, streak: 0, best: 0 }; store.set('stats', S.stats); renderStats(); closeSheet(); toast('Stats reset'); });
  });

  // ---------- model hook ----------
  const lineEngines = new Map();
  let apiCalls = 0;
  const origRecognize = recognizeStrokes;
  recognizeStrokes = function (strokes, ov) {
    const eng = lineEngines.get(S.settings.engine);
    if (!eng) return origRecognize(strokes, ov);
    const base = origRecognize(strokes, ov);
    // A symbol you fixed by hand wins: keep the template reading (with your fix) for that ink.
    const ids = new Set(strokes.map(s => s.id));
    if (ov && ov.groups.some(g => g.ids.some(id => ids.has(id)))) return base;
    const key = strokes.map(s => s.id).join(',');
    if (eng.cache.has(key)) return eng.cache.get(key);
    if (eng.inflight.has(key)) return base;
    eng.inflight.add(key);
    Promise.resolve().then(() => eng.fn({ strokes: strokes.map(s => s.pts), image: () => rasterize(strokes) })).then(out => {
      // out: { text } (solver syntax) and/or { latex } (display); error says why it can't compute
      if (!out || !(out.text || out.latex)) return;
      let tokens = [], parsed = null, error = out.error || null;
      if (out.text) { tokens = LY.textToTokens(out.text); try { parsed = LY.parseLine(tokens); error = null; } catch (e) { error = e.message; } }
      const tex = out.latex || LY.toTex(tokens, false);
      eng.cache.set(key, Object.assign({}, base, { lay: { tokens, tex, texIds: tex, parsed, error, source: out.source || S.settings.engine } }));
      if (eng.cache.size > 400) eng.cache.delete(eng.cache.keys().next().value);
      rowCache.clear(); if (S.settings.assist) { renderPane(); refreshInline(); }
      if (PRS.strokes.length && PRS.strokes.some(s => ids.has(s.id))) { PRS.lineCache.clear(); padChanged(); }
    }).catch(() => { /* keep template result */ }).finally(() => eng.inflight.delete(key));
    return base;
  };
  function selectEngine(name) {
    S.settings.engine = name; saveSettings();
    const eng = lineEngines.get(name);
    if (eng && eng.onSelect) eng.onSelect();
    setEngineStatus(name, eng && eng.status);
    rowCache.clear(); changed();
  }
  function setEngineStatus(name, st) {
    const eng = lineEngines.get(name); if (eng) eng.status = st;
    const el = $('engineStatus'); if (!el) return;
    const on = lineEngines.get(S.settings.engine);
    el.hidden = !on; if (!on) return;
    el.textContent = (on.status && on.status.text) || on.label;
    el.dataset.state = (on.status && on.status.state) || '';
  }
  function rasterize(strokes) {
    const b = unionBB(strokes.map(bb)), pad = 12, c = document.createElement('canvas');
    c.width = Math.ceil(b.w + pad * 2); c.height = Math.ceil(b.h + pad * 2);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    strokes.forEach(s => drawStroke(ctx, { pts: s.pts.map(p => [p[0] - b.x0 + pad, p[1] - b.y0 + pad, p[2]]) }, '#000', 0));
    return c;
  }
  window.MathInk = {
    version: '1.0',
    registerSymbolClassifier(fn) { R.setExternalClassifier(fn); groupCache.clear(); rowCache.clear(); changed(); },
    // opts: { label, note, onSelect }  onSelect runs when the engine is chosen (e.g. start a model download)
    registerLineRecognizer(name, fn, opts) {
      opts = opts || {};
      lineEngines.set(name, { fn, cache: new Map(), inflight: new Set(), label: opts.label || name, onSelect: opts.onSelect, status: null });
      engines.push({ name, label: opts.label || name, note: opts.note });
      if (S.settings.engine === name) { setTimeout(() => { if (opts.onSelect) opts.onSelect(); setEngineStatus(name, null); rowCache.clear(); changed(); }); }
    },
    useEngine(name) { selectEngine(name); },
    setEngineStatus,
    getDataset: dataset,
    getSamples: () => S.samples.slice(),
    practice: { start: o => startPractice(o), onGrade(fn) { DESK.onGrade = fn; }, subjects: () => FM.SUBJECTS.slice(), formulas: () => FM.LIBRARY.filter(f => f.subject).map(f => ({ id: f.id, name: f.name, subject: f.subject, latex: f.latex })), derivations: () => FM.DERIVATIONS.map(d => ({ id: d.id, name: d.name, subject: d.subject })) },
    _debug: () => ({ S, rows, recognize, changed }),
    recognize: strokes => { const call = 'r' + (apiCalls++).toString(36) + 'n'; const r = origRecognize(strokes.map((pts, i) => ({ id: call + i, pts })), null); return r && { latex: r.lay.tex, text: PR.tokensToText(r.lay.tokens).trim() }; }
  };

  // ---------- boot ----------
  window.addEventListener('resize', resize);
  new ResizeObserver(resize).observe(stick);
  new ResizeObserver(() => padResize()).observe($('pPad'));
  new ResizeObserver(() => trResize()).observe($('trBox'));
  const retheme = () => { resetColors(); drawBase(); graph.draw(); drawPad(); drawTr(); if (S.view === 'tr') renderTrain(); };
  if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', retheme);
  new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  applyPencilMode(); updUndo(); renderStats();
  $('nb').classList.toggle('noassist', !S.settings.assist); $('tAssist').setAttribute('aria-pressed', !!S.settings.assist);
  $('tAssist').addEventListener('click', () => setAssist(!S.settings.assist));
  $('paneClose').addEventListener('click', () => setAssist(false));
  resize();

  computeRows();
  if (rows.length) { const r = rows[0]; S.active = { kind: 'row', key: r.key, ids: r.ids.slice() }; }
  changed();
  if (!libsOK) toast('Math libraries did not load — check your connection', 5000);
  const hv = { '#practice': 'pr', '#train': 'tr', '#notebook': 'nb' }[location.hash];
  if (hv) setView(hv);
  window.addEventListener('hashchange', () => { const v = { '#practice': 'pr', '#train': 'tr', '#notebook': 'nb' }[location.hash]; if (v && v !== S.view) setView(v); });
})();
