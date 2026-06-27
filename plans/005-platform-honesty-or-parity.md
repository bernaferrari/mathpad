# Plan 005: Platform honesty — either true parity track or single-platform excellence

> **Drift check**: `git diff --stat 0d372c9..HEAD -- mathpad_mobile/ docs/LANGUAGE.md test/golden_native.test.ts`

## Status

- **Priority**: P2
- **Effort**: L
- **Risk**: MED
- **Depends on**: 002 (shared golden list)
- **Category**: direction | docs | tests
- **Planned at**: commit `0d372c9`, 2026-06-27

## Why this matters

Award entries that claim “iOS + Web” and deliver **divergent math** lose trust. Repo already labels mobile as preview (`docs/LANGUAGE.md`, settings About string). Executors must **pick a lane** and finish it — not both halfway.

## Decision gate (executor must choose in PR description)

| Lane | Outcome |
|------|---------|
| **A — Web excellence** | Mobile stays preview; remove over-claims from README; CI only `pnpm test` + optional dart goldens |
| **B — Parity track** | Grow `tool/run_goldens.dart` to match web golden names; fix engine gaps; badge “Parity: N/M cases” in mobile settings |

Default recommendation for award **web demo**: **Lane A** in the next 2 weeks, Lane B as follow-up epic.

## Current state

- Web goldens: `test/golden_native.test.ts`
- Mobile VM: `mathpad_mobile/tool/run_goldens.dart` (passes core set; algebra smoke only)
- Flutter `flutter test` may fail on broken custom Flutter SDK (`Offset.isWithinDistanceFromOrigin`) — **do not block on flutter test**; use `dart run tool/run_goldens.dart`
- Engine: `mathpad_mobile/lib/engine.dart` multi-line functions exist

## In scope

- `README.md`, `docs/LANGUAGE.md`, `mathpad_mobile/README.md`, settings About copy
- `mathpad_mobile/tool/run_goldens.dart` if Lane B
- Optional CI workflow file `.github/workflows/test.yml` with `pnpm test` + dart goldens

## Out of scope

- Rewriting Flutter UI in TipTap WebView (unless Lane B explicitly wants WebView spike — then separate spike doc only)

## Steps — Lane A (default)

1. README mobile section: “Preview companion; web is the product surface for demos.”
2. Remove any implication of full feature parity.
3. Add CI web tests only.
4. Keep dart goldens as **optional** script for contributors who touch `engine.dart`.

**Verify**: README accurate; `pnpm test` CI green.

## Steps — Lane B

1. Export a **JSON manifest** `test/golden_native.manifest.json` listing case names + expressions + expected (web generates or hand-maintained).
2. Dart runner reads manifest (embed as const map if JSON load painful in Dart without assets).
3. Fix engine until M/N ≥ 90% of manifest (document skips).
4. Settings shows “Engine parity 12/12” dynamically if cheap — else static string updated by script.

**Verify**: `pnpm test` + `pnpm test:mobile-goldens` both gate CI.

## Done criteria

- [ ] Explicit lane chosen and reflected in docs
- [ ] No README lie about parity
- [ ] At least one CI path for web tests

## STOP conditions

- Spending >1 day fighting Flutter SDK `dart:ui` mismatch — switch Lane A and file SDK issue separately.

