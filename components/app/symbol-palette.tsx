"use client"

import { useState } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"

interface SymbolKey {
  label: string
  insert: string
  caret?: number
  title: string
}

const GROUPS: { title: string; keys: SymbolKey[] }[] = [
  {
    title: "Greek",
    keys: [
      { label: "π", insert: "pi", title: "pi (π)" },
      { label: "θ", insert: "theta", title: "theta (θ)" },
      { label: "α", insert: "alpha", title: "alpha (α)" },
      { label: "β", insert: "beta", title: "beta (β)" },
      { label: "γ", insert: "gamma", title: "gamma (γ)" },
      { label: "Δ", insert: "Delta", title: "Delta (Δ)" },
      { label: "λ", insert: "lambda", title: "lambda (λ)" },
      { label: "μ", insert: "mu", title: "mu (μ)" },
      { label: "σ", insert: "sigma", title: "sigma (σ)" },
      { label: "φ", insert: "phi", title: "phi (φ)" },
      { label: "ω", insert: "omega", title: "omega (ω)" },
    ],
  },
  {
    title: "Operators & templates",
    keys: [
      { label: "=>", insert: " =>", title: "Show answer" },
      { label: "√x", insert: "sqrt()", caret: -1, title: "Square root" },
      { label: "xⁿ", insert: "^", title: "Power / exponent" },
      { label: "d/dx", insert: "deriv(, )", caret: -3, title: "Derivative: deriv(f, x)" },
      { label: "∫", insert: "integrate(, 0, 1)", caret: -7, title: "Definite integral" },
      { label: "solve", insert: 'solve(" = 0", "x")', caret: -11, title: "Solve an equation" },
      { label: "mean", insert: "mean([])", caret: -2, title: "Average of a list" },
      { label: "stdev", insert: "stdev([])", caret: -2, title: "Standard deviation" },
    ],
  },
]

export function SymbolPalette({
  onInsertText,
}: {
  onInsertText: (text: string, caretOffset?: number) => void
}) {
  const [open, setOpen] = useState(true)

  return (
    <section className="mb-5 hidden rounded-xl bg-paper shadow-(--elevation-subtle) sm:block" aria-label="Quick symbols">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-3.5 py-2.5 text-left transition-colors hover:bg-accent/50"
      >
        <span className="font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
          Quick symbols
        </span>
        {open ? (
          <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
        ) : (
          <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />
        )}
      </button>

      {open && (
        <div className="space-y-3 border-t border-border/60 px-3 py-3">
          {GROUPS.map((group) => (
            <div key={group.title}>
              <p className="mb-1.5 text-[11px] text-muted-foreground">{group.title}</p>
              <div className="flex flex-wrap gap-1">
                {group.keys.map((k) => (
                  <button
                    key={k.title}
                    type="button"
                    title={k.title}
                    aria-label={`Insert ${k.title}`}
                    // Keep editor focus and caret position intact.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onInsertText(k.insert, k.caret)}
                    className={cn(
                      "press inline-flex h-7 min-w-7 items-center justify-center rounded-md border border-border/60 bg-background/70 px-2 text-xs text-foreground transition-colors hover:border-border hover:bg-accent",
                      group.title === "Greek" ? "font-serif text-[13.5px]" : "font-mono text-[11.5px]",
                    )}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
