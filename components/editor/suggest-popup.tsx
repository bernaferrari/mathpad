"use client"

import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react"
import { createPortal } from "react-dom"
import { Braces, Pi, Ruler, SquareFunction, Variable } from "lucide-react"
import { evaluateExpression } from "@/lib/calculator"
import { formatResult } from "@/lib/notebook/format"
import { prettyName } from "@/lib/notebook/greek"
import type { Suggestion, SuggestionKind } from "@/lib/notebook/suggestions"
import { cn } from "@/lib/utils"
import { useTap } from "@/components/app/use-tap"
import type { SuggestView } from "./suggest-extension"

const KIND: Record<SuggestionKind, { icon: typeof Ruler; label: string; className: string }> = {
  variable: { icon: Variable, label: "yours", className: "text-[color:var(--var-ink)]" },
  "your-function": { icon: Braces, label: "yours", className: "text-[color:var(--fn-ink)]" },
  function: { icon: SquareFunction, label: "function", className: "text-[color:var(--fn-ink)]" },
  constant: { icon: Pi, label: "constant", className: "text-primary" },
  unit: { icon: Ruler, label: "unit", className: "text-[color:var(--num-ink)]" },
}

function exampleAnswer(s: Suggestion): string | null {
  if (!s.example) return null
  const r = evaluateExpression(s.example, {})
  return r.type === "error" ? null : formatResult(r)
}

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
  const answer = useMemo(() => (selected ? exampleAnswer(selected) : null), [selected])

  // Flip above the word when there isn't room below.
  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 0
    setPlaceAbove(view.bottom + 8 + h > window.innerHeight && view.top - 8 - h > 0)
  }, [view.bottom, view.top, view.items.length])

  const width = Math.min(360, window.innerWidth - 16)
  const left = Math.max(8, Math.min(view.left - 12, window.innerWidth - width - 8))

  return createPortal(
    <div
      ref={ref}
      aria-label="Suggestions"
      className="np-suggest fixed z-50 overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg"
      style={{
        left,
        width,
        ...(placeAbove
          ? { bottom: window.innerHeight - view.top + 6 }
          : { top: view.bottom + 6 }),
      }}
      // Keep focus (and the phone keyboard) in the editor.
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => e.preventDefault()}
    >
      <ul id="np-suggest-list" role="listbox" aria-label="Suggestions" className="max-h-72 overflow-y-auto p-1">
        {view.items.map((s, i) => {
          const kind = KIND[s.kind]
          const Icon = kind.icon
          return (
            <li
              key={`${s.kind}:${s.label}`}
              id={`np-suggest-${i}`}
              role="option"
              aria-selected={i === view.index}
              onPointerMove={(e) => onRowPointerMove(e, i)}
              {...tap(() => onPick(i))}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5",
                i === view.index && "bg-accent",
              )}
            >
              <Icon className={cn("size-4 shrink-0", kind.className)} />
              <span className="shrink-0 font-mono text-[13.5px]">
                <Name label={s.label} query={view.query} />
                {s.call && <span className="opacity-50">()</span>}
              </span>
              <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">{s.detail}</span>
            </li>
          )
        })}
      </ul>
      <div className="flex items-center justify-between gap-3 border-t bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        {selected?.example && answer ? (
          <span className="min-w-0 truncate font-mono">
            {selected.example} <span className="opacity-60">→</span>{" "}
            <span className="font-semibold text-foreground">{answer}</span>
          </span>
        ) : (
          <span>{selected?.kind === "variable" || selected?.kind === "your-function" ? "Defined in this notebook" : ""}</span>
        )}
        <span className="hidden shrink-0 sm:inline">
          <kbd className="font-sans">↵</kbd> insert · <kbd className="font-sans">esc</kbd> close
        </span>
      </div>
    </div>,
    document.body,
  )
}
