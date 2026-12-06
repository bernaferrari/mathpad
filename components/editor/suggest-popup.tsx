"use client"

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { prettyName } from "@/lib/notebook/greek"
import type { SuggestionKind } from "@/lib/notebook/suggestions"
import { cn } from "@/lib/utils"
import { useTap } from "@/components/app/use-tap"
import type { SuggestView } from "./suggest-extension"

const KIND_BADGE: Record<SuggestionKind, { fallback: string; className: string }> = {
  variable: { fallback: "x", className: "bg-muted/80 text-[color:var(--var-ink)]" },
  "your-function": { fallback: "f", className: "bg-muted/80 text-[color:var(--fn-ink)]" },
  function: { fallback: "f(x)", className: "bg-muted/80 text-[color:var(--fn-ink)]" },
  constant: { fallback: "π", className: "bg-muted/80 text-[color:var(--var-ink)]" },
  unit: { fallback: "u", className: "bg-muted/80 text-[color:var(--num-ink)]" },
  structure: { fallback: "a/b", className: "bg-muted/80 text-[color:var(--ink)]" },
}

const APPLE = typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent)
const PICK_KEY = APPLE ? "⌥" : "Alt+"

/** Highlight the typed prefix inside the name. */
function Name({ label, query }: { label: string; query: string }) {
  const shown = prettyName(label)
  if (shown === label && label.toLowerCase().startsWith(query.toLowerCase())) {
    return (
      <>
        <span className="font-semibold">{label.slice(0, query.length)}</span>
        <span className="opacity-70">{label.slice(query.length)}</span>
      </>
    )
  }
  return <span className="font-semibold">{shown}</span>
}

function Key({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded border border-border/80 bg-background/60 px-1 font-sans text-[10.5px] font-medium text-foreground/80 shadow-[0_1px_0_var(--border)]">
      {children}
    </kbd>
  )
}

export function SuggestPopup({
  view,
  onPick,
  onHover,
}: {
  view: SuggestView
  onPick: (index: number) => void
  onHover: (index: number) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [placeAbove, setPlaceAbove] = useState(false)
  // Hover only counts when the pointer really moves: the popup can open
  // under a resting mouse, and that must not change the keyboard choice.
  const lastPointer = useRef<{ x: number; y: number } | null>(null)
  const tap = useTap()
  const onRowPointerMove = (e: PointerEvent, index: number) => {
    const prev = lastPointer.current
    lastPointer.current = { x: e.clientX, y: e.clientY }
    if (!prev || (prev.x === e.clientX && prev.y === e.clientY)) return
    if (index !== view.index) onHover(index)
  }
  const selected = view.items[view.index]
  const answer = selected?.exampleResult ?? null
  const context = selected?.example && answer ? (
    <span className="font-mono">
      {selected.example} <span className="opacity-60">→</span>{" "}
      <span className="font-semibold text-foreground">{answer}</span>
    </span>
  ) : selected?.kind === "variable" || selected?.kind === "your-function" ? (
    "From your notebook"
  ) : null
  // Say what the key will actually do. A whole word only gains its brackets
  // (Enter starts a new line there), so the hint names Tab and the brackets.
  const whole = selected?.label === view.query
  const hint = !selected
    ? null
    : whole
      ? selected.call || selected.snippet
        ? { key: "Tab", label: selected.snippet ? "Fill in template" : "Add brackets" }
        : null
      : { key: "↵", label: "Complete" }

  // Flip above the word when there isn't room below.
  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 0
    setPlaceAbove(view.bottom + 8 + h > window.innerHeight && view.top - 8 - h > 0)
  }, [view.bottom, view.top, view.items.length])

  useEffect(() => {
    const activeEl = ref.current?.querySelector(`#np-suggest-${view.index}`)
    if (activeEl && "scrollIntoView" in activeEl) {
      activeEl.scrollIntoView({ block: "nearest" })
    }
  }, [view.index])

  const width = Math.min(390, window.innerWidth - 16)
  const left = Math.max(8, Math.min(view.left - 12, window.innerWidth - width - 8))

  return createPortal(
    <div
      ref={ref}
      aria-label="Suggestions"
      className="np-suggest fixed z-50 overflow-hidden rounded-xl bg-popover text-popover-foreground shadow-(--elevation-popover)"
      style={{
        left,
        width,
        ...(placeAbove
          ? { bottom: window.innerHeight - view.top + 6 }
          : { top: view.bottom + 6 }),
      }}
      // Keep focus (and the phone keyboard) in the editor, without blocking scrollbar drags.
      onMouseDown={(e) => { if ((e.target as HTMLElement | null)?.tagName !== "UL") e.preventDefault() }}
      onPointerDown={(e) => { if ((e.target as HTMLElement | null)?.tagName !== "UL") e.preventDefault() }}
    >
      <ul id="np-suggest-list" role="listbox" aria-label="Suggestions" className="max-h-72 overflow-y-auto p-1">
        {view.items.map((s, i) => {
          const badge = KIND_BADGE[s.kind]
          const glyph = s.glyph ?? badge.fallback
          const active = i === view.index
          return (
            <li
              key={`${s.kind}:${s.label}`}
              id={`np-suggest-${i}`}
              role="option"
              aria-selected={active}
              onPointerMove={(e) => onRowPointerMove(e, i)}
              {...tap(() => onPick(i))}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5",
                active && "bg-accent",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "flex h-6 min-w-8 shrink-0 items-center justify-center rounded-md px-1 font-serif text-[12.5px] font-medium tracking-tight",
                  active ? "bg-background/90 shadow-xs" : badge.className,
                  active && badge.className.split(" ").find((c) => c.startsWith("text-")),
                )}
              >
                {glyph}
              </span>
              <span className="shrink-0 font-mono text-[13.5px]">
                <Name label={s.label} query={view.query} />
                {s.call && <span className="opacity-50">({s.params?.join(", ") ?? ""})</span>}
              </span>
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted-foreground">{s.detail}</span>
              {s.category && (
                <span className="hidden shrink-0 text-[10.5px] text-muted-foreground/75 sm:inline">
                  {s.category}
                </span>
              )}
              {view.items.length > 1 && i < 9 && (
                <kbd
                  aria-hidden
                  className={cn(
                    "hidden shrink-0 rounded px-1 py-0.5 font-mono text-[10px] text-muted-foreground/70 sm:inline",
                    active ? "bg-background/70" : "bg-muted/50",
                  )}
                >
                  {PICK_KEY}{i + 1}
                </kbd>
              )}
            </li>
          )
        })}
      </ul>
      {(context || hint) && (
        <div className="flex items-center justify-between gap-3 border-t bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <span className="min-w-0 truncate">{context}</span>
          {hint && (
            <span className="hidden shrink-0 items-center gap-1.5 sm:inline-flex">
              <Key>{hint.key}</Key>
              {hint.label}
            </span>
          )}
        </div>
      )}
    </div>,
    document.body,
  )
}
