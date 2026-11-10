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
import { conversionTokenCount, tokenize } from "../math/parser"
import { codeMask } from "../math/source"
import { answerArrowIndex } from "./lines"
import type { CustomFunctionDefinition, EvaluationResult } from "@/lib/calculator"
import { formatAmount, formatNumber, formatResult, formatUnit, isComparison } from "./format"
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

/** Rewrite only identifier tokens, preserving properties, object keys and numeric literals. */
function replaceNames(source: string, replace: (name: string, called: boolean, nested: boolean) => string): string {
  try {
    const tokens = tokenize(source)
    const conversionTokens = new Set<number>()
    for (let i = 0; i < tokens.length; i++) {
      const length = conversionTokenCount(tokens, i)
      for (let j = 0; j < length; j++) conversionTokens.add(i + j)
    }
    const chunks: string[] = []
    let depth = 0
    let end = source.length
    for (let i = tokens.length - 1; i >= 0; i--) {
      const token = tokens[i]
      if (token.type === "rparen" || token.type === "rbracket" || token.type === "rbrace") depth++
      if (token.type === "lparen" || token.type === "lbracket" || token.type === "lbrace") depth--
      if (conversionTokens.has(i) || token.type !== "identifier" || !token.value || tokens[i-1]?.type === "dot" || tokens[i+1]?.type === "colon") continue
      const spelling = source.slice(token.start).match(/^[a-zA-Z_]\w*|^[π∞]/)?.[0]
      if (!spelling) continue
      const replacement = replace(token.value, tokens[i+1]?.type === "lparen", depth > 0)
      const multiply = replacement !== token.value && tokens[i-1]?.type === "number" ? " * " : ""
      chunks.push(source.slice(token.start + spelling.length, end), multiply + replacement)
      end = token.start
    }
    chunks.push(source.slice(0, end))
    return chunks.reverse().join("")
  } catch { return source }
}

/** Replace variables with their values; arrays and unknown names stay as names. */
function substitute(expr: string, scope: Record<string, unknown>, group = true): string {
  return replaceNames(expr, (name, called, nested) => {
    if (called) return name
    const v = scope[name]
    const useGrouping = group && !nested
    if (typeof v === "number") {
      const shown = formatNumber(v, useGrouping)
      return v < 0 || shown.includes("×") ? `(${shown})` : shown
    }
    if (v && typeof v === "object" && "__custom_type" in v && v.__custom_type === "quantity" &&
        "val" in v && typeof v.val === "number" && "unit" in v && typeof v.unit === "string")
      return `(${formatAmount(v.val, v.unit, useGrouping)} ${formatUnit(v.unit)})`
    return name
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
    const args = splitArgs(call[2]).map((a) => substitute(a, scope, false))
    const local: Record<string, string> = {}
    fn.params.forEach((p, i) => (local[p] = args[i] ?? p))
    const expanded = replaceNames(fn.body, (name) =>
      Object.hasOwn(local, name) ? wrap(local[name]) : name,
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
