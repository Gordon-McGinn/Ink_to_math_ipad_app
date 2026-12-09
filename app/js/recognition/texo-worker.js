/* Math Ink — Texo model worker (module worker).
 *
 * Runs the Texo formula-recognition model (Hugging Face repo alephpi/FormulaNet,
 * ONNX, about 80 MB) with Transformers.js, off the main thread so inking stays smooth.
 * The browser caches the model files after the first download, so later loads work offline.
 *
 * Texo: https://github.com/alephpi/Texo. Code and weights are AGPL-3.0, copyright Sicheng Mao.
 * This file only downloads and runs the published model; it is kept separate so the
 * engine can be swapped for another model without touching the rest of the app.
 *
 * Messages in:  {type:'load'}  |  {type:'run', id, pixels: Float32Array(384*384)}
 * Messages out: {type:'progress', loaded, total} | {type:'ready'} | {type:'result', id, latex, ms}
 *               | {type:'error', id?, message}
 */
import { VisionEncoderDecoderModel, PreTrainedTokenizer, Tensor, cat, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5';

const MODEL = 'alephpi/FormulaNet';
const SIZE = 384;
env.allowLocalModels = false;
env.useBrowserCache = true;

let model = null, tokenizer = null, loading = null;
const files = new Map();

function progress(p) {
  if (!p || !p.file) return;
  if (p.status === 'progress' || p.status === 'done') {
    const f = files.get(p.file) || { loaded: 0, total: 0 };
    if (p.total) f.total = p.total;
    f.loaded = p.status === 'done' ? (f.total || f.loaded) : (p.loaded || 0);
    files.set(p.file, f);
    let loaded = 0, total = 0;
    files.forEach(v => { loaded += v.loaded; total += v.total; });
    postMessage({ type: 'progress', loaded, total });
  }
}

function load() {
  if (!loading) {
    loading = (async () => {
      model = await VisionEncoderDecoderModel.from_pretrained(MODEL, { dtype: 'fp32', device: 'wasm', progress_callback: progress });
      tokenizer = await PreTrainedTokenizer.from_pretrained(MODEL);
      postMessage({ type: 'ready' });
    })().catch(e => { loading = null; throw e; });
  }
  return loading;
}

self.onmessage = async e => {
  const m = e.data || {};
  try {
    if (m.type === 'load') { await load(); return; }
    if (m.type === 'run') {
      await load();
      const t0 = performance.now();
      const one = new Tensor('float32', m.pixels, [1, 1, SIZE, SIZE]);
      const pixel_values = cat([one, one, one], 1);
      const out = await model.generate({ inputs: pixel_values, max_new_tokens: 256 });
      const latex = tokenizer.batch_decode(out, { skip_special_tokens: true })[0] || '';
      postMessage({ type: 'result', id: m.id, latex, ms: Math.round(performance.now() - t0) });
    }
  } catch (err) {
    postMessage({ type: 'error', id: m.id, message: String((err && err.message) || err) });
  }
};
