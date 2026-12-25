# Unit tests

Vitest runs every `*.test.ts` under this folder (`pnpm test`). End-to-end
browser tests live in `e2e/` and run with Playwright (`pnpm e2e`).

## Layout

| Folder           | What it covers                                                                                                                   |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `engine/`        | The math engine: parsing, evaluation, units, symbolic algebra, solving, calculus, statistics, matrices, precision and limits     |
| `engine/golden/` | Known-answer tests. The engine must never return a confidently wrong answer; every engine change adds a case here                |
| `notebook/`      | Whole notebooks: incremental evaluation, shown work, formatting, locales, suggestions, templates, LaTeX/MathML, graphs, diagrams |
| `storage/`       | Saving, backups, images, sharing and the offline cache                                                                           |
| `worker/`        | The calculation worker and the data it sends to the page                                                                         |
| `site/`          | Site configuration                                                                                                               |
| `support/`       | Helpers shared by tests (not tests themselves)                                                                                   |

## Naming

Name a file after the feature it covers, in kebab-case: `engine/real-roots.test.ts`,
`storage/image-dedup.test.ts`. Put a regression test next to the feature it
protects, not in a file named after the review, audit or release that found the
bug. `test/conventions.test.ts` enforces this.

## Reading engine values

Engine results are typed `unknown` in application code, which must narrow them.
Tests may read them loosely with `loose()` from `support/loose.ts`, the one place
the suite opts out of strict typing.

## Independent root checks

SymPy generates `engine/golden/reference-roots.json` for symbolic families
and `engine/golden/polynomial-roots.json` for exact polynomial root counts.
Vitest checks the symbolic answers at three different offsets, including the
number of real branches. Run `uv run scripts/reference-roots.py` to regenerate
the fixtures when adding equations. The normal suite uses the checked-in
values and needs no Python installation.
