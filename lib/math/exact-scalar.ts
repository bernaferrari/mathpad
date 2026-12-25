import {
  EXACT_COLLECTION_FUNCTIONS,
  exactCollectionBinary,
  exactCollectionCall,
  isExactList,
  readExactList,
  type ExactEntry,
  type ExactList,
} from "./exact-collections"
import { readBinding, readMetadata } from "./bindings"
import { overridesVariable } from "./unit-reading"
import type { ScalarMetadata } from "./numeric-recipe"
import type { ExactFraction, ExactValue } from "./exact-value"
import { compareRationals, fromLiteral, integer, projectRational, type Rational } from "./rational"
import {
  E,
  PI,
  approximateSymbolic,
  exactBinary,
  expExact,
  isRational,
  logExact,
  negateExact,
  rootExact,
  signOfDifference,
  signOfExact,
  trigExact,
  type Scalar,
} from "./symbolic-scalar"
import type { CustomFunctionDefinition } from "./types"
import type { ExecutionBudget } from "./limits"
import { builtinCallName, indexedSeriesVariable, relativePercentOperand, type AstNode } from "./parser"

export type WideInteger = { __custom_type: "wide-integer"; digits: string }

export function isWideInteger(value: unknown): value is WideInteger {
  return (
    !!value &&
    typeof value === "object" &&
    "__custom_type" in value &&
    value.__custom_type === "wide-integer" &&
    "digits" in value &&
    typeof value.digits === "string" &&
    /^-?\d{1,309}$/.test(value.digits)
  )
}

const decodeFraction = ([n, d]: ExactFraction): Rational => ({ numerator: BigInt(n), denominator: BigInt(d) })
const encodeFraction = (value: Rational): ExactFraction => [String(value.numerator), String(value.denominator)]

function fromBinding(value: unknown, exact?: ScalarMetadata): Scalar | undefined {
  if (exact?.kind === "fraction") return decodeFraction(exact.fraction)
  if (exact?.kind === "symbolic")
    return {
      terms: exact.terms.map((item) => ({ ...item, coefficient: decodeFraction(item.coefficient) })),
    }
  if (exact) return
  if (isWideInteger(value)) return integer(BigInt(value.digits))
  if (typeof value === "number" && Number.isSafeInteger(value)) return integer(BigInt(value))
}

const ARITHMETIC = new Set(["+", "-", "*", "/", "^", "%", "mod"])

interface ExactFunctions {
  lookup: (name: string, includeAlias: boolean) => CustomFunctionDefinition | undefined
  parseBody: (body: string) => AstNode
}

type ExactExpression = Scalar | ExactList

function rationalEntry(value: ExactExpression | undefined): ExactEntry {
  return isExactList(value) || (value && isRational(value)) ? value : undefined
}

/** Evaluate supported exact expressions before the standard numerical path. */
export function exactExpression(
  node: AstNode,
  variables: Record<string, unknown>,
  budget: ExecutionBudget,
  functions?: ExactFunctions,
): ExactExpression | undefined {
  const locals: Map<string, ExactExpression>[] = []
  const activeFunctions = new Set<CustomFunctionDefinition>()
  const localBinding = (name: string) => {
    for (let i = locals.length - 1; i >= 0; i--) {
      const value = locals[i].get(name)
      if (value) return value
    }
  }
  const visitScalar = (node: AstNode, depth: number) => {
    const value = visit(node, depth)
    return isExactList(value) ? undefined : value
  }
  const visit = (node: AstNode, depth: number): ExactExpression | undefined => {
    if (depth > 128) return
    budget.check()
    switch (node.type) {
      case "number":
        return node.literal === undefined ? fromBinding(node.value) : fromLiteral(node.literal)
      case "identifier": {
        const local = localBinding(node.name)
        if (local) return local
        if (overridesVariable(node, variables)) return
        const value = readBinding(variables, node.name)
        if (value === undefined) {
          if (node.name.toLowerCase() === "pi" || node.name === "π") return PI
          if (node.name === "e" || node.name === "E") return E
        }
        return Array.isArray(value)
          ? readExactList(value, budget)
          : fromBinding(value, readMetadata(variables, node.name))
      }
      case "array": {
        const entries: ExactEntry[] = []
        for (const element of node.elements) {
          const value = rationalEntry(visit(element, depth + 1))
          if (value === undefined) return
          entries.push(value)
        }
        return entries
      }
      case "index": {
        const source = visit(node.object, depth + 1)
        if (!isExactList(source)) return
        const index = visit(node.index, depth + 1)
        const pick = (value: ExactEntry | Scalar) => {
          if (
            !value ||
            isExactList(value) ||
            !isRational(value) ||
            value.denominator !== 1n ||
            value.numerator < 0n ||
            value.numerator >= BigInt(source.length)
          )
            return
          return source[Number(value.numerator)]
        }
        if (!isExactList(index)) return pick(index)
        const entries = index.map(pick)
        return entries.every((value) => value !== undefined) ? entries : undefined
      }
      case "unary": {
        if (node.op !== "+" && node.op !== "-") return
        const value = visit(node.expr, depth + 1)
        if (isExactList(value)) return node.op === "-" ? exactCollectionBinary("*", integer(-1n), value, budget) : value
        return value && node.op === "-" ? negateExact(value) : value
      }
      case "postfix": {
        if (node.op !== "%") return
        const value = visit(node.expr, depth + 1)
        if (isExactList(value)) return exactCollectionBinary("/", value, integer(100n), budget)
        return value && exactBinary("/", value, integer(100n))
      }
      case "binary": {
        if (!ARITHMETIC.has(node.op)) return
        const left = visit(node.left, depth + 1)
        if (!left) return
        const right = visit(node.right, depth + 1)
        if (!right) return
        if (isExactList(left) || isExactList(right)) {
          if (relativePercentOperand(node)) return
          return exactCollectionBinary(node.op, rationalEntry(left), rationalEntry(right), budget)
        }
        // The postfix visit already converted the percentage to a ratio.
        const operand = relativePercentOperand(node) ? exactBinary("*", left, right) : right
        return operand && exactBinary(node.op, left, operand)
      }
      case "call": {
        const name = builtinCallName(node.name)
        if (name === "if") {
          if (node.args.length < 2 || node.args.length > 3) return
          const condition = visitScalar(node.args[0], depth + 1)
          if (!condition) return
          const branch = node.args[signOfExact(condition) !== 0 ? 1 : 2]
          return branch && visit(branch, depth + 1)
        }
        const local = localBinding(node.name)
        const custom = functions?.lookup(node.name, local === undefined)
        if (custom && functions) {
          // Let the ordinary evaluator handle recursive and unsupported functions.
          if (activeFunctions.has(custom) || node.args.length !== custom.params.length) return
          const bindings = new Map<string, ExactExpression>()
          for (let i = 0; i < node.args.length; i++) {
            const argument = visit(node.args[i], depth + 1)
            if (!argument) return
            bindings.set(custom.params[i], argument)
          }
          activeFunctions.add(custom)
          locals.push(bindings)
          try {
            return visit(functions.parseBody(custom.body), depth + 1)
          } finally {
            locals.pop()
            activeFunctions.delete(custom)
          }
        }

        const bound = local ?? readBinding(variables, node.name)
        if (
          indexedSeriesVariable(
            name,
            node.args,
            (variable) => localBinding(variable) !== undefined || readBinding(variables, variable) !== undefined,
          )
        )
          return
        if (bound === undefined && EXACT_COLLECTION_FUNCTIONS.has(name)) {
          const args = node.args.map((arg) => rationalEntry(visit(arg, depth + 1)))
          if (args.every((value) => value !== undefined)) return exactCollectionCall(name, args, budget)
        }
        const multiplier = isExactList(local)
          ? undefined
          : (local ?? fromBinding(bound, readMetadata(variables, node.name)))
        const builtin = ["sqrt", "cbrt", "abs", "sin", "cos", "tan", "ln", "log", "exp"].includes(name)
        const binaryLog = name === "log" && node.args.length === 2 && bound === undefined
        if ((!binaryLog && node.args.length !== 1) || (!multiplier && (bound !== undefined || !builtin))) return
        const value = visitScalar(node.args[0], depth + 1)
        if (!value) return
        if (multiplier) return exactBinary("*", multiplier, value)
        switch (name) {
          case "abs":
            return signOfExact(value) < 0 ? negateExact(value) : value
          case "sqrt":
            return rootExact(value, 2)
          case "cbrt":
            return rootExact(value, 3)
          case "exp":
            return expExact(value)
          case "ln":
            return logExact(value)
          case "log": {
            const base = binaryLog ? visitScalar(node.args[1], depth + 1) : integer(10n)
            return base && logExact(value, base)
          }
          case "sin":
          case "cos":
          case "tan":
            return trigExact(name, value)
        }
        return
      }
      case "pipe": {
        const target = node.right
        if (target.type !== "call" && target.type !== "identifier") return
        const name = builtinCallName(target.name)
        if (!EXACT_COLLECTION_FUNCTIONS.has(name)) return
        const left = rationalEntry(visit(node.left, depth + 1))
        if (left === undefined || functions?.lookup(target.name, true)) return
        const rest = target.type === "call" ? target.args.map((arg) => rationalEntry(visit(arg, depth + 1))) : []
        if (rest.every((value) => value !== undefined)) return exactCollectionCall(name, [left, ...rest], budget)
        return
      }
      case "comparison": {
        let left = visitScalar(node.operands[0], depth + 1)
        if (!left) return
        for (let i = 0; i < node.operators.length; i++) {
          const right = visitScalar(node.operands[i + 1], depth + 1)
          if (!right) return
          const comparison = compareExact(node.operators[i], left, right)
          if (comparison === undefined) return
          if (!comparison) return integer(0n)
          left = right
        }
        return integer(1n)
      }
    }
  }
  return visit(node, 0)
}

function compareExact(op: string, a: Scalar, b: Scalar): boolean | undefined {
  if (isRational(a) && isRational(b)) return compareRationals(op, a, b)
  // Cancellation proves equality. Once e and logarithms are allowed,
  // different symbolic forms alone do not prove inequality.
  return compareRationals(op, integer(BigInt(signOfDifference(a, b))), integer(0n))
}

export function projectExact(value: Scalar): { value: number; exactInteger?: string; exact?: ExactValue } {
  if (isRational(value)) {
    const { fraction, ...numeric } = projectRational(value)
    return fraction ? { ...numeric, exact: { kind: "fraction", fraction } } : numeric
  }
  return {
    value: approximateSymbolic(value),
    exact: {
      kind: "symbolic",
      terms: value.terms.map((item) => ({ ...item, coefficient: encodeFraction(item.coefficient) })),
    },
  }
}

export function combineExact(
  op: string,
  left: unknown,
  right: unknown,
  leftExact?: ScalarMetadata,
  rightExact?: ScalarMetadata,
) {
  const a = fromBinding(left, leftExact)
  const b = fromBinding(right, rightExact)
  if (!a || !b) return
  const result = exactBinary(op, a, b)
  return result && projectExact(result)
}

export function combineExactLists(
  op: string,
  left: unknown,
  right: unknown,
  budget: ExecutionBudget,
  leftMetadata?: ScalarMetadata,
  rightMetadata?: ScalarMetadata,
): ExactList | undefined {
  if (!Array.isArray(left) && !Array.isArray(right)) return
  const a = Array.isArray(left) ? readExactList(left, budget) : fromBinding(left, leftMetadata)
  const b = Array.isArray(right) ? readExactList(right, budget) : fromBinding(right, rightMetadata)
  const result = exactCollectionBinary(op, rationalEntry(a), rationalEntry(b), budget)
  if (isExactList(result)) return result
}

/** A wide integer read as an ordinary number; every other value is unchanged. */
export function numericProjection(value: unknown): unknown {
  return isWideInteger(value) ? Number(value.digits) : value
}
