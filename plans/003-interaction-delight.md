# Plan 003: Interaction delight — Calca-class editing feel

> **Drift check**: `git diff --stat 0d372c9..HEAD -- components/calca-extension.tsx components/inline-result.tsx components/inline-input.tsx components/slash-command.tsx app/globals.css`

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED
- **Depends on**: 001 (chrome), 002 (stable results) recommended
- **Category**: direction | perf | correctness
- **Planned at**: commit `0d372c9`, 2026-06-27

## Why this matters

Calca / Soulver / Numi win on **feel**: scrubbing numbers, instant `=>`, slash insert, no modal hell. MathPad already has scrubbing in `calca-extension.tsx` (mousedown on `.calca-scrubbable`) and `InlineResult`. Award polish = reliability + discoverability + zero layout thrash.

## Current state

- Scrub: `components/calca-extension.tsx` ~lines 86–136 (plugin `handleDOMEvents.mousedown`).
- Results: `components/inline-result.tsx` — steps collapse, graph button.
- Slash: `slash-command.tsx` / `slash-menu.tsx`.
- Selection-only skip: plugin `apply` returns `oldState` when `!tr.docChanged && !forced`.

## In scope

- Above components + minimal CSS
- Optional tiny hook `hooks/use-decorations-stable.ts` only if needed

## Out of scope

- New math functions
- Mobile Quill gestures (separate; mention in 005)

## Steps

### 1. Scrub affordance

- Cursor `ew-resize` already via class; ensure **tooltip** on first hover via `title="Drag to scrub"` on scrub spans created in decorations (find where `calca-scrubbable` class is set in extension ~line 271 area).
- Shift = 10× step, Alt = finer — already partially implemented; add one-line comment in code for future maintainers (skill allows executor to add non-obvious comments).

**Verify**: Drag integer and decimal; Shift accelerates.

### 2. Result stability

In `inline-result.tsx`, avoid remount flicker: keys for React roots in decorations should be **pos-stable** (extension already uses widgets). Ensure copy-to-clipboard on result has toast or brief “Copied” using existing `sonner` if in project (`package.json` has `sonner`) — wire `toast.success` only if `Toaster` already in layout; else skip toast and use `title` change.

**Verify**: Rapid typing doesn’t flash result opacity every key if value unchanged (manual).

### 3. Slash inserts Calca templates

Ensure slash items include: `variable`, `function`, `starlark cell` (insert code block with language starlark — TipTap `setCodeBlock({ language: 'starlark' })` or insert content API).

**Verify**: Type `/` — see items; insert starlark fence works with plan’s codeBlock enabled (`codeBlock: true` in calca-editor).

### 4. Line error clarity

Error decoration text should be human: prefer `Division by zero` over raw Error objects. Map in `MathEngine` catch branches.

**Verify**: Force `1/0 =>` or equivalent; message readable.

### 5. Keyboard

- `Mod-Enter` optional no-op or “recompute” dispatching `tr.setMeta('calca-refresh', Date.now())` — helps after engine switch.
- Document in LANGUAGE.md one line.

**Verify**: Switch engine Native↔Starlark; Mod-Enter refreshes decorations.

## Done criteria

- [ ] Scrub discoverable + modifiers documented in UI title attributes
- [ ] Slash can insert starlark cell
- [ ] Mod-Enter forces recompute
- [ ] `pnpm test` passes

## STOP conditions

- Scrub breaks IME composition on CJK — if reported, gate scrub on `event.isTrusted` only and skip when `event.altKey` alone without drag threshold.

