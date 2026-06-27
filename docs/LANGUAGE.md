# MathPad language notes

MathPad is **Calca-first**: line-oriented notes with live `=>` results in TipTap (web) or Quill (mobile).

## Engines (web)

| Engine | Implementation | Best for |
|---|---|---|
| **Native (default)** | TypeScript `lib/calculator.ts` + `MathEngine` | Units, algebra, matrices, Calca functions, plots, NLP-ish sugar |
| **Starlark (optional)** | `starlark-rust` → WASM (`lib/starlark/`) | Deterministic Python-like snippets; limited Calca sugar |

Switch in the toolbar (**Engine**). Starlark loads ~3MB WASM lazily from `/starlark/mathpad_starlark_bg.wasm`.

### Native line semantics

- Comments: lines starting with `//` or `#` are ignored.
- Assignment: `x = 2`, `x: 2`, compounds `+=` `-=` `*=` `/=`.
- Live result: suffix `=>` evaluates the LHS (or variable name after assign) and shows a badge.
- Functions: `f(x) = x * 2` or multi-line `f(x) =` … `end`.
- Units / quantities, matrices, stats, dataframes, `plot(...)` — see in-app Reference panel.

Golden expectations live in `test/golden_native.test.ts` (source of truth for the web native engine).

### Starlark subset

- Assignments and expressions (`1 + 2 * 3`, `x = 10`).
- Builtins: `sqrt`, `sin`, `cos`, `tan`, `abs`, `floor`, `ceil`, `round`, `pow`, `min`, `max`, `log`, `log10`, `exp`, `pi()`, `e()`.
- **Not** supported: Calca multi-line `f(x)=`/`end`, units, matrices, `plot`, NLP percent phrases — use **Native**.

Go Starlark WASM was benchmarked in `go-starlark-wasm/` (~5.2MB); not wired into the app.

## Mobile (`mathpad_mobile`)

Flutter app is a **preview / subset** of Native semantics (Dart `engine.dart` + `math/*`). It is **not** guaranteed to match web golden tests yet.

Tracked alignment:

- Same conceptual model: variables, `=>`, matrices, algebra helpers.
- Differences allowed: parser edge cases, fetch/CSV stubs, chart mapping.
- Goal: port cases from `test/golden_native.test.ts` into `mathpad_mobile/test/golden_native_test.dart` over time; failing cases document gaps.

Banner in the mobile settings / about area states **“Mobile preview — subset of web Native engine.”**

## Persistence

| Surface | Store |
|---|---|
| Web (default) | `localStorage` library `mathpad_documents_v1` via `lib/documents/local-store.ts` |
| Web (optional server) | Turso/libSQL via `app/actions/documents.ts` when configured |
| Mobile | SQLite via `database/database.dart` |

Export formats: plain text/markdown (`.md`), HTML (`.html`), MathPad JSON (`.mathpad`).

## Fenced Starlark cells (web)

In **Native** engine mode, insert a TipTap code block with language `starlark` (or `star` / `bzl`). The whole cell runs under Starlark WASM; variables merge into the document env for later Native lines where types allow. A result badge appears under the cell.

Slash / markdown-style entry depends on editor; language attribute on the code block is what matters.

## Mobile golden runner

Flutter framework on some hosts may not run `flutter test`. Prefer:

```bash
cd mathpad_mobile && dart run tool/run_goldens.dart
```

This exercises the same cases as web `test/golden_native.test.ts` without loading the broken widget binding.
