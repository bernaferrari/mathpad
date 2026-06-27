# MathPad improvement plans — “award winning”

**Repo**: `/Users/bernardoferrari/Downloads/tiptap-editor-with-expressions`  
**Planned at**: commit `0d372c9` (2026-06-27)  
**Default selection**: plans 001–005 (product spine → trust → delight → security → platform).  
**Executor entry**: implement one plan at a time; update status below.

## Verification baseline (recon)

| Purpose | Command | Expected |
|---------|---------|----------|
| Install | `pnpm install` | exit 0 |
| Unit tests | `pnpm test` | all pass (64+ tests as of plan date) |
| Mobile VM goldens | `pnpm test:mobile-goldens` or `cd mathpad_mobile && dart run tool/run_goldens.dart` | “All goldens passed” |
| Starlark WASM rebuild | `pnpm build:starlark` | exit 0; wasm under `public/starlark/` |
| Dev server | `pnpm dev` | serves `/` |
| Next build | `pnpm build` | exit 0 (may need env for DB; should not crash on missing Turso if local-first) |
| Lint | `pnpm lint` | exit 0 or document baseline errors |

**Not audited deeply**: Flutter UI widgets, full Next PWA runtime, production deploy config, dependency CVE scan (`pnpm audit`).

## Priority order & dependencies

```text
001 product-experience-spine  ──┐
002 semantic-core-trust       ──┼──► 003 interaction-delight
                                │
004 secure-document-api       ──┘ (independent; do before public launch)
005 platform-honesty-or-parity  (after 002 for shared goldens)
```

| Plan | Status | Priority | Effort | Depends on |
|------|--------|----------|--------|------------|
| [001-product-experience-spine.md](./001-product-experience-spine.md) | DONE | P1 | L | none |
| [002-semantic-core-trust.md](./002-semantic-core-trust.md) | DONE | P1 | L | none (blocks 003/005 quality) |
| [003-interaction-delight.md](./003-interaction-delight.md) | DONE | P1 | M | 001, 002 recommended |
| [004-secure-document-api.md](./004-secure-document-api.md) | DONE | P1 | M | none (required before multi-user/public URL) |
| [005-platform-honesty-or-parity.md](./005-platform-honesty-or-parity.md) | DONE (Lane A) | P2 | L | 002 |

## Considered and rejected (this run)

| Item | Why not a plan |
|------|----------------|
| Replace TipTap with another editor | Core differentiator already TipTap+Calca; rewrite loses award timeline |
| Ship Go Starlark in app | `go-starlark-wasm` benchmarks ~5.2MB > Rust 3MB; keep bench only |
| Full CAS (SymPy-class) | Out of scope for “notebook that feels Calca”; deepen existing algebra instead |
| Auth0/Clerk without product need | Plan 004 uses minimal session; don’t prescribe vendor |

## Direction options (not ranked as bugs)

See advisor report in chat / end of this file historically; selected direction is embedded in 001, 003, 005.

## How to execute

1. `git checkout -b award-001` (or sequential branches per plan).
2. Open plan file; run **Drift check** first.
3. Implement steps; every step has a verification command.
4. Set status to DONE in this README; do not commit secrets.

