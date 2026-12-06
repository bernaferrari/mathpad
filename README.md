<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/hero-dark.png">
    <img alt="MathPad: a notebook where 'fuel = 6.8 L/100 km · distance => 28.56 L' unfolds into its working, next to the headline 'Math that shows its work.'" src="assets/readme/hero-light.png" width="100%">
  </picture>
</p>

<p align="center">
  <b>A math notebook for people who are learning math.</b><br>
  Write it the way you would on paper, end a line with <code>=&gt;</code>, and get the answer.<br>
  Click the answer to see how it was worked out.
</p>

<p align="center">
  <a href="#run-it">Run it</a> ·
  <a href="./docs/LANGUAGE.md">Language guide</a> ·
  <a href="#what-it-does">Features</a> ·
  <a href="#how-its-built">How it's built</a>
</p>

---

```text
price = 12.50
qty   = 4
total = price * qty            => 50
        └ total = price × qty
                = 12.5 × 4
                = 50
```

Free and open source. No account. Notebooks stay on your device unless you share a link, and the app works offline.

## Why another calculator notebook?

[Calca](http://calca.io) showed that a plain text document can be a great calculator. Calca is built for people who already know the math. MathPad is built for people who are still learning it, and it follows three rules.

**1. Paper first.** A notebook is just lines: `# headings`, `// notes`, `x = 5`, `x * 2 =>`. There are no cells and nothing to set up. If you'd write it on paper, it works.

**2. Answers show their work.** Every answer opens up into the formula, the formula with the numbers plugged in, and the result. After you change a number, the working opens with a short note of what changed, like `Input 2 → 3 · Answer 8 → 12`. Printing a notebook prints the working too, so you can hand it in.

**3. Errors explain themselves.** `“accel” isn’t defined yet — give it a value on a line above.` Units are checked, so `5 km + 3 kg` tells you that you can't add km and kg because they measure different things. A typo gets _Did you mean speed?_ with a one-click fix.

It also nudges you to ask **“what if?”**: drag any number, and every answer that depends on it moves.

## What it does

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/features-dark.png">
  <img alt="Four MathPad features: solve() steps, unit conversions with a clear error, a graph of x² − 2x, and percent and statistics" src="assets/readme/features-light.png" width="100%">
</picture>

#### Write

- **Live notation.** Lines you aren't editing read like a textbook: `a / b` becomes a fraction, `x^2` a superscript, `sqrt` a radical, and `v0` becomes v₀. While you type, the caret moves inside fractions and exponents. Arrow Up and Down move between numerator and denominator. The plain text underneath stays the source of truth.
- **Suggestions as you type**, found by spelling or by meaning (`root` finds `sqrt`). Type `fraction`, `power`, `matrix` or `definite` to insert a structure, then Tab through its slots.
- **Greek names as symbols.** `theta` shows as θ, and the text stays plain.
- **Source view** shows the notebook exactly as typed, with a short answer next to each line. Switch from the View menu or ⌘K.
- **Your number style.** Decimal point (3.5) or decimal comma (3,5), picked from your language.

#### Calculate

- Variables, functions, lists, statistics, matrices, derivatives and integrals
- **Units and conversions:** `5 km in miles`, `100 km / 2 hr`, `68 F in C`
- **Percent the way people say it:** `150 + 10%`, `20% of 150`
- **`solve("2x + 3 = 11")`** walks through the algebra one step at a time. Quadratics go through the discriminant.
- **CSV import** turns a local file into an editable notebook with a preview and summary statistics

#### See

- **Step-by-step working** for every answer, typeset properly, which you can copy as LaTeX for a lab report
- **Graphs.** One-input functions get a mini graph that you can open and explore.
- **Diagrams.** ` ```mermaid ` blocks render as themed SVG, and `${rent}` puts a live value inside one. Drag the number and the chart redraws.
- **Images.** Paste, drop or take a photo. Images are stored on the device and included in backups.

#### Keep and share

- **Share as a link.** The whole notebook lives in the URL fragment, so nothing gets uploaded.
- **Back up** every notebook and image to a single file. You can import backups, `.md` or `.txt` files, and an import never overwrites what you have.
- **Starter notebooks** for physics, statistics, algebra, geometry, chemistry and money, plus searchable examples sorted by task
- **Phones, dark mode, offline.** Phones get a math key row. Open tabs stay in sync with each other.

The [language guide](./docs/LANGUAGE.md) covers syntax and every supported operation.

## Run it

```bash
pnpm install
pnpm dev          # http://localhost:3000 is the landing page, /app is the notebook
```

| Command              | What it does                                                                                                |
| -------------------- | ----------------------------------------------------------------------------------------------------------- |
| `pnpm test`          | Engine golden tests and notebook tests (Vitest)                                                             |
| `pnpm e2e`           | Playwright on a production build: desktop Chrome plus Android and iPhone emulation                          |
| `pnpm lint`          | Typecheck                                                                                                   |
| `pnpm build`         | Production build                                                                                            |
| `pnpm check:release` | Everything CI runs. On a new machine, run `pnpm exec playwright install --with-deps chromium webkit` first. |
| `pnpm readme:images` | Re-render the README and social images from [`assets/readme/`](./assets/readme)                             |

### Deploying

MathPad is self-hosted, and there's no official public instance. The social-preview image needs an absolute URL, so the build works out the site origin in this order:

1. **`SITE_URL`** at build time, e.g. `SITE_URL=https://your-domain.example pnpm build`. Use this behind a proxy that rewrites `Host`.
2. **Vercel's production URL**, picked up automatically on Vercel.
3. **The request itself.** The origin comes from the `Host` header (and an exact `x-forwarded-proto`), so one build serves correct previews on whatever domain it runs behind.

## How it's built

Next.js, React 19, TipTap for the editor, and a math engine written for MathPad.

| Path                                  | What lives there                                                                          |
| ------------------------------------- | ----------------------------------------------------------------------------------------- |
| `lib/math/`                           | Parser, evaluator, built-ins, units, calculus, solver, budgets, worker transport          |
| `lib/math-engine.ts`                  | Incremental notebook evaluation with per-line scope history                               |
| `lib/notebook/`                       | Formatting, show-your-work, storage, sharing, templates, cheatsheet                       |
| `components/editor/`                  | TipTap editor and the decorations that draw answers                                       |
| `components/app/`                     | The `/app` shell: notebooks, side panel, graph, commands                                  |
| `app/page.tsx`, `components/landing/` | Landing page with a live demo notebook                                                    |
| `lib/site.ts`                         | Site settings. Set `repoUrl` to show a source-code link.                                  |
| `test/`                               | Golden tests. Every template and cheatsheet example has to evaluate.                      |
| `e2e/`                                | Playwright: typing, suggestions, dragging, sharing, comma locales, phone keys, speed, axe |

> [!IMPORTANT]
> A wrong answer is the worst bug MathPad can have. Engine changes need a golden test (`test/golden_*.test.ts`).

<details>
<summary><b>Engineering notes</b>: evaluation order, storage safety, resource limits</summary>

<br>

**Evaluation.** Lines run from top to bottom. Redefining a name only affects the lines below it. Calling a function above its definition reports it as undefined. A failed assignment invalidates the variable until it's defined again. Cache-equivalence tests check that editing a notebook with cached results gives the same answers and errors as evaluating it from scratch.

**Storage.** If an autosave fails, the latest draft stays in the open tab. You can't switch away from it, and you're offered retry and download. Backups include that draft even when browser storage is full. Damaged saved data is never replaced with an empty library, and its original contents can be downloaded. Concurrent edits in different tabs keep separate versioned heads, and text that has been superseded is reclaimed once its successor is saved. Opening a tab never deletes empty notebooks. Large JSON backups are restored a piece at a time with bounded entries, so files over 32 MB still import.

**Limits.** Calculations and graph samples run in Web Workers with shared operation and time budgets. Work that's no longer needed is cancelled, and a worker that misses its deadline is terminated. Parser depth and token limits, bounded list flattening, result and display budgets, matrix allocation checks and file-size caps reject oversized work before it allocates anything. Exports wait until the calculation matches the current text.

**Release bar.** A candidate is ready when `pnpm check:release` passes with no known wrong-answer, data-loss or blocked-workflow defect. New features and visual changes go into the next candidate. Browser emulation doesn't cover a physical phone's keyboard or screen reader.

**Studies.** The [usability study](./docs/USABILITY-TEST.md) has tasks, scoring and an observation worksheet. Agent walkthroughs are recorded separately from evidence from human participants. The [MathPad/Corca editing study](./docs/EDITOR-COMPARISON.md) uses the same four-division expression in both editors. Neither study has participant results yet.

</details>

## Credits

Diagrams are rendered by [Pele](https://pele.run) (MIT) by kepano, a fast, dependency-free Mermaid-to-SVG renderer. MathPad only loads it for notebooks that contain a diagram, and with images turned off, so a shared notebook can't fetch anything.

## License

[MIT](./LICENSE) © 2026 Bernardo Ferrari
