"use client"

import { useRef, useState } from "react"
import { ChevronRight } from "lucide-react"
import { useTap } from "./use-tap"

/** Keys that are awkward on phone keyboards. `caret` moves the cursor after insert. */
const KEYS: { label: string; text: string; caret?: number; aria: string }[] = [
  { label: "=>", text: " => ", aria: "Show answer" },
  { label: "=", text: " = ", aria: "Equals" },
  { label: "+", text: " + ", aria: "Plus" },
  { label: "−", text: " - ", aria: "Minus" },
  { label: "×", text: " * ", aria: "Times" },
  { label: "÷", text: " / ", aria: "Divide" },
  { label: "^", text: "^", aria: "Power" },
  { label: "(", text: "(", aria: "Open bracket" },
  { label: ")", text: ")", aria: "Close bracket" },
  { label: "√", text: "sqrt()", caret: -1, aria: "Square root" },
  { label: "%", text: "%", aria: "Percent" },
  { label: "π", text: "pi", aria: "Pi" },
  { label: "θ", text: "theta", aria: "Theta" },
  { label: "xⁿ", text: "^2", aria: "Squared" },
  { label: "d/dx", text: "deriv(, )", caret: -3, aria: "Derivative" },
  { label: "∫", text: "integrate(, 0, 1)", caret: -7, aria: "Integral" },
  { label: "solve", text: 'solve(" = 0", "x")', caret: -11, aria: "Solve an equation" },
]

export function MathKeys({ onKey }: { onKey: (text: string, caret?: number) => void }) {
  const tap = useTap()
  const scroller = useRef<HTMLDivElement>(null)
  const [atEnd, setAtEnd] = useState(false)
  const scrollKeys = () => {
    const el = scroller.current
    if (el) el.scrollTo({ left: atEnd ? 0 : el.scrollWidth, behavior: "instant" })
  }
  return (
    <div className="no-print flex shrink-0 items-start border-t border-border/70 bg-card/95 backdrop-blur-sm sm:hidden">
      <div
        ref={scroller}
        role="group"
        aria-label="Math keys"
        onScroll={(event) => {
          const el = event.currentTarget
          setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2)
        }}
        className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] [scrollbar-width:none]"
      >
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
