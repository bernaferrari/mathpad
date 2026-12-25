import { readBinding, readMetadata } from "./bindings"
import { overridesVariable } from "./unit-reading"
import type { ExactValue } from "./exact-value"
import { isWideInteger } from "./exact-scalar"
import { PrecisionError, type ExecutionBudget } from "./limits"
import { builtinCallName, relativePercentOperand, type AstNode } from "./parser"
import { fromLiteral, projectRational, reduce } from "./rational"
import { constantBounds, factorBounds } from "./symbolic-bounds"
import { DecimalIntervals, UnsupportedPrecisionOperation, type DecimalInterval } from "./decimal-interval"
import type { CustomFunctionDefinition } from "./types"

type Binary = "+" | "-" | "*" | "/" | "^"
type FunctionName = "exp" | "ln" | "sqrt" | "cbrt" | "sin" | "cos" | "abs"
export type NumericRecipe = { size: number } & (
  | { kind: "exact"; value: ExactValue }
  | { kind: "constant"; name: "pi" | "e" }
  | { kind: "binary"; op: Binary; left: NumericRecipe; right: NumericRecipe }
  | { kind: "call"; name: FunctionName; arg: NumericRecipe }
)
export type ScalarMetadata = ExactValue | { kind: "recipe"; recipe: NumericRecipe } | { kind: "opaque" }
export const opaqueNumber: ScalarMetadata = { kind: "opaque" }

interface RecipeFunctions {
  lookup: (name: string, includeAlias: boolean) => CustomFunctionDefinition | undefined
  parseBody: (body: string) => AstNode
}

const MAX_SIZE = 256
const fraction = (n: string, d = "1"): NumericRecipe => ({
  size: Math.ceil((n.length + d.length) / 32),
  kind: "exact",
  value: { kind: "fraction", fraction: [n, d] },
})

export function recipeFromValue(value: unknown, metadata?: ScalarMetadata): NumericRecipe | undefined {
  if (metadata?.kind === "opaque") return
  if (metadata?.kind === "recipe") return metadata.recipe
  if (metadata) {
    const length =
      metadata.kind === "fraction"
        ? metadata.fraction.join("").length
        : metadata.terms.reduce((sum, term) => sum + term.coefficient.join("").length + 32, 0)
    if (length <= 768) return { size: Math.max(1, Math.ceil(length / 32)), kind: "exact", value: metadata }
    return
  }
  if (isWideInteger(value)) return fraction(value.digits)
  if (typeof value === "number" && Number.isSafeInteger(value)) return fraction(String(value))
}

function binary(op: Binary, left: NumericRecipe, right: NumericRecipe): NumericRecipe | undefined {
  const size = 1 + left.size + right.size
  if (size <= MAX_SIZE) return { size, kind: "binary", op, left, right }
}

export function operationRecipe(op: string, left?: NumericRecipe, right?: NumericRecipe): NumericRecipe | undefined {
  if (!left || !right) return
  switch (op) {
    case "+":
    case "-":
    case "*":
    case "/":
    case "^":
      return binary(op, left, right)
  }
}

/** Capture operands now, so replay later uses this definition's values and scope. */
export function buildNumericRecipe(
  ast: AstNode,
  variables: Record<string, unknown>,
  budget: ExecutionBudget,
  functions: RecipeFunctions,
): NumericRecipe | undefined {
  const locals: Map<string, NumericRecipe>[] = []
  const active = new Set<CustomFunctionDefinition>()
  const local = (name: string) => {
    for (let i = locals.length - 1; i >= 0; i--) {
      const value = locals[i].get(name)
      if (value) return value
    }
  }
  const visit = (node: AstNode, depth: number): NumericRecipe | undefined => {
    if (depth > 32) return
    budget.check()
    switch (node.type) {
      case "number": {
        const value = node.literal && fromLiteral(node.literal)
        if (!value) return recipeFromValue(node.value)
        const n = String(value.numerator),
          d = String(value.denominator)
        if (n.length + d.length <= 768) return fraction(n, d)
        return
      }
      case "identifier": {
        const parameter = local(node.name)
        if (parameter) return parameter
        if (overridesVariable(node, variables)) return
        const value = readBinding(variables, node.name)
        if (value !== undefined) return recipeFromValue(value, readMetadata(variables, node.name))
        if (node.name.toLowerCase() === "pi" || node.name === "π") return { size: 1, kind: "constant", name: "pi" }
        if (node.name === "e" || node.name === "E") return { size: 1, kind: "constant", name: "e" }
        return
      }
      case "unary": {
        if (node.op !== "+" && node.op !== "-") return
        const operand = visit(node.expr, depth + 1)
        return node.op === "-" ? operationRecipe("-", fraction("0"), operand) : operand
      }
      case "postfix":
        return node.op === "%" ? operationRecipe("/", visit(node.expr, depth + 1), fraction("100")) : undefined
      case "binary": {
        if (!["+", "-", "*", "/", "^"].includes(node.op)) return
        const left = visit(node.left, depth + 1)
        if (!left) return
        let right = visit(node.right, depth + 1)
        if (relativePercentOperand(node)) right = operationRecipe("*", left, right)
        return operationRecipe(node.op, left, right)
      }
      case "call": {
        const parameter = local(node.name)
        const custom = functions.lookup(node.name, !parameter)
        if (custom) {
          if (active.has(custom) || node.args.length !== custom.params.length) return
          const bindings = new Map<string, NumericRecipe>()
          for (let i = 0; i < node.args.length; i++) {
            const arg = visit(node.args[i], depth + 1)
            if (!arg) return
            bindings.set(custom.params[i], arg)
          }
          active.add(custom)
          locals.push(bindings)
          try {
            return visit(functions.parseBody(custom.body), depth + 1)
          } finally {
            locals.pop()
            active.delete(custom)
          }
        }
        if (node.args.length !== 1) return
        const bound = readBinding(variables, node.name)
        if (parameter || bound !== undefined)
          return operationRecipe(
            "*",
            parameter ?? recipeFromValue(bound, readMetadata(variables, node.name)),
            visit(node.args[0], depth + 1),
          )
        const name = builtinCallName(node.name)
        switch (name) {
          case "exp":
          case "ln":
          case "sqrt":
          case "cbrt":
          case "sin":
          case "cos":
          case "abs": {
            const arg = visit(node.args[0], depth + 1)
            if (arg && arg.size < MAX_SIZE) return { size: arg.size + 1, kind: "call", name, arg }
          }
        }
      }
    }
  }
  return visit(ast, 0)
}

function exactInterval(value: ExactValue, math: DecimalIntervals): DecimalInterval {
  const ratio = ([n, d]: readonly [string, string]) => math.ratio(BigInt(n), BigInt(d))
  if (value.kind === "fraction") return ratio(value.fraction)
  return value.terms.reduce(
    (sum, term) => math.add(sum, math.multiply(ratio(term.coefficient), factorBounds(term.factor, math))),
    math.zero,
  )
}

function runRecipe(recipe: NumericRecipe, math: DecimalIntervals, budget: ExecutionBudget): DecimalInterval {
  const computed = new Map<NumericRecipe, DecimalInterval>()
  const evaluate = (node: NumericRecipe): DecimalInterval => {
    const cached = computed.get(node)
    if (cached) return cached
    budget.check()
    const value = run(node)
    computed.set(node, value)
    return value
  }
  const run = (node: NumericRecipe): DecimalInterval => {
    switch (node.kind) {
      case "exact":
        return exactInterval(node.value, math)
      case "constant":
        return constantBounds(node.name, math)
      case "binary": {
        const a = evaluate(node.left)
        const b = evaluate(node.right)
        switch (node.op) {
          case "+":
            return math.add(a, b)
          case "-": {
            const result = math.add(a, math.negate(b))
            if (
              result.low <= 0n &&
              result.high >= 0n &&
              (node.left === node.right || JSON.stringify(node.left) === JSON.stringify(node.right))
            )
              return math.zero
            return result
          }
          case "*":
            return math.multiply(a, b)
          case "/":
            return math.divide(a, b)
          case "^": {
            if (b.low !== b.high || b.low % math.scale !== 0n || b.low < -64n * math.scale || b.high > 64n * math.scale)
              throw new UnsupportedPrecisionOperation()
            return math.power(a, Number(b.low / math.scale))
          }
        }
        break
      }
      case "call": {
        const arg = evaluate(node.arg)
        switch (node.name) {
          case "exp":
            return math.exp(arg)
          case "ln":
            return math.log(arg)
          case "sqrt":
            return math.root(arg, 2)
          case "cbrt":
            return math.root(arg, 3)
          case "sin":
            return math.trig(arg, true)
          case "cos":
            return math.trig(arg, false)
          case "abs": {
            if (arg.low >= 0n) return arg
            if (arg.high <= 0n) return math.negate(arg)
            return { low: 0n, high: arg.high > -arg.low ? arg.high : -arg.low }
          }
        }
      }
    }
    throw new UnsupportedPrecisionOperation()
  }
  return evaluate(recipe)
}

/** Retry until the interval certifies a sign and enough digits for the displayed answer. */
export function refineNumericRecipe(
  recipe: NumericRecipe,
  budget: ExecutionBudget,
): { value: number; precision: number } | undefined {
  for (const precision of [32, 64, 128, 160]) {
    const math = new DecimalIntervals(precision, budget)
    try {
      const { low, high } = runRecipe(recipe, math, budget)
      const width = high - low
      const magnitude = low > 0n ? low : high < 0n ? -high : 0n
      if (width > 0n && (magnitude === 0n || width * 10n ** 15n > magnitude)) continue
      const value = projectRational(reduce(low + high, 2n * math.scale)).value
      return { value, precision }
    } catch (error) {
      if (error instanceof UnsupportedPrecisionOperation) return
      if (!(error instanceof PrecisionError)) throw error
    }
  }
  throw new PrecisionError()
}
