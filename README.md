# MathPad

**A math notebook that shows its work.** Write math the way you would on paper,
end a line with `=>`, and see the answer — then click it to see *how*.

```
price = 12.50
qty = 4
total = price * qty => 50
        └ price × qty = 12.5 × 4 = 50
```

Free, open source, private (notebooks never leave your device unless you share
a link), and it works offline.

## Why another calculator notebook?

MathPad is inspired by [Calca](http://calca.io), which proved that a text
document can be a great calculator. Calca is a tool for people who already know
the math. MathPad is built for people who are **learning** it, so it follows
three rules:

1. **Paper first.** A notebook is just lines: `# headings`, `// notes`, `x = 5`,
   `x * 2 =>`. No cells, no syntax to set up. What you'd write on paper works.
2. **Answers show their work.** Every answer unfolds into the formula, the
   formula with the numbers plugged in, and the result — after you change a
   number, the work opens with a quiet note of what changed (`Input: 2 → 3 ·
   Answer: 8 → 12`), kept only in memory for that editing session. Printing a
   notebook prints the working, so it can be handed in. A notebook takes its
   name from its first `# heading`; without one it stays an Untitled notebook,
   never echoing a formula.
3. **Make errors understandable.** Unsupported operations and undefined names
   give a useful explanation (`“accel” isn’t defined yet — give it a value on a
   line above`). Units are checked; `5 km + 3 kg` reports an error. Numerical
   approximations and supported limits are explained in Examples → Limits and accuracy.

And one habit it encourages: **ask “what if?”** Drag any number and watch every
answer that depends on it move.

## Features

- Live answers with `=>`, variables, functions, lists and statistics
- Import a local CSV as an editable notebook with a preview and summary
  calculations for a numeric column; source data stays in the notebook
- Live notation: lines you aren't editing read like a textbook — `a / b`
  becomes a fraction, `x^2` a superscript, `sqrt` a radical, `v0` is v₀ —
  and numbers stay draggable. The line you're editing stays structured too:
  the caret lives inside the fraction or exponent you're typing, Arrow Up/Down
  move between numerator and denominator, and clicking a symbol reopens it in
  place. The plain text source stays authoritative underneath — anything that
  can't be projected faithfully (long expressions, selections covering
  syntax that has no visible glyph, IME input) simply edits as source —
  while a selection across ordinary tokens and whole fractions highlights
  exactly what it covers. Select part of a calculation and type `(` to wrap it
  in parentheses — one undo removes exactly the wrap; typing `)` onto an
  existing bracket steps over it, and nested divisions like `14.50/55/2` read
  as one fraction with `14.50 ÷ 55` on top instead of a double stack
- Source view: the whole notebook exactly as typed — markdown markers, diagram
  source, image links and all — with a compact plain answer next to each
  expression. The calculation, number dragging and syntax ink stay live, and
  switching back restores everything, including open steps. Pick Rendered or
  Source in the View menu (desktop) or the ⋮ menu (phone), or use the command
  menu (⌘K): "Switch to Source view" / "Switch to Rendered view"
- Typing works like search: start a word and MathPad suggests functions,
  units, structures and your own names — by spelling or meaning (`root` finds
  `sqrt`); Enter/Tab to insert, Space to ignore.
  `fraction`, `power`, `matrix` and `definite` insert editable
  structures — Tab accepts a structure, then moves between numerator and
  denominator or cell to cell; Shift+Tab back, one more Tab steps out;
  Space keeps the word
- Greek names show as symbols (`theta` → θ) while the text stays plain
- Units and conversions (`5 km in miles`, `100 km / 2 hr`, `68 F in C`)
- Percent the way people say it (`150 + 10%`, `20% of 150`)
- `solve("2x + 3 = 11")` shows the algebra step by step (subtract 3,
  divide by 2…; quadratics via the discriminant), plus derivatives and integrals
- Typos get "Did you mean speed?" with a one-click fix
- One-input notebook functions get a mini graph when their sampled values can be plotted
- Diagrams: ```` ```mermaid ```` blocks render as themed SVG (flowcharts, pies,
  sequence, timelines… everything Mermaid 12 supports), and `${rent}` puts a
  live value in — drag the number and the chart redraws
- Click an answer for step-by-step working (typeset: x², √) — copy it as
  LaTeX for a lab report, or print with all work shown
- Explore graphs of one-input functions you define
- Starter notebooks for physics, statistics, algebra, geometry, chemistry, money
- A one-click first calculation and a short, editable welcome notebook
- Searchable Examples by task (discount, average, convert), with one-click
  insertion that preserves existing names, suggestions using your own values,
  and advanced topics collapsed
- In-app syntax, numerical limits, and browser-storage help
- Share a notebook as a link — the whole notebook lives in the URL fragment,
  so nothing is uploaded
- Images: paste, drop or snap a photo (the camera on phones); stored on the
  device, resized, included in backups. Web images load only when you click
- Back up every notebook and image to one file; import backups or .md/.txt
  files (drop them anywhere) — imports never overwrite
- Numbers the way you write them: decimal point (3.5) or comma (3,5),
  detected from your language — in comma mode lists use `;`, answers use
  your style, and starter notebooks are written in it too
- Works on phones (with a math key row), dark mode, offline, and stays in
  sync across open tabs. Playwright checks keyboard workflows and runs axe on key views.

See [docs/LANGUAGE.md](./docs/LANGUAGE.md) for syntax and supported operations.
The [usability study](./docs/USABILITY-TEST.md) includes tasks, scoring, and
an observation worksheet. Agent walkthroughs are recorded separately from
human participant evidence.
The [MathPad/Corca editing study](./docs/EDITOR-COMPARISON.md) uses the same
four-division expression in both editors. No participant results have been collected.

## Develop

```bash
pnpm install
pnpm dev      # http://localhost:3000 (landing) · /app (notebook)
pnpm test     # engine golden tests + notebook tests
pnpm e2e      # Chrome and Android/iPhone browser emulations against a production build
pnpm lint     # typecheck
pnpm build
```

### Deploying

No public production instance is known; MathPad is self-hosted. Absolute
social-preview (Open Graph/Twitter) image URLs need a real origin, and the
build figures it out in this order:

1. `SITE_URL`, when set at build time — the canonical override, e.g. behind a
   proxy that rewrites Host, or when statically rendering for one domain:

   ```bash
   SITE_URL=https://your-domain.example pnpm build
   ```

2. Vercel's production URL, automatically on Vercel deployments.
3. Otherwise the origin is derived per request from the `Host` header (with
   an exact `x-forwarded-proto` honored), so one self-hosted build serves
   correct previews for whatever domain it is actually deployed behind —
   nothing is hardcoded and no made-up domain is embedded.

| Path | What lives there |
|---|---|
| `lib/calculator.ts` | Public calculator exports |
| `lib/math/` | Typed syntax and evaluation, built-ins, units/arithmetic, calculus, solver, budgets and worker transport |
| `lib/math-engine.ts` | Evaluates a notebook incrementally; compact scope history preserves values at each line |
| `lib/notebook/` | Formatting, show-your-work, storage, sharing, templates, cheatsheet |
| `components/editor/` | TipTap editor and the decorations that draw answers |
| `app/page.tsx`, `components/landing/` | Landing page with a live demo notebook |
| `components/app/` | App shell at `/app`: notebooks, side panel, graph, commands |
| `components/ui/` | shadcn/ui components |
| `lib/site.ts` | Site settings — set `repoUrl` to show a source-code link |
| `test/` | Golden tests — every template and cheatsheet example must evaluate |
| `e2e/` | Playwright: typing, suggestions, dragging, sharing, comma locales, phone keys, speed |

Engine changes need a golden test (`test/golden_*.test.ts`) — a wrong answer is
the worst bug MathPad can have.

The notebook engine also has cache-equivalence tests: editing a document with
cached results must produce the same answers and errors as evaluating it fresh.
Variables and functions run top to bottom. A redefinition affects only later
lines; calls above a function definition report an undefined function. Failed assignments invalidate the variable until it is defined again.

Storage errors are recoverable: failed autosaves retain the latest draft in the
open tab, prevent switching away, and offer retry and download actions. Backups
include that draft even when browser storage is full. Damaged saved data is never
replaced with an empty library; its original contents can be downloaded for recovery.
Concurrent tab edits retain separate versioned heads; superseded text is reclaimed
after its successor is durable. Opening a tab never deletes empty notebooks.
Backups preserve notebook text and available photos, and list unavailable image IDs.
Large JSON backups are restored incrementally, with bounded entries, so they can
be imported even when the entire file is larger than 32 MB.

Notebook calculations and graph samples run in Web Workers with shared operation
and time budgets. Obsolete work is cancelled; a worker that exceeds its deadline
is terminated. Matrix constructors reject oversized allocations before creating them.
Parser depth/token limits, bounded list flattening, result/display budgets, and
file-size caps reject oversized work before expensive allocation or transfer.
Exports wait for a calculation matching the current text and number grammar;
backup snapshots synchronously include a pending draft even on the first failed save.
Run `pnpm check:release` to run the same checks as CI. On a new machine, run
`pnpm exec playwright install --with-deps chromium webkit` first. The command
typechecks, runs the unit suite, builds the production app, and tests it in
desktop Chromium and Android/iPhone emulation. Focused tests fail the release
check rather than silently skipping the rest of the suite.

Use a passing run with no known wrong-answer, data-loss, or blocked-workflow
defect as the stopping point for a candidate. New features and visual changes
belong in the next one. Browser emulation does not test a physical phone's
keyboard or screen reader.

The Flutter experiment is kept separately at
`~/Downloads/tiptap-editor-with-expressions/mathpad_mobile`. It retains its
original Git history and is not maintained alongside the web app.

## Credits

Diagrams are rendered by [Pele](https://pele.run) (MIT) by kepano — fast,
dependency-free Mermaid to SVG. MathPad loads it only for notebooks that
contain a diagram, with images disabled so shared notebooks can't fetch
anything.

## License

[MIT](./LICENSE) © 2026 Bernardo Ferrari
