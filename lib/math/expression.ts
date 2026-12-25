// =============================================================================
// Line-level entry points: evaluate a whole expression or assignment, classify
// and format its result, and sample it for graphs. The AST interpreter itself
// lives in ./evaluator.
// =============================================================================

import { differenceInCalendarDays } from "date-fns/differenceInCalendarDays"
import { parseISO } from "date-fns/parseISO"
import {
  applyVariableChange,
  childBindings,
  copyBindings,
  ownMetadata,
  readBinding,
  type VariableChange,
} from "./bindings"
import { exactIntegersIn, isCompleteExactList, isExactList, projectExactList } from "./exact-collections"
import { isCompactExact, type ExactIntegers } from "./exact-value"
import {
  buildNumericRecipe,
  opaqueNumber,
  operationRecipe,
  recipeFromValue,
  refineNumericRecipe,
  type ScalarMetadata,
} from "./numeric-recipe"
import { combineExact, combineExactLists, numericProjection, projectExact, type WideInteger } from "./exact-scalar"
import type {
  Bindings,
  CustomFunctions,
  EvaluationResult,
  CustomFunctionDefinition,
  Complex,
  Quantity,
  ExecutionContext,
} from "./types"
import { ExecutionBudget, ExecutionLimitError, PrecisionError } from "./limits"
import { assertFiniteValue as checkFinite } from "./values"
import { inequalitiesIn } from "./inequality"
import { builtinCallName, tokenize, type AstNode } from "./parser"
import { isUnitName } from "./units"
import { unitReadingNotice } from "./unit-reading"
import { findEquationSign, mapCode } from "./source"
import { answerArrowIndex } from "../notebook/lines"
import { DataFrame } from "../dataframe"
import { customType, isComplex, isQuantity, quantity, evalBinary } from "./operations"
import {
  evaluateAst,
  evaluateExact,
  identifiersIn,
  isBuiltinFunction,
  likelyCancellation,
  parseExpression,
  precisionFunctions,
  safeParse,
  solveRoots,
  unboundNames,
} from "./evaluator"
export type { EvaluationResult } from "./types"

function wideInteger(digits: string): WideInteger {
  return { __custom_type: "wide-integer", digits }
}

function resultToValue(r: EvaluationResult): unknown {
  if (r.exactInteger !== undefined) return wideInteger(r.exactInteger)
  if (r.type === "number" && r.unit && typeof r.value === "number") return quantity(r.value, r.unit)
  return r.value
}

function classify(res: unknown): EvaluationResult["type"] {
  if (res instanceof Date) return "date"
  if (Array.isArray(res))
    return res.length > 0 && typeof res[0] === "object" && res[0] !== null && !isComplex(res[0]) && !isQuantity(res[0])
      ? "table"
      : "array"
  if (res instanceof DataFrame) return "dataframe"
  if (customType(res) === "plot") return "plot"
  if (isComplex(res)) return "complex"
  if (isQuantity(res)) return "quantity"
  const t = typeof res
  if (t === "number" || t === "string" || t === "boolean") return t
  return "object"
}

const numericalRootNotice = "Numerical search may miss other roots"
const retainedMetadata = new WeakMap<EvaluationResult, ScalarMetadata>()

function metadataOf(result: EvaluationResult): ScalarMetadata | undefined {
  return result.exact ?? retainedMetadata.get(result)
}

export function evaluateExpression(
  expr: string,
  variables: ExecutionContext["variables"] = {},
  showSteps = false,
  customFunctions?: ExecutionContext["customFunctions"],
  budget = new ExecutionBudget(),
  capturePrecision = false,
): EvaluationResult {
  void showSteps
  // Only own names belong to a notebook scope; JavaScript prototypes aren't math.
  // Engine/ScopeReader maps already satisfy this invariant. Evaluation only reads
  // these maps, so copying them on every assignment makes long notebooks quadratic.
  let vars: Bindings =
    variables && Object.getPrototypeOf(variables) === null ? variables : copyBindings(variables || {})
  const funcs: CustomFunctions =
    customFunctions && Object.getPrototypeOf(customFunctions) === null
      ? customFunctions
      : Object.assign(Object.create(null), customFunctions || {})

  let p = expr.trim()
  if (!p) throw new Error("Empty")

  try {
    if (p.length > 100_000) throw new ExecutionLimitError("Expression is too long (max 100,000 characters)")
    // "=>" chain with assignment: var = expr => result
    const arrow = answerArrowIndex(p)
    const chainMatch = arrow < 0 ? null : p.slice(0, arrow).match(/^([a-zA-Z_]\w*)\s*=(?![=>])\s*(.+)$/)
    if (chainMatch) {
      const [, varName, lhsExpr] = chainMatch
      const rhsExpr = p.slice(arrow + 2).trim()
      if (!rhsExpr) throw new Error("The answer chain needs an expression after =>")
      const lhsRes = evaluateExpression(lhsExpr, vars, showSteps, funcs, budget, true)
      if (lhsRes.type === "error") return lhsRes
      const newVars = copyBindings(vars)
      applyVariableChange(newVars, [varName, resultToValue(lhsRes), metadataOf(lhsRes)])
      const result = evaluateExpression(rhsExpr, newVars, showSteps, funcs, budget, capturePrecision)
      if (lhsRes.notice && result.type !== "error") result.notice = lhsRes.notice
      return result
    }

    // NLP pre-processing
    p = readPhrase(p.replace(/^what\s+is\s+/i, ""))

    // Date NLP: "5 days from now", "3 days ago"
    const dateMatch = p.match(/^(\d+)\s+days?\s+(from\s+now|ago)$/i)
    if (dateMatch) {
      const days = Number(dateMatch[1])
      const isAgo = dateMatch[2].toLowerCase() === "ago"
      const d = new Date()
      d.setDate(d.getDate() + (isAgo ? -days : days))
      checkFinite(d)
      return { value: d, type: "date", steps: [] }
    }

    // "days until YYYY-MM-DD"
    const untilMatch = p.match(/^days\s+until\s+(.+)$/i)
    if (untilMatch) {
      const input = untilMatch[1]
      const calendar = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(input)
      const tDate = calendar
        ? parseISO(calendar[1] + "-" + calendar[2].padStart(2, "0") + "-" + calendar[3].padStart(2, "0"))
        : new Date(input)
      if (isNaN(tDate.getTime())) throw new Error(`Couldn't read the date "${untilMatch[1]}"`)
      return { value: differenceInCalendarDays(tDate, new Date()), type: "number", steps: [] }
    }

    // Geometry NLP applies only to code, never string values.
    p = mapCode(p, (code) => {
      code = code.replace(/area\s+(?:of\s+)?rectangle\s+([\d.]+)\s+by\s+([\d.]+)/gi, "($1 * $2)")
      code = code.replace(/area\s+(?:of\s+)?circle\s+radius\s+([\d.]+)/gi, "(pi * $1^2)")
      code = code.replace(/area\s+(?:of\s+)?square\s+side\s+([\d.]+)/gi, "($1^2)")
      code = code.replace(/volume\s+(?:of\s+)?cube\s+side\s+([\d.]+)/gi, "($1^3)")
      code = code.replace(/volume\s+(?:of\s+)?cylinder\s+radius\s+([\d.]+)\s+height\s+([\d.]+)/gi, "(pi * $1^2 * $2)")

      return code
    })

    // `name = expr` / `name: expr` → value of the right-hand side
    // If using `=`, `name` is unbound, and the RHS references `name` (e.g. `x = 2*x - 5`),
    // treat it as an equation to solve rather than a self-referential assignment.
    const assign = p.match(/^([a-zA-Z_]\w*)\s*(=|:)(?![=>])\s*(.+)$/)
    if (assign) {
      const [, lhsName, assignOp, rhsStr] = assign
      const isSelfEquation =
        assignOp === "=" &&
        readBinding(vars, lhsName) === undefined &&
        (() => {
          const parsedRhs = safeParse(rhsStr)
          return parsedRhs !== null && identifiersIn(parsedRhs).has(lhsName)
        })()
      if (!isSelfEquation) {
        return evaluateExpression(rhsStr, vars, showSteps, funcs, budget, capturePrecision)
      }
    }

    const spacedName = p.match(/^([a-zA-Z_]\w+(?:\s+[a-zA-Z_]\w+)+)\s*=(?![=>])/)
    if (spacedName) {
      const words = spacedName[1].split(/\s+/)
      if (words.every((word) => readBinding(vars, word) === undefined && !isUnitName(word)))
        throw new Error(`A name can’t contain spaces — write ${words.join("_")} = …`)
    }

    // Equation: exactly one top-level "=" → solve for the unknown
    const eqPos = findEquationSign(p)
    if (eqPos >= 0) {
      const solved = solveRoots(p, vars, funcs, budget)
      if ("identity" in solved) return { value: solved.identity, type: "string", steps: [] }
      const { roots, name, numerical, completeSearch, periodic } = solved
      const value = roots.length === 1 ? roots[0] : roots
      checkFinite(value)
      const shown = roots.map((r) => (isComplex(r) ? formatComplex(r) : String(r))).join(", ")
      return {
        value,
        type: classify(value),
        equationVariable: name,
        ...(solved.isolation && { isolation: solved.isolation }),
        ...(numerical && { method: "numerical-search" }),
        ...(numerical && !completeSearch ? { notice: numericalRootNotice } : periodic ? { notice: periodic } : {}),
        steps: [{ latex: `${name} ${numerical ? "≈" : "="} ${shown}`, description: `Solved for ${name}` }],
      }
    }

    const ast = parseExpression(p)
    const allowInfinity =
      /infinity|∞/i.test(p) && tokenize(p).some((t) => t.type === "identifier" && /^(?:infinity|∞)$/i.test(t.value!))
    // `2x + 1 > 5` with no x yet is a question, as `2x + 1 = 5` is.
    const unknown = inequalitiesIn(ast) && unboundNames(ast, { variables: vars, customFunctions: funcs })
    const asked: AstNode =
      unknown?.length === 1
        ? { type: "call", name: "solve", args: [ast, { type: "identifier", name: unknown[0] }] }
        : ast
    const result = evaluateParsedExpression(asked, vars, funcs, budget, capturePrecision, allowInfinity)
    const notice = result.notice ?? unitReadingNotice(ast, vars) ?? spreadNotice(ast, funcs)
    if (notice) result.notice = notice
    return result
  } catch (e: unknown) {
    if (e instanceof ExecutionLimitError) budget.exhausted = true
    return { value: (e instanceof Error && e.message) || "Error", type: "error", steps: [] }
  }
}

/** Two standard deviations are taught; say which one this is. */
function spreadNotice(ast: AstNode, funcs: CustomFunctions): string | undefined {
  if (ast.type !== "call" || funcs[ast.name.toLowerCase()]) return
  const name = builtinCallName(ast.name)
  if (["stdev", "stddev", "std", "variance"].includes(name)) return "population"
}

/** Everyday phrasings with exactly one reading. */
function readPhrase(text: string): string {
  if (/["']/.test(text)) return text
  const share = text.match(/^(.+?)\s+(?:as\s+(?:a\s+)?(?:%|percent(?:age)?)|is\s+what\s+(?:%|percent))\s+of\s+(.+)$/i)
  if (share) return `(${share[1]}) / (${share[2]}) * 100`
  const what = text.match(/^what\s+(?:%|percent)\s+of\s+(.+?)\s+is\s+(.+)$/i)
  if (what) return `(${what[2]}) / (${what[1]}) * 100`
  const root = text.match(/^(?:the\s+)?(square|cube)\s+root\s+of\s+(.+)$/i)
  if (root) return `${root[1].toLowerCase() === "square" ? "sqrt" : "cbrt"}(${root[2]})`
  const choose = text.match(/^(\w+)\s+choose\s+(\w+)$/i)
  if (choose) return `ncr(${choose[1]}, ${choose[2]})`
  return text.replace(/^half\s+of\s+(.+)$/i, "($1) / 2")
}

/** Evaluation shared by written expressions and repeated samples of the same syntax. */
function evaluateParsedExpression(
  ast: AstNode,
  vars: Bindings,
  funcs: CustomFunctions,
  budget: ExecutionBudget,
  capturePrecision = false,
  allowInfinity = false,
): EvaluationResult {
  let uncertain: PrecisionError | undefined
  try {
    // A named array already carries its exact entries. Preserve its identity.
    const exact =
      ast.type === "identifier" && Array.isArray(readBinding(vars, ast.name))
        ? undefined
        : evaluateExact(ast, vars, budget, funcs)
    if (isExactList(exact)) {
      if (isCompleteExactList(exact, budget)) {
        const value = projectExactList(exact, budget)
        checkFinite(value)
        const exactIntegers = exactIntegersIn(value, budget)
        return { value, type: classify(value), steps: [], ...(exactIntegers && { exactIntegers }) }
      }
    } else if (exact) {
      const { exact: metadata, ...numeric } = projectExact(exact)
      const result: EvaluationResult = { ...numeric, type: "number", steps: [] }
      if (metadata) {
        if (isCompactExact(metadata)) result.exact = metadata
        else retainedMetadata.set(result, metadata)
      }
      return result
    }
  } catch (error) {
    if (!(error instanceof PrecisionError)) throw error
    uncertain = error
  }

  const diagnostics: NonNullable<ExecutionContext["diagnostics"]> = { root: ast }
  const ctx: ExecutionContext = {
    variables: vars,
    diagnostics,
    customFunctions: funcs,
    budget,
    evaluateAst,
    opsCount: 0,
    startTime: Date.now(),
    depth: 0,
  }

  let res: unknown
  let fastError: { error: unknown } | undefined
  try {
    res = evaluateAst(ast, ctx)
    checkFinite(res, allowInfinity)
  } catch (error) {
    if (error instanceof ExecutionLimitError || !(uncertain || diagnostics.cancellation)) throw error
    fastError = { error }
  }

  const retry = uncertain || (diagnostics.cancellation && (fastError || typeof res === "number"))
  const recipe =
    retry || (capturePrecision && typeof res === "number")
      ? buildNumericRecipe(ast, vars, budget, precisionFunctions(vars, funcs))
      : undefined
  if (retry && recipe) {
    const refined = refineNumericRecipe(recipe, budget)
    if (refined) {
      const result: EvaluationResult = { ...refined, type: "number", steps: [] }
      if (capturePrecision) retainedMetadata.set(result, { kind: "recipe", recipe })
      return result
    }
  }
  if (uncertain) throw uncertain
  if (fastError) throw fastError.error

  const notice = diagnostics.numericalRoots
    ? { notice: numericalRootNotice }
    : diagnostics.solutionNotice
      ? { notice: diagnostics.solutionNotice }
      : diagnostics.periodic
        ? { notice: diagnostics.periodic }
        : {}
  const diagSteps: Pick<EvaluationResult, "steps" | "stepEquations" | "method" | "isolation" | "approximate" | "work"> =
    {
      ...(diagnostics.approximate && { approximate: true }),
      ...(diagnostics.work && { work: diagnostics.work }),
      ...(diagnostics.isolation &&
        ast.type === "call" &&
        ast.name.toLowerCase() === "solve" && { isolation: diagnostics.isolation }),
      steps: diagnostics.steps ?? [],
      ...(diagnostics.stepEquations ? { stepEquations: true } : {}),
      ...(diagnostics.rootSearch ? { method: "numerical-search" } : {}),
    }
  // `X in unit` at the top level keeps the historical shape
  if (ast.type === "convert" && isQuantity(res))
    return { value: res.val, type: "number", unit: res.unit, ...diagSteps, ...notice }
  const type = classify(res)
  if (isQuantity(res)) return { value: res, type: "quantity", unit: res.unit, ...diagSteps, ...notice }
  const exactIntegers = Array.isArray(res) ? exactIntegersIn(res, budget) : undefined
  const result: EvaluationResult = {
    value: res,
    ...diagSteps,
    type,
    ...notice,
    ...(exactIntegers && { exactIntegers }),
  }
  if (capturePrecision && type === "number")
    retainedMetadata.set(result, recipe ? { kind: "recipe", recipe } : opaqueNumber)
  return result
}

/** A graph varies one binding. Parse once and retain the notebook's exact-arithmetic path. */
export function graphSampler(
  ast: AstNode,
  variable: string,
  variables: Record<string, unknown>,
  functions: Record<string, CustomFunctionDefinition>,
  budget: ExecutionBudget,
) {
  const scope = childBindings(variables, [], [])
  const funcs = Object.getPrototypeOf(functions) === null ? functions : Object.assign(Object.create(null), functions)
  return (input: number | Quantity): unknown => {
    applyVariableChange(scope, [variable, input, typeof input === "number" ? opaqueNumber : undefined])
    return graphValue(ast, scope, funcs, budget)
  }
}

/** Sample calls with the same literal arguments a written call would receive. */
export function graphFunctionSampler(
  name: string,
  variables: Record<string, unknown>,
  functions: Record<string, CustomFunctionDefinition>,
  budget: ExecutionBudget,
) {
  const scope = Object.getPrototypeOf(variables) === null ? variables : copyBindings(variables)
  const funcs = Object.getPrototypeOf(functions) === null ? functions : Object.assign(Object.create(null), functions)
  return (x: number): number | null => {
    if (!Number.isFinite(x)) return null
    const magnitude = Math.abs(x)
    const literal: AstNode = { type: "number", value: magnitude, literal: String(magnitude) }
    const argument: AstNode = x < 0 ? { type: "unary", op: "-", expr: literal } : literal
    const value = graphValue({ type: "call", name, args: [argument] }, scope, funcs, budget)
    return typeof value === "number" && Number.isFinite(value) ? value : null
  }
}

function graphValue(
  ast: AstNode,
  scope: Record<string, unknown>,
  functions: Record<string, CustomFunctionDefinition>,
  budget: ExecutionBudget,
): unknown {
  try {
    const result = evaluateParsedExpression(ast, scope, functions, budget)
    // Plots use numeric coordinates, including the numeric projection of a wide integer.
    return result.type === "number" && result.unit && typeof result.value === "number"
      ? quantity(result.value, result.unit)
      : result.value
  } catch (error) {
    if (error instanceof ExecutionLimitError) budget.exhausted = true
    return null
  }
}

/**
 * Parse `name = expr` (or +=, -=, *=, /=, :) and evaluate `expr` against the
 * given scope. `result` carries the full evaluation so callers can surface
 * errors instead of storing the error message as the variable's value.
 * `value` keeps units: `d = 5 km in m` stores the quantity 5000 m.
 */
export function parseVariableAssignment(
  text: string,
  vars: Bindings = {},
  funcs?: CustomFunctions,
  budget?: ExecutionBudget,
) {
  const m = text.match(/^([a-zA-Z_]\w*)\s*([=:](?![=>])|\+=|-=|\*=|\/=)\s*(.+)$/)
  if (!m) return null
  try {
    const result = evaluateExpression(m[3], vars, false, funcs, budget, true)
    return {
      name: m[1],
      value: resultToValue(result),
      operator: m[2],
      result,
    }
  } catch {
    return null
  }
}

function assignmentValue(
  prev: unknown,
  next: unknown,
  op: string,
  left?: ScalarMetadata,
  right?: ScalarMetadata,
  budget?: ExecutionBudget,
): { value: unknown; metadata?: ScalarMetadata } {
  const bin = { "+=": "+", "-=": "-", "*=": "*", "/=": "/" }[op]
  if (!bin) return { value: next, metadata: right }
  if (prev === undefined) throw new Error(`Can't use ${op} before the variable has a value`)
  if (budget) {
    const list = combineExactLists(bin, prev, next, budget, left, right)
    if (list) {
      const value = projectExactList(list, budget)
      checkFinite(value)
      return { value }
    }
  }
  let uncertain: PrecisionError | undefined
  try {
    const exact = combineExact(bin, prev, next, left, right)
    if (exact)
      return {
        value: exact.exactInteger ? wideInteger(exact.exactInteger) : exact.value,
        metadata: exact.exact,
      }
  } catch (error) {
    if (!(error instanceof PrecisionError)) throw error
    uncertain = error
  }
  const recipe = budget && operationRecipe(bin, recipeFromValue(prev, left), recipeFromValue(next, right))
  const a = numericProjection(prev),
    b = numericProjection(next)
  if (recipe && budget && (uncertain || likelyCancellation(bin, a, b))) {
    const refined = refineNumericRecipe(recipe, budget)
    if (refined) return { value: refined.value, metadata: { kind: "recipe", recipe } }
  }
  if (uncertain) throw uncertain
  const value = evalBinary(bin, a, b)
  checkFinite(value, false)
  return {
    value,
    metadata: typeof value === "number" ? (recipe ? { kind: "recipe", recipe } : opaqueNumber) : undefined,
  }
}

export function assignVariable(
  variables: Record<string, unknown>,
  assignment: NonNullable<ReturnType<typeof parseVariableAssignment>>,
  budget?: ExecutionBudget,
): VariableChange {
  const { name, value: next, operator, result } = assignment
  const { value, metadata } = assignmentValue(
    variables[name],
    next,
    operator,
    ownMetadata(variables, name),
    metadataOf(result),
    budget,
  )
  const change: VariableChange = metadata ? [name, value, metadata] : [name, value]
  applyVariableChange(variables, change)
  return change
}

/** Display-only cleanup of float noise (0.1 + 0.2, sin(pi)); raw values are untouched. */
function displayNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n)
  const r = Number.isSafeInteger(n) ? n : Number(n.toPrecision(12))
  return String(Object.is(r, -0) ? 0 : r)
}

function formatComplex(c: Complex): string {
  const re = Number(displayNumber(c.re))
  const im = Number(displayNumber(c.im))
  const imStr = (v: number) => (v === 1 ? "i" : `${displayNumber(v)}i`)
  if (im === 0) return displayNumber(re)
  if (re === 0) return im < 0 ? `-${imStr(-im)}` : imStr(im)
  return `${displayNumber(re)} ${im > 0 ? "+" : "-"} ${imStr(Math.abs(im))}`
}

function formatValue(v: unknown, exact?: string | ExactIntegers): string {
  if (typeof exact === "string") return exact
  if (typeof v === "number") return displayNumber(v)
  if (isQuantity(v)) return `${displayNumber(v.val)} ${v.unit}`
  if (isComplex(v)) return formatComplex(v)
  if (Array.isArray(v)) {
    const entries = v.length > 10 ? v.slice(0, 5) : v
    const shown = entries.map((entry, i) => formatValue(entry, exact?.[i])).join(", ")
    return v.length > 10 ? `[${shown}, ... (${v.length})]` : `[${shown}]`
  }
  if (v instanceof Date) return v.toDateString()
  if (v && typeof v === "object") return JSON.stringify(v)
  return String(v)
}

export function formatResult(r: EvaluationResult) {
  if (r.exactInteger !== undefined) return r.exactInteger
  if (r.value === undefined || r.value === null || r.value === "") return ""
  if (r.type === "error") return String(r.value)
  if (r.type === "plot") return "[Plot]"
  if (r.type === "table") return `[Table ${Array.isArray(r.value) ? r.value.length : 0}]`
  if (r.type === "dataframe") return (r.value as DataFrame).toString()
  if (typeof r.value === "number" && r.unit) return `${displayNumber(r.value)} ${r.unit}`
  return formatValue(r.value, r.exactIntegers)
}

function parseParamList(params: string): string[] {
  const values = params.trim() ? params.split(",").map((p) => p.trim()) : []
  if (values.some((p) => !/^[a-zA-Z_]\w*$/.test(p)))
    throw new Error("Function parameters must be names separated by commas")
  if (new Set(values).size !== values.length) throw new Error("Function parameters must have unique names")
  return values
}

export function parseFunctionDefinition(text: string): CustomFunctionDefinition | null {
  // Matches f(params) = body. Body can be anything including newlines.
  // `=(?![>=])` so that a call like `f(5) =>` / `f(2) == 4` is not a definition.
  const m = text.match(/^([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=(?![>=])\s*([\s\S]+)$/)
  return m && !isBuiltinFunction(m[1].toLowerCase())
    ? { name: m[1], params: parseParamList(m[2]), body: m[3].trim() }
    : null
}
export function parseFunctionHeader(text: string): Omit<CustomFunctionDefinition, "body"> | null {
  const m = text.match(/^([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=\s*$/)
  return m && !isBuiltinFunction(m[1].toLowerCase()) ? { name: m[1], params: parseParamList(m[2]) } : null
}
