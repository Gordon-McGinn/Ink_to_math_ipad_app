/* Math Ink — Texo recognition engine (main-thread side).
 *
 * Registers "texo" as a line recogniser through the MathInk model hook. When it is
 * selected (Settings → Recognizer), each line or lasso selection is drawn as a clean
 * 384×384 image, sent to texo-worker.js, and the LaTeX that comes back replaces the
 * template reading. The built-in template reading still shows instantly while Texo
 * works, and stays in place if Texo is offline or fails.
 *
 * Only the newest request is kept: while you write, older lines in the queue are dropped.
 * Load order: after js/ui/app.js (needs window.MathInk) and latex-to-text.js.
 */
(function () {
  'use strict';
  const SIZE = 384, MEAN = 0.7931, STD = 0.1738;   // UniMERNet normalisation, as in Texo-web
  const PEN = 2.5, MARGIN = 12, MAX_SCALE = 1.2;   // image pen width, white margin (page px), max enlargement
  const MODEL_BYTES = 80.2e6;                      // encoder_model.onnx + decoder_model_merged.onnx
  const LT = window.MI_LatexText;
  const workerURL = new URL('texo-worker.js', document.currentScript.src);

  let worker = null, ready = false, busy = false, pending = null, nextId = 1, lastError = '';
  const waiting = new Map();

  function status(state, text) { if (window.MathInk && MathInk.setEngineStatus) MathInk.setEngineStatus('texo', { state, text }); }

  function start() {
    if (worker) return;
    try { worker = new Worker(workerURL, { type: 'module' }); }
    catch (e) { lastError = 'This browser cannot run the Texo model'; status('error', lastError); return; }
    status('loading', 'Downloading Texo…');
    worker.onmessage = e => {
      const m = e.data;
      // files start one by one, so measure against the known model size, not the files seen so far
      if (m.type === 'progress') { if (!ready && m.total) status('loading', 'Downloading Texo ' + Math.min(99, Math.round(100 * m.loaded / Math.max(m.total, MODEL_BYTES))) + '%'); }
      else if (m.type === 'ready') { ready = true; status('ready', 'Texo ready'); }
      else if (m.type === 'result' || m.type === 'error') {
        if (m.type === 'error' && !ready) { fail(m.message); return; }
        if (m.type === 'error') { lastError = m.message; status('error', 'Texo could not read that line'); }
        else status('ready', 'Texo · ' + m.ms + ' ms');
        const w = waiting.get(m.id); waiting.delete(m.id);
        busy = false;
        if (w) m.type === 'result' ? w.resolve(m.latex) : w.reject(new Error(m.message));
        pump();
      }
    };
    worker.onerror = e => fail(e.message || 'worker error');
    worker.postMessage({ type: 'load' });
  }
  // Model could not load: reject everything; the next request tries again.
  function fail(message) {
    lastError = message; status('error', 'Texo did not load (offline?)');
    const err = new Error(message);
    waiting.forEach(w => w.reject(err)); waiting.clear();
    if (pending) pending.reject(err);
    pending = null; busy = false;
    if (worker) worker.terminate();
    worker = null;
  }

  function pump() {
    if (busy || !pending || !worker) return;
    const job = pending; pending = null; busy = true;
    const id = nextId++;
    waiting.set(id, job);
    if (ready) status('busy', 'Texo reading…');
    worker.postMessage({ type: 'run', id, pixels: job.pixels }, [job.pixels.buffer]);
  }

  function read(pixels) {
    start();
    if (!worker) return Promise.reject(new Error(lastError));
    return new Promise((resolve, reject) => {
      if (pending) pending.resolve(null);          // superseded by newer ink
      pending = { pixels, resolve, reject };
      pump();
    });
  }

  // Draw strokes as the model sees formulas: black ink on white, centred, at about
  // handwriting size. Measured on synthetic messy ink (test/texo_cases.js), this beats
  // Texo-web's crop-and-stretch-to-384 with black padding by a wide margin (7/14 vs 1/14):
  // blowing short lines up to fill the image makes the model misread digits.
  function toPixels(strokes) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of strokes) for (const p of s) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    const bw = Math.max(1, x1 - x0) + MARGIN * 2, bh = Math.max(1, y1 - y0) + MARGIN * 2;
    const k = Math.min(SIZE / bw, SIZE / bh, MAX_SCALE), cw = bw * k, ch = bh * k, ox = (SIZE - cw) / 2, oy = (SIZE - ch) / 2;
    const c = document.createElement('canvas'); c.width = c.height = SIZE;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.strokeStyle = ctx.fillStyle = '#000'; ctx.lineCap = ctx.lineJoin = 'round';
    ctx.lineWidth = PEN;
    const X = x => ox + (x - x0 + MARGIN) * k, Y = y => oy + (y - y0 + MARGIN) * k;
    for (const s of strokes) {
      if (!s.length) continue;
      if (s.length === 1) { ctx.beginPath(); ctx.arc(X(s[0][0]), Y(s[0][1]), ctx.lineWidth * 0.6, 0, 7); ctx.fill(); continue; }
      ctx.beginPath(); ctx.moveTo(X(s[0][0]), Y(s[0][1]));
      for (let i = 1; i < s.length; i++) ctx.lineTo(X(s[i][0]), Y(s[i][1]));
      ctx.stroke();
    }
    const d = ctx.getImageData(0, 0, SIZE, SIZE).data, out = new Float32Array(SIZE * SIZE);
    for (let i = 0; i < out.length; i++) out[i] = (d[i * 4] / 255 - MEAN) / STD;
    return out;
  }

  async function recognizeLine({ strokes }) {
    if (!strokes || !strokes.length) return null;
    const latex = await read(toPixels(strokes));
    if (latex == null) return null;                  // dropped for newer ink
    const r = LT.convert(latex);
    if (!r.latex) return null;
    return { latex: r.latex, text: r.text, error: r.error, source: 'Texo' };
  }

  if (!window.MathInk || !LT) { console.warn('Texo engine: load it after app.js and latex-to-text.js'); return; }
  MathInk.registerLineRecognizer('texo', recognizeLine, {
    label: 'Texo model (best for messy and complex formulas)',
    note: 'Runs on this device. The first use downloads about 80 MB, then works offline. Texo is AGPL-3.0 (github.com/alephpi/Texo).',
    onSelect: start
  });
  MathInk._texo = { toPixels, start };
})();
