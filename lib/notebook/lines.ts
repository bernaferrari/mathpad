import type { CustomFunctionDefinition, EvaluationResult } from "@/lib/calculator"
import { isUnitName } from "@/lib/math/units"
import { classifyLine, type LineKind } from "./line-classify"

export {
  answerArrowIndex,
  findInlineMath,
  isPictureLine,
  parseImageLine,
  splitInlineMath,
  type ImageLine,
  type InlineMathSpan,
  type LineKind,
} from "./line-classify"

export interface LineOutcome {
  line: number
  kind: LineKind
  result?: EvaluationResult
  error?: string
}

export interface NotebookSnapshot {
  text?: string
  notes?: ReturnType<typeof import("./symbol-notes").symbolNotes>
  variables: Record<string, unknown>
  functions: Record<string, CustomFunctionDefinition>
  lines: LineOutcome[]
}

export function lineKind(text: string): LineKind {
  return classifyLine(text, isUnitName)
}
