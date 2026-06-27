# Plan 001: Product experience spine that feels award-ready

> **Executor instructions**: Follow step by step. Run every verification command.
> If a STOP condition hits, stop and report. Update `plans/README.md` status when done
> (unless a reviewer maintains the index).
>
> **Drift check (run first)**:
> `git diff --stat 0d372c9..HEAD -- components/calca-editor.tsx components/onboarding-tutorial.tsx app/globals.css app/layout.tsx public/manifest.json README.md`
> If those files changed, re-read them and adapt excerpts before coding.

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: MED (UI churn; avoid breaking editor math)
- **Depends on**: none
- **Category**: direction | dx | docs
- **Planned at**: commit `0d372c9`, 2026-06-27

## Why this matters

Award-winning tools are remembered for **clarity of identity and first 60 seconds**, not for having three evaluation engines. MathPad still reads as a v0/shadcn prototype in places (`my-v0` legacy is mostly gone but density, hierarchy, and “what is this?” remain weak). This plan ships a **single narrative spine**: name, motion, empty/first-run, and a demo document that shows Calca power without onboarding walls of text.

## Current state

- Entry UI: `components/calca-editor.tsx` (~900+ lines) — toolbar, sidebars, engine select, docs.
- Onboarding: `components/onboarding-tutorial.tsx` — localStorage `mathpad_onboarding_seen`.
- Default HTML welcome blob inside `calca-editor.tsx` (`DEFAULT_CONTENT` constant).
- Branding partial: `app/layout.tsx` metadata “MathPad”, `public/manifest.json`, root `README.md`.
- Styling: `app/globals.css` Calca-specific classes (`.calca-editor`, `.calca-result`, scrubbable).

**Conventions**: Client components use `"use client"`; shadcn under `components/ui/*`; Lucide icons; Tailwind v4 tokens via CSS variables. Prefer extending existing patterns over new UI libraries.

## Commands you will need

| Purpose | Command | Expected on success |
|---------|---------|---------------------|
| Dev | `pnpm dev` | app loads at :3000 |
| Tests | `pnpm test` | all pass |
| Build | `pnpm build` | exit 0 |

## In scope

- `components/calca-editor.tsx` (layout chrome only where needed)
- `components/onboarding-tutorial.tsx`
- `app/globals.css`, `app/layout.tsx`
- `public/manifest.json`, optional `public/og` asset note (SVG is fine)
- `README.md` one “Demo” GIF/screenshot placeholder section
- New small presentational components under `components/` if needed (e.g. `empty-document.tsx`, `app-shell.tsx`) **only if** it reduces `calca-editor` size without moving math logic

## Out of scope

- Math engine behavior (`lib/calculator.ts`, Starlark)
- Flutter app
- Auth / Turso schema
- Replacing TipTap

## Steps

### 1. Define visual system tokens (motion + type)

In `app/globals.css`, add a short “MathPad product” section:

- `--mathpad-ease-out`: `cubic-bezier(0.16, 1, 0.3, 1)` (smooth deceleration for panels)
- Result badge entrance: 120–160ms opacity + translateY(2px→0) on `.calca-result` (respect `prefers-reduced-motion: reduce` → disable transforms)
- Tighten editor vertical rhythm: paragraph line-height already ~8 in className; ensure focus ring is visible and not “browser default ugly”

**Verify**: `pnpm dev` — toggle dark mode; badges animate once; with OS “reduce motion” on, no transform animation.

### 2. First-run story

Rewrite `DEFAULT_CONTENT` in `calca-editor.tsx` to a **3-beat demo** only (no wall of features):

1. One money/units line with `=>`
2. One list/mean line with `=>`
3. One `f(x) = …` + `plot(f) =>` or simple function call

Keep comments minimal (`// Try changing numbers — drag scrubbable digits`).

Update `onboarding-tutorial.tsx` to **≤3 steps** with the same beats; dismiss still uses `mathpad_onboarding_seen`.

**Verify**: Clear site data; load app; onboarding appears once; after dismiss, not again; welcome doc shows 3 beats.

### 3. Shell hierarchy

In the top bar of `calca-editor.tsx`:

- Product wordmark **MathPad** (text is enough) left; current `docTitle` editable (input or contentEditable span) that calls `saveLocalDocument` on blur with new title
- Collapse secondary controls (engine, SI, steps) into a single **“Compute”** popover or overflow menu on `< md` breakpoints so mobile web isn’t icon soup
- Status: subtle “Saved · {relative time}” using existing `lastSavedAt` (no red error spam unless `saveError`)

**Verify**: Resize to 375px width; primary actions still reachable; title rename persists after refresh (local library).

### 4. Empty & documents zero-state

When library has zero docs (edge after delete all), show centered empty state in documents tab: “New notebook” CTA calling existing `handleNewDoc` / `createEmptyLocalDocument` — not only “No documents yet” text in `document-sidebar.tsx`.

**Verify**: Delete all docs in UI; empty CTA creates a doc and focuses editor.

### 5. PWA / share meta

Ensure `app/layout.tsx` `openGraph.title/description` match README one-liner: live math notebook, Calca-inspired. Manifest `theme_color` consistent with `--primary` purple already used (`#8b5cf6` in viewport).

**Verify**: View page source / manifest JSON fields correct; Lighthouse PWA optional (not required gate).

### 6. README “30-second wow”

Add section: what to type, screenshot placeholder, link to `docs/LANGUAGE.md` and engines.

**Verify**: Markdown renders; links resolve.

## Test plan

- No new unit tests required unless you extract `DEFAULT_CONTENT` to `lib/documents/welcome.ts` — then a trivial snapshot/string includes `=>`.
- Manual: first-run + dark mode + narrow viewport.

## Done criteria

- [ ] First run tells a 3-beat story without tutorial walls
- [ ] Motion respects reduced-motion
- [ ] Title is user-editable and persisted locally
- [ ] `pnpm test` still passes
- [ ] `pnpm build` succeeds

## STOP conditions

- Any change that alters evaluation of existing golden expressions in `test/golden_native.test.ts` — revert and isolate to chrome only.
- Introducing a new CSS framework or animation library (Framer) without need — stick to CSS transitions.

## Maintenance note

Keep product copy in one welcome module so onboarding and DEFAULT_CONTENT cannot drift.

