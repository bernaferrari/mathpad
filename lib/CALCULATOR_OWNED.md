# Native engine ownership

**Canonical implementation:** `lib/calculator.ts` (~1.7k LOC).

## Freeze policy (award craft arc)

- **Do not** add new public APIs or features to `calculator.ts` unless a golden test fails without them.
- New product imports use `@/lib/calculator` or `@/lib/math` (re-exports only).
- Prefer extending **presentation** (templates, UI, `math-engine` cache) over parser growth.
- Any unavoidable engine change must update `test/golden_native*.test.ts` in the same PR.

This file is a social freeze — not a git hook. Reviewers: reject drive-by calculator edits.
