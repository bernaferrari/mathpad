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
]

export function MathKeys({ onKey }: { onKey: (text: string, caret?: number) => void }) {
  const tap = useTap()
  const scroller = useRef<HTMLDivElement>(null)
  const [atEnd, setAtEnd] = useState(false)
  const more = () => {
    const el = scroller.current
    el?.scrollTo({left: el.scrollWidth, behavior: "instant"})
  }
  return (
    <div className="no-print relative shrink-0 border-t bg-card/95 backdrop-blur sm:hidden">
      <div ref={scroller} role="toolbar" aria-label="Math keys — swipe for more" onScroll={(event) => {
        const el = event.currentTarget
        setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2)
      }} className="flex gap-1.5 overflow-x-auto px-2 py-2 pr-14 [scrollbar-width:none]">
        {KEYS.map((k) => (
          <button key={k.label} type="button" aria-label={k.aria} {...tap(() => onKey(k.text, k.caret))}
            className="press h-11 min-w-11 shrink-0 rounded-lg border bg-background px-3 font-mono text-base font-semibold text-ink shadow-[0_1px_0_var(--border)] [font-variant-ligatures:none] active:bg-accent">
            {k.label}
          </button>
        ))}
      </div>
      {!atEnd && <button type="button" aria-label="More math keys" {...tap(more)} className="absolute inset-y-2 right-1 grid w-11 place-items-center rounded-lg border bg-card text-foreground shadow-sm">
        <ChevronRight className="size-4" aria-hidden />
      </button>}
    </div>
  )
}
