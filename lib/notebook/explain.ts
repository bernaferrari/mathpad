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
import { codeMask, mapCode } from "../math/source"
import { answerArrowIndex } from "./lines"
import type { CustomFunctionDefinition, EvaluationResult } from "@/lib/calculator"
import { formatResult, formatValue, isComparison } from "./format"
import { prettyName } from "./greek"
import { prettyMath } from "./math-text"
export { prettyMath } from "./math-text"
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

const ASSIGN_RE = /^\s*([a-zA-Z_]\w*)\s*(?:=(?![=>])|:)\s*(.+)$/
const CALL_RE = /^\s*([a-zA-Z_]\w*)\s*\((.*)\)\s*$/
const IDENT_RE = /\b[a-zA-Z_]\w*\b(?!\s*\()/g

function splitArgs(args: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ""
  const mask = codeMask(args)
  for (let i = 0; i < args.length; i++) {
    const ch = args[i]
    const code = mask[i]
    if ("([{".includes(code)) depth++
    if (")]}".includes(code)) depth--
    if (code === "," && depth === 0) {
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
  return mapCode(expr, (code) => code.replace(IDENT_RE, (name) => {
    const v = scope[name]
    if (typeof v === "number") {
      const shown = formatValue(v)
      return v < 0 ? `(${shown})` : shown
    }
    if (v && typeof v === "object" && "__custom_type" in v && v.__custom_type === "quantity") return `(${formatValue(v)})`
    return name
  }))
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
  const arrow = answerArrowIndex(line)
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
  const solveCall = expr.match(/^\s*solve\(\s*"([^"]+)"\s*(?:,\s*"([a-zA-Z_]\w*)"\s*)?\)\s*$/)
  if (solveCall) {
    const solved = explainSolve(solveCall[1], scope, solveCall[2])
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
    const expanded = mapCode(fn.body, (code) => code.replace(/\b[a-zA-Z_]\w*\b/g, (name) =>
      Object.hasOwn(local, name) ? wrap(local[name]) : name,
    ))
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
