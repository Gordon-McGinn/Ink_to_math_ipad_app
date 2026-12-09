// Notation beyond algebra: vectors, partial derivatives, integrals, words, ∴, inequalities.
// Each line is typed text -> tokens -> parsed -> step check, the same path handwriting takes after recognition.
const LY = require('../app/js/math/layout.js');
const FM = require('../app/js/math/formulas.js');
let pass = 0, total = 0;
function line(s) { return LY.parseLine(LY.textToTokens(s)); }
function expect(s, want, label) {
  total++;
  let got;
  try { const c = FM.checkChain(line(s)); got = c.checkable ? (c.allOk ? 'ok' : 'wrong') : 'unchecked'; } catch (e) { got = 'error: ' + e.message; }
  if (got === want) pass++; else console.log('FAIL', label || s, '— want', want, 'got', got);
}
function parses(s, test, label) {
  total++;
  try { const p = line(s); if (test(p)) { pass++; return; } console.log('FAIL', label || s, JSON.stringify({ lead: p.lead, words: p.words, rels: p.rels, n: p.clauses && p.clauses.length })); } catch (e) { console.log('FAIL', label || s, e.message); }
}

// vectors: × is the cross product, · the dot product; î ĵ k̂ are the axes
expect('\\vec(r) \\times \\vec(F) = -\\vec(F) \\times \\vec(r)', 'ok', 'r × F = −F × r');
expect('\\vec(r) \\times \\vec(F) = \\vec(F) \\times \\vec(r)', 'wrong', 'r × F = F × r is caught');
expect('\\vec(a) * (\\vec(b) \\times \\vec(c)) = \\vec(b) * (\\vec(c) \\times \\vec(a))', 'ok', 'triple product cycles');
expect('\\hat(i) \\times \\hat(j) = \\hat(k)', 'ok', 'î × ĵ = k̂');
expect('\\vec(F) = 3\\hat(i) + 4\\hat(j)', 'unchecked', 'F⃗ = 3î + 4ĵ names F⃗');
// calculus
expect('d/dx (x^(3)) = 3x^(2)', 'ok', 'd/dx x³');
expect('d/dx (x^(3)) = 2x^(2)', 'wrong', 'd/dx x³ ≠ 2x²');
expect('frac(\\partial,\\partial x)(x^(2)y) = 2xy', 'ok', '∂/∂x (x²y) = 2xy');
expect('int_(1)^(2) frac(m R T,V) dV = m R T ln(2)', 'ok', 'isothermal work integral');
expect('\\sum_(k=1)^(4)k=10', 'ok', 'finite sum');
// derivatives of unknown functions stay as named quantities
parses('frac(\\partial T,\\partial t) = \\alpha frac(\\partial^(2)T,\\partial x^(2))', p => p.sides.length === 2 && p.sides[0].name === 'p__T__t' && /p2__T__x/.test(JSON.stringify(p.sides[1])), 'heat equation');
total++; { const tex = LY.symTex('p2__T__x'); if (/\\partial\^\{2\} T\}\{\\partial x\^\{2\}\}/.test(tex)) pass++; else console.log('FAIL ∂²T/∂x² LaTeX', tex); }
// words and logic marks split a line into clauses
parses('let x = 2', p => p.lead === 'let' && p.sides.length === 2, '“let x = 2”');
parses('\\therefore q = frac(k A (T_1 - T_2),L)', p => p.lead === '∴' && p.sides.length === 2, '“∴ q = …”');
parses('x = 0 at t = 0', p => p.clauses.length === 2 && p.clauses[1].lead === 'at', '“x = 0 at t = 0”');
parses('\\text(assume steady flow)', p => p.prose && p.words[0] === 'assume steady flow', 'prose only');
parses('since a = b', p => p.lead === 'since', '“since a = b”');
parses('\\because \\Delta U = Q - W', p => p.lead === '∵' && p.sides[0].name === 'DeltaU', '∵ ΔU = Q − W');
parses('a <= b', p => p.rels[0] === '≤', 'a ≤ b');
parses('x != 3', p => p.rels[0] === '≠', 'x ≠ 3');
parses('5!=120', p => p.rels[0] === '=', '5! = 120 is a factorial');
parses('e^(At)=I+At', p => p.sides.length === 2 && !p.words.length, '“At” is not the word “at”');
// typed text round trip
const PR = require('../app/js/math/practice.js');
for (const s of ['let x = 2', '\\vec(r) \\times \\vec(F) = \\vec(M)', 'frac(\\partial T,\\partial t) = \\alpha frac(\\partial^(2)T,\\partial x^(2))', '\\therefore a <= b']) {
  total++;
  try { const t1 = LY.toTex(LY.textToTokens(s)); const t2 = LY.toTex(LY.textToTokens(PR.tokensToText(LY.textToTokens(s)))); if (t1 === t2) pass++; else console.log('FAIL round trip', s, t1, '|', t2); } catch (e) { console.log('FAIL round trip', s, e.message); }
}
console.log(pass + '/' + total + ' passed');
if (pass !== total) process.exitCode = 1;
