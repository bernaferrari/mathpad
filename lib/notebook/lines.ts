import type { CustomFunctionDefinition, EvaluationResult } from "@/lib/calculator"

export type LineKind = "blank" | "heading" | "subheading" | "note" | "math"

export interface LineOutcome {
  line: number
  kind: LineKind
  result?: EvaluationResult
  error?: string
}

export interface NotebookSnapshot {
  variables: Record<string, unknown>
  functions: Record<string, CustomFunctionDefinition>
  lines: LineOutcome[]
}

export function lineKind(text: string): LineKind {
  const t = text.trim()
  if (!t) return "blank"
  if (t.startsWith("## ")) return "subheading"
  if (t.startsWith("# ")) return "heading"
  if (t.startsWith("//")) return "note"
  return "math"
}
