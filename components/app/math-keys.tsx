"use client"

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
  return (
    <div
      className="no-print flex gap-1.5 overflow-x-auto border-t bg-card/95 px-2 py-2 backdrop-blur [scrollbar-width:none] sm:hidden"
      role="toolbar"
      aria-label="Math keys"
    >
      {KEYS.map((k) => (
        <button
          key={k.label}
          type="button"
          aria-label={k.aria}
          // Keeps focus (and the phone keyboard) in the editor.
          {...tap(() => onKey(k.text, k.caret))}
          className="press h-10 min-w-11 shrink-0 rounded-lg border bg-background px-3 font-mono [font-variant-ligatures:none] text-base font-semibold text-ink shadow-[0_1px_0_var(--border)] active:bg-accent"
        >
          {k.label}
        </button>
      ))}
    </div>
  )
}
