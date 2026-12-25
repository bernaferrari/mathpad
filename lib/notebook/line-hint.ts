import type { Bindings } from "../math/bindings"
import { parseExpression, type AstNode } from "../math/parse"
import { codeMask, findEquationSign } from "../math/source"
import { unitReadingNotice } from "../math/unit-reading"
import { fencedLines } from "./diagrams"
import { answerArrowIndex, isPictureLine, lineKind } from "./lines"

export type LineHint =
  /** A calculation nobody asked the answer of: `2 + 2` without `=>`. */
  | { kind: "ask"; label: "Show answer" | "Solve"; from: number; to: number }
  /** An assignment where a name could have been a unit or a variable. */
  | { kind: "notice"; text: string }

const FUNCTION = /^\s*[a-zA-Z_]\w*\s*\([^)]*\)\s*=(?!=)/
const FUNCTION_HEADER = /^\s*[a-zA-Z_]\w*\s*\([^)]*\)\s*=\s*$/
const ASSIGNMENT = /^\s*[a-zA-Z_\u0370-\u03FF]\w*\s*(?:=(?!=)|:(?!=)|\+=|-=|\*=|\/=)/

const calculates = (node: AstNode): boolean =>
  ["binary", "call", "comparison", "postfix", "convert", "pipe", "invocation"].includes(node.type) ||
  (node.type === "unary" && calculates(node.expr))

/** What to offer on a finished line that shows nothing. Null when the line is fine as it is. */
export function lineHint(text: string, scope: Bindings = {}): LineHint | null {
  if (lineKind(text) !== "math" || answerArrowIndex(text) !== -1) return null
  const code = codeMask(text).trimEnd()
  try {
    if (FUNCTION.test(code) && !/^\s*solve\s*\(/i.test(code)) return null
    // `x + 1 =` asks as clearly as `x + 1 =>`; the arrow replaces its sign.
    const pending = /[^=<>!:+*/-]\s*=$/.test(code)
    const input = pending ? code.slice(0, -1).trimEnd() : code
    const assignment = input.match(ASSIGNMENT)
    if (assignment) {
      if (pending) return { kind: "ask", label: "Show answer", from: input.length, to: code.length }
      const notice = unitReadingNotice(parseExpression(text.slice(assignment[0].length)), scope)
      return notice ? { kind: "notice", text: notice } : null
    }
    if (pending && /^\s*[a-zA-Z_]\w*$/.test(input)) return null
    const source = text.slice(0, input.length)
    const sign = findEquationSign(source)
    if (sign >= 0) {
      parseExpression(source.slice(0, sign))
      parseExpression(source.slice(sign + 1))
      return { kind: "ask", label: "Solve", from: input.length, to: code.length }
    }
    return calculates(parseExpression(source))
      ? { kind: "ask", label: "Show answer", from: input.length, to: code.length }
      : null
  } catch {
    return null // Still being typed, or not math after all.
  }
}

/** Lines drawn as pictures or read as a function's body; none of them answers. */
export function silentLines(lines: string[]): Set<number> {
  const silent = new Set(fencedLines(lines))
  let start = -1
  lines.forEach((line, i) => {
    if (isPictureLine(line)) silent.add(i)
    if (silent.has(i)) return
    if (start >= 0 && line.trim().toLowerCase() === "end") {
      for (let k = start; k <= i; k++) silent.add(k)
      start = -1
    } else if (start < 0 && FUNCTION_HEADER.test(line)) start = i
  })
  if (start >= 0) for (let k = start; k < lines.length; k++) silent.add(k)
  return silent
}
