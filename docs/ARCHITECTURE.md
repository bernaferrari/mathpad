# Architecture

How a line of text becomes an answer, and where each part lives. For the
language itself, see [LANGUAGE.md](./LANGUAGE.md).

## The big picture

```text
 page (main thread)                              calculation worker
 ───────────────────                             ──────────────────
 TipTap editor (components/editor/)              lib/math/notebook.worker.ts
   │  each edit                                    │
   ├─ math-extension ── NotebookRequest ──────────▶├─ MathEngine (lib/math-engine.ts)
   │    (MathWorkerClient)                         │    re-runs only lines whose inputs changed
   │                                               │    └─ expression.ts → evaluator.ts → builtins, units, …
   │◀──────────────────── NotebookEvaluation ──────┤
   │    (copied through lib/math/transport.ts)     │    + sparklines, diagrams, per-line scopes
   ├─ math-decorations: answers, work, errors      │
   ├─ typeset-extension: lines drawn as math       │
   └─ suggestions, scrubbing, LaTeX paste          │
                                                   │
 components/app/ (shell, side panel, graph) ─ GraphRequest / selection ─▶ same worker
 lib/notebook/storage.ts (localStorage + IndexedDB): the text is saved, never the answers
```

The plain text is the only source of truth. Answers, typeset math and shown
work are all derived from it, so they can be thrown away and recomputed at any
time. Keep it that way: anything that must survive a reload belongs in the text.

## The engine (`lib/math/`)

The engine evaluates in a web worker so a slow calculation never freezes typing.
Browser code imports only parsing (`lib/math/parse.ts`) for typesetting and
shown work, never the evaluator. The landing page's demo notebooks are the one
exception that runs the engine outside the worker, and they render on the server
(`components/landing/demo-preview.ts`). `lib/calculator.ts` is the public entry
point for evaluating single expressions, and `lib/math-engine.ts` for whole
notebooks.

| Module                                                   | Role                                                                                             |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `parser.ts`                                              | Tokens and the AST (`AstNode`). Implicit multiplication, units after numbers, `=>` answers       |
| `expression.ts`                                          | One line: assignments, `=>` chains, equations, result classification and formatting              |
| `evaluator.ts`                                           | `evaluateAst`, the AST interpreter, and scope lookup                                             |
| `calculus-calls.ts`, `plot-calls.ts`                     | Builtins that read their arguments as expressions (`deriv`, `solve`, `limit`, `plot`, …)         |
| `builtins.ts`                                            | Builtins that take values (`sqrt`, `mean`, `det`, `read_csv`, …)                                 |
| `operations.ts`                                          | Binary operators across numbers, complex numbers, quantities, dates and matrices                 |
| `units.ts`                                               | Unit vocabulary, dimensions and conversions                                                      |
| `rational.ts`, `exact-*.ts`, `symbolic-scalar.ts`        | Exact arithmetic, so `0.1 + 0.2` is `0.3` and `2^100` is exact                                   |
| `symbolic-algebra.ts`                                    | Public symbolic API; implemented in `symbolic-core`, `-factor`, `-calculus`, `-solve`, `-limits` |
| `solver.ts`                                              | Numeric and closed-form equation solving                                                         |
| `real-roots.ts`                                          | Sturm sequences and isolating intervals for real roots of exact polynomials                      |
| `limits.ts`                                              | `ExecutionBudget`: time and operation limits so no line can hang the worker                      |
| `bindings.ts`, `scope-history.ts`, `dependencies.ts`     | Variable scopes per line, and which lines depend on which names                                  |
| `transport.ts`, `worker-client.ts`, `notebook.worker.ts` | The worker boundary                                                                              |

**Correctness contract.** Prefer a clear error when the engine cannot verify an answer.
Anything it can't evaluate correctly throws an `Error` with a message a student
can act on, which becomes `type: "error"`. Every engine change adds a known-answer
case under `test/engine/golden/`.

**Values are `unknown`.** Engine values can be numbers, complex numbers,
quantities, matrices, data frames, dates or plots, so they're typed `unknown`
and narrowed with guards such as `isQuantity` and `isComplex`. `any` is banned
in application code by lint.

## Notebook evaluation (`lib/math-engine.ts`)

`MathEngine.process` walks the document top to bottom. Each line is keyed by its
text and its dependency stamp (the names it reads and their values). A line is
re-evaluated only when its own text or one of its inputs changed, so editing
line 40 of a 50-line notebook doesn't re-run lines 1 to 39. The cache
(`MathEngineCache`) stays inside the worker; the page only receives
`NotebookEvaluation`.

Lines run in order: redefining a name affects only the lines below it.

## The editor (`components/editor/`)

TipTap (ProseMirror) holds the text as one paragraph per line. Extensions add
everything else as decorations, so the document stays plain text:

| Module                                                             | Role                                                                      |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `math-extension.ts`                                                | Sends edits to the worker and keeps the latest evaluation in plugin state |
| `math-state.ts`                                                    | The plugin key, state and helpers shared by the pieces below              |
| `math-decorations.ts`                                              | Answers, unfolded work, "what changed" notes and errors for each line     |
| `math-actions.ts`                                                  | Define-above, typo fixes and dragging a number to scrub it                |
| `typeset-extension.ts`, `typeset-widgets.ts`, `active-notation.ts` | Lines you aren't editing drawn as math; the caret line stays editable     |
| `suggest-extension.ts`                                             | Autocomplete                                                              |
| `latex-paste-extension.ts`                                         | Pasting LaTeX converts it (via `lib/notebook/latex-import.ts`)            |

## The app shell (`components/app/`)

`mathpad-app.tsx` lays out the page and wires state together. Behaviour lives in
hooks (`use-library`, `use-backup`, `use-notebook-export`, `use-print`,
`use-file-drop`, `use-decimal-preference`, `use-pinned-nav`,
`use-app-shortcuts`) and focused components (`notebook-title`, `notebook-toolbar`, `sidebar`,
`side-panel`, `function-graph`, `command-menu`).

## Notebook features (`lib/notebook/`)

Pure functions over text and results, safe to use on the main thread:
formatting answers (`format.ts`), shown work (`explain.ts`), locales and decimal
commas (`locale.ts`), suggestions, templates and the cheatsheet, LaTeX and
MathML export, LaTeX import, diagrams, sparklines and graph sampling.

The solver and display code share `findEquationSign` in `math/source.ts`.
`parseEquation` supplies the two expression trees to MathML, LaTeX and
`solve-steps.ts`. The engine owns the answer. `calculation-steps.ts` adds
intermediate rows through `arithmetic-steps.ts`, `statistics-steps.ts` and
`conversion-steps.ts`. Arithmetic charges a budget for nodes and generated
text. Root counts and intervals come from the worker with the answer, so
opening or printing the working never runs a second root search.
`titles.ts` resolves headings, legacy names and explicit titles independently
of the storage backend.

## Storage and sharing

- **Library**: `storage.ts` keeps notebooks in localStorage and spills large
  texts to IndexedDB (`idb-storage.ts`). Images live in their own IndexedDB
  database (`images.ts`).
- **Backups**: `backup.ts` and `large-backup.ts` write and stream-read JSON
  backups, including images.
- **Share links**: `share.ts` puts the whole notebook in the URL fragment
  (`#nb=…`), compressed when the browser can. The fragment never reaches a
  server, so nothing is uploaded.
- **Offline**: `public/sw.js` caches the app.

## Guardrails

These run in `pnpm lint` and `pnpm test` (and `pnpm check:release`):

- `tsc --noEmit` with strict settings.
- `oxlint --deny-warnings`, including `typescript/no-explicit-any` in application
  code and `max-lines` (800 lines of code per file). When a file reaches the
  limit, split it along a real seam: a lazy-call module, a hook, a component.
- `test/conventions.test.ts`: every unit test lives in a feature folder and is
  named after what it covers. See `test/README.md`.

## Planned: real-time collaboration

Collaboration is planned, so new state should stay compatible with multiple
writers (for example Yjs): keep the notebook as plain text, keep derived state
derived, and avoid storing anything that two people could edit at once outside
the text.
