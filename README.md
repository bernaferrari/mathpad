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
   formula with the numbers plugged in, and the result. Printing a notebook
   prints the working, so it can be handed in.
3. **Never confidently wrong.** If MathPad isn't sure, it says so — kindly, with
   a hint (`“accel” isn’t defined yet — give it a value on a line above`).
   Units are checked; `5 km + 3 kg` is an error, not a number.

And one habit it encourages: **ask “what if?”** Drag any number and watch every
answer that depends on it move.

## Features

- Live answers with `=>`, variables, functions, lists and statistics
- Live notation: lines you aren't editing read like a textbook — `a / b`
  becomes a fraction, `x^2` a superscript, `sqrt` a radical, `v0` is v₀ —
  and numbers stay draggable. Click a line to edit the plain text (switch it
  off from the command menu)
- Typing works like search: start a word and MathPad suggests functions,
  units and your own names — by spelling or meaning (`root` finds `sqrt`),
  each with a live example; Enter/Tab to insert, Space to ignore
- Greek names show as symbols (`theta` → θ) while the text stays plain
- Units and conversions (`5 km in miles`, `100 km / 2 hr`, `68 F in C`)
- Percent the way people say it (`150 + 10%`, `20% of 150`)
- `solve("2x + 3 = 11")` shows the algebra step by step (subtract 3,
  divide by 2…; quadratics via the discriminant), plus derivatives and integrals
- Typos get "Did you mean speed?" with a one-click fix
- Every `f(x) = …` line draws a mini graph of its shape
- Diagrams: ```` ```mermaid ```` blocks render as themed SVG (flowcharts, pies,
  sequence, timelines… everything Mermaid 12 supports), and `${rent}` puts a
  live value in — drag the number and the chart redraws
- Click an answer for step-by-step working (typeset: x², √) — copy it as
  LaTeX for a lab report, or print with all work shown
- Graph any function you define
- Starter notebooks for physics, statistics, algebra, geometry, chemistry, money
- Cheatsheet with one-click examples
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
  sync across open tabs; no accessibility violations (axe-checked)

See [docs/LANGUAGE.md](./docs/LANGUAGE.md) for everything MathPad understands.

## Develop

```bash
pnpm install
pnpm dev      # http://localhost:3000 (landing) · /app (notebook)
pnpm test     # engine golden tests + notebook tests
pnpm e2e      # real browsers (Chrome + iPhone Safari) against a production build
pnpm lint     # typecheck
pnpm build
```

| Path | What lives there |
|---|---|
| `lib/calculator.ts` | Expression evaluation, units, functions |
| `lib/math/` | Syntax parser and complete-result validation |
| `lib/math-engine.ts` | Evaluates a notebook line by line (incremental) |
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
Function definitions are hoisted, so changing or removing one invalidates earlier
calls too. Failed assignments invalidate the variable until it is defined again.

Storage errors are recoverable: failed autosaves retain the latest draft in the
open tab, prevent switching away, and offer retry and download actions. Backups
include that draft even when browser storage is full. Damaged saved data is never
replaced with an empty library; its original contents can be downloaded for recovery.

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
