# Plan 002: Semantic core trust — one Native engine path + incremental eval

> **Drift check**: `git diff --stat 0d372c9..HEAD -- lib/calculator.ts lib/math-engine.ts lib/math/ test/golden_native.test.ts components/calca-extension.tsx`

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: HIGH (math regressions) — characterization tests first
- **Depends on**: none (but **blocks** credible award demos)
- **Category**: tech-debt | tests | perf | correctness
- **Planned at**: commit `0d372c9`, 2026-06-27

## Why this matters

Judges and power users punish **wrong answers** and **janky re-eval** harder than missing features. Today:

- `lib/calculator.ts` is ~1700 lines monolith.
- `lib/math/*` exists as modular exports (`lib/math/index.ts` re-exports parser/evaluator) but **the live app still imports primarily from `@/lib/calculator`** via `math-engine.ts` and tests — dual paths risk drift.
- Full-document `processDocument` runs on many transactions (selection-only is partially skipped in `calca-extension.tsx` plugin `apply`).

Award bar: **deterministic goldens + sub-16ms feel for typing on medium notes**.

## Current state

- Live path: `components/calca-extension.tsx` → `MathEngine` in `lib/math-engine.ts` → `evaluateExpression` from `@/lib/calculator`.
- Modular aspirant: `lib/math/evaluator.ts`, `parser.ts`, `functions.ts`, `units.ts`.
- Goldens: `test/golden_native.test.ts` (12 cases) — **must not shrink**; only grow.
- Mobile alignment: `mathpad_mobile/tool/run_goldens.dart` (VM).

**Convention**: Prefer functional style; Bun not required in this package (Next + vitest). Tests use vitest; run from package root with `pnpm test`.

## Commands

| Purpose | Command | Expected |
|---------|---------|----------|
| Tests | `pnpm test` | all pass |
| Filter goldens | `pnpm exec vitest run test/golden_native.test.ts` | pass |
| Mobile | `pnpm test:mobile-goldens` | All goldens passed |

## In scope

- `lib/calculator.ts`, `lib/math/**`, `lib/math-engine.ts`
- `test/golden_native.test.ts` and new `test/golden_native_extended.test.ts` if needed
- `components/calca-extension.tsx` only for dirty-line / cache wiring if required
- Docs touch: `docs/LANGUAGE.md` one paragraph on single import path

## Out of scope

- Starlark WASM size
- Flutter UI
- Visual redesign (plan 001)

## Steps

### 1. Characterization lock (do not refactor yet)

Expand `test/golden_native.test.ts` (or sibling file) to **≥25 cases** covering:

- units smoke (if supported by current calculator API — use patterns already in calculator tests)
- compound assign `+=`
- comment lines ignored in `parseDocument`
- error path: division by zero throws or returns error type — **match current behavior**, document in test name

Run `pnpm test` — all green. Commit characterization in the same PR as later steps only if green throughout.

### 2. Single import façade

Make **one** public entry for Native math:

- Option A (preferred): Change `lib/calculator.ts` to re-export from `lib/math/*` and move implementations fully into `lib/math/` over this plan’s PR **or**
- Option B: Deprecate `lib/math` by deleting unused modules if they diverge — **only if** `rg "from \"@/lib/math" -g'*.{ts,tsx}'` shows near-zero usage.

**Executor**: run `rg 'from \"@/lib/math|from \"../lib/math|from \"@/lib/calculator' --glob '*.{ts,tsx}'` and record in PR notes.

Goal: `math-engine.ts` imports **only** the façade. No dual evaluate implementations.

**Verify**: `pnpm test`; no production import of both diverging evaluators.

### 3. Incremental document eval (perf)

In `MathEngine.process`:

- Keep full pass for correctness first.
- Add optional cache: `Map<pos, { textHash, result }>` invalidated when `node.textContent` changes; still must re-run **prefix** for variable dependency (Calca semantics = top-to-bottom). **Minimum viable**: if only paragraph at `pos` changed and it does not assign variables used later… hard. Safer MVP:

  **MVP acceptable for this plan**: debounce processDocument calls from the plugin with **50–100ms** leading trailing debounce **or** skip when `!tr.docChanged && !forced` (already present) **plus** avoid React re-create of decorations roots when result string unchanged (inline-result).

Implement debounce inside `calca-extension` plugin `apply` by scheduling `requestAnimationFrame` double or `setTimeout` 32ms and comparing doc hash — if too invasive, document “deferred to 003” and implement only façade + goldens here.

**Verify**: Manual type in 50-line note; profiler optional. Automated: existing tests pass.

### 4. Error UX contract

Ensure failed lines set `errors` map with **stable message strings** (no stack traces). Extension already paints errors; add one golden that expects throw message substring for `1/0` or current API.

### 5. Align mobile VM goldens list

Add any **new** web golden cases that are pure arithmetic/functions into `mathpad_mobile/tool/run_goldens.dart` where trivial; skip algebra string forms.

**Verify**: `pnpm test:mobile-goldens` passes.

## Done criteria

- [ ] ≥25 web golden assertions for Native
- [ ] Single façade import for evaluation from `math-engine.ts`
- [ ] `pnpm test` green
- [ ] `pnpm test:mobile-goldens` green
- [ ] No intentional behavior change without test update

## STOP conditions

- Refactor breaks >3 goldens and root cause unclear in 30 minutes — revert refactor, keep characterization tests only, report.
- Temptation to rewrite parser in Rust for Native — **out of scope**.

## Maintenance note

Any new math function must land with a golden in `test/golden_native.test.ts` same PR.

