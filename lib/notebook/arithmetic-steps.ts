import type { Bindings } from "../math/bindings"
import { ExecutionBudget } from "../math/limits"
import { parseExpression, type AstNode } from "../math/parse"
import { builtinCallName, relativePercentOperand } from "../math/parser"
import {
  abs,
  divideRational,
  integer,
  multiplyRational,
  projectRational,
  rationalBinary,
  rationalRoot,
  reduce,
  type Rational,
} from "../math/rational"
import type { CustomFunctionDefinition, EvaluationResult } from "../math/types"
import { listSeparator } from "./locale"
import { atom, decimal, grouped, type Row } from "./work-values"

type Lookup = (name: string) => CustomFunctionDefinition | undefined
type Stage = Row & { precedence: number }
type Trace = { stages: Stage[]; value?: Rational; reduced?: boolean }

const operations: Record<string, [number, string]> = {
  "+": [1, "Add"],
  "-": [1, "Subtract"],
  "*": [2, "Multiply"],
  "/": [2, "Divide"],
  "^": [3, "Evaluate the power"],
}
const stage = (expression: string, note = "", precedence = 4): Stage => ({ expression, note, precedence })
const operand = (s: Stage, precedence: number) =>
  s.precedence < precedence ? `(${s.expression})` : grouped(s.expression)

function number(value: Rational, note = "") {
  if (value.denominator === 1n) return stage(String(value.numerator), note)
  const text = decimal(value)
  return text ? stage(text, note) : stage(`${value.numerator} / ${value.denominator}`, note, 2)
}

function finish(stages: Stage[], value: Rational | undefined, note: string): Trace {
  if (value) {
    const final = number(value, note)
    if (stages.at(-1)?.expression !== final.expression) {
      stages.push(final)
      return { stages, value, reduced: true }
    }
  }
  return { stages, value }
}

// Reduce independent branches together. A finished branch holds its value
// while its siblings continue through their own intermediate steps.
function combine(inputs: Trace[], render: (terms: Stage[], note: string) => Stage, budget: ExecutionBudget): Stage[] {
  const count = Math.max(1, ...inputs.map((t) => t.stages.length))
  const rows: Stage[] = []
  for (let i = 0; i < count; i++) {
    const current = inputs.map((t) => t.stages[i] ?? t.stages.at(-1)!)
    const notes = new Set(inputs.map((t) => t.stages[i]?.note).filter(Boolean))
    const row = render(current, notes.size > 1 ? "Simplify each part" : ([...notes][0] ?? ""))
    budget.check(row.expression.length)
    if (rows.at(-1)?.expression !== row.expression) rows.push(row)
  }
  return rows
}

function fractions(rows: Stage[], op: string, a: Rational, b: Rational) {
  if (a.denominator === 1n && b.denominator === 1n) return
  if (op === "*" || op === "/") {
    const n = op === "/" ? b.denominator : b.numerator
    const d = op === "/" ? b.numerator : b.denominator
    if (op === "/")
      rows.push(stage(`(${a.numerator} / ${a.denominator}) * (${n} / ${d})`, "Multiply by the reciprocal", 2))
    rows.push(
      stage(
        `(${a.numerator} * ${grouped(String(n))}) / (${a.denominator} * ${grouped(String(d))})`,
        "Multiply the numerators and denominators",
        2,
      ),
    )
    return
  }
  if (op !== "+" && op !== "-") return
  const common = reduce(a.denominator, b.denominator).numerator * b.denominator
  const left = a.numerator * (common / a.denominator),
    right = b.numerator * (common / b.denominator)
  if (a.denominator !== b.denominator)
    rows.push(stage(`${left} / ${common} ${op} ${grouped(String(right))} / ${common}`, "Use a common denominator", 1))
  rows.push(stage(`(${left} ${op} ${grouped(String(right))}) / ${common}`, "Combine the numerators", 2))
  const sum = op === "+" ? left + right : left - right
  rows.push(stage(`${sum} / ${common}`, "Keep the denominator", 2))
}

function binary(node: Extract<AstNode, { type: "binary" }>, left: Trace, right: Trace, budget: ExecutionBudget): Trace {
  const { op } = node
  const [precedence, note] = operations[op]
  const relative = relativePercentOperand(node)
  // Preserve written fractions until the common-denominator or reciprocal step.
  const writtenFraction = (part: AstNode) => part.type === "binary" && part.op === "/"
  const fractionPair = writtenFraction(node.left) && writtenFraction(node.right)
  if (fractionPair) {
    for (const trace of [left, right]) {
      if (trace.value && trace.value.denominator !== 1n && trace.reduced) trace.stages.pop()
    }
  }
  const rows = combine(
    [left, right],
    ([a, b], why) => {
      const x = operand(a, precedence + Number(op === "^"))
      let y = relative ? `${operand(b, 4)}%` : operand(b, precedence + 1)
      // If one side of a percentage sum simplifies first, "0.1 + 20%"
      // would change an absolute ratio into a relative adjustment.
      if (!relative && (op === "+" || op === "-") && b.expression.endsWith("%") && b.precedence === 4)
        y = `(${b.expression.slice(0, -1)} / 100)`
      return stage(op === "^" ? `${x}^${y}` : `${x} ${op} ${y}`, why, precedence)
    },
    budget,
  )
  const a = left.value,
    b = right.value
  if (!a || !b) return { stages: rows }
  if (relative) {
    const ratio = divideRational(b, integer(100n)),
      change = multiplyRational(a, ratio)
    const base = operand(number(a), 2),
      rate = operand(number(b), 4)
    rows.push(stage(`${base} ${op} (${base} * ${operand(number(ratio), 3)})`, `Divide ${rate} by 100`, 1))
    rows.push(stage(`${base} ${op} ${operand(number(change), 2)}`, `Find ${rate}% of ${base}`, 1))
    return finish(rows, rationalBinary(op, a, change), note)
  }
  if (op === "*" && node.left.type === "postfix" && node.left.op === "%" && node.right.type !== "postfix") {
    // Read "20% of 150" as the original amount times its decimal rate.
    const last = rows.at(-1)!
    last.expression = `${operand(number(b), 2)} * ${operand(number(a), 3)}`
  }
  if (fractionPair || ((op === "+" || op === "-") && (!decimal(a) || !decimal(b)))) fractions(rows, op, a, b)
  return finish(rows, rationalBinary(op, a, b), note)
}

function rootOrAbsolute(name: string, value: Rational) {
  if (name === "abs") return { ...value, numerator: abs(value.numerator) }
  if (name === "sqrt" || name === "cbrt") return rationalRoot(value, name === "sqrt" ? 2 : 3)
}

/**
 * Build equalities only from exact scalar operations. Never call the evaluator
 * or execute an arbitrary notebook function. The worker's result stays final.
 */
export function arithmeticSteps(root: AstNode, scope: Bindings, lookup: Lookup, result: EvaluationResult): Row[] {
  // Charge for each visited node, each definition expanded and the text
  // of every intermediate expression, including rows embedded by parents.
  const budget = new ExecutionBudget(65_536, Infinity)
  const active = new Set<CustomFunctionDefinition>()
  const locals = new Map<string, Rational>()
  function visit(node: AstNode): Trace | undefined {
    budget.check(64)
    if (node.type === "binary" && Object.hasOwn(operations, node.op)) {
      const left = visit(node.left)
      if (!left) return
      const right = visit(relativePercentOperand(node) ?? node.right)
      if (right) return binary(node, left, right, budget)
      return
    }
    if (node.type === "postfix" && node.op === "%") {
      const child = visit(node.expr)
      if (!child?.value) return
      const rows = combine([child], ([a], why) => stage(`${operand(a, 4)}%`, why), budget)
      return finish(rows, divideRational(child.value, integer(100n)), `Divide ${number(child.value).expression} by 100`)
    }
    if (node.type === "unary" && (node.op === "-" || node.op === "+")) {
      const child = visit(node.expr)
      if (!child?.value || node.op === "+") return child
      const rows = combine([child], ([a], why) => stage(`-${operand(a, 3)}`, why, 2), budget)
      return finish(rows, { ...child.value, numerator: -child.value.numerator }, "Change the sign")
    }
    if (node.type === "call") {
      const fn = lookup(node.name)
      const name = builtinCallName(node.name.toLowerCase())
      if (fn) {
        if (active.has(fn) || fn.body.includes("\n") || fn.params.length !== node.args.length) return
      } else if (
        !["sqrt", "cbrt", "abs", "sin", "cos", "tan", "ln", "log", "exp"].includes(name) ||
        node.args.length !== 1 ||
        Object.hasOwn(scope, node.name) ||
        locals.has(node.name)
      )
        return
      const args: Trace[] = []
      for (const arg of node.args) {
        const child = visit(arg)
        if (!child) return
        args.push(child)
      }
      const rows = combine(
        args,
        (terms, why) => stage(`${node.name}(${terms.map((t) => t.expression).join(listSeparator())})`, why),
        budget,
      )
      if (!fn) {
        const value = args[0].value
        return finish(
          rows,
          value && rootOrAbsolute(name, value),
          name === "abs" ? "Take the absolute value" : "Take the root",
        )
      }
      if (args.some((t) => !t.value)) return
      const outer = new Map(locals)
      fn.params.forEach((p, i) => locals.set(p, args[i].value!))
      active.add(fn)
      budget.check(fn.body.length)
      const body = visit(parseExpression(fn.body))
      active.delete(fn)
      locals.clear()
      outer.forEach((v, k) => locals.set(k, v))
      if (!body) return
      body.stages[0].note = `Use the definition of ${node.name}`
      return { stages: [...rows, ...body.stages], value: body.value }
    }
    const value = (node.type === "identifier" && locals.get(node.name)) || atom(node, scope)
    if (value) return { stages: [number(value)], value }
  }
  const trace = visit(root)
  if (!trace) return []
  if (trace.value && projectRational(trace.value).value !== result.value) return []
  // The source and final answer are already displayed by explainLine.
  return trace.stages.slice(1, trace.value ? -1 : undefined)
}
