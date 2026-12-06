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
import { readExact, readMetadata } from "../math/bindings"
import { isCompactExact, type ExactValue, type SymbolicFactor } from "../math/exact-value"
import { isWideInteger } from "../math/exact-scalar"
import { builtinCallName, conversionTokenCount, indexedSeriesVariable, tokenize } from "../math/parser"
import { parseExpression } from "../math/parse"
import { codeMask } from "../math/source"
import { formatDecimal } from "./locale"
import { answerArrowIndex } from "./lines"
import type { CustomFunctionDefinition, EvaluationResult } from "@/lib/calculator"
import {
  answerPrecision,
  formatAmount,
  formatNumber,
  formatResult,
  formatUnit,
  isComparison,
  isExactDecimal,
} from "./format"
import { prettyName, spellGreek } from "./greek"
import { prettyMath } from "./math-text"
export { prettyMath } from "./math-text"
import { explainSolve } from "./solve-steps"

export interface Work {
  /** Left-hand label, e.g. `total` (absent for bare expressions). */
  label?: string
  steps: string[]
  /** Render the final row with ≈ when its decimal was rounded. */
  approximate?: true
  /** Each step is a whole equation (solve), not "= value". */
  equations?: boolean
  /** Side notes per step, e.g. "subtract 3". */
  notes?: (string | undefined)[]
}

const IDENT = "(?:[a-zA-Z_]|[α-ωΑ-Ωϕϑ])[a-zA-Z0-9_]*"
const ASSIGN_RE = new RegExp(`^\\s*(${IDENT})\\s*(=(?![=>])|:|[+\\-*/]=)\\s*(.+)$`)
const CALL_RE = new RegExp(`^\\s*(${IDENT})\\s*\\((.*)\\)\\s*$`)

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
      if (
        conversionTokens.has(i) ||
        token.type !== "identifier" ||
        !token.value ||
        tokens[i - 1]?.type === "dot" ||
        tokens[i + 1]?.type === "colon"
      )
        continue
      const spelling = source.slice(token.start).match(/^(?:[π∞]|(?:[a-zA-Z_]|[α-ωΑ-Ωϕϑ])[a-zA-Z0-9_]*)/)?.[0]
      if (!spelling) continue
      const replacement = replace(token.value, tokens[i + 1]?.type === "lparen", depth > 0)
      const multiply = replacement !== token.value && tokens[i - 1]?.type === "number" ? " * " : ""
      chunks.push(source.slice(token.start + spelling.length, end), multiply + replacement)
      end = token.start
    }
    chunks.push(source.slice(0, end))
    return chunks.reverse().join("")
  } catch {
    return source
  }
}

function symbolicPieces(factor: SymbolicFactor): string[] {
  if (factor.kind === "log") return [`ln(${factor.prime})`]
  const pieces: string[] = []
  if (factor.piPower !== 0) pieces.push(factor.piPower === 1 ? "π" : `π^${factor.piPower}`)
  if (factor.ePower !== 0) pieces.push(factor.ePower === 1 ? "e" : `e^${factor.ePower}`)
  if (factor.square !== 1) pieces.push(`sqrt(${factor.square})`)
  if (factor.cube !== 1) pieces.push(`cbrt(${factor.cube})`)
  return pieces
}

function exactSource(exact: ExactValue): string {
  if (exact.kind === "fraction") return exact.fraction.join(" / ")
  return exact.terms
    .map(({ coefficient, factor }, i) => {
      const [signed, denominator] = coefficient
      const negative = signed.startsWith("-")
      const numerator = negative ? signed.slice(1) : signed
      const factors = symbolicPieces(factor)
      if (numerator !== "1" || factors.length === 0) factors.unshift(numerator)
      const product = factors.join(" * ")
      const magnitude =
        denominator === "1" ? product : `${factors.length > 1 ? `(${product})` : product} / ${denominator}`
      const sign = negative ? (i === 0 ? "-" : " - ") : i === 0 ? "" : " + "
      return sign + magnitude
    })
    .join("")
}

/** Replace variables with their values; arrays and unknown names stay as names. */
function substitute(expr: string, scope: Record<string, unknown>, group = true, preserveApproximate = false): string {
  const call = expr.match(CALL_RE)
  if (call) {
    try {
      const ast = parseExpression(expr)
      if (ast.type === "call") {
        const name = builtinCallName(ast.name.toLowerCase())
        const binder = ast.args[1]
        const index = indexedSeriesVariable(name, ast.args, (variable) => Object.hasOwn(scope, variable))
        const calculus =
          binder?.type === "identifier" &&
          (["limit", "taylor", "grad"].includes(name) ||
            (name === "integrate" && ast.args.length !== 3) ||
            (name === "deriv" && ast.args.length === 3))
        const variable = index ?? (calculus ? binder.name : undefined)
        if (variable !== undefined) {
          const args = splitArgs(call[2])
          const boundScope = { ...scope }
          delete boundScope[variable]
          if (name === "grad")
            for (const arg of ast.args.slice(2)) {
              if (arg.type === "identifier") delete boundScope[arg.name]
            }
          const substituted = args.map((arg, i) =>
            i === 0
              ? substitute(arg, boundScope, false, preserveApproximate)
              : i === 1 || name === "grad"
                ? arg
                : substitute(arg, scope, false, preserveApproximate),
          )
          return substituted.every((arg, i) => arg === args[i]) ? expr : `${call[1]}(${substituted.join(", ")})`
        }
      }
    } catch {
      return expr
    }
  }
  // An enclosing expression can contain several binders with different local
  // scopes. Keep it as authored when a single substitution pass is ambiguous.
  if (
    /\b(?:sum|prod|deriv|derivative|differentiate|diff|integrate|integral|antiderivative|limit|taylor|grad|solve|plot|implicit|polar|parametric)\s*\(/i.test(
      codeMask(expr),
    )
  )
    return expr
  return replaceNames(expr, (name, called, nested) => {
    if (called) return name
    const v = scope[name]
    const useGrouping = group && !nested
    if (isWideInteger(v)) {
      const shown = formatDecimal(BigInt(v.digits), 0, 0, useGrouping)
      return v.digits.startsWith("-") ? `(${shown})` : shown
    }
    if (typeof v === "number") {
      const metadata = preserveApproximate && readMetadata(scope, name)
      if (metadata && (metadata.kind === "recipe" || metadata.kind === "opaque")) return name
      const shown = formatNumber(v, useGrouping)
      const exact = readExact(scope, name)
      if (exact && !isExactDecimal(shown, exact)) {
        if (!isCompactExact(exact)) return name
        const source = exactSource(exact)
        if (exact.kind === "symbolic" && exact.terms.length === 1) {
          const [{ coefficient, factor }] = exact.terms
          const pieces = symbolicPieces(factor)
          if (coefficient[0] === "1" && coefficient[1] === "1" && pieces.length === 1 && !pieces[0].includes("^"))
            return source
        }
        return `(${source})`
      }
      return v < 0 || shown.includes("×") ? `(${shown})` : shown
    }
    if (
      v &&
      typeof v === "object" &&
      "__custom_type" in v &&
      v.__custom_type === "quantity" &&
      "val" in v &&
      typeof v.val === "number" &&
      "unit" in v &&
      typeof v.unit === "string"
    )
      return `(${formatAmount(v.val, v.unit, useGrouping)} ${formatUnit(v.unit)})`
    return name
  })
}

const IDENT_EXACT_RE = new RegExp(`^${IDENT}$`)
const SOLVE_QUOTED_RE = new RegExp(`^\\s*solve\\(\\s*"([^"]+)"\\s*(?:,\\s*"(${IDENT})"\\s*)?\\)\\s*$`)

function findFunction(functions: Record<string, CustomFunctionDefinition>, name: string) {
  const spelled = spellGreek(name)
  for (const candidate of [name, name.toLowerCase(), spelled, spelled.toLowerCase()]) {
    if (Object.hasOwn(functions, candidate)) return functions[candidate]
  }
  return undefined
}

/** Exactly one top-level `=` in the expression — not ==, !=, <=, >=, or =>. */
function hasSingleTopLevelEquals(eq: string): boolean {
  let depth = 0
  let count = 0
  for (let i = 0; i < eq.length; i++) {
    const ch = eq[i]
    if ("([{".includes(ch)) depth++
    else if (")]}".includes(ch)) depth--
    else if (
      ch === "=" &&
      depth === 0 &&
      eq[i + 1] !== "=" &&
      eq[i + 1] !== ">" &&
      !["=", "!", "<", ">"].includes(eq[i - 1] ?? "")
    )
      count++
  }
  return count === 1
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
    const [, , operator, rhs] = assign
    expr = operator.length === 2 ? `${label} ${operator[0]} (${rhs})` : rhs
  }

  // solve("2x + 3 = 11"): the algebra, step by step.
  const solveCall = expr.match(SOLVE_QUOTED_RE)
  if (solveCall) {
    const solved = explainSolve(solveCall[1], scope, solveCall[2] ? spellGreek(solveCall[2]) : undefined, result)
    if (solved) return { label: label && prettyName(label), steps: solved.steps, notes: solved.notes, equations: true }
  }

  // solve(2x + 3 = 11) unquoted: same work card, unless symbolic solve already
  // produced its own richer steps.
  const unquotedSolve = !solveCall && expr.match(/^\s*solve\(([\s\S]*)\)\s*$/)
  if (unquotedSolve && !(result.steps && result.steps.length)) {
    const parts = splitArgs(unquotedSolve[1])
    const eq = parts[0]?.trim() ?? ""
    const targetRaw = parts[1]?.trim()
    const target = targetRaw && IDENT_EXACT_RE.test(targetRaw) ? spellGreek(targetRaw) : undefined
    if (eq && hasSingleTopLevelEquals(eq)) {
      const solved = explainSolve(eq, scope, target, result)
      if (solved)
        return { label: label && prettyName(label), steps: solved.steps, notes: solved.notes, equations: true }
    }
  }

  // Symbolic CAS results carry their own pedagogical steps (deriv, integrate,
  // limit, taylor, grad, symbolic solve).
  if (result.steps && result.steps.length >= 2) {
    return {
      label: label && prettyName(label),
      steps: result.steps.map((s) => prettyMath(s.latex)),
      notes: result.steps.map((s) => s.description || undefined),
      ...(result.stepEquations ? { equations: true } : {}),
    }
  }

  const refined = result.precision !== undefined
  const steps: string[] = [prettyMath(expr)]
  const push = (s: string) => {
    const p = prettyMath(s)
    if (p !== steps[steps.length - 1]) steps.push(p)
  }

  // Expand a call to a notebook function through its definition.
  const call = expr.match(CALL_RE)
  const fn = call ? findFunction(functions, call[1]) : undefined
  if (call && fn && fn.params.length > 0 && !fn.body.includes("\n")) {
    const args = splitArgs(call[2]).map((a) => substitute(a, scope, false, refined))
    const local: Record<string, string> = {}
    fn.params.forEach((p, i) => (local[p] = args[i] ?? p))
    const expanded = replaceNames(fn.body, (name) => (Object.hasOwn(local, name) ? wrap(local[name]) : name))
    push(substitute(expanded, scope, true, refined))
  } else {
    push(substitute(expr, scope, true, refined))
  }

  const answer =
    isComparison(expr) && (result.value === 0 || result.value === 1)
      ? result.value
        ? "true"
        : "false"
      : formatResult(result)
  const exact = result.exact
  const roundedExact = exact !== undefined && !isExactDecimal(answer, exact)
  const approximate = answerPrecision(answer, result) !== "unqualified"
  if (roundedExact) push(exactSource(exact))
  if (steps[steps.length - 1] !== answer) steps.push(answer)
  if (steps.length < 2)
    return {
      label: label && prettyName(label),
      steps,
      notes: ["The value is already written out"],
    }
  return { label: label && prettyName(label), steps, ...(approximate ? { approximate: true } : {}) }
}
