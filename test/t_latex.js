// LaTeX (as Texo emits it) -> solver text -> tokens -> parse.  node test/t_latex.js
const LT = require('../app/js/recognition/latex-to-text.js');
const LY = require('../app/js/math/layout.js');

const ok = [
  // [latex from the model, expected solver text]
  ['x ^ { 2 } - 5 x + 6 = 0', 'x^(2)-5x+6=0'],
  ['\\frac { 1 } { 2 } + \\frac { 3 } { 4 } =', 'frac(1,2)+frac(3,4)='],
  ['\\sqrt { x + 1 } = 3', 'sqrt(x+1)=3'],
  ['\\sqrt [ 3 ] { 8 }', '(8)^(1/(3))'],
  ['\\int _ { 0 } ^ { 1 } x ^ { 2 } d x', 'int_(0)^(1)x^(2)dx'],
  ['\\int_{0}^{\\pi} \\sin x \\, \\mathrm{d} x', 'int_(0)^(pi)sinxd x'],
  ['\\frac { d } { d x } x ^ { 3 }', 'd/dxx^(3)'],
  ['2 \\cdot 3 \\times 4 \\div 6', '2*3\\times 4/6'],
  // notation for proofs, vectors and calculus
  ['x \\leq 3', 'x <= 3'],
  ['\\frac { d y } { d x } = 2 x', 'frac(dy,dx)=2x'],
  ['\\frac { \\partial T } { \\partial t } = \\alpha \\frac { \\partial ^ { 2 } T } { \\partial x ^ { 2 } }', 'frac(\\partial T,\\partial t)=\\alpha frac(\\partial^(2)T,\\partial x^(2))'],
  ['\\vec { M } = \\vec { r } \\times \\vec { F }', '\\vec(M)=\\vec(r)\\times \\vec(F)'],
  ['\\mathbf { F } = m \\mathbf { a }', '\\vec(F)=m\\vec(a)'],
  ['\\therefore \\eta = 1 - \\frac { T _ { L } } { T _ { H } }', '\\therefore \\eta=1-frac(T_(L),T_(H))'],
  ['\\text { let } x = 2', '\\text(let) x=2'],
  ['\\nabla \\cdot \\vec { v } = 0', '\\nabla*\\vec(v)=0'],
  ['\\left( x + 1 \\right) ^ { 2 }', '(x+1)^(2)'],
  ['\\left[ x + 1 \\right]', '(x+1)'],
  ['y = \\ln ( x ) + e ^ { - x }', 'y=ln(x)+e^(-x)'],
  ['\\log _ { 2 } 8', 'log_(2)8'],
  ['\\cos \\theta = 0 . 5', 'costheta=0.5'],
  ['a = 1 2', 'a=12'],
  ['$\\dfrac{x}{2}=4$', 'frac(x,2)=4'],
  ['\\alpha + 1', '\\alpha+1'],
  ['\\sum _ { i = 1 } ^ { n } i', '\\sum_(i=1)^(n)i'],
  ['5 !', '5!'],
  // what Texo read from the two textbook images
  ['e ^ { A t } = \\sum _ { k = 0 } ^ { \\infin } { \\frac { A ^ { k } t ^ { k } } { k! } } = I + A t + { \\frac { A ^ { 2 } t ^ { 2 } } { 2! } } + \\cdots',
    'e^(At)=\\sum_(k=0)^(\\infty)(frac(A^(k)t^(k),k!))=I+At+(frac(A^(2)t^(2),2!))+...'],
  ['\\Delta p = 3 2 \\bigg ( \\frac { L } { D } \\bigg ) \\frac { \\mu \\bar { v } } { D } = 6 4 \\bigg ( \\frac { L } { D } \\bigg ) \\bigg ( \\frac { \\mu } { \\rho \\bar { v } D } \\bigg ) \\frac { \\rho \\bar { v } ^ { 2 } } { 2 } = \\frac { 6 4 } { \\mathrm { R e } } \\bigg ( \\frac { L } { D } \\bigg ) \\frac { \\rho \\bar { v } ^ { 2 } } { 2 }',
    '\\Delta p=32(frac(L,D))frac(\\mu \\bar(v),D)=64(frac(L,D))(frac(\\mu,\\rho \\bar(v)D))frac(\\rho \\bar(v)^(2),2)=frac(64,"Re")(frac(L,D))frac(\\rho \\bar(v)^(2),2)'],
];
const unsupported = ['| x | = 2', '\\begin{matrix} 1 \\end{matrix}', '\\lim _ { x \\to 0 } x', 'x \\pm 1'];

let pass = 0, fail = 0;
for (const [tex, want] of ok) {
  const r = LT.convert(tex);
  let parsed = false, err = '';
  try { LY.parseLine(LY.textToTokens(r.text)); parsed = true; } catch (e) { err = e.message; }
  if (r.text === want && parsed) pass++;
  else { fail++; console.log('FAIL', JSON.stringify(tex), '->', JSON.stringify(r.text), 'want', JSON.stringify(want), parsed ? '' : 'parse: ' + err); }
}
for (const tex of unsupported) {
  const r = LT.convert(tex);
  if (r.text === null && r.error && r.latex) pass++;
  else { fail++; console.log('FAIL (should be unsupported)', JSON.stringify(tex), '->', JSON.stringify(r)); }
}
// KaTeX spelling fixes survive into the display LaTeX
const o = LT.convert('x \\rarr \\infin');
if (o.latex === 'x \\rightarrow \\infty') pass++; else { fail++; console.log('FAIL clean', o.latex); }

console.log(pass + '/' + (pass + fail) + ' passed');
process.exit(fail ? 1 : 0);
