# MathPad — 45 second silent demo (record this)

**Goal:** one inevitable loop. No engine menus. No sync. Paper + results only.

## Setup (before record)

1. `pnpm dev` then open `http://localhost:3000?demo=1` (loads Monthly budget once per tab session) → hard refresh, clear site data **or** use a fresh profile.
2. Dismiss onboarding **or** leave it off-camera (prefer start *after* dismiss).
3. Toolbar should show **MathPad + title + minimal actions**. Open **Advanced** only if you must; close it for the take.
4. Load killer template **Monthly budget** (⌘K → Monthly budget) **or** use welcome notebook.
5. Window ~1280×800, light or dark — pick one and stick to it. Cursor large if OS allows.

## Shot list (≈45s @ 24–30fps)

| t | Action | On screen |
|---|--------|-----------|
| 0–3s | Hold | Title “Monthly budget” (or Welcome), first lines visible |
| 3–12s | Slow drag on `salary` or `qty` / a price | Scrub; totals with `=>` update |
| 12–20s | Click another number (`rent` / `deg`) and scrub | Second cascade of results |
| 20–28s | Type new line at bottom: `tip = 0.15 * income =>` (budget) **or** `f(7) =>` | Inline badge appears |
| 28–36s | Brief pause on results; optional open variables sidebar 1s then close | Calm, readable |
| 36–42s | Export or Share icon once (optional) | Shows product completeness |
| 42–45s | Hold final frame | End card: **MathPad — live math on paper** |

## Do not show

- Engine switcher / Starlark (unless Advanced was already the story — **default no**)
- Error toasts
- Long sidebar tours
- Fast chaotic typing

## Voiceover (optional, not for silent award cuts)

“Write it like a notebook. End a line with arrow. Drag the numbers. That’s MathPad.”

## Export

- Screen recording → 1080p, no mic for silent cut.
- Poster frame = last hold; also use `public/og-mathpad.svg` for social.

## One-take checklist

- [ ] Only Native engine
- [ ] At least two scrubs
- [ ] At least one new `=>` line
- [ ] No UI dead-ends
