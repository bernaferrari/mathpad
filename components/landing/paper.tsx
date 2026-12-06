import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/** Static notebook snippets for the landing page, styled like the editor sheet. */
export function Paper({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("np-sheet np-static rounded-xl px-5 py-4 shadow-(--elevation-paper)", className)}>
      {children}
    </div>
  )
}

export function Line({ children }: { children?: ReactNode }) {
  return <div className="min-h-[30px] whitespace-pre-wrap [overflow-wrap:anywhere]">{children}</div>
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
