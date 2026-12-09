# Math Ink

Handwriting-to-math for iPad. You write with Apple Pencil, it typesets what you wrote, and then it solves, graphs and checks it. Version 1 has **no machine-learning model**: recognition uses template matching plus geometry rules. The code is laid out so you can swap a model in later.

## What it does (parity with Microsoft Ink to Math / Math Assistant)

| Ink to Math / Math Assistant | Math Ink |
|---|---|
| Write an equation, see a typed preview | Live preview of the line you are writing (Math Assistant pane) |
| Lasso part of it and pick the right reading | Tap any symbol in the preview, or lasso ink → *Fix symbol*; the fix is learned |
| Convert ink to a typed equation | **Ink to Math** button: the ink becomes typeset math on the page |
| Edit the equation | **Type a fix** (plain-text editor) |
| Solve with steps | Evaluate (order-of-operations steps), solve linear/quadratic (steps), higher-degree and transcendental (exact via CAS, else numeric) |
| Graph with key features | Graph with zeros, intercept, min/max, crossings; pan and zoom |
| Practice quiz | Practice tab: **Algebra** (7 topics × 3 levels, "like my equation"), plus **Derive / Recall / Apply** for six engineering subjects, graded on your steps |
| — | Lines ending in `=` get their value written in red next to them; `a = 5` defines `a` for the lines below |
| — | Simplify, expand, factor, derivative (rule names), integral (indefinite and definite) |
| — | Scribble over ink to erase it; Pencil-only mode (fingers scroll); **two-finger tap = undo, three-finger tap = redo** (one finger never undoes); everything saved on the device |
| — | **Text tool (Aa)**: tap the page, then write in cursive with Apple Pencil; iPadOS Scribble turns it into text, offline. Typing works too. On the practice pad the **Text** button adds a reason line that counts toward the grade |
| — | Words and reasoning marks inline: "let", "since", "where", "for all", ∴ ∵ ⇒ →, cursive words shown as prose |

## Part of McGinn's Desk

Math Ink is the handwriting front end for **McGinn's Desk**, the homework helper. Students write on an iPad, lasso a formula, and get help working through it, with practice that grades their work. The code is not merged with the Desk yet, but it already uses the Desk's look, from `app/styles/desk-tokens.css`. The folders below are split along the lines the merge will follow.

## Files

```
app/                          everything the browser loads (serve this folder)
  index.html                  markup only; loads KaTeX, math.js 15.2.0, nerdamer 2.1.0 from cdn.jsdelivr.net
  assets/                     McGinn's Desk mark and touch icon
  styles/
    desk-tokens.css           McGinn's Desk colours and fonts (shared; keep in step with the Desk's index.css)
    math-ink.css              Math Ink components, by screen
  js/recognition/             ink -> what was written
    glyphs.js                 built-in symbol shapes, vertical metrics, priors
    recognizer.js             $P point-cloud matcher, stroke grouping, dot / line / root rules
    latex-to-text.js          model LaTeX -> solver text (pure, node-tested)
    texo-engine.js            Texo engine: draws the ink as an image, queues requests, registers with MathInk
    texo-worker.js            Texo model in a Web Worker (Transformers.js, alephpi/FormulaNet)
  js/math/                    what was written -> answers (no DOM; reusable on the Desk's server)
    layout.js                 2-D structure -> tokens -> LaTeX + AST; text parser
    solver.js                 Math Assistant actions and step generation
    practice.js               problem generators and answer checking
    library.js                subject packs: ~47 formulas and 12 derivations (materials, thermo, heat transfer, fluids, controls, vector mechanics)
    formulas.js               formula matching, numeric evaluator (vectors, d/dx, ∂, integrals, sums), step checking and grading
  js/ui/
    app.js                    ink capture, notebook rows, pane, graph, practice and train screens, model hook
test/                         node tests (synthetic handwriting) and Playwright browser checks
```

**Merging later:** `js/math/` and `js/recognition/latex-to-text.js` are plain UMD modules with no DOM, so they can move into the Desk's `shared/` folder as they are. `js/recognition/` becomes a client module. `js/ui/app.js` is the only part that would be rewritten as React components. The Desk's `shared/mathNotation.ts` is where the two notation layers meet.

Run it locally by serving the `app` folder, for example with `npx http-server app -p 8765` or `cd app; python -m http.server 8765`, then open `http://localhost:8765`. It has to be served, not opened as a file, because it loads the `js/` files and the Texo worker.

## Notation beyond algebra

- **Greek letters.** The templates know α β γ δ ε ζ η θ λ μ ξ π ρ σ τ φ χ ψ ω and Γ Δ Θ Λ Ξ Π Σ Φ Ψ Ω. Greek letters that look like Latin ones (ι κ ν ο υ, Α Β Ε …) are left out. Greek reading is **off by default** so it doesn't steal x, a, p or 0. Turn it on in Settings, or pick a Greek set in Train → Quick calibration. θ and π are always on. Texo reads every Greek letter regardless.
- **Variables:** Greek by name (`\mu`, `\Delta`), accents (`\bar(v)` → v̄; also hat, dot, vec, tilde), Δ before a letter is one quantity (Δp), and named quantities go in quotes (`"Re"`). Also factorials (`k!`), sums (`\sum_(k=0)^(n)`, `\infty`) and `...` for the rest of a series.
- **Known formulas:** when a line states a formula from `formulas.js` (Hagen–Poiseuille, Darcy–Weisbach, Reynolds number, Newton's second law, matrix exponential and so on), the Math Assistant shows its name, subject, what each symbol means, and when to use it. It is matched numerically, so rearranged forms such as a = F/m count. Entries use the same fields as McGinn's Desk's equation library.
- **Check each step:** a line like `A = B = C` is checked one "=" at a time by putting random values into every variable. If a step needs a known definition, the check says so: for example, the step to 64/Re works once Re = ρv̄D/μ is used. Infinite series and "…" can't be checked with numbers, and the assistant says so.

- **Words and logic.** About 150 words are read as prose (let, since, where, thus, for, all, assume, substitute, …); any separate lowercase word of 5+ letters is too, and a long cursive scribble shows as a grey placeholder. Words split a line into clauses, so "let θ = T − T_f" or "∴ η = 1 − T_L/T_H" still checks the maths. Write ∴ and ∵ as three dots (triangle up / down); "..." in a row is an ellipsis. Relations: = < > ≤ ≥ ≠ ≈, arrows → ⇒.
- **Vectors.** Arrow, hat, bar and dot accents (\vec(F), \hat(i), ẋ, ẍ). × between vectors is the cross product, · the dot product; î ĵ k̂ are the axes, so \vec(M)=\vec(r)\times \vec(F) is checked with random 3-vectors.
- **Calculus.** d/dx, rac(dy,dx), rac(\partial T,\partial x), rac(\partial^(2)T,\partial x^(2)), ∇, definite integrals. Derivatives of known expressions are evaluated numerically; derivatives of unknown functions (dT/dt in an ODE) are kept as named quantities.
- **Capitals.** Every letter A–Z can be read and trained. A B D E F G H I J K L M N P Q R T Y have their own shapes; C O S U V W X Z share their lowercase shape and are told apart by size (as tall as the digits → capital).

## Practice and grading

Practice has four modes (right-hand column):

- **Algebra:** the original one-answer drills.
- **Derive:** prove a result from givens, e.g. Hagen–Poiseuille from Darcy–Weisbach, Carnot efficiency, lumped capacitance, closed-loop transfer function, moment of a force. Write it **over several lines**; each line is read separately.
- **Recall:** write a formula from its name and symbol list.
- **Apply:** a formula with random numbers in sensible ranges; find the missing quantity.

**Reading with the problem in mind:** on the practice pad the reader knows the problem's symbols (from its givens, definitions and target, plus anything you introduce with "let"). Those symbols are always readable, even Greek ones switched off in Settings, and win close calls: a q next to "=" stays q instead of 9, k stays lowercase, and an arrow that breaks a line is retried as a fraction bar. If a line doesn't parse, or uses a symbol foreign to the problem, close second choices are tried and the reading that fits is kept. On synthetic handwriting this lifts whole-line accuracy from 23% to 86% (messy writing: 17% to 53%); 
ode test/t_context.js measures it.

**How work is graded** (MI_Formulas.gradeWork): the problem defines a small world (random values for the base quantities, the problem's definitions applied in order). Every = you write must hold in that world.
- A wrong step is diagnosed: *off by a constant factor* (e.g. a dropped ½), *sign error*, *off by a constant*, or *vector vs scalar*.
- New symbols are fine once introduced: let θ = T − T_f. Lines with symbols the problem doesn't know are marked *not checked*, not wrong.
- Score /100: valid steps 40 (halved if they lead nowhere), result 35 (22 for an equivalent unsolved form), key steps shown 15, reasoning words (since, using, ∴ …) 10. Letter grade, then feedback and suggestions. Apply gives 50 for the right number (1%), 30 for valid steps, 20 for writing the formula used.

### McGinn's Desk hook

`js
// same page
MathInk.practice.start({ equation: { title, subject, formula /* LaTeX */, variables, guidance }, mode: 'apply' /* or 'recall' */ });
MathInk.practice.start({ subject: 'Thermodynamics', mode: 'derive' });   // optional id: 'd_carnot'
MathInk.practice.onGrade(result => { /* { score, grade, feedback, suggestions, steps, keySteps, work, task } */ });
MathInk.practice.subjects(); MathInk.practice.formulas(); MathInk.practice.derivations();

// iframe: post in, grades come back to the page that asked
frame.contentWindow.postMessage({ type: 'mathink:practice', subject: 'Heat transfer', mode: 'derive' }, origin);
window.addEventListener('message', e => { if (e.data.type === 'mathink:grade') save(e.data); });

// URL
index.html?practice=derive&subject=Fluid%20mechanics&id=d_hagen
index.html?practice=apply&eq={"title":"Reynolds number","formula":"\\mathrm{Re}=\\frac{\\rho V D}{\\mu}"}
`

A Desk equation (the EquationView fields) is converted with latex-to-text.js, so anything the Desk stores as LaTeX works, including \vec, \mathbf, \partial, \times, \le and \text{}.

## Texo recognition (optional engine)

Settings → Recognizer → **Texo model** switches line reading to [Texo](https://github.com/alephpi/Texo), a 20M-parameter formula-recognition model (Hugging Face repo `alephpi/FormulaNet`). It runs on the device in a Web Worker with [Transformers.js](https://github.com/huggingface/transformers.js) 3.7.5.

- **First use** downloads about 80 MB from huggingface.co. The browser then caches the files, so Texo works offline afterwards. A status chip in the Math Assistant shows download progress and timing.
- **How it plugs in:** through `MathInk.registerLineRecognizer`. The template reading still shows instantly while Texo works, and stays if Texo fails or is offline. While you write, only the newest line is queued. A symbol you fixed by hand keeps the template reading for that ink.
- **What it changes:** Texo reads the whole line as an image, so it copes with messier writing and much more notation (Greek letters, ≤, sums, limits, matrices) than the templates. Display uses Texo's LaTeX. `latex-to-text.js` converts it for the solver; when it uses notation the solver can't compute yet, the pane says which piece.
- **Speed:** a few seconds a line in desktop Chrome on WASM; expect it to be slower on an iPad. WebGPU is not used yet.
- **Licence:** Texo's code and weights are **AGPL-3.0**. Math Ink only downloads and runs the published model, and keeps it isolated behind the engine hook. If McGinn's Desk is ever offered to others as a service with Texo turned on, AGPL may require publishing the app's source. Check that before launch, or swap in a differently licensed model through the same hook.

## Pipeline

```
strokes ─▶ rows (vertical clustering)
        ─▶ symbols: candidate groups of touching/stacked strokes, each scored by $P against
           built-in + your trained templates; the cheapest partition wins (recognizer.segment)
        ─▶ structure: fraction bars, √ extents, ∫ limits, then baseline/size → superscripts/subscripts
        ─▶ tokens  (numbers merged, sin/cos/ln… detected, letter↔digit context fixes)
        ─▶ LaTeX for display  +  AST for computing (math.js / nerdamer strings)
```

## Adding a model later

There are two hooks. Both are on `window.MathInk`.

**1. Replace only the symbol classifier** (keeps grouping and layout):

```js
MathInk.registerSymbolClassifier(strokes => {
  // strokes: [[ [x,y,pressure,t], ... ], ...]  for ONE candidate symbol
  // return candidates, lower cost = better; labels from MI_Recognizer.labels()
  return [{ label: '7', cost: 0.2 }, { label: '1', cost: 1.4 }];
});
```

A small CNN on a 28×28 rasterised symbol (TensorFlow.js or ONNX Runtime Web) is the natural first model. Train it on CROHME/MathWriting and fine-tune it on your own samples.

**2. Replace the whole line** (e.g. an encoder–decoder or a vision LLM):

```js
MathInk.registerLineRecognizer('my-model', async ({ strokes, image }) => {
  const canvas = image();            // white-background rendering of the line
  return { text: 'x^2-5x+6=0' };     // plain-text math, see syntax below
});
MathInk.useEngine('my-model');
```

The text syntax is `^` and `_` for scripts (with `(...)` grouping), `frac(a,b)`, `sqrt(...)`, `int_a^b ... dx`, `d/dx ...`, plus `sin cos tan ln log exp pi theta`.

**Training data:** `MathInk.getDataset()` (or *Copy ink dataset* in Train) returns your trained symbols and corrections, plus every notebook line with its strokes and the reading you accepted.

**Hosting constraint:** a published Claude artifact cannot `fetch()` other hosts. A model has to run inside the page: load the runtime from `cdn.jsdelivr.net` and ship the weights as files of the artifact. The alternative is the artifact "sample" capability, which can send the line image to Claude.

## Tests

```
node test/t_symbols.js     # isolated symbols, synthetic handwriting  (≈97% top-1, 100% top-3)
node test/t_expr.js        # 28 expressions × 3 writers; AMT=1.3 SEED=900 for heavier distortion
node test/t_solver.js      # solver outputs
node test/t_practice.js    # generators + checking
node test/t_latex.js       # model LaTeX -> solver text
node test/t_formulas.js    # known formulas, step checking, Greek/bar/Re round trip
node test/t_fn.js          # sin/cos/tan/ln/log found in synthetic handwriting (AMT=1.5 for messier)
node test/t_notation.js    # words, ∴/∵, vectors, ∂, d/dx, relations, round trips
node test/t_context.js     # reading with the problem's symbols vs without (AMT=1.4 for messier)
node test/t_grading.js     # every library formula and derivation, grading and error diagnosis, Apply, Recall, Desk equations
node test/texo_cases.js    # writes synthetic ink (AMT=1.6 for messy) to test/out/ for a Texo vs templates check
python3 test/flow.py       # headless Chrome walk-through (needs Playwright)
```

## Known limits of the no-model version

- Accuracy depends on your handwriting. Ten minutes in **Train** (or simply fixing misreads, which it learns from) makes the biggest difference.
- Confusable pairs: s/5, z/2, g/9, b/6, 1/l, 0/o. Context rules favour digits; you can switch off letters you never use in Settings.
- Matrices and limits are not recognised by the templates (Texo reads them). Inequalities are read but not graded.
- Free handwritten prose is only read word-by-word for known words; long cursive is shown as a placeholder, not transcribed.
- Practice and solving need the CDN libraries, so the first load needs a connection.
