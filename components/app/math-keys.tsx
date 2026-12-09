"use client"

import { useState } from "react"
import { ChevronRight, Undo2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { useTap } from "./use-tap"

/** Keys that are awkward on phone keyboards. `caret` moves the cursor after insert. */
const KEYS: { label: string; text: string; caret?: number; aria: string }[] = [
  { label: "√", text: "sqrt()", caret: -1, aria: "Square root" },
  { label: "^", text: "^", aria: "Power" },
  { label: "×", text: " * ", aria: "Times" },
  { label: "÷", text: " / ", aria: "Divide" },
  { label: "π", text: "pi", aria: "Pi" },
  { label: "(", text: "(", aria: "Open bracket" },
  { label: ")", text: ")", aria: "Close bracket" },
  { label: "θ", text: "theta", aria: "Theta" },
  { label: "x²", text: "^2", aria: "Squared" },
  { label: "%", text: "%", aria: "Percent" },
  { label: "=", text: " = ", aria: "Equals" },
  { label: "+", text: " + ", aria: "Plus" },
  { label: "−", text: " - ", aria: "Minus" },
  { label: "d/dx", text: "deriv(, )", caret: -3, aria: "Derivative" },
  { label: "∫", text: "integrate(, 0, 1)", caret: -7, aria: "Integral" },
  { label: "solve", text: 'solve(" = 0", "x")', caret: -11, aria: "Solve an equation" },
]

const KEY_STYLE =
  "press grid size-11 shrink-0 place-items-center rounded-lg bg-paper text-foreground shadow-(--elevation-subtle) active:bg-accent"

export function LandscapeMathActions({ onAnswer, onUndo }: { onAnswer: () => void; onUndo: () => void }) {
  const tap = useTap()
  return (
    <div className="no-print np-landscape-math-actions" aria-label="Math keys" role="group">
      <button type="button" aria-label="Undo" title="Undo" {...tap(onUndo)} className={KEY_STYLE}>
        <Undo2 className="size-4" aria-hidden />
      </button>
      <button
        type="button"
        aria-label="Show answer"
        {...tap(onAnswer)}
        className={`${KEY_STYLE} font-mono [font-variant-ligatures:none]`}
      >
        =&gt;
      </button>
    </div>
  )
}

export function MathKeys({
  onKey,
  onAnswer,
  onUndo,
}: {
  onKey: (text: string, caret?: number) => void
  onAnswer: () => void
  onUndo: () => void
}) {
  const tap = useTap()
  const [atEnd, setAtEnd] = useState(false)
  const scrollKeys = (button: HTMLElement) => {
    const el = button.previousElementSibling as HTMLDivElement | null
    if (!el) return
    const bounds = el.getBoundingClientRect()
    const next = Array.from(el.querySelectorAll("button")).find(
      (key) => key.getBoundingClientRect().right > bounds.right + 1,
    )
    const gap = el.firstElementChild
      ? el.firstElementChild.getBoundingClientRect().left - bounds.left + el.scrollLeft
      : 0
    const left = !atEnd && next ? el.scrollLeft + next.getBoundingClientRect().left - bounds.left - gap : 0
    el.scrollTo({ left, behavior: "instant" })
  }
  return (
    <div className="no-print flex shrink-0 items-start border-t border-border/70 bg-card/95 backdrop-blur-sm sm:hidden">
      <div
        role="group"
        aria-label="Math keys"
        onScroll={(event) => {
          const el = event.currentTarget
          setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2)
        }}
        className={cn(
          "flex min-w-0 flex-1 gap-1.5 overflow-x-auto px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] [scrollbar-width:none]",
          // The cut-off key fades out instead of ending in a hard edge
          // against the arrow, so the row reads as "more this way".
          !atEnd && "[mask-image:linear-gradient(to_right,black_calc(100%-2rem),transparent)]",
        )}
      >
        <button type="button" aria-label="Undo" title="Undo" {...tap(onUndo)} className={KEY_STYLE}>
          <Undo2 className="size-4" aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Show answer"
          {...tap(onAnswer)}
          className={`${KEY_STYLE} font-mono [font-variant-ligatures:none]`}
        >
          =&gt;
        </button>
        {KEYS.map((k) => (
          <button
            key={k.label}
            type="button"
            aria-label={k.aria}
            {...tap(() => onKey(k.text, k.caret))}
            className="press h-11 min-w-11 shrink-0 rounded-lg bg-paper px-3 font-mono text-base font-semibold text-ink shadow-(--elevation-subtle) [font-variant-ligatures:none] active:bg-accent"
          >
            {k.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        aria-label={atEnd ? "First math keys" : "More math keys"}
        {...tap(scrollKeys)}
        className="press m-2 ml-0 grid size-11 shrink-0 place-items-center rounded-lg bg-paper text-foreground shadow-(--elevation-subtle)"
      >
        <ChevronRight className={atEnd ? "size-4 rotate-180" : "size-4"} aria-hidden />
      </button>
    </div>
  )
}
