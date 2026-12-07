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
| Practice quiz | Practice tab: 7 topics × 3 levels, plus "problems like my equation"; you answer by hand |
| — | Lines ending in `=` get their value written in red next to them; `a = 5` defines `a` for the lines below |
| — | Simplify, expand, factor, derivative (rule names), integral (indefinite and definite) |
| — | Scribble over ink to erase it; Pencil-only mode (fingers scroll); undo/redo; everything saved on the device |

## Files

```
index.html        layout and styles; loads KaTeX, math.js 15.2.0 and nerdamer 2.1.0 from cdn.jsdelivr.net
js/glyphs.js      built-in symbol shapes (strokes in a box), vertical metrics, priors
js/recognizer.js  $P point-cloud matcher, stroke grouping, dot / line / root rules
js/layout.js      2-D structure (fractions, roots, integrals, powers, subscripts) -> tokens -> LaTeX + AST; text parser
js/solver.js      Math Assistant actions and step generation
js/practice.js    problem generators and answer checking (equivalent forms accepted)
js/app.js         ink capture, notebook rows, pane, graph, practice and train screens, model hook
test/             node tests (synthetic handwriting) and Playwright browser checks
```

Run it locally with `python3 -m http.server` in the folder, then open `http://localhost:8000`. It has to be served, not opened as a file, because it loads the `js/` files.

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
python3 test/flow.py       # headless Chrome walk-through (needs Playwright)
```

## Known limits of the no-model version

- Accuracy depends on your handwriting. Ten minutes in **Train** (or simply fixing misreads, which it learns from) makes the biggest difference.
- Confusable pairs: s/5, z/2, g/9, b/6, 1/l, 0/o. Context rules favour digits; you can switch off letters you never use in Settings.
- Matrices, limits, sums, inequalities and multi-line systems are not recognised yet.
- Practice and solving need the CDN libraries, so the first load needs a connection.
