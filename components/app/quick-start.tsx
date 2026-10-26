"use client"

import { useState } from "react"
import { Check, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { IconButton } from "./icon-button"

const COMPLETE_KEY = "mathpad.quickStartComplete"

/** A runnable first step, offered only on an empty or untouched welcome notebook. */
export function QuickStart({ offered, hasAnswer, hasEditedAnswer, onInsert, onExamples }: {
  offered: boolean
  hasAnswer: boolean
  hasEditedAnswer: boolean
  onInsert: () => void
  onExamples: () => void
}) {
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(COMPLETE_KEY) === "1" } catch { return false }
  })
  const [tried, setTried] = useState(false)
  if (dismissed || (!offered && !tried)) return null
  const finish = () => {
    setDismissed(true)
    try { localStorage.setItem(COMPLETE_KEY, "1") } catch { /* Optional guidance preference. */ }
  }
  return (
    <section aria-label="Getting started" className="no-print mb-6 rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-semibold">{tried ? hasEditedAnswer ? "You’ve got it" : "Now make it yours" : "Your first answer, in one click"}</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {tried ? hasEditedAnswer ? "Your answer follows your changes. Keep writing, or explore an example for what you want to calculate next." : "Select the underlined 7 and type 8 to update the answer. Select the answer to see the work."
              : <>Write a calculation and end it with <code className="font-mono text-foreground">=&gt;</code>. The answer appears beside it.</>}
          </p>
        </div>
        <IconButton label="Dismiss getting started" className="-mr-2 -mt-2 shrink-0" onClick={finish}><X className="size-4" /></IconButton>
      </div>
      {tried && (hasAnswer || hasEditedAnswer) && <p role="status" className="mt-3 flex items-center gap-2 text-sm font-medium"><Check className="size-4 text-primary" aria-hidden />{hasEditedAnswer ? "48 — you updated the calculation." : "42 — your first answer."}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {!tried ? <Button className="press min-h-11" onClick={() => { onInsert(); setTried(true) }}>Try 6 × 7</Button>
          : <Button className="press min-h-11" onClick={() => { finish(); onExamples() }}>Explore examples</Button>}
        <Button variant="ghost" className="min-h-11" onClick={finish}>{tried ? "Done" : "I'll write my own"}</Button>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Download a backup any time to keep a copy of your work.</p>
    </section>
  )
}
