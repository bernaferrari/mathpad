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
  canAnswer,
  onAnswer,
  onInsert,
  onWrite,
  onExamples,
}: {
  initiallyOffered: boolean
  hasCalculation: boolean
  hasAnswer: boolean
  hasEditedAnswer: boolean
  canAnswer: boolean
  onAnswer: () => boolean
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
  const [step, setStep] = useState<"welcome" | "example" | "own" | "answered">("welcome")
  const tried = step === "example"
  const finish = useCallback(() => {
    setDismissed(true)
    try {
      localStorage.setItem(COMPLETE_KEY, "1")
    } catch {
      /* Optional guidance preference. */
    }
  }, [])
  const autoCompleted = !dismissed && step !== "example" && step !== "answered" && hasCalculation
  useEffect(() => {
    if (!autoCompleted) return
    try {
      localStorage.setItem(COMPLETE_KEY, "1")
    } catch {
      /* Optional guidance preference. */
    }
  }, [autoCompleted])
  if (dismissed || autoCompleted) return null
  return (
    <section
      aria-label="Getting started"
      className="no-print np-first-calculation mb-6 rounded-xl bg-muted/55 px-4 py-3.5 ring-1 ring-border/70"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold tracking-[-0.01em] text-foreground sm:text-lg">
            {step === "answered"
              ? "Answer shortcut"
              : tried
                ? hasEditedAnswer
                  ? "You’ve got it"
                  : "Change a number"
                : step === "own"
                  ? "Write your own calculation"
                  : "Try your first calculation"}
          </h2>
          <p className="mt-1 max-w-[54ch] text-pretty text-sm leading-relaxed text-muted-foreground">
            {step === "answered" ? (
              <>
                The <code>=&gt;</code> asks for the answer.
                <span className="hidden sm:inline">
                  {" "}
                  You can also press <kbd>⌘/Ctrl ↵</kbd>.
                </span>
              </>
            ) : tried ? (
              hasEditedAnswer ? (
                "Your answer follows your changes. Keep writing, or explore an example for what you want to calculate next."
              ) : (
                "Type 8 to replace the selected 7. Select the answer to see the work."
              )
            ) : (
              <>
                <span className="hidden sm:inline">
                  {step === "own"
                    ? "Type a calculation below, then select Show answer."
                    : "Try an example or type a calculation of your own."}
                </span>
                <span className="sm:hidden">
                  {step === "welcome" && !canAnswer ? (
                    "Try an example or type a calculation of your own."
                  ) : (
                    <>
                      Use the <code>=&gt;</code> key to show the answer.
                    </>
                  )}
                </span>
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
        {step === "answered" ? null : tried ? (
          <Button
            className="press min-h-11 px-4 sm:min-h-9"
            onClick={() => {
              finish()
              onExamples()
            }}
          >
            Explore examples
          </Button>
        ) : canAnswer || step === "own" ? (
          <Button
            className="press hidden min-w-28 px-4 sm:inline-flex sm:min-h-9"
            disabled={!canAnswer}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (onAnswer()) setStep("answered")
            }}
          >
            Show answer
          </Button>
        ) : (
          <Button
            className="press min-h-11 min-w-28 px-4 sm:min-h-9"
            onClick={() => {
              onInsert()
              setStep("example")
            }}
          >
            Try 6 × 7
          </Button>
        )}
        <Button
          variant="ghost"
          className="min-h-11 text-muted-foreground hover:text-foreground sm:min-h-9"
          onClick={() => {
            if (step === "welcome") setStep("own")
            else finish()
            onWrite()
          }}
        >
          {step === "welcome" ? "I'll write my own" : "Done"}
        </Button>
      </div>
    </section>
  )
}
