"use client"

import { useCallback, useEffect, useState } from "react"
import { Check, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { IconButton } from "./icon-button"

const COMPLETE_KEY = "mathpad.quickStartComplete"

/** A gentle, runnable first step offered on an empty notebook. */
export function QuickStart({
  initiallyOffered,
  hasCalculation,
  hasAnswer,
  hasEditedAnswer,
  onInsert,
  onWrite,
  onExamples,
}: {
  initiallyOffered: boolean
  hasCalculation: boolean
  hasAnswer: boolean
  hasEditedAnswer: boolean
  onInsert: () => void
  onWrite: () => void
  onExamples: () => void
}) {
  const [dismissed, setDismissed] = useState(() => {
    if (!initiallyOffered) return true
    try {
      return localStorage.getItem(COMPLETE_KEY) === "1"
    } catch {
      return false
    }
  })
  const [tried, setTried] = useState(false)
  const finish = useCallback(() => {
    setDismissed(true)
    try {
      localStorage.setItem(COMPLETE_KEY, "1")
    } catch {
      /* Optional guidance preference. */
    }
  }, [])
  useEffect(() => {
    if (!dismissed && !tried && hasCalculation) finish()
  }, [dismissed, tried, hasCalculation, finish])
  if (dismissed) return null
  return (
    <section
      aria-label="Getting started"
      className="no-print mb-6 rounded-xl bg-muted/55 px-4 py-3.5 ring-1 ring-border/70"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold tracking-[-0.01em] text-foreground sm:text-lg">
            {tried ? (hasEditedAnswer ? "You’ve got it" : "Change a number") : "Try your first calculation"}
          </h2>
          <p className="mt-1 max-w-[54ch] text-pretty text-sm leading-relaxed text-muted-foreground">
            {tried ? (
              hasEditedAnswer ? (
                "Your answer follows your changes. Keep writing, or explore an example for what you want to calculate next."
              ) : (
                "Type 8 to replace the selected 7. Select the answer to see the work."
              )
            ) : (
              <>
                Write a calculation and end it with{" "}
                <code className="rounded bg-paper px-1 py-0.5 font-mono text-[0.9em] text-foreground">=&gt;</code>
                <span className="max-sm:hidden"> (or press <kbd className="rounded bg-paper px-1 py-0.5 font-sans text-[0.85em] text-foreground">⌘/Ctrl ↵</kbd>)</span>. The answer appears beside it.
              </>
            )}
          </p>
        </div>
        <IconButton
          label="Dismiss getting started"
          className="-mr-2 -mt-1.5 shrink-0 text-muted-foreground hover:text-foreground"
          onClick={() => {
            finish()
            onWrite()
          }}
        >
          <X className="size-4" />
        </IconButton>
      </div>
      {tried && (hasAnswer || hasEditedAnswer) && (
        <p role="status" className="mt-2.5 flex items-center gap-2 text-sm font-medium text-foreground">
          <Check className="size-4 text-[color:var(--var-ink)]" aria-hidden />
          {hasEditedAnswer ? "48 — you updated the calculation." : "42 — your first answer."}
        </p>
      )}
      <div className="mt-3.5 flex flex-wrap gap-2">
        {!tried ? (
          <Button
            className="press min-h-11 px-4 sm:min-h-9"
            onClick={() => {
              onInsert()
              setTried(true)
            }}
          >
            Try 6 × 7
          </Button>
        ) : (
          <Button
            className="press min-h-11 px-4 sm:min-h-9"
            onClick={() => {
              finish()
              onExamples()
            }}
          >
            Explore examples
          </Button>
        )}
        <Button
          variant="ghost"
          className="min-h-11 text-muted-foreground hover:text-foreground sm:min-h-9"
          onClick={() => {
            finish()
            onWrite()
          }}
        >
          {tried ? "Done" : "I'll write my own"}
        </Button>
      </div>
    </section>
  )
}
