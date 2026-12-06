import type { CustomFunctionDefinition, EvaluationResult } from "@/lib/calculator"
import { codeMask } from "@/lib/math/source"
import { isUnitName } from "@/lib/math/units"
import { answerArrowIndex, classifyLine, type LineKind } from "./line-classify"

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

const BARE_ASSIGN_OP_RE = /^\s*[a-zA-Z_\u0370-\u03FF]\w*\s*(?:=|:|\+=|-=|\*=|\/=)$/
const TRAILING_SINGLE_EQ_RE = /[^=<>!:+*/-]\s*=$/
const MULTILINE_FN_HEADER_RE = /^\s*[a-zA-Z_]\w*\s*\([^)]*\)\s*=$/

function hasMatchingEnd(allLines: string[], lineIndex: number): boolean {
  let inFence = false
  for (let i = lineIndex + 1; i < allLines.length; i++) {
    const trimmed = allLines[i].trim()
    if (trimmed.startsWith("```")) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    if (trimmed.toLowerCase() === "end") return true
    if (MULTILINE_FN_HEADER_RE.test(trimmed)) return false
  }
  return false
}

/**
 * Is the caret sitting directly at a missing operand mid-typing?
 * Examples: `T = 2 * pi * sqrt(L*48 +| / g) =>`, `1 +| =>`, `1/|`, `sqrt(|)`.
 * Returns false inside strings/comments, past `=>`, or when a valid operand
 * already follows the caret (such as `1 *| -2` or `1 +| 2`).
 */
export function isIncompleteAtCaret(text: string, caret: number): boolean {
  if (caret < 0 || caret > text.length) return false
  if (lineKind(text) !== "math") return false
  const arrow = answerArrowIndex(text)
  if (arrow !== -1 && caret > arrow) return false
  const masked = codeMask(text)
  const beforeRaw = text.slice(0, caret)
  const beforeMasked = masked.slice(0, caret)
  // Inside a quoted string or comment: masked text shrinks before the caret.
  if (beforeRaw.trimEnd().length > beforeMasked.trimEnd().length) return false
  const before = beforeMasked.trimEnd()
  const after = masked.slice(caret).trimStart()
  if (!before) return false

  if (/[+\-*×·/÷^,]$/.test(before)) {
    if (!after || after.startsWith("=>") || /^[)\]},;*×·/÷^]/.test(after)) return true
  }
  if (/[([]$/.test(before)) {
    if (!after || after.startsWith("=>") || /^[)\]},;]/.test(after)) return true
  }
  return false
}

/**
 * While the user is actively editing a math line, either a trailing
 * assignment/arrow operator (`L =`, `L = 1 m =`, `f(5) =`, `x +=`) or a caret
 * resting directly on a missing operand (`sqrt(L*48 +| / g) =>`, `1 +| =>`)
 * is mid-typing. Sanitize only that active line for the engine so typing never
 * flashes a premature syntax error or wipes variables from scope. Once the
 * caret moves away (or the editor blurs), the raw line is evaluated honestly.
 */
export function sanitizePendingEditLine(text: string, lineIndex: number, allLines: string[], caret?: number): string {
  if (lineKind(text) !== "math") return text
  if (caret !== undefined && isIncompleteAtCaret(text, caret)) return ""
  if (answerArrowIndex(text) !== -1) return text
  const maskedTrimmed = codeMask(text).trimEnd()
  if (!maskedTrimmed.endsWith("=") && !maskedTrimmed.endsWith(":")) return text
  if (BARE_ASSIGN_OP_RE.test(maskedTrimmed)) return ""
  if (TRAILING_SINGLE_EQ_RE.test(maskedTrimmed)) {
    const eqIndex = maskedTrimmed.length - 1
    const prefix = text.slice(0, eqIndex + 1).trimEnd()
    if (MULTILINE_FN_HEADER_RE.test(prefix) && hasMatchingEnd(allLines, lineIndex)) return text
    return text.slice(0, eqIndex) + text.slice(eqIndex + 1)
  }
  return text
}
