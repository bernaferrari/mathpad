import { applyVariableChange, childBindings, readBinding } from "./bindings"
import { exactEntryAt, isExactList, rememberEntries } from "./exact-collections"
import { fromLiteral, projectRational } from "./rational"
import { isRational, signOfExact } from "./symbolic-scalar"
import { opaqueNumber } from "./numeric-recipe"
import { exactExpression, numericProjection } from "./exact-scalar"
// =============================================================================
// The AST interpreter: evaluateAst owns dispatch and scope. Lazy builtins that
// read their arguments as expressions live in calculus-calls.ts and
// plot-calls.ts; line-level entry points (evaluateExpression, assignments,
// formatting) live in expression.ts. Units, operations, eager built-ins and
// numerical algorithms are separate modules. Notebook execution and caching
// live in math-engine.ts; product imports remain @/lib/calculator.
//
// Correctness contract (test/engine/golden/): the engine never returns a
// confidently wrong answer. Anything it cannot evaluate correctly throws an
// Error with a student-friendly message, surfaced as `type: "error"`.
// =============================================================================

import type { Bindings, CustomFunctions, CustomFunctionDefinition, ExecutionContext } from "./types"
export type { EvaluationResult, CustomFunctionDefinition, Complex, Quantity, ExecutionContext } from "./types"
import { createBuiltins } from "./builtins"
import { differentiateAst, formatSymbolicAst } from "./symbolic-algebra"
import { ExecutionBudget, ExecutionLimitError, PrecisionError } from "./limits"
import { assertFiniteValue as checkFinite, compareValues } from "./values"
import {
  builtinCallName,
  indexedSeriesVariable,
  parseExpression as parseMathExpression,
  relativePercentOperand,
  type AstNode,
} from "./parser"
export type { AstNode } from "./parser"

import { createSolver, type EquationSides } from "./solver"
import { createCalculusCalls } from "./calculus-calls"
import { createPlotCalls } from "./plot-calls"
import { NOT_LAZY } from "./lazy"
import { solveInequalities, type Inequality } from "./inequality"
import { boundaryRootsFor } from "./real-roots"
import { overridesVariable } from "./unit-reading"

import { DataFrame, GroupedDataFrame } from "../dataframe"
import { isComplex, complex, isQuantity, quantity, describe, toNum, evalBinary, factorial, negate } from "./operations"
export { nearlyEqual } from "./operations"

import {
  expressionUnit,
  resolveUnit,
  convertValue,
  unitVocabularyVersion,
  MATH_CONSTANTS,
  DYNAMIC_CONSTANTS,
} from "./units"
export { clearCaches, registerUnit, registerConstant, isUnitName, MATH_CONSTANTS, UNIT_CONVERSIONS } from "./units"

// Execution Safety
const MAX_DEPTH = 128

function checkLimits(ctx: ExecutionContext) {
  ctx.budget ??= new ExecutionBudget()
  ctx.budget.check()
}

const {
  functions: FUNCTIONS,
  zeroArgFunctions: ZERO_ARG_FUNCTIONS,
  arities,
} = createBuiltins({
  evaluateAst,
  callableFromValue,
  solve: (a: unknown[], ctx: ExecutionContext) => {
    // solve(["x + y = 10", "x - y = 4"]) — 2x2 linear system
    if (Array.isArray(a[0])) return solveLinearSystem(a[0].map(String), ctx)
    // solve(equation, variable?, guess?)
    const eq = String(a[0])
    const targetVar = a[1] !== undefined ? String(a[1]) : undefined
    const guess = a[2] !== undefined ? toNum(a[2], "solve") : undefined
    return solveEquation(eq, ctx, targetVar, guess)
  },
})

function solveEquation(eq: string | EquationSides, ctx: ExecutionContext, targetVar?: string, guess?: number) {
  const solved = solveForRoots(eq, ctx.variables || {}, ctx.customFunctions, targetVar, guess, ctx.budget)
  if ("identity" in solved) return solved.identity
  const { roots, numerical, completeSearch, periodic } = solved
  if (solved.isolation && ctx.diagnostics) ctx.diagnostics.isolation = solved.isolation
  if (numerical && ctx.diagnostics) {
    ctx.diagnostics.rootSearch = true
    if (!completeSearch) ctx.diagnostics.numericalRoots = true
  }
  if (periodic && ctx.diagnostics) ctx.diagnostics.periodic = periodic
  return roots.length === 1 ? roots[0] : roots
}

const CONSTANT_NAMES = new Set(["pi", "e", "π", "tau", "phi", "infinity", "inf", "∞", "i"])

/** Names in a comparison that the notebook has not given a value. */
export function unboundNames(node: AstNode, ctx: Pick<ExecutionContext, "variables" | "customFunctions">): string[] {
  return [...identifiersIn(node)].filter(
    (name) =>
      !CONSTANT_NAMES.has(name.toLowerCase()) &&
      readBinding(ctx.variables, name) === undefined &&
      !ctx.customFunctions?.[name.toLowerCase()] &&
      !expressionUnit(name, false),
  )
}

function solveInequality(node: AstNode, conditions: Inequality[], ctx: ExecutionContext, target?: string): string {
  const names = [...identifiersIn(node)]
  const name = target ?? (names.includes("x") ? "x" : undefined) ?? unboundNames(node, ctx)[0]
  if (!name) throw new Error("The inequality has no unknown to solve for")
  const bound = new Set([name])
  const known = new Map<string, AstNode>()
  for (const other of names) {
    const value = other === name ? undefined : numericProjection(readBinding(ctx.variables, other))
    if (typeof value === "number" && Number.isFinite(value)) {
      const size: AstNode = { type: "number", value: Math.abs(value), literal: String(Math.abs(value)) }
      known.set(other, value < 0 ? { type: "unary", op: "-", expr: size } : size)
    }
  }
  const missing = unboundNames(node, ctx).filter((other) => other !== name)
  if (missing.length) throw new Error(`Can only solve for one unknown (found ${[name, ...missing].join(", ")})`)
  const prepare = (side: AstNode) => substituteAst(resolveSymbolicAst(side, ctx, bound), known)
  const scope = childBindings(ctx.variables, [], [])
  const budget = (ctx.budget ??= new ExecutionBudget())
  const sampled = { ...ctx, diagnostics: undefined, variables: scope }
  const solved = solveInequalities(
    conditions.map(({ lhs, rhs, op }) => ({ lhs: prepare(lhs), rhs: prepare(rhs), op })),
    name,
    boundaryRootsFor(name, sampled),
    (side, x) => {
      // We choose the test point, so its decimal is exact. Keep its sign
      // through cancellation such as (10^16 + x) − 10^16 at x = 1.
      const point = fromLiteral(String(Math.abs(x)))
      if (!point) throw new PrecisionError()
      const numerator = x < 0 ? -point.numerator : point.numerator
      applyVariableChange(scope, [
        name,
        x,
        { kind: "fraction", fraction: [String(numerator), String(point.denominator)] },
      ])
      const exact = evaluateExact(side, scope, budget, ctx.customFunctions)
      if (exact && !isExactList(exact)) return signOfExact(exact)
      const value = evaluateAst(side, sampled)
      if (typeof value !== "number") throw new Error("Inequalities work with plain numbers, without units")
      return Math.sign(value)
    },
  )
  if (ctx.diagnostics) {
    ctx.diagnostics.approximate = solved.rounded
    if (solved.boundaries) {
      ctx.diagnostics.steps = [
        { latex: formatSymbolicAst(node), description: "The inequality" },
        { latex: solved.boundaries, description: "Where the two sides meet or a denominator is zero" },
        { latex: solved.text, description: "Test a value between each pair of points" },
      ]
      ctx.diagnostics.stepEquations = true
    }
  }
  return solved.text
}

/** All identifier names occurring in an AST. */
export function identifiersIn(node: AstNode, out = new Set<string>()): Set<string> {
  if (node.type === "identifier") out.add(node.name)
  else if (node.type === "binary") {
    identifiersIn(node.left, out)
    identifiersIn(node.right, out)
  } else if (node.type === "unary" || node.type === "postfix" || node.type === "convert") {
    identifiersIn(node.expr, out)
  } else if (node.type === "call") {
    for (const a of node.args) identifiersIn(a, out)
  } else if (node.type === "comparison") {
    for (const o of node.operands) identifiersIn(o, out)
  } else if (node.type === "array") {
    for (const a of node.elements) identifiersIn(a, out)
  } else if (node.type === "object") {
    for (const p of node.properties) identifiersIn(p.value, out)
  } else if (node.type === "pipe") {
    identifiersIn(node.left, out)
    identifiersIn(node.right, out)
  } else if (node.type === "member") {
    identifiersIn(node.object, out)
  } else if (node.type === "index") {
    identifiersIn(node.object, out)
    identifiersIn(node.index, out)
  } else if (node.type === "invocation") {
    identifiersIn(node.callee, out)
    for (const a of node.args) identifiersIn(a, out)
  }
  return out
}

export function safeParse(src: string): AstNode | null {
  try {
    return parseExpression(src)
  } catch {
    return null
  }
}

// --- Calculus helpers --------------------------------------------------------

type RealFn = (x: number) => number

function realSamples(ast: AstNode, variable: string, ctx: ExecutionContext, where: string): RealFn {
  const scope = childBindings(ctx.variables, [], [])
  const sampled = { ...ctx, variables: scope }
  return (x) => {
    applyVariableChange(scope, [variable, x, opaqueNumber])
    return toNum(evaluateAst(ast, sampled), where)
  }
}

function callableFromValue(v: unknown, ctx: ExecutionContext, where: string): RealFn {
  let name: string | null = null
  if (isFunctionAlias(v)) name = v.__customFn
  else if (typeof v === "string") name = v
  if (name) {
    const fn = lookupCallable(name, ctx)
    if (fn) return fn
    if (typeof v === "string") {
      // treat as an expression in x
      const ast = parseExpression(v)
      return realSamples(ast, "x", ctx, where)
    }
    throw new Error(`${where}: unknown function ${name}`)
  }
  throw new Error(`${where} needs a function, like ${where}(sin, 0) or ${where}(x^2, 1)`)
}

function lookupCallable(name: string, ctx: ExecutionContext): RealFn | null {
  const lower = name.toLowerCase()
  const custom = ctx.customFunctions?.[lower] ?? ctx.customFunctions?.[name]
  if (custom && typeof custom === "object" && Array.isArray(custom.params)) {
    if (custom.params.length !== 1) throw new Error(`${name}: calculus needs a function with exactly one parameter`)
    const ast = parsedBody(custom.body)
    return realSamples(ast, custom.params[0], { ...ctx, depth: (ctx.depth ?? 0) + 1 }, name)
  }
  const builtin = FUNCTIONS[builtinCallName(name)]
  if (builtin && !ZERO_ARG_FUNCTIONS.has(lower)) return (x) => toNum(builtin([x], ctx), name)
  return null
}

/** Substitute identifier names with argument ASTs throughout an expression tree. */
function substituteAst(node: AstNode, map: Map<string, AstNode>): AstNode {
  if (node.type === "identifier") return map.get(node.name) ?? node
  if (node.type === "binary")
    return { ...node, left: substituteAst(node.left, map), right: substituteAst(node.right, map) }
  if (node.type === "unary") return { ...node, expr: substituteAst(node.expr, map) }
  if (node.type === "call") return { ...node, args: node.args.map((a) => substituteAst(a, map)) }
  if (node.type === "comparison")
    return { ...node, operands: node.operands.map((el: AstNode) => substituteAst(el, map)) }
  if (node.type === "array") return { ...node, elements: node.elements.map((el: AstNode) => substituteAst(el, map)) }
  return node
}

/**
 * Expand symbolic connections before structural CAS operations: string-valued
 * variables (e.g. `df = deriv(x^3, x)`) parse back into ASTs, and single-line
 * user functions (e.g. `f(x) = x^3 + sin(2x)`) inline with their arguments
 * substituted. Numeric bindings stay untouched, so `x = 5` never leaks into
 * `simplify(x^2 + 2x^2)`.
 */
function resolveSymbolicAst(arg: AstNode, ctx: ExecutionContext, boundVars: Set<string>, depth = 0): AstNode {
  if (depth > 8) return arg
  if (arg.type === "string") {
    try {
      const parsed = parseExpression(arg.value)
      return resolveSymbolicAst(parsed, ctx, boundVars, depth + 1)
    } catch {
      return arg
    }
  }
  if (arg.type === "identifier" && !boundVars.has(arg.name)) {
    const val = numericProjection(readBinding(ctx.variables, arg.name))
    if (typeof val === "string" && val.trim().length > 0) {
      try {
        const parsed = parseExpression(val)
        if (!identifiersIn(parsed).has(arg.name)) return resolveSymbolicAst(parsed, ctx, boundVars, depth + 1)
      } catch {
        // Not a parseable expression (plain text etc.) — keep the identifier.
      }
    }
    return arg
  }
  if (arg.type === "unary") return { ...arg, expr: resolveSymbolicAst(arg.expr, ctx, boundVars, depth + 1) }
  if (arg.type === "binary")
    return {
      ...arg,
      left: resolveSymbolicAst(arg.left, ctx, boundVars, depth + 1),
      right: resolveSymbolicAst(arg.right, ctx, boundVars, depth + 1),
    }
  if (arg.type === "comparison")
    return { ...arg, operands: arg.operands.map((el: AstNode) => resolveSymbolicAst(el, ctx, boundVars, depth + 1)) }
  if (arg.type === "array")
    return { ...arg, elements: arg.elements.map((el: AstNode) => resolveSymbolicAst(el, ctx, boundVars, depth + 1)) }
  if (arg.type === "call") {
    const resolvedArgs = arg.args.map((a) => resolveSymbolicAst(a, ctx, boundVars, depth + 1))
    // Collapse inner deriv/diff calls (e.g. deriv(deriv(x^4, x), x) from \frac{d^2}{dx^2})
    // so structural CAS operations see a plain expression tree.
    if (
      ["deriv", "diff"].includes(builtinCallName(arg.name)) &&
      !customFunction(arg.name, ctx) &&
      resolvedArgs.length === 2
    ) {
      const innerVar =
        resolvedArgs[1].type === "identifier"
          ? resolvedArgs[1].name
          : resolvedArgs[1].type === "string" && /^[A-Za-z_]\w*$/.test(resolvedArgs[1].value)
            ? resolvedArgs[1].value
            : null
      if (innerVar) {
        try {
          return resolveSymbolicAst(differentiateAst(resolvedArgs[0], innerVar), ctx, boundVars, depth + 1)
        } catch {
          // fall through — outer handling will report any problem
        }
      }
    }
    const fn = customFunction(arg.name, ctx)
    if (fn && Array.isArray(fn.params) && fn.params.length === resolvedArgs.length && !fn.body.includes("\n")) {
      try {
        const bodyAst = parseExpression(fn.body)
        const paramMap = new Map<string, AstNode>()
        fn.params.forEach((p, i) => paramMap.set(p, resolvedArgs[i]))
        const substituted = substituteAst(bodyAst, paramMap)
        return resolveSymbolicAst(substituted, ctx, boundVars, depth + 1)
      } catch {
        return { ...arg, args: resolvedArgs }
      }
    }
    return { ...arg, name: fn ? arg.name : builtinCallName(arg.name), args: resolvedArgs }
  }
  return arg
}

/** Callable from an unevaluated argument: f, sin, "x^2", x^2, sin(x). */
function callableFromAst(node: AstNode, ctx: ExecutionContext, where: string): RealFn {
  if (node.type === "identifier") {
    const userVal = numericProjection(readBinding(ctx.variables, node.name))
    if (typeof userVal === "string" && userVal.trim().length > 0) {
      // Symbolic strings (e.g. `p = taylor(sin(x), x, 0, 5)`) plot as expressions in x.
      try {
        const ast = parseExpression(userVal)
        return realSamples(ast, "x", ctx, where)
      } catch {
        throw new Error(`${where} needs a function — ${node.name} is a value`)
      }
    }
    if (userVal !== undefined && !isFunctionAlias(userVal)) {
      if (where === "deriv" && typeof userVal === "number") return () => userVal
      throw new Error(`${where} needs a function — ${node.name} is a value`)
    }
    const fn = lookupCallable(isFunctionAlias(userVal) ? userVal.__customFn : node.name, ctx)
    if (fn) return fn
    if (where === "deriv") {
      try {
        const c = evaluateAst(node, ctx)
        if (typeof c === "number") return () => c
      } catch {
        // Not a known constant — fall through to unknown function error.
      }
    }
    if (node.name !== "x") throw new Error(`${where}: unknown function ${node.name}`)
  }
  if (node.type === "string") return callableFromValue(node.value, ctx, where)
  if (
    node.type === "call" &&
    !customFunction(node.name, ctx) &&
    ["taylor", "deriv", "diff", "simplify", "expand", "factor"].includes(builtinCallName(node.name))
  ) {
    // Inline symbolic calls: plot(taylor(sin(x), x, 0, 5), -pi, pi) samples the resulting expression.
    const sym = evaluateAst(node, ctx)
    if (typeof sym === "string") {
      const ast = parseExpression(sym)
      return realSamples(ast, "x", ctx, where)
    }
  }
  // An expression in x
  return realSamples(node, "x", ctx, where)
}

/** Public parser entry point, retaining the calculator's unit vocabulary. */
export function parseExpression(input: string): AstNode {
  return parseMathExpression(input, expressionUnit)
}

const bodyCache = new Map<string, AstNode>()
let bodyCacheVersion = unitVocabularyVersion

function parsedBody(body: string): AstNode {
  if (bodyCacheVersion !== unitVocabularyVersion) {
    bodyCache.clear()
    bodyCacheVersion = unitVocabularyVersion
  }
  const cached = bodyCache.get(body)
  if (cached) return cached
  const ast = parseExpression(body)
  // Large bodies can still run, but they do not occupy the long-lived cache.
  if (body.length <= 4096) {
    if (bodyCache.size >= 128) {
      const oldest = bodyCache.keys().next()
      if (!oldest.done) bodyCache.delete(oldest.value)
    }
    bodyCache.set(body, ast)
  }
  return ast
}

const DATAFRAME_METHODS = new Set(["head", "tail", "select", "filter", "sort", "groupBy", "col", "describe"])
const isSafeProperty = (name: string) => !["constructor", "prototype", "__proto__"].includes(name)

function isFunctionAlias(value: unknown): value is { __customFn: string } {
  return (
    !!value &&
    typeof value === "object" &&
    Object.hasOwn(value, "__customFn") &&
    "__customFn" in value &&
    typeof value.__customFn === "string"
  )
}

/** Resolve notebook functions and their aliases consistently for calls and pipes. */
function customFunction(
  name: string,
  ctx: { variables?: ExecutionContext["variables"]; customFunctions?: ExecutionContext["customFunctions"] },
): CustomFunctionDefinition | undefined {
  const direct = ctx.customFunctions?.[name.toLowerCase()] ?? ctx.customFunctions?.[name]
  if (direct) return direct
  const alias = readBinding(ctx.variables, name)
  if (isFunctionAlias(alias)) return ctx.customFunctions?.[alias.__customFn]
}

export function precisionFunctions(
  variables: ExecutionContext["variables"],
  customFunctions: ExecutionContext["customFunctions"],
) {
  return {
    lookup: (name: string, includeAlias: boolean) =>
      customFunction(name, {
        variables: includeAlias ? variables : undefined,
        customFunctions,
      }),
    parseBody: parsedBody,
  }
}

export function evaluateExact(
  node: AstNode,
  variables: ExecutionContext["variables"],
  budget: ExecutionBudget,
  customFunctions?: ExecutionContext["customFunctions"],
) {
  return exactExpression(node, variables, budget, precisionFunctions(variables, customFunctions))
}

export function likelyCancellation(op: string, left: unknown, right: unknown): boolean {
  if (
    (op !== "+" && op !== "-") ||
    typeof left !== "number" ||
    typeof right !== "number" ||
    !Number.isFinite(left) ||
    !Number.isFinite(right) ||
    left === 0 ||
    right === 0
  )
    return false
  const term = op === "+" ? right : -right
  const sum = left + term
  return Math.abs(sum) < 1e-6 * Math.max(Math.abs(left), Math.abs(term)) || sum === left || sum === term
}

function isSignedNumberLiteral(node: AstNode): boolean {
  if (node.type === "number") return true
  return node.type === "unary" && (node.op === "+" || node.op === "-") && isSignedNumberLiteral(node.expr)
}

function convertNode(value: unknown, unit: string, implicitInches: boolean): unknown {
  if (Array.isArray(value)) checkFinite(value)
  return convert(value)

  function convert(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(convert)
    if (isQuantity(value)) {
      const target = resolveUnit(unit)
      const from = resolveUnit(value.unit)
      const destination =
        from?.type === "temperature difference" && target?.type === "temperature" ? `delta${target.base}` : unit
      return quantity(convertValue(value.val, value.unit, destination), destination)
    }
    if (typeof value === "number" && resolveUnit(unit)?.type === "angle")
      return quantity(convertValue(value, "rad", unit), unit)
    if (typeof value === "number" && implicitInches) {
      // `5 in cm` → 5 inches in cm
      return quantity(convertValue(value, "in", unit), unit)
    }
    if (!resolveUnit(unit)) throw new Error(`Unknown unit: ${unit}`)
    throw new Error(`${describe(value)} has no unit to convert — write it with a unit, e.g. 5 km in m`)
  }
}

function functionValueError(name: string): Error {
  return new Error(`${name} is a function — call it like ${name}(x)`)
}

export function evaluateAst(node: AstNode, ctx: ExecutionContext, item?: unknown): unknown {
  checkLimits(ctx)
  if (ctx.depth > MAX_DEPTH) throw new ExecutionLimitError("Stack overflow")

  switch (node.type) {
    case "number":
      return node.value
    case "string":
      return node.value
    case "index": {
      const obj = evaluateAst(node.object, ctx, item)
      const idx = evaluateAst(node.index, ctx, item)
      if (Array.isArray(obj)) {
        const pick = (i: unknown) => {
          const n = toNum(i, "List index")
          if (!Number.isInteger(n) || n < 0 || n >= obj.length)
            throw new Error(`Index ${n} is out of range (the list has ${obj.length} items, numbered from 0)`)
          return { value: obj[n], exact: exactEntryAt(obj, n) }
        }
        if (!Array.isArray(idx)) return pick(idx).value
        const entries = idx.map(pick)
        const values = entries.map((entry) => entry.value)
        rememberEntries(
          values,
          entries.map((entry) => entry.exact),
        )
        return values
      }
      if (obj !== null && typeof obj === "object" && (typeof idx === "string" || typeof idx === "number")) {
        if (!Object.hasOwn(obj, idx) || !isSafeProperty(String(idx))) throw new Error(`No entry ${JSON.stringify(idx)}`)
        return (obj as Record<PropertyKey, unknown>)[idx]
      }
      if (typeof obj === "string") {
        const n = toNum(idx, "Text index")
        if (!Number.isInteger(n) || n < 0 || n >= obj.length) throw new Error(`Index ${n} is out of range`)
        return obj[n]
      }
      throw new Error(`Can't index into ${describe(obj)}`)
    }
    case "object": {
      const res: Record<string, unknown> = Object.create(null)
      for (const p of node.properties) {
        res[p.key] = evaluateAst(p.value, ctx, item)
      }
      return res
    }
    case "identifier": {
      const n = node.name,
        nl = n.toLowerCase()
      if (n === "it" && item !== undefined) return item
      if (item && typeof item === "object" && !Object.hasOwn(item, "__custom_type")) {
        const prototype = Object.getPrototypeOf(item)
        if ((prototype === null || prototype === Object.prototype) && Object.hasOwn(item, n))
          return (item as Record<string, unknown>)[n]
      }
      // User variables win over constants, i/e and units, except a unit written after a number.
      const value = overridesVariable(node, ctx.variables) ? undefined : readBinding(ctx.variables, n)
      if (value !== undefined) return numericProjection(value)
      if (node.unit) {
        const u = expressionUnit(n, true)
        if (u) return quantity(1, u)
      }
      if (DYNAMIC_CONSTANTS[n] !== undefined) return DYNAMIC_CONSTANTS[n]
      if (n === "i") return complex(0, 1)
      if (nl === "pi" || n === "π") return Math.PI
      if (n === "e" || n === "E") return Math.E
      if (nl === "infinity" || n === "∞") return Infinity
      if (MATH_CONSTANTS[n] !== undefined) return MATH_CONSTANTS[n]
      if (ZERO_ARG_FUNCTIONS.has(nl)) return FUNCTIONS[nl]([], ctx)
      if (ctx.customFunctions?.[nl] || ctx.customFunctions?.[n]) return { __customFn: nl }
      if (FUNCTIONS[nl]) throw functionValueError(n)
      throw new Error(`Undefined variable: ${n}`)
    }
    case "array": {
      const entries = node.elements.map((element) => {
        if (item === undefined && ctx.budget && element.type !== "array") {
          try {
            const exact = evaluateExact(element, ctx.variables, ctx.budget, ctx.customFunctions)
            if (exact && !isExactList(exact) && isRational(exact)) return { value: projectRational(exact).value, exact }
          } catch (error) {
            if (error instanceof ExecutionLimitError) throw error
            // Unsupported or unrepresentable entries keep their usual evaluation.
          }
        }
        return { value: evaluateAst(element, ctx, item) }
      })
      const values = entries.map((entry) => entry.value)
      rememberEntries(
        values,
        entries.map((entry) => entry.exact),
      )
      return values
    }
    case "member": {
      const obj = evaluateAst(node.object, ctx, item)
      const prop = node.property
      if (obj === null || obj === undefined) throw new Error(`Can't read .${prop} of nothing`)
      if ((Array.isArray(obj) || obj instanceof DataFrame) && prop === "length") return obj.length
      if (typeof obj !== "object" || !isSafeProperty(prop) || !Object.hasOwn(obj, prop))
        throw new Error(`${describe(obj)} has no property "${prop}"`)
      return (obj as Record<string, unknown>)[prop]
    }
    case "unary": {
      const v = evaluateAst(node.expr, ctx, item)
      if (node.op === "!") return v ? 0 : 1
      return node.op === "-" ? negate(v) : v
    }
    case "postfix": {
      const v = evaluateAst(node.expr, ctx, item)
      if (node.op === "!") return Array.isArray(v) ? v.map(factorial) : factorial(v)
      return evalBinary("/", v, 100)
    }
    case "convert":
      return convertNode(
        evaluateAst(node.expr, ctx, item),
        node.unit,
        node.keyword === "in" && isSignedNumberLiteral(node.expr),
      )
    case "comparison": {
      let previous = evaluateAst(node.operands[0], ctx, item)
      for (let i = 0; i < node.operators.length; i++) {
        const next = evaluateAst(node.operands[i + 1], ctx, item)
        if (!compareValues(node.operators[i], previous, next, evalBinary)) return 0
        previous = next
      }
      return 1
    }
    case "binary": {
      if (node.op === "&&" || node.op === "||") {
        const left = toNum(evaluateAst(node.left, ctx, item), "Logical operator")
        if (node.op === "&&" && !left) return 0
        if (node.op === "||" && left) return 1
        return toNum(evaluateAst(node.right, ctx, item), "Logical operator") ? 1 : 0
      }
      const relativePercent = relativePercentOperand(node)
      if (relativePercent) {
        const base = evaluateAst(node.left, ctx, item)
        const pct = evaluateAst(relativePercent, ctx, item)
        const delta = evalBinary("*", base, evalBinary("/", pct, 100))
        if (ctx.diagnostics && likelyCancellation(node.op, base, delta)) ctx.diagnostics.cancellation = true
        return evalBinary(node.op, base, delta)
      }
      const left = evaluateAst(node.left, ctx, item)
      const right = evaluateAst(node.right, ctx, item)
      if (ctx.diagnostics && likelyCancellation(node.op, left, right)) ctx.diagnostics.cancellation = true
      return evalBinary(node.op, left, right)
    }
    case "call": {
      const name = builtinCallName(node.name)

      // Lazy evaluation for 'if'
      if (name === "if") {
        if (node.args.length < 2 || node.args.length > 3) throw new Error("if needs (condition, then, else)")
        const exactCondition =
          item === undefined && ctx.budget
            ? evaluateExact(node.args[0], ctx.variables, ctx.budget, ctx.customFunctions)
            : undefined
        const cond =
          exactCondition && !isExactList(exactCondition)
            ? signOfExact(exactCondition) !== 0
            : evaluateAst(node.args[0], ctx, item)
        if (cond) return evaluateAst(node.args[1], ctx, item)
        if (node.args.length < 3) throw new Error("if needs an else value: if(cond, a, b)")
        return evaluateAst(node.args[2], ctx, item)
      }

      if (["map", "filter"].includes(name)) {
        if (node.args.length !== 2) throw new Error(`${name} needs (list, expression)`)
        const list = evaluateAst(node.args[0], ctx, item)
        if (!Array.isArray(list)) throw new Error(`${name} needs a list`)
        const each = (it: unknown) => evaluateAst(node.args[1], ctx, it)
        return name === "map" ? list.map(each) : list.filter(each)
      }

      const custom = customFunction(node.name, ctx)
      if (!custom) {
        const lazy = calculusCall(name, node, ctx, item)
        if (lazy !== NOT_LAZY) return lazy
      }

      const indexName = custom
        ? undefined
        : indexedSeriesVariable(name, node.args, (variable) => readBinding(ctx.variables, variable) !== undefined)
      if (indexName !== undefined) {
        const from = toNum(evaluateAst(node.args[2], ctx, item), name)
        const to = toNum(evaluateAst(node.args[3], ctx, item), name)
        if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) throw new Error(`${name} bounds must be integers`)
        if (Math.abs(to - from) > 100_000) throw new Error(`${name} range too large`)
        if (to < from) return name === "sum" ? 0 : 1
        let acc: unknown = undefined
        for (let k = from; k <= to; k++) {
          ctx.budget?.check()
          const value = evaluateAst(
            node.args[0],
            { ...ctx, variables: childBindings(ctx.variables, [indexName], [k]) },
            item,
          )
          if (acc === undefined) acc = name === "prod" ? value : value
          else acc = evalBinary(name === "sum" ? "+" : "*", acc, value)
        }
        return acc ?? (name === "sum" ? 0 : 1)
      }

      if (!custom) {
        const lazy = plotCall(name, node, ctx, item)
        if (lazy !== NOT_LAZY) return lazy
      }

      if (!custom && name === "piecewise") {
        if (node.args.length < 3) throw new Error("piecewise needs (value, condition, value, condition, …)")
        const pairs = Math.floor(node.args.length / 2)
        for (let k = 0; k < pairs; k++) {
          const value = node.args[2 * k]
          const condition = node.args[2 * k + 1]
          if (evaluateAst(condition, ctx, item)) return evaluateAst(value, ctx, item)
        }
        if (node.args.length % 2 === 1) return evaluateAst(node.args[node.args.length - 1], ctx, item)
        throw new Error("piecewise: no condition matched")
      }

      // `x(3)` where x is a number variable → implicit multiplication
      const userVal = numericProjection(readBinding(ctx.variables, node.name))
      if (!custom && userVal !== undefined && !isFunctionAlias(userVal)) {
        if (typeof userVal === "number" || isQuantity(userVal) || isComplex(userVal)) {
          if (node.args.length !== 1) throw new Error(`${node.name} is a value, not a function`)
          return evalBinary("*", userVal, evaluateAst(node.args[0], ctx, item))
        }
        if (typeof userVal === "function")
          return userVal(
            node.args.map((a) => evaluateAst(a, ctx, item)),
            ctx,
          )
      }

      const args = node.args.map((a) => evaluateAst(a, ctx, item))
      const f = custom || FUNCTIONS[name]
      if (!f) throw new Error(`Unknown function: ${node.name}`)
      if (typeof f === "function") return f(args, ctx)
      return invokeCustom(f, node.name, args, ctx)
    }
    case "pipe": {
      const left = evaluateAst(node.left, ctx, item)
      if (node.right.type === "number") return evalBinary("%", left, evaluateAst(node.right, ctx, item))
      if (node.right.type === "call") {
        const right = node.right
        const name = right.name.toLowerCase()
        if (["map", "filter"].includes(name)) {
          if (right.args.length !== 1) throw new Error(`${name} after a pipe needs one expression`)
          if (!Array.isArray(left)) throw new Error(`${name} needs a list`)
          const each = (it: unknown) => evaluateAst(right.args[0], ctx, it)
          return name === "map" ? left.map(each) : left.filter(each)
        }
        const f = customFunction(right.name, ctx) ?? FUNCTIONS[builtinCallName(right.name)]
        if (!f) throw new Error(`Unknown function: ${right.name}`)
        const args = [left, ...right.args.map((a) => evaluateAst(a, ctx, item))]
        return typeof f === "function" ? f(args, ctx) : invokeCustom(f, right.name, args, ctx)
      }
      if (node.right.type === "identifier") {
        const fn = customFunction(node.right.name, ctx) ?? FUNCTIONS[builtinCallName(node.right.name)]
        if (!fn) throw new Error(`Unknown function: ${node.right.name}`)
        return typeof fn === "function" ? fn([left], ctx) : invokeCustom(fn, node.right.name, [left], ctx)
      }
      throw new Error("The right side of | must be a function")
    }
    case "invocation": {
      if (node.callee.type === "member") {
        const obj = evaluateAst(node.callee.object, ctx, item)
        const prop = node.callee.property
        if (obj instanceof DataFrame && prop === "filter") {
          if (node.args.length !== 1) throw new Error("filter needs one row expression")
          return obj.filter((row) => Boolean(evaluateAst(node.args[0], ctx, row)))
        }
        const allowed =
          isSafeProperty(prop) &&
          (Object.hasOwn(obj ?? {}, prop) ||
            (obj instanceof DataFrame && DATAFRAME_METHODS.has(prop)) ||
            (obj instanceof GroupedDataFrame && prop === "agg"))
        const func = allowed ? (obj as Record<string, unknown> | null | undefined)?.[prop] : undefined
        const args = node.args.map((a) => evaluateAst(a, ctx, item))
        if (typeof func !== "function") throw new Error(`${describe(obj)} has no method "${prop}"`)
        // DataFrame methods take plain positional arguments
        if (obj instanceof DataFrame || obj instanceof GroupedDataFrame) return func.apply(obj, args)
        return func.apply(obj, [args, ctx])
      }
      const callee = evaluateAst(node.callee, ctx, item)
      const args = node.args.map((a) => evaluateAst(a, ctx, item))
      if (typeof callee === "function") return callee(args, ctx)
      if (isFunctionAlias(callee)) {
        const f = ctx.customFunctions?.[callee.__customFn]
        if (f) return invokeCustom(f, callee.__customFn, args, ctx)
      }
      throw new Error(`${describe(callee)} is not a function`)
    }
  }
  throw new Error("Unsupported expression")
}

const plotCall = createPlotCalls({ evaluateAst, parseExpression, callableFromAst })
const calculusCall = createCalculusCalls({
  evaluateAst,
  parseExpression,
  callableFromAst,
  realSamples,
  customFunction,
  resolveSymbolicAst,
  parsedBody,
  isFunctionAlias,
  identifiersIn,
  substituteAst,
  solveEquation,
  solveLinearSystem: (equations, ctx, names) => solveLinearSystem(equations, ctx, names),
  solveInequality,
  safeParse,
  functions: FUNCTIONS,
})

function invokeCustom(f: CustomFunctionDefinition, name: string, args: unknown[], ctx: ExecutionContext): unknown {
  if (args.length !== f.params.length)
    throw new Error(
      `${f.name || name} expects ${f.params.length} argument${f.params.length === 1 ? "" : "s"}, got ${args.length}`,
    )
  const scope = childBindings(ctx.variables, f.params, args)
  return evaluateAst(parsedBody(f.body), {
    ...ctx,
    variables: scope,
    depth: ctx.depth + 1,
  })
}

const { solveForRoots, solveLinearSystem } = createSolver({
  parseExpression,
  evaluateAst,
  evalBinary,
  isQuantity,
  isComplex,
  complex,
  unitIdentifier: (v) =>
    MATH_CONSTANTS[v] === undefined && DYNAMIC_CONSTANTS[v] === undefined && !!expressionUnit(v, false),
  knownIdentifier: (v) =>
    MATH_CONSTANTS[v] !== undefined ||
    DYNAMIC_CONSTANTS[v] !== undefined ||
    ["i", "π", "∞"].includes(v) ||
    v.toLowerCase() === "pi" ||
    !!expressionUnit(v, false) ||
    !!FUNCTIONS[v.toLowerCase()],
})

/** Reference metadata for callable builtins, excluding diagnostic-only names. */
export function builtinSignatures() {
  return Object.keys(FUNCTIONS)
    .filter((name) => !["fetch", "unit", "const"].includes(name))
    .map((name) => ({ name, minArgs: arities[name]?.[0], maxArgs: arities[name]?.[1] }))
}

/** Is `name` a builtin function? Those names can't be redefined by `f(x) = …`. */
export function isBuiltinFunction(name: string): boolean {
  return Object.hasOwn(FUNCTIONS, name)
}

/** Solve one equation against the notebook scope, within an execution budget. */
export function solveRoots(
  eq: string,
  vars: Bindings,
  customFunctions: CustomFunctions | undefined,
  budget: ExecutionBudget,
) {
  return solveForRoots(eq, vars, customFunctions, undefined, undefined, budget)
}

export function solveEquationDetails(
  eq: string,
  vars: Bindings = {},
  customFunctions?: CustomFunctions,
  target?: string,
  guess?: number,
) {
  return solveForRoots(eq, vars, customFunctions, target, guess)
}
