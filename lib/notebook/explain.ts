/**
 * "Show your work": turn a `=>` line into the steps a student would write.
 *
 *   total = price * qty      →  price × qty
 *                                = 12.5 × 4
 *                                = 50
 *
 * Calls to notebook functions are expanded through their definition first:
 *
 *   f(5)  with f(x) = x^2 + 1  →  f(5)  = 5^2 + 1  = 26
 */
import type { CustomFunctionDefinition, EvaluationResult } from "@/lib/calculator"
import { formatResult, formatValue, isComparison } from "./format"
import { greekify, prettyName } from "./greek"
import { explainSolve } from "./solve-steps"

export interface Work {
  /** Left-hand label, e.g. `total` (absent for bare expressions). */
  label?: string
  steps: string[]
  /** Each step is a whole equation (solve), not "= value". */
  equations?: boolean
  /** Side notes per step, e.g. "subtract 3". */
  notes?: (string | undefined)[]
}

const ASSIGN_RE = /^\s*([a-zA-Z_]\w*)\s*(?:=|:)\s*(.+)$/
const CALL_RE = /^\s*([a-zA-Z_]\w*)\s*\((.*)\)\s*$/
const IDENT_RE = /\b[a-zA-Z_]\w*\b(?!\s*\()/g

/** Typeset operators the way they're written on paper. */
export function prettyMath(expr: string): string {
  return greekify(expr)
    .trim()
    .replace(/\s*\*\s*/g, " × ")
    .replace(/(?<![/])\s*\/\s*(?![/])/g, " ÷ ")
    .replace(/\s*([+\-])\s*(?=\S)/g, (m, op, offset, s) => {
      // Keep unary minus tight: "-3", "(−x", "^-2"
      const before = s.slice(0, offset).trimEnd()
      if (op === "-" && (before === "" || /[(\[,^=×÷+\-]$/.test(before))) return m.trim()
      return ` ${op} `
    })
    .replace(/-/g, "−")
    .replace(/\s{2,}/g, " ")
}

function splitArgs(args: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ""
  for (const ch of args) {
    if (ch === "(" || ch === "[") depth++
    if (ch === ")" || ch === "]") depth--
    if (ch === "," && depth === 0) {
      out.push(cur.trim())
      cur = ""
    } else cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

function wrap(text: string) {
  return /^[\w.]+$/.test(text) ? text : `(${text})`
}

/** Replace variables with their values; arrays and unknown names stay as names. */
function substitute(expr: string, scope: Record<string, unknown>): string {
  return expr.replace(IDENT_RE, (name) => {
    const v = scope[name]
    if (typeof v !== "number") return name
    const shown = formatValue(v)
    return v < 0 ? `(${shown})` : shown
  })
}

function findFunction(functions: Record<string, CustomFunctionDefinition>, name: string) {
  return functions[name] ?? functions[name.toLowerCase()]
}

export function explainLine(
  line: string,
  scope: Record<string, unknown>,
  functions: Record<string, CustomFunctionDefinition>,
  result: EvaluationResult,
): Work | null {
  if (result.type === "error") return null
  const arrow = line.indexOf("=>")
  const input = (arrow === -1 ? line : line.slice(0, arrow)).trim()
  if (!input) return null

  let label: string | undefined
  let expr = input
  const assign = input.match(ASSIGN_RE)
  if (assign && !/^\s*[a-zA-Z_]\w*\s*\(/.test(input)) {
    label = assign[1]
    expr = assign[2]
  }

  // solve("2x + 3 = 11"): the algebra, step by step.
  const solveCall = expr.match(/^\s*solve\(\s*"([^"]+)"\s*\)\s*$/)
  if (solveCall) {
    const solved = explainSolve(solveCall[1], scope)
    if (solved) return { label: label && prettyName(label), steps: solved.steps, notes: solved.notes, equations: true }
  }

  const steps: string[] = [prettyMath(expr)]
  const push = (s: string) => {
    const p = prettyMath(s)
    if (p !== steps[steps.length - 1]) steps.push(p)
  }

  // Expand a call to a notebook function through its definition.
  const call = expr.match(CALL_RE)
  const fn = call ? findFunction(functions, call[1]) : undefined
  if (call && fn && fn.params.length > 0 && !fn.body.includes("\n")) {
    const args = splitArgs(call[2]).map((a) => substitute(a, scope))
    const local: Record<string, string> = {}
    fn.params.forEach((p, i) => (local[p] = args[i] ?? p))
    const expanded = fn.body.replace(/\b[a-zA-Z_]\w*\b/g, (name) =>
      name in local ? wrap(local[name]) : name,
    )
    push(substitute(expanded, scope))
  } else {
    push(substitute(expr, scope))
  }

  const answer =
    isComparison(expr) && (result.value === 0 || result.value === 1) ? (result.value ? "true" : "false") : formatResult(result)
  if (steps[steps.length - 1] !== answer) steps.push(answer)
  if (steps.length < 2) return null
  return { label: label && prettyName(label), steps }
}
