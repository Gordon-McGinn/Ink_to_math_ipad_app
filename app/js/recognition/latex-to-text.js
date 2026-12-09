/* Math Ink — LaTeX → solver text.
 *
 * Model-based recognisers (Texo) return LaTeX. The solver and practice checker
 * read the plain-text syntax that MI_Layout.textToTokens understands:
 *   ^ and _ with (...) groups, frac(a,b), sqrt(...), int_a^b ... dx, d/dx ...,
 *   sin cos tan sec csc cot ln log exp pi theta, + - * / = , and single letters.
 *
 * convert(latex) -> { latex, text, error }
 *   latex: cleaned LaTeX, safe to hand to KaTeX for display
 *   text:  solver text, or null when the LaTeX uses notation the solver
 *          does not handle yet (then `error` says which piece)
 *
 * Pure function, no DOM: runs in the browser (window.MI_LatexText) and in node tests.
 */
(function (root) {
  'use strict';

  // Spellings some OCR models emit that KaTeX does not know (same list Texo-web normalises).
  const ORTHO = { infin: 'infty', rarr: 'rightarrow', larr: 'leftarrow', harr: 'leftrightarrow', Rarr: 'Rightarrow', Larr: 'Leftarrow', Harr: 'Leftrightarrow', darr: 'downarrow', uarr: 'uparrow' };

  function clean(latex) {
    let s = String(latex || '').trim();
    s = s.replace(/^\$+|\$+$/g, '').replace(/^\\\[|\\\]$/g, '').replace(/^\\\(|\\\)$/g, '');
    s = s.replace(/\\([A-Za-z]+)/g, (m, n) => ORTHO[n] ? '\\' + ORTHO[n] : m);
    s = s.replace(/\\!/g, '').replace(/~/g, ' ');
    s = s.replace(/\\(displaystyle|textstyle|scriptstyle)\b/g, '');
    return s.replace(/\s+/g, ' ').trim();
  }

  // ---------- tokenizer ----------
  function lex(s) {
    const out = [];
    for (let i = 0; i < s.length;) {
      const c = s[i];
      if (c === ' ') { i++; continue; }
      if (c === '\\') {
        let j = i + 1;
        if (/[A-Za-z]/.test(s[j] || '')) {
          while (j < s.length && /[A-Za-z]/.test(s[j])) j++;
          const name = s.slice(i + 1, j);
          // \text{for all}: keep the words and their spaces
          let k = j; while (s[k] === ' ') k++;
          if (TEXTCMD.has(name) && s[k] === '{') { const e = s.indexOf('}', k); if (e > k) { out.push({ cmd: 'text', raw: s.slice(k + 1, e) }); i = e + 1; continue; } }
          out.push({ cmd: name }); i = j;
        }
        else { out.push({ cmd: s[j] || '' }); i = j + 1; }
        continue;
      }
      out.push({ ch: c }); i++;
    }
    return out;
  }

  const FN = new Set(['sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'ln', 'log', 'exp', 'arcsin', 'arccos', 'arctan']);
  const NAMED = { pi: 'pi', theta: 'theta', vartheta: 'theta', infty: '\\infty ', infin: '\\infty ', sum: '\\sum ', cdots: '...', ldots: '...', dots: '...', partial: '\\partial ', nabla: '\\nabla ', imath: 'i', jmath: 'j' };
  // Greek letters become variables: \mu -> "\mu " in solver text
  'alpha beta gamma delta epsilon varepsilon zeta eta iota kappa lambda mu nu xi omicron rho varrho sigma varsigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega'
    .split(' ').forEach(g => { NAMED[g] = '\\' + g + ' '; });
  const ACCENTS = { bar: 'bar', overline: 'bar', hat: 'hat', widehat: 'hat', dot: 'dot', ddot: 'ddot', vec: 'vec', tilde: 'tilde', widetilde: 'tilde' };
  const OPS = { cdot: '*', times: '\\times ', ast: '*', div: '/' };   // × stays a cross product for vectors
  const RELS = { le: ' <= ', leq: ' <= ', leqslant: ' <= ', ge: ' >= ', geq: ' >= ', geqslant: ' >= ', ne: ' != ', neq: ' != ', approx: ' ~= ', simeq: ' ~= ', lt: '<', gt: '>' };
  const LOGIC = { therefore: ' \\therefore ', because: ' \\because ', Rightarrow: ' => ', implies: ' => ', Longrightarrow: ' => ', to: ' -> ', rightarrow: ' -> ', longrightarrow: ' -> ', Leftrightarrow: ' <=> ', iff: ' <=> ' };
  const TEXTCMD = new Set(['text', 'textrm', 'textit', 'textnormal', 'mbox']);
  const SPACE = new Set([',', ';', ':', ' ', 'quad', 'qquad', 'enspace', 'thinspace', 'medspace', 'thickspace', 'limits', 'nolimits', 'big', 'Big', 'bigg', 'Bigg', 'bigl', 'bigr', 'Bigl', 'Bigr', 'biggl', 'biggr', 'Biggl', 'Biggr']);
  const WRAP = new Set(['mathrm', 'mathit', 'mathbf', 'mathsf', 'boldsymbol', 'bm', 'text', 'textrm', 'textit', 'operatorname', 'mathnormal']);
  const OPEN = { '(': '(', '[': '(', '{': '(', '.': '' }, CLOSE = { ')': ')', ']': ')', '}': ')', '.': '' };
  // readable names for the "can't compute" note
  const WHY = { infty: '∞', pm: '±', mp: '∓', leq: '≤', geq: '≥', le: '≤', ge: '≥', neq: '≠', ne: '≠', approx: '≈', sum: 'sums', prod: 'products', lim: 'limits', vec: 'vectors', begin: 'matrices / aligned lines', partial: 'partial derivatives', nabla: '∇', to: '→', rightarrow: '→', cdots: '…', ldots: '…', dots: '…', prime: 'primes', angle: 'angles', circ: 'degrees', degree: 'degrees', overline: 'bars', bar: 'bars', hat: 'hats', dot: 'dot notation', ddot: 'dot notation', in: '∈', cup: '∪', cap: '∩', subset: '⊂', forall: '∀', exists: '∃' };

  class Unsupported extends Error {}
  const nope = what => { throw new Unsupported(what); };

  function convert(latex) {
    const tex = clean(latex);
    if (!tex) return { latex: '', text: null, error: 'nothing recognised' };
    const toks = lex(tex);
    let i = 0;
    const peek = () => toks[i];
    const isCh = (t, c) => t && t.ch === c;

    function arg() {               // {group} or a single token
      const t = toks[i];
      if (!t) nope('an incomplete expression');
      if (isCh(t, '{')) { i++; const g = seq('}'); if (isCh(peek(), '}')) i++; return g; }
      return seq(null, 1);
    }
    function wrapGroup(g) { return /^[A-Za-z0-9.]$/.test(g) ? g : '(' + g + ')'; }
    function plainWord(g) { return g.replace(/[()\s]/g, ''); }

    function seq(stop, limit) {
      let out = '', n = 0;
      while (i < toks.length && (limit === undefined || n < limit)) {
        const t = toks[i];
        if (stop && isCh(t, stop)) break;
        if (stop === ']' && isCh(t, ']')) break;
        i++; n++;
        if (t.ch !== undefined) {
          const c = t.ch;
          if (c === '{') { const g = seq('}'); if (isCh(peek(), '}')) i++; out += wrapGroup(g); continue; }
          if (c === '}') continue;
          // scripts always get (...) so "log_2 8" can't become "log_28"
          if (c === '^' || c === '_') { out += c + '(' + arg() + ')'; continue; }
          if (c === '[') { out += '('; continue; }
          if (c === ']') { out += ')'; continue; }
          if (/[0-9A-Za-z.+\-=,()/*]/.test(c)) { out += c; continue; }
          if (c === '−') { out += '-'; continue; }
          if (c === '×' || c === '·') { out += '*'; continue; }
          if (c === '\'') nope('primes');
          if (c === '|') nope('absolute values');
          if (c === '<' || c === '>') { out += ' ' + c + ' '; continue; }
          if (c === '!') { out += '!'; continue; }
          if (c === '&') nope('aligned lines');
          nope('“' + c + '”');
        }
        const k = t.cmd;
        if (SPACE.has(k)) continue;
        if (k === 'left' || k === 'right') {
          const d = toks[i++]; if (!d) continue;
          const key = d.ch !== undefined ? d.ch : d.cmd;
          if (key === '|' || key === 'vert' || key === 'lvert' || key === 'rvert') nope('absolute values');
          const m = k === 'left' ? OPEN[key] : CLOSE[key];
          if (m === undefined) nope('these brackets');
          out += m; continue;
        }
        if (k === '{') { out += '('; continue; }
        if (k === '}') { out += ')'; continue; }
        if (k === 'frac' || k === 'dfrac' || k === 'tfrac') {
          const a = arg(), b = arg();
          const dv = /^\(?d\(?([a-z])\)?\)?$/.exec(plainWord(b).length === 2 ? plainWord(b) : '');
          if (plainWord(a) === 'd' && dv) { out += 'd/d' + dv[1]; continue; }
          out += 'frac(' + a + ',' + b + ')'; continue;
        }
        if (k === 'sqrt') {
          let idx = null;
          if (isCh(peek(), '[')) { i++; idx = seq(']'); if (isCh(peek(), ']')) i++; }
          const a = arg();
          out += idx ? '(' + a + ')^(1/(' + idx + '))' : 'sqrt(' + a + ')';
          continue;
        }
        if (k === 'int') { out += 'int'; continue; }
        if (k === 'text' && t.raw !== undefined) {
          const w = t.raw.replace(/[^A-Za-z0-9 ,.'-]/g, ' ').replace(/\s+/g, ' ').trim();
          if (/^[A-Za-z]$/.test(w)) out += w + ' ';
          else if (w) out += ' \\text(' + w + ') ';
          continue;
        }
        if (WRAP.has(k)) {
          const g = plainWord(arg());
          if ((k === 'mathbf' || k === 'boldsymbol' || k === 'bm') && /^([A-Za-z]|\\[A-Za-z]+)$/.test(g)) { out += '\\vec(' + g.trim() + ')'; continue; }   // bold letters are vectors
          if (FN.has(g)) out += g;
          else if (/^[a-z]{4,}$/.test(g)) out += ' \\text(' + g + ') ';     // \mathrm{where}: a word
          else if (/^[A-Za-z]$/.test(g) || /^[0-9.]+$/.test(g) || /^\\[A-Za-z]+$/.test(g)) out += g + ' ';
          else if (/^[A-Za-z][A-Za-z0-9]{1,5}$/.test(g)) out += '"' + g + '"';   // \mathrm{Re}: a named quantity
          else nope('the word “' + g + '”');
          continue;
        }
        if (ACCENTS[k]) {
          const g = plainWord(arg());
          if (!/^([A-Za-z]|\\[A-Za-z]+)$/.test(g)) nope('accents over more than one letter');
          out += '\\' + ACCENTS[k] + '(' + g + ')';
          continue;
        }
        if (FN.has(k)) { out += k; continue; }
        if (NAMED[k]) { out += NAMED[k]; continue; }
        if (OPS[k]) { out += OPS[k]; continue; }
        if (RELS[k]) { out += RELS[k]; continue; }
        if (LOGIC[k]) { out += LOGIC[k]; continue; }
        nope(WHY[k] || '\\' + k);
      }
      return out;
    }

    try {
      // spaces only survive after \names (\mu v); everything else was written without them
      const text = seq(null).replace(/\s+/g, ' ').replace(/ (?=[)^_,+\-*/!])/g, '').replace(/ (?==(?!>))/g, '').trim();
      if (!text) return { latex: tex, text: null, error: 'nothing to compute' };
      return { latex: tex, text, error: null };
    } catch (e) {
      if (e instanceof Unsupported) return { latex: tex, text: null, error: 'the solver does not handle ' + e.message + ' yet' };
      throw e;
    }
  }

  const api = { convert, clean };
  root.MI_LatexText = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
