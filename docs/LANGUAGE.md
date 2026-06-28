# MathPad language notes

MathPad is **Calca-first**: line-oriented notes with live `=>` results in TipTap (web). Flutter mobile is a **preview subset**.

## Product lane (award / demos)

**Web is the product surface.** Mobile does not claim full parity. Engine alignment is tracked via:

- Web: `test/golden_native.test.ts` + `test/golden_native_extended.test.ts`
- Mobile VM: `mathpad_mobile/tool/run_goldens.dart` (`pnpm test:mobile-goldens`)

## Engines (web)

| Engine | Implementation | Best for |
|---|---|---|
| **Native (default)** | `lib/calculator.ts` | Units, algebra, matrices, Calca functions, plots |
| **Starlark (optional)** | `starlark-rust` WASM | Deterministic Python-like snippets |

Import Native helpers from `@/lib/calculator` (or `@/lib/math`, which re-exports the calculator façade).

### Native line semantics

- Comments: `//` or `#` at line start ignored in document parse.
- Assignment: `x = 2`, compounds via reassignment in document order.
- Live result: suffix `=>`.
- Functions: `f(x) = x * 2` or multi-line body ending with `end`.

### Starlark

- Toolbar **Starlark** mode: every line evaluated as Starlark.
- **Fenced cells**: code block language `starlark` / `star` / `bzl` runs under WASM even in Native mode; variables merge into the doc env when numeric.
- Builtins: `sqrt`, `sin`, `cos`, … — not full Calca units/matrices.
- Recompute: **Mod-Enter** forces decoration refresh.

### Keyboard

| Shortcut | Action |
|----------|--------|
| `=>` at EOL | Show inline result (Native) |
| `/` | Slash insert menu |
| Mod-Enter | Force math recompute (`calca-refresh`) |

## Persistence & security

Local library is default. Remote Turso actions require `requireUserId()` — documents include `user_id`. Use `MATHPAD_ALLOW_ANON=1` only for local development remote sync.

## Mobile

Preview only. Settings About string states subset status. Prefer Dart VM goldens over `flutter test` when the Flutter SDK is mismatched.

## Incremental evaluation (web)

`MathEngine.process(doc, cache)` stores line keys + variable snapshots on TipTap `storage.mathCache`. Unchanged prefix lines reuse prior variable state; only the dirty suffix is re-evaluated (Native mode). Identical `doc.textContent` returns the previous cache object entirely.

