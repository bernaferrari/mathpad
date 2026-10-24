import type { ReactNode } from "react"
import { typeset } from "@/lib/notebook/typeset"
import { cn } from "@/lib/utils"

/** Static notebook snippets for the landing page, styled exactly like the editor. */
export function Paper({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("np-sheet np-static rounded-xl border px-5 py-4", className)}>{children}</div>
}

export function Line({ children }: { children?: ReactNode }) {
  return <div className="min-h-[30px] whitespace-pre">{children}</div>
}

export function Var({ children }: { children: ReactNode }) {
  return <span className="np-var">{children}</span>
}

export function Num({ children }: { children: ReactNode }) {
  return <span className="np-num">{children}</span>
}

export function Arrow() {
  return <span className="np-arrow">=&gt;</span>
}

export function Answer({ children }: { children: ReactNode }) {
  return (
    <span className="np-answer">
      <span className="np-answer-value">{children}</span>
    </span>
  )
}

export function Mistake({ title, hint }: { title: string; hint: string }) {
  return (
    <span className="np-answer np-answer-error">
      <span className="np-answer-value">{title}</span>
      <span className="np-answer-hint">{hint}</span>
    </span>
  )
}

export function Work({ label, steps }: { label?: string; steps: string[] }) {
  return (
    <span className="np-work">
      {steps.map((step, i) => (
        <span key={i} className="np-work-row">
          <span className="np-work-lhs">{i === 0 ? (label ? `${label} =` : "") : "="}</span>
          <span className={i === steps.length - 1 ? "np-work-rhs np-work-final" : "np-work-rhs"}>
            {typeset(step).map((seg, j) => (seg.sup ? <sup key={j}>{seg.text}</sup> : seg.text))}
          </span>
        </span>
      ))}
    </span>
  )
}
