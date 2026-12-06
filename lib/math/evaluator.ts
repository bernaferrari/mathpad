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
import {
  exactEntryAt,
  exactIntegersIn,
  isCompleteExactList,
  isExactList,
  projectExactList,
  rememberEntries,
} from "./exact-collections"
import { projectRational } from "./rational"
import { isCompactExact, type ExactIntegers } from "./exact-value"
import { isRational, signOfExact } from "./symbolic-scalar"
import {
  buildNumericRecipe,
  opaqueNumber,
  operationRecipe,
  recipeFromValue,
  refineNumericRecipe,
  type ScalarMetadata,
} from "./numeric-recipe"
import {
  combineExact,
  combineExactLists,
  exactExpression,
  isWideInteger,
  projectExact,
  type WideInteger,
} from "./exact-scalar"
// =============================================================================
// Expression execution owns AST dispatch and scope. Units, operations, built-ins,
// numerical algorithms and validation are separate modules. Notebook execution
// and caching live in math-engine.ts; product imports remain @/lib/calculator.
//
// Correctness contract (test/golden_*.test.ts): the engine never returns a
// confidently wrong answer. Anything it cannot evaluate correctly throws an
// Error with a student-friendly message, surfaced as `type: "error"`.
// =============================================================================

import type { EvaluationResult, CustomFunctionDefinition, Complex, Quantity, ExecutionContext } from "./types"
export type { EvaluationResult, CustomFunctionDefinition, Complex, Quantity, ExecutionContext } from "./types"
import { createBuiltins } from "./builtins"
import { derivative, integral } from "./calculus"
import { literalAffineSlope } from "./polynomial"
import {
  simplifyAst,
  expandAst,
  factorAst,
  formatSymbolicAst,
  differentiateAst,
  differentiateWithSteps,
  integrateWithSteps,
  symbolicSolve,
  taylorAst,
  limitSymbolic,
  dependsOn,
  type SymbolicStep,
} from "./symbolic-algebra"
import { ExecutionBudget, ExecutionLimitError, PrecisionError } from "./limits"
import { assertFiniteValue as checkFinite, compareValues } from "./values"
import {
  builtinCallName,
  indexedSeriesVariable,
  parseExpression as parseMathExpression,
  relativePercentOperand,
  tokenize,
  type AstNode,
} from "./parser"
export type { AstNode } from "./parser"

import { createSolver, findEquationSign } from "./solver"
import { mapCode } from "./source"
import { answerArrowIndex } from "../notebook/lines"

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

const { functions: FUNCTIONS, zeroArgFunctions: ZERO_ARG_FUNCTIONS } = createBuiltins({
  evaluateAst,
  callableFromValue,
  solve: (a: any[], ctx: any) => {
    // solve(["x + y = 10", "x - y = 4"]) — 2x2 linear system
    if (Array.isArray(a[0])) return solveLinearSystem(a[0].map(String), ctx)
    // solve(equation, variable?, guess?)
    const eq = String(a[0])
    const targetVar = a[1] !== undefined ? String(a[1]) : undefined
    const guess = a[2] !== undefined ? toNum(a[2], "solve") : undefined
    const solved = solveForRoots(eq, ctx.variables || {}, ctx.customFunctions, targetVar, guess, ctx.budget)
    if ("identity" in solved) return solved.identity
    const { roots, numerical, completeSearch, periodic } = solved
    if (numerical && ctx.diagnostics) {
      ctx.diagnostics.rootSearch = true
      if (!completeSearch) ctx.diagnostics.numericalRoots = true
    }
    if (periodic && ctx.diagnostics) ctx.diagnostics.periodic = periodic
    return roots.length === 1 ? roots[0] : roots
  },
})

/** Record symbolic steps into diagnostics for explain.ts work cards. */
function attachSymbolicSteps(ctx: ExecutionContext, steps: SymbolicStep[], equations = false) {
  if (!ctx.diagnostics) return
  ctx.diagnostics.steps = steps.map((s) => ({ latex: s.expr, description: s.note }))
  if (equations) ctx.diagnostics.stepEquations = true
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

function safeParse(src: string): AstNode | null {
  try {
    return parseExpression(src)
  } catch {
    return null
  }
}

function varNameOfLimit(arg: AstNode): string | null {
  if (arg.type === "identifier") return arg.name
  if (arg.type === "string" && /^[A-Za-z_]\w*$/.test(arg.value)) return arg.value
  return null
}

/** Extract lhs/rhs from an equation AST (binary = or comparison node). */
function equationSides(node: AstNode): { lhs: AstNode; rhs: AstNode } | null {
  if (node.type === "binary" && (node.op === "=" || node.op === "==")) return { lhs: node.left, rhs: node.right }
  if (
    node.type === "comparison" &&
    node.operands.length === 2 &&
    (node.operators[0] === "=" || node.operators[0] === "==")
  )
    return { lhs: node.operands[0], rhs: node.operands[1] }
  return null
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

function callableFromValue(v: any, ctx: any, where: string): RealFn {
  let name: string | null = null
  if (v && typeof v === "object" && v.__customFn) name = v.__customFn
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

function lookupCallable(name: string, ctx: any): RealFn | null {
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
  ctx: Pick<ExecutionContext, "variables" | "customFunctions">,
): CustomFunctionDefinition | undefined {
  const direct = ctx.customFunctions?.[name.toLowerCase()] ?? ctx.customFunctions?.[name]
  if (direct) return direct
  const alias = readBinding(ctx.variables, name)
  if (isFunctionAlias(alias)) return ctx.customFunctions?.[alias.__customFn]
}

function precisionFunctions(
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

function evaluateExact(
  node: AstNode,
  variables: ExecutionContext["variables"],
  budget: ExecutionBudget,
  customFunctions?: ExecutionContext["customFunctions"],
) {
  return exactExpression(node, variables, budget, precisionFunctions(variables, customFunctions))
}

function likelyCancellation(op: string, left: unknown, right: unknown): boolean {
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

function convertNode(value: any, unit: string, implicitInches: boolean): any {
  if (Array.isArray(value)) checkFinite(value)
  return convert(value)

  function convert(value: any): any {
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

export function evaluateAst(node: AstNode, ctx: ExecutionContext, item?: any): any {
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
        const pick = (i: any) => {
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
        return obj[idx]
      }
      if (typeof obj === "string") {
        const n = toNum(idx, "Text index")
        if (!Number.isInteger(n) || n < 0 || n >= obj.length) throw new Error(`Index ${n} is out of range`)
        return obj[n]
      }
      throw new Error(`Can't index into ${describe(obj)}`)
    }
    case "object": {
      const res: any = Object.create(null)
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
        if ((prototype === null || prototype === Object.prototype) && Object.hasOwn(item, n)) return item[n]
      }
      // User variables win over constants, units and i/e
      const value = readBinding(ctx.variables, n)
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
      return obj[prop]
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
        return (list as any)[name as "map" | "filter"]((it: any) => evaluateAst(node.args[1], ctx, it))
      }

      const custom = customFunction(node.name, ctx)

      if (!custom && (name === "deriv" || name === "diff" || name === "integrate")) {
        const symbolicAstOf = (arg: AstNode): AstNode => (arg.type === "string" ? parseExpression(arg.value) : arg)
        const varNameOf = (arg: AstNode): string | null => {
          if (arg.type === "string" && /^[A-Za-z_]\w*$/.test(arg.value)) return arg.value
          if (arg.type === "identifier") return arg.name
          return null
        }
        const numericIn = (expr: AstNode, varName: string): RealFn => {
          const ast = resolveSymbolicAst(symbolicAstOf(expr), ctx, new Set([varName]))
          return realSamples(ast, varName, ctx, name)
        }
        // A literally affine expression — `1e12 + 1.03*x` — has its slope written
        // down exactly; sampling it against a large vertical offset quantizes
        // the probes instead. Inspecting syntax is not symbolic differentiation:
        // anything beyond literal affine coefficients falls back to the numeric
        // method untouched.
        const literalSlopeOf = (arg: AstNode, variable: string): number | null => {
          if (arg.type === "string") {
            try {
              return literalAffineSlope(parseExpression(arg.value), variable)
            } catch {
              return null
            }
          }
          if (arg.type === "identifier") {
            // A custom one-parameter function passed by its identifier: inspect
            // the body in its own parameter, resolving variables and aliases the
            // same way the callable itself does. A value binding never becomes a
            // new callable here, and a named builtin is never read as syntax.
            const binding = numericProjection(readBinding(ctx.variables, arg.name))
            if (binding !== undefined && !isFunctionAlias(binding)) return null
            const fn = customFunction(arg.name, ctx)
            if (!fn || !Array.isArray(fn.params) || fn.params.length !== 1) return null
            try {
              return literalAffineSlope(parsedBody(fn.body), fn.params[0])
            } catch {
              return null
            }
          }
          return literalAffineSlope(arg, variable)
        }
        const numericDeriv = (point: number, variable?: string): number => {
          const expr = node.args[0]
          const varName = variable ?? "x"
          const f = variable ? numericIn(expr, variable) : callableFromAst(expr, ctx, name)
          const slope = literalSlopeOf(expr, varName)
          // Even a written-down slope only counts where the function itself is
          // defined — validate the point before trusting the literals.
          if (slope !== null) {
            if (!Number.isFinite(f(point)))
              throw new Error(`${name}: the function isn't defined (or blows up) at that point`)
            return slope
          }
          // Constant expression not referencing the differentiation variable (e.g. deriv(pi, 1), a=5; deriv(a, 1))
          const isNamedCallable =
            expr.type === "identifier" &&
            (Boolean(customFunction(expr.name, ctx)) || Object.hasOwn(FUNCTIONS, builtinCallName(expr.name)))
          if (!isNamedCallable) {
            const symAst = resolveSymbolicAst(symbolicAstOf(expr), ctx, new Set([varName]))
            if (!dependsOn(symAst, varName)) {
              if (!Number.isFinite(f(point)))
                throw new Error(`${name}: the function isn't defined (or blows up) at that point`)
              return 0
            }
          }
          try {
            return derivative(f, point)
          } catch (err) {
            // If numeric probes failed on a smooth expression (inline or 1-arg custom function)
            // with catastrophic cancellation around 0 (e.g. sin(2x) - 2*sin(x)*cos(x)),
            // verify symbolically via differentiateAst (which rejects non-smooth floor/if/abs).
            let targetAst: AstNode | null = null
            let targetVar = varName
            if (!isNamedCallable) {
              targetAst = symbolicAstOf(expr)
            } else if (expr.type === "identifier") {
              const fn = customFunction(expr.name, ctx)
              if (fn && Array.isArray(fn.params) && fn.params.length === 1) {
                try {
                  targetAst = parsedBody(fn.body)
                  targetVar = fn.params[0]
                } catch {
                  targetAst = null
                }
              }
            }
            if (targetAst) {
              try {
                const center = f(point)
                if (Number.isFinite(center)) {
                  const symAst = resolveSymbolicAst(targetAst, ctx, new Set([targetVar]))
                  const dAst = differentiateAst(symAst, targetVar)
                  if (dAst.type === "number" && dAst.value === 0) return 0
                  if (Math.abs(center) <= 1e-12) {
                    const df = numericIn(dAst, targetVar)
                    const h = 1e-3 * Math.max(1, Math.abs(point))
                    const d0 = df(point)
                    const dL = df(point - h)
                    const dR = df(point + h)
                    if (
                      Number.isFinite(d0) &&
                      Number.isFinite(dL) &&
                      Number.isFinite(dR) &&
                      Math.abs(d0) <= 1e-12 &&
                      Math.abs(dL) <= 1e-12 &&
                      Math.abs(dR) <= 1e-12
                    ) {
                      return 0
                    }
                  }
                }
              } catch {
                /* keep the original derivative error */
              }
            }
            throw err
          }
        }
        if (name === "integrate") {
          if (node.args.length === 3) {
            const f = callableFromAst(node.args[0], ctx, name)
            const nums = node.args.slice(1).map((a) => toNum(evaluateAst(a, ctx, item), name))
            return integral(f, nums[0], nums[1])
          }
          if (node.args.length === 2) {
            const varName = varNameOf(node.args[1])
            if (!varName)
              throw new Error(
                "integrate needs (function, from, to), e.g. integrate(sin, 0, pi), or (expression, variable) for a symbolic antiderivative",
              )
            const withSteps = integrateWithSteps(
              resolveSymbolicAst(symbolicAstOf(node.args[0]), ctx, new Set([varName])),
              varName,
            )
            if (withSteps === null)
              throw new Error(
                "integrate couldn't find a closed-form antiderivative — pass bounds for a definite integral, e.g. integrate(expr, 0, 1)",
              )
            attachSymbolicSteps(ctx, withSteps.steps)
            return `${formatSymbolicAst(withSteps.result)} + C`
          }
          if (node.args.length === 4) {
            const varName = varNameOf(node.args[1])
            if (!varName) throw new Error("integrate needs (expression, variable, from, to)")
            const f = numericIn(node.args[0], varName)
            const lo = toNum(evaluateAst(node.args[2], ctx, item), name)
            const hi = toNum(evaluateAst(node.args[3], ctx, item), name)
            return integral(f, lo, hi)
          }
          throw new Error(
            "integrate needs (function, from, to), (expression, variable), or (expression, variable, from, to)",
          )
        }
        // deriv / diff
        const isDeriv = name === "deriv" || name === "diff"
        if (isDeriv) {
          if (node.args.length === 1 && name === "diff") {
            const withSteps = differentiateWithSteps(
              resolveSymbolicAst(symbolicAstOf(node.args[0]), ctx, new Set(["x"])),
              "x",
            )
            attachSymbolicSteps(ctx, withSteps.steps)
            return formatSymbolicAst(withSteps.result)
          }
          if (node.args.length === 2) {
            const varNode = node.args[1]
            // numeric when the second argument is or evaluates to a number
            const bound =
              varNode.type === "identifier" ? numericProjection(readBinding(ctx.variables, varNode.name)) : undefined
            const varName = varNameOf(varNode)
            if (typeof bound === "number") {
              return numericDeriv(bound)
            }
            if (varNode.type !== "string" && varNode.type !== "identifier") {
              const point = toNum(evaluateAst(varNode, ctx, item), name)
              return numericDeriv(point)
            }
            if (varName && varNode.type === "identifier" && readBinding(ctx.variables, varName) !== undefined) {
              return numericDeriv(toNum(evaluateAst(varNode, ctx, item), name))
            }
            if (varName) {
              const ast = resolveSymbolicAst(symbolicAstOf(node.args[0]), ctx, new Set([varName]))
              const withSteps = differentiateWithSteps(ast, varName)
              attachSymbolicSteps(ctx, withSteps.steps)
              return formatSymbolicAst(withSteps.result)
            }
            throw new Error("deriv needs (function, x) or (expression, variable)")
          }
          if (node.args.length === 3) {
            const varName = varNameOf(node.args[1])
            if (!varName) throw new Error("deriv needs (expression, variable, point)")
            const point = toNum(evaluateAst(node.args[2], ctx, item), name)
            return numericDeriv(point, varName)
          }
          throw new Error("deriv needs (function, x), (expression, variable), or (expression, variable, point)")
        }
      }

      if (!custom && name === "solve" && node.args.length >= 1 && node.args.length <= 3) {
        // Symbolic rearrangement: solve(v = u + a * t, t) or quoted equations
        // with unbound symbolic parameters. Numeric solves fall through unchanged.
        const first = node.args[0]
        const equationNode = first.type === "string" ? safeParse(first.value) : first
        if (equationNode && first.type !== "array") {
          const sides = equationSides(equationNode)
          const second = node.args[1]
          const targetVar =
            second === undefined
              ? undefined
              : second.type === "identifier"
                ? second.name
                : second.type === "string" && /^[A-Za-z_]\w*$/.test(second.value)
                  ? second.value
                  : undefined
          if (sides) {
            const names = identifiersIn(equationNode)
            if (targetVar) names.delete(targetVar)
            const constants = new Set(["pi", "e", "π", "tau", "infinity", "inf", "∞"])
            const unbound = [...names].filter(
              (n) =>
                !constants.has(n.toLowerCase()) &&
                readBinding(ctx.variables, n) === undefined &&
                !customFunction(n, ctx),
            )
            if (targetVar && unbound.length > 0) {
              const solved = symbolicSolve(sides.lhs, sides.rhs, targetVar)
              if (solved) {
                attachSymbolicSteps(ctx, solved.steps, true)
                if (solved.notice && ctx.diagnostics) ctx.diagnostics.solutionNotice = solved.notice
                return solved.solutions.length === 1
                  ? formatSymbolicAst(solved.solutions[0])
                  : solved.solutions.map(formatSymbolicAst).join(", ")
              }
            }
            if (first.type !== "string") {
              // Unquoted numeric equation: solve(2x + 3 = 11, x) behaves like the quoted form.
              const serialized = `${formatSymbolicAst(sides.lhs)} = ${formatSymbolicAst(sides.rhs)}`
              const guess =
                node.args[2] !== undefined ? toNum(evaluateAst(node.args[2], ctx, item), "solve") : undefined
              const solved = solveForRoots(
                serialized,
                ctx.variables || {},
                ctx.customFunctions,
                targetVar,
                guess,
                ctx.budget,
              )
              if ("identity" in solved) return solved.identity
              const { roots, numerical, completeSearch, periodic } = solved
              if (numerical && ctx.diagnostics) {
                ctx.diagnostics.rootSearch = true
                if (!completeSearch) ctx.diagnostics.numericalRoots = true
              }
              if (periodic && ctx.diagnostics) ctx.diagnostics.periodic = periodic
              return roots.length === 1 ? roots[0] : roots
            }
          }
        }
      }

      if (!custom && name === "limit") {
        if (node.args.length < 3 || node.args.length > 4)
          throw new Error("limit needs (expression, variable, point, direction?)")
        const varName = varNameOfLimit(node.args[1])
        if (!varName) throw new Error("limit needs a variable, like limit(sin(x)/x, x, 0)")
        const ast = resolveSymbolicAst(
          node.args[0].type === "string" ? parseExpression(node.args[0].value) : node.args[0],
          ctx,
          new Set([varName]),
        )
        const pointNode = node.args[2]
        let point: number | "infinity" | "-infinity"
        if (pointNode.type === "identifier" && /^(infinity|inf|∞)$/.test(pointNode.name)) point = "infinity"
        else if (
          pointNode.type === "unary" &&
          pointNode.op === "-" &&
          pointNode.expr.type === "identifier" &&
          /^(infinity|inf|∞)$/.test(pointNode.expr.name)
        )
          point = "-infinity"
        else {
          const p = toNum(evaluateAst(pointNode, ctx, item), "limit")
          if (!Number.isFinite(p)) point = p > 0 ? "infinity" : "-infinity"
          else point = p
        }
        let dir: "+" | "-" | null = null
        if (node.args.length === 4) {
          const d = node.args[3]
          const raw = d.type === "string" ? d.value : String(evaluateAst(d, ctx, item))
          if (raw === "+" || raw === "right") dir = "+"
          else if (raw === "-" || raw === "left") dir = "-"
          else throw new Error('limit direction must be "+" or "-"')
        }
        const evalNumeric = (a2: AstNode, x: number): number =>
          toNum(evaluateAst(a2, { ...ctx, variables: childBindings(ctx.variables, [varName], [x]) }), "limit")
        const out = limitSymbolic(ast, varName, point, dir, evalNumeric)
        attachSymbolicSteps(ctx, out.steps)
        return out.value
      }

      if (!custom && name === "taylor") {
        if (node.args.length < 2 || node.args.length > 4)
          throw new Error("taylor needs (expression, variable, center?, order?)")
        const varName = varNameOfLimit(node.args[1])
        if (!varName) throw new Error("taylor needs a variable, like taylor(sin(x), x, 0, 5)")
        const ast = resolveSymbolicAst(
          node.args[0].type === "string" ? parseExpression(node.args[0].value) : node.args[0],
          ctx,
          new Set([varName]),
        )
        const center = node.args.length >= 3 ? toNum(evaluateAst(node.args[2], ctx, item), "taylor") : 0
        const order = node.args.length >= 4 ? toNum(evaluateAst(node.args[3], ctx, item), "taylor") : 5
        const evalAtCenter = (a2: AstNode): number =>
          toNum(evaluateAst(a2, { ...ctx, variables: childBindings(ctx.variables, [varName], [center]) }), "taylor")
        const out = taylorAst(ast, varName, center, order, evalAtCenter)
        attachSymbolicSteps(ctx, out.steps)
        return formatSymbolicAst(out.result)
      }

      if (!custom && name === "grad") {
        if (node.args.length < 2) throw new Error("grad needs (expression, x, y, ...) or (expression, [x, y, ...])")
        let ast = node.args[0].type === "string" ? parseExpression(node.args[0].value) : node.args[0]
        let varNodes: AstNode[] = node.args.slice(1)
        if (varNodes.length === 1 && varNodes[0].type === "array")
          varNodes = (varNodes[0] as { elements: AstNode[] }).elements
        const names = varNodes.map(varNameOfLimit)
        if (names.some((n) => !n)) throw new Error("grad variables must be identifiers")
        ast = resolveSymbolicAst(ast, ctx, new Set(names as string[]))
        const stepsAll: SymbolicStep[] = []
        const parts = (names as string[]).map((vn) => {
          const ws = differentiateWithSteps(ast, vn)
          stepsAll.push({ expr: `∂f/∂${vn} = ${formatSymbolicAst(ws.result)}`, note: `Partial derivative in ${vn}` })
          return formatSymbolicAst(ws.result)
        })
        attachSymbolicSteps(ctx, stepsAll)
        return parts
      }

      if (!custom && (name === "simplify" || name === "expand" || name === "factor")) {
        if (node.args.length !== 1) throw new Error(`${name} needs one expression, like ${name}(x^2 + 2x^2)`)
        const arg = node.args[0]
        const ast = resolveSymbolicAst(arg.type === "string" ? parseExpression(arg.value) : arg, ctx, new Set())
        const out = name === "simplify" ? simplifyAst(ast) : name === "expand" ? expandAst(ast) : factorAst(ast)
        return formatSymbolicAst(out)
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
        let acc: any = undefined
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

      if (
        !custom &&
        (name === "plot" || name === "scatter") &&
        !(node.args.length >= 2 && node.args[0].type === "array") &&
        !(name === "scatter")
      ) {
        // plot(f, min?, max?) samples an expression or function as a line plot.
        const first = node.args[0]
        const listFirst =
          first.type === "array" ||
          (first.type === "identifier" && Array.isArray(numericProjection(readBinding(ctx.variables, first.name))))
        if (!listFirst && node.args.length !== 2 && node.args.length !== 4) {
          const budget2 = ctx.budget ?? new ExecutionBudget()
          const samples = 200
          const lo = node.args.length >= 2 ? toNum(evaluateAst(node.args[1], ctx, item), "plot") : -10
          const hi = node.args.length >= 3 ? toNum(evaluateAst(node.args[2], ctx, item), "plot") : 10
          if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo >= hi)
            throw new Error("plot range min must be less than max")
          const f = callableFromAst(first, ctx, "plot")
          const data: { x: number; y: number | null }[] = []
          for (let k = 0; k <= samples; k++) {
            budget2.check()
            const x = lo + ((hi - lo) * k) / samples
            let y: number | null = null
            try {
              const v = f(x)
              if (typeof v === "number" && Number.isFinite(v)) y = v
            } catch {
              /* gaps in the curve stay gaps */
            }
            data.push({ x, y })
          }
          const out: Record<string, unknown> = {
            __custom_type: "plot",
            kind: "line",
            data,
            xKey: "x",
            yKeys: ["y"],
            chartType: "line",
          }
          if (first.type === "identifier") out.label = first.name
          return out
        }
      }

      if (!custom && (name === "parametric" || name === "polar")) {
        const budget2 = ctx.budget ?? new ExecutionBudget()
        const varName = "t"
        const astOf = (arg: AstNode) => (arg.type === "string" ? parseExpression(arg.value) : arg)
        const sampleCount = 240
        if (name === "parametric") {
          if (node.args.length < 2 || node.args.length > 4)
            throw new Error("parametric needs (xExpr, yExpr, tMin?, tMax?)")
          const xAst = astOf(node.args[0])
          const yAst = astOf(node.args[1])
          const lo = node.args.length >= 3 ? toNum(evaluateAst(node.args[2], ctx, item), "parametric") : 0
          const hi = node.args.length >= 4 ? toNum(evaluateAst(node.args[3], ctx, item), "parametric") : 2 * Math.PI
          if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo >= hi)
            throw new Error("parametric range min must be less than max")
          const data: { x: number; y: number | null }[] = []
          for (let k = 0; k <= sampleCount; k++) {
            budget2.check()
            const t = lo + ((hi - lo) * k) / sampleCount
            const scoped = { ...ctx, variables: childBindings(ctx.variables, [varName, "theta"], [t, t]) }
            let point: { x: number; y: number | null } = { x: 0, y: null }
            try {
              const x = toNum(evaluateAst(xAst, scoped), "parametric")
              const y = toNum(evaluateAst(yAst, scoped), "parametric")
              if (Number.isFinite(x) && Number.isFinite(y)) point = { x, y }
            } catch {
              /* singular parameter values break the curve */
            }
            data.push(point)
          }
          return {
            __custom_type: "plot",
            kind: "parametric",
            data,
            chartType: "parametric",
            label:
              node.args[0].type === "string" || node.args[1].type === "string"
                ? `(${(node.args[0] as any).value ?? "x"}, ${(node.args[1] as any).value ?? "y"})`
                : "parametric",
          }
        }
        // polar(rExpr, thetaMin?, thetaMax?)
        if (node.args.length < 1 || node.args.length > 3) throw new Error("polar needs (rExpr, thetaMin?, thetaMax?)")
        const rAst = astOf(node.args[0])
        const lo = node.args.length >= 2 ? toNum(evaluateAst(node.args[1], ctx, item), "polar") : 0
        const hi = node.args.length >= 3 ? toNum(evaluateAst(node.args[2], ctx, item), "polar") : 2 * Math.PI
        if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo >= hi)
          throw new Error("polar range min must be less than max")
        const data: { x: number; y: number | null }[] = []
        for (let k = 0; k <= sampleCount; k++) {
          budget2.check()
          const theta = lo + ((hi - lo) * k) / sampleCount
          const scoped = { ...ctx, variables: childBindings(ctx.variables, ["theta", "t"], [theta, theta]) }
          let point: { x: number; y: number | null } = { x: 0, y: null }
          try {
            const r = toNum(evaluateAst(rAst, scoped), "polar")
            if (Number.isFinite(r)) point = { x: r * Math.cos(theta), y: r * Math.sin(theta) }
          } catch {
            /* singular angles break the curve */
          }
          data.push(point)
        }
        return {
          __custom_type: "plot",
          kind: "polar",
          data,
          chartType: "polar",
          label: node.args[0].type === "string" ? (node.args[0] as any).value : "polar",
        }
      }

      if (!custom && name === "implicit") {
        if (node.args.length < 1 || node.args.length > 5)
          throw new Error("implicit needs (equation, xMin?, xMax?, yMin?, yMax?)")
        const budget2 = ctx.budget ?? new ExecutionBudget()
        const src = node.args[0].type === "string" ? node.args[0].value : null
        let lhsAst: AstNode, rhsAst: AstNode
        if (src !== null) {
          const eqMatch = src.match(/==|=/)
          if (!eqMatch || eqMatch.index === undefined)
            throw new Error('implicit needs an equation like implicit("x^2 + y^2 = 25")')
          lhsAst = parseExpression(src.slice(0, eqMatch.index).trim())
          rhsAst = parseExpression(src.slice(eqMatch.index + eqMatch[0].length).trim())
        } else {
          const eq = node.args[0]
          if (eq.type === "comparison" && eq.operands?.length === 2 && ["=", "=="].includes(eq.operators?.[0])) {
            lhsAst = eq.operands[0]
            rhsAst = eq.operands[1]
          } else if (eq.type === "binary" && ["=", "=="].includes(eq.op)) {
            lhsAst = eq.left
            rhsAst = eq.right
          } else {
            throw new Error('implicit needs an equation like implicit("x^2 + y^2 = 25")')
          }
        }
        const num = (i: number, fallback: number) =>
          node.args.length > i ? toNum(evaluateAst(node.args[i], ctx, item), "implicit") : fallback
        const xMin = num(1, -10),
          xMax = num(2, 10),
          yMin = num(3, -10),
          yMax = num(4, 10)
        if (
          !Number.isFinite(xMin) ||
          !Number.isFinite(xMax) ||
          xMin >= xMax ||
          !Number.isFinite(yMin) ||
          !Number.isFinite(yMax) ||
          yMin >= yMax
        )
          throw new Error("implicit range min must be less than max")
        // A positive power and its base have the same zero set. Sampling the
        // base preserves the sign across tangencies such as (x-y)^2 = 0.
        const zeroBase = (expression: AstNode): AstNode => {
          while (
            expression.type === "binary" &&
            expression.op === "^" &&
            expression.right.type === "number" &&
            Number.isInteger(expression.right.value) &&
            expression.right.value > 0
          )
            expression = expression.left
          return expression
        }
        if (rhsAst.type === "number" && rhsAst.value === 0) lhsAst = zeroBase(lhsAst)
        else if (lhsAst.type === "number" && lhsAst.value === 0) rhsAst = zeroBase(rhsAst)
        const residual = (x: number, y: number): number => {
          budget2.check()
          const scoped = { ...ctx, variables: childBindings(ctx.variables, ["x", "y"], [x, y]) }
          try {
            const value = evalBinary("-", evaluateAst(lhsAst, scoped), evaluateAst(rhsAst, scoped))
            return typeof value === "number" && Number.isFinite(value) ? value : NaN
          } catch (error) {
            if (error instanceof ExecutionLimitError) throw error
            return NaN
          }
        }
        const gridN = 48
        const values: number[][] = []
        for (let row = 0; row <= gridN; row++) {
          const y = yMin + ((yMax - yMin) * row) / gridN
          const line: number[] = []
          for (let col = 0; col <= gridN; col++) {
            const x = xMin + ((xMax - xMin) * col) / gridN
            line.push(residual(x, y))
          }
          values.push(line)
        }
        // marching squares: linearly interpolated zero-contour segments
        const segments: [number, number, number, number][] = []
        const xAt = (col: number) => xMin + ((xMax - xMin) * col) / gridN
        const yAt = (row: number) => yMin + ((yMax - yMin) * row) / gridN
        for (let row = 0; row < gridN; row++) {
          for (let col = 0; col < gridN; col++) {
            const tl = values[row][col],
              tr = values[row][col + 1]
            const bl = values[row + 1][col],
              br = values[row + 1][col + 1]
            if (![tl, tr, bl, br].every(Number.isFinite)) continue
            const corners = [tl, tr, br, bl] // clockwise: tl tr br bl
            const pts = [
              [xAt(col), yAt(row)],
              [xAt(col + 1), yAt(row)],
              [xAt(col + 1), yAt(row + 1)],
              [xAt(col), yAt(row + 1)],
            ]
            const crossings: number[][] = []
            for (let e = 0; e < 4; e++) {
              const v1 = corners[e],
                v2 = corners[(e + 1) % 4]
              // strict sign partition, zero counts as the non-negative side: a contour
              // through a single grid vertex still produces exactly 0, 2, or 4 crossings.
              if (v1 < 0 === v2 < 0) continue
              const [x1, y1] = pts[e],
                [x2, y2] = pts[(e + 1) % 4]
              const at = (t: number) => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t] as const
              if (v1 === 0 || v2 === 0) {
                crossings.push(v1 === 0 ? [x1, y1] : [x2, y2])
                continue
              }
              let lo = 0,
                hi = 1,
                left = v1,
                right = v2
              const tolerance = 1e-4 * Math.max(Math.abs(v1), Math.abs(v2))
              // A sign change alone also brackets a pole or a jump. Keep an
              // edge only when refinement finds a finite residual near zero.
              for (let iteration = 0; iteration < 16; iteration++) {
                const scale = Math.max(Math.abs(left), Math.abs(right))
                const fraction = left / scale / (left / scale - right / scale)
                const t = lo + (hi - lo) * Math.min(0.9, Math.max(0.1, fraction))
                const [x, y] = at(t)
                const value = residual(x, y)
                if (!Number.isFinite(value)) break
                if (Math.abs(value) <= tolerance) {
                  crossings.push([x, y])
                  break
                }
                if (value < 0 === left < 0) {
                  lo = t
                  left = value
                } else {
                  hi = t
                  right = value
                }
              }
            }
            if (crossings.length === 2)
              segments.push([crossings[0][0], crossings[0][1], crossings[1][0], crossings[1][1]])
            else if (crossings.length === 4)
              for (let e = 0; e < 4; e += 2)
                segments.push([crossings[e][0], crossings[e][1], crossings[e + 1][0], crossings[e + 1][1]])
          }
        }
        return {
          __custom_type: "plot",
          kind: "implicit",
          segments,
          bounds: [xMin, xMax, yMin, yMax],
          data: [],
          chartType: "implicit",
          label: src ?? "implicit",
        }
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
          return (left as any)[name as "map" | "filter"]((it: any) => evaluateAst(right.args[0], ctx, it))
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
        const func = allowed ? obj?.[prop] : undefined
        const args = node.args.map((a) => evaluateAst(a, ctx, item))
        if (typeof func !== "function") throw new Error(`${describe(obj)} has no method "${prop}"`)
        // DataFrame methods take plain positional arguments
        if (obj instanceof DataFrame || obj instanceof GroupedDataFrame) return func.apply(obj, args)
        return func.apply(obj, [args, ctx])
      }
      const callee = evaluateAst(node.callee, ctx, item)
      const args = node.args.map((a) => evaluateAst(a, ctx, item))
      if (typeof callee === "function") return callee(args, ctx)
      if (callee && callee.__customFn) {
        const f = ctx.customFunctions?.[callee.__customFn]
        if (f) return invokeCustom(f, callee.__customFn, args, ctx)
      }
      throw new Error(`${describe(callee)} is not a function`)
    }
  }
  throw new Error("Unsupported expression")
}

function invokeCustom(f: CustomFunctionDefinition, name: string, args: any[], ctx: ExecutionContext): any {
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

export function solveEquationDetails(
  eq: string,
  vars: any = {},
  customFunctions?: any,
  target?: string,
  guess?: number,
) {
  return solveForRoots(eq, vars, customFunctions, target, guess)
}

/** Store a result as a variable value: converted numbers keep their unit. */
function numericProjection(value: unknown): any {
  return isWideInteger(value) ? Number(value.digits) : value
}

function wideInteger(digits: string): WideInteger {
  return { __custom_type: "wide-integer", digits }
}

function resultToValue(r: EvaluationResult): any {
  if (r.exactInteger !== undefined) return wideInteger(r.exactInteger)
  if (r.type === "number" && r.unit && typeof r.value === "number") return quantity(r.value, r.unit)
  return r.value
}

function classify(res: any): EvaluationResult["type"] {
  if (res instanceof Date) return "date"
  if (Array.isArray(res))
    return res.length > 0 && typeof res[0] === "object" && res[0] !== null && !isComplex(res[0]) && !isQuantity(res[0])
      ? "table"
      : "array"
  if (res instanceof DataFrame) return "dataframe"
  if (res && res.__custom_type === "plot") return "plot"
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
  variables: any = {},
  showSteps = false,
  customFunctions?: any,
  budget = new ExecutionBudget(),
  capturePrecision = false,
): EvaluationResult {
  let vars = variables
  let funcs = customFunctions
  void showSteps
  // Only own names belong to a notebook scope; JavaScript prototypes aren't math.
  // Engine/ScopeReader maps already satisfy this invariant. Evaluation only reads
  // these maps, so copying them on every assignment makes long notebooks quadratic.
  vars = vars && Object.getPrototypeOf(vars) === null ? vars : copyBindings(vars || {})
  funcs = funcs && Object.getPrototypeOf(funcs) === null ? funcs : Object.assign(Object.create(null), funcs || {})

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
    p = p.replace(/^what\s+is\s+/i, "")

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

    // Equation: exactly one top-level "=" → solve for the unknown
    const eqPos = findEquationSign(p)
    if (eqPos >= 0) {
      const solved = solveForRoots(p, vars, funcs, undefined, undefined, budget)
      if ("identity" in solved) return { value: solved.identity, type: "string", steps: [] }
      const { roots, name, numerical, completeSearch, periodic } = solved
      const value = roots.length === 1 ? roots[0] : roots
      checkFinite(value)
      const shown = roots.map((r) => (isComplex(r) ? formatComplex(r) : String(r))).join(", ")
      return {
        value,
        type: classify(value),
        ...(numerical && { method: "numerical-search" }),
        ...(numerical && !completeSearch ? { notice: numericalRootNotice } : periodic ? { notice: periodic } : {}),
        steps: [{ latex: `${name} ${numerical ? "≈" : "="} ${shown}`, description: `Solved for ${name}` }],
      }
    }

    const ast = parseExpression(p)
    const allowInfinity =
      /infinity|∞/i.test(p) && tokenize(p).some((t) => t.type === "identifier" && /^(?:infinity|∞)$/i.test(t.value!))
    return evaluateParsedExpression(ast, vars, funcs, budget, capturePrecision, allowInfinity)
  } catch (e: any) {
    if (e instanceof ExecutionLimitError) budget.exhausted = true
    return { value: e?.message || "Error", type: "error", steps: [] }
  }
}

/** Evaluation shared by written expressions and repeated samples of the same syntax. */
function evaluateParsedExpression(
  ast: AstNode,
  vars: Record<string, unknown>,
  funcs: Record<string, CustomFunctionDefinition>,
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

  const diagnostics: NonNullable<ExecutionContext["diagnostics"]> = {}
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

  let res: any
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
  const diagSteps: Pick<EvaluationResult, "steps" | "stepEquations" | "method"> = {
    steps: diagnostics.steps ?? [],
    ...(diagnostics.stepEquations ? { stepEquations: true } : {}),
    ...(diagnostics.rootSearch ? { method: "numerical-search" } : {}),
  }
  // `X in unit` at the top level keeps the historical shape
  if (ast.type === "convert" && isQuantity(res))
    return { value: res.val, type: "number", unit: res.unit, ...diagSteps, ...notice }
  const type = classify(res)
  if (type === "quantity") return { value: res, type, unit: res.unit, ...diagSteps, ...notice }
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
    return result.type === "number" && result.unit ? quantity(result.value, result.unit) : result.value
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
export function parseVariableAssignment(text: string, vars: any = {}, funcs?: any, budget?: ExecutionBudget) {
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

export function formatResult(r: any) {
  if (r.exactInteger !== undefined) return r.exactInteger
  if (r.value === undefined || r.value === null || r.value === "") return ""
  if (r.type === "error") return String(r.value)
  if (r.type === "plot") return "[Plot]"
  if (r.type === "table") return `[Table ${r.value.length}]`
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
  return m && !Object.hasOwn(FUNCTIONS, m[1].toLowerCase())
    ? { name: m[1], params: parseParamList(m[2]), body: m[3].trim() }
    : null
}
export function parseFunctionHeader(text: string): Omit<CustomFunctionDefinition, "body"> | null {
  const m = text.match(/^([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=\s*$/)
  return m && !Object.hasOwn(FUNCTIONS, m[1].toLowerCase()) ? { name: m[1], params: parseParamList(m[2]) } : null
}
