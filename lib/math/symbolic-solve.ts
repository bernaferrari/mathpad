// Solving one equation for one variable by peeling inverse operations.

import type { AstNode } from "./parser"
import { oddRootPower } from "./operations"
import { ExecutionBudget, ExecutionLimitError } from "./limits"
import { exactExpression } from "./exact-scalar"
import { isExactList } from "./exact-collections"
import { signOfExact } from "./symbolic-scalar"

import { type SymbolicStep, dependsOn, fmt } from "./symbolic-calculus"
import {
  bin,
  buildTerm,
  call,
  expandAst,
  factorize,
  ident,
  isNum,
  num,
  sameAst,
  simplifyAst,
  sumTerms,
  un,
} from "./symbolic-core"

/** Only proven impossibilities may be dropped from a union of solution sets. */
class NoRealSolutions extends Error {}

interface Side {
  L: AstNode
  R: AstNode
  condition?: string
}
interface Inversion extends Side {
  note: string
  branch?: Side
  special?: string
  preparation?: SymbolicStep[]
}

/** A known zero invalidates the step. An unknown factor becomes a visible restriction. */
function nonzero(value: AstNode): string | undefined {
  const factor = simplifyAst(value)
  if (factor.type === "number") {
    if (factor.value === 0) throw new Error("Cannot isolate the variable by dividing by zero")
    return
  }
  if (factor.type === "identifier" && ["pi", "π", "e"].includes(factor.name)) return
  return `${fmt(factor)} ≠ 0`
}

function conditions(...terms: (string | undefined)[]) {
  return [...new Set(terms.filter(Boolean))].join(" and ") || undefined
}

/** A symbolic expression may have a provable sign without simplifying to a
 * literal. In particular, 1 - √2 is negative after following the second branch. */
function knownSign(source: AstNode, budget: ExecutionBudget) {
  const exact = exactExpression(source, {}, budget)
  if (exact && !isExactList(exact)) return signOfExact(exact)
  const simple = simplifyAst(source)
  return simple.type === "number" ? Math.sign(simple.value) : undefined
}

function exponentialDomain(result: AstNode, budget: ExecutionBudget) {
  const sign = knownSign(result, budget)
  if (sign !== undefined && sign <= 0)
    throw new NoRealSolutions("No real solutions — an exponential is always positive")
  return sign === undefined ? `${fmt(simplifyAst(result))} > 0` : undefined
}

/** Keep both possible signs. With a rational exponent in lowest terms,
 * a negative base is real precisely for an odd denominator. */
function parameterPower(base: AstNode, ex: AstNode, R: AstNode, budget: ExecutionBudget): Inversion {
  const n = fmt(ex),
    y = fmt(simplifyAst(R))
  const sign = knownSign(R, budget)
  if (sign === 0)
    return { L: base, R: num(0), note: "Only zero raised to a positive power gives zero", condition: `${n} > 0` }
  const inverse = bin("/", num(1), ex)
  const note = "Consider positive and negative bases separately"
  const odd = `${n} is odd or has odd numerator and denominator in lowest terms`
  const even = `${n} is nonzero with even numerator and odd denominator in lowest terms`
  if (sign === -1)
    return {
      L: base,
      R: un("-", bin("^", un("-", R), inverse)),
      condition: odd,
      note: "A negative result requires a negative base",
    }
  const special =
    knownSign(bin("-", R, num(1)), budget) === 0
      ? `When ${n} = 0, every value where ${fmt(base)} is defined works`
      : sign === undefined
        ? `When ${n} = 0, the equation reduces to 1 = ${y}`
        : undefined
  return {
    L: base,
    R: bin("^", R, inverse),
    note,
    condition: sign === 1 ? `${n} ≠ 0` : `(${y} > 0 and ${n} ≠ 0) or (${y} = 0 and ${n} > 0)`,
    branch: {
      L: base,
      R: un("-", bin("^", sign === 1 ? R : call("abs", [R]), inverse)),
      condition: sign === 1 ? even : `(${y} > 0 and ${even}) or (${y} < 0 and (${odd}))`,
    },
    special,
  }
}

/** Invert a real power using the same negative-base convention as evaluation. */
function invertPower(base: AstNode, exponent: AstNode, R: AstNode, budget: ExecutionBudget): Inversion {
  const ex = simplifyAst(exponent)
  if (ex.type !== "number") return parameterPower(base, ex, R, budget)
  const p = ex.value
  if (p === 0) throw new Error("A zeroth power is constant — it cannot determine the variable")
  const sign = knownSign(R, budget)
  const numerator = Number.isInteger(p) ? p : oddRootPower(p)?.numerator
  const twoBranches = numerator !== undefined && numerator % 2 === 0
  const nonnegative = numerator === undefined || twoBranches
  const restriction = nonnegative ? (p < 0 ? ">" : "≥") : p < 0 ? "≠" : undefined
  if (p < 0 && sign === 0) throw new NoRealSolutions("No real solutions — a negative power cannot equal zero")
  if (nonnegative && sign === -1) throw new NoRealSolutions("No real solutions — this power is nonnegative")
  const condition = restriction && sign === undefined ? `${fmt(simplifyAst(R))} ${restriction} 0` : undefined
  const root = p === 2 ? call("sqrt", [R]) : p === -1 ? bin("/", num(1), R) : bin("^", R, bin("/", num(1), exponent))
  const note =
    p === 2
      ? "Take the square root of both sides"
      : p === -1
        ? "Invert both sides"
        : `Raise both sides to 1/(${fmt(exponent)})`
  const branch = twoBranches && sign !== 0 ? { L: base, R: un("-", root) } : undefined
  return { L: base, R: root, note, condition, branch }
}

function periodicInverse(name: string, inner: AstNode, R: AstNode, index: string, budget: ExecutionBudget): Inversion {
  const pi = ident("pi"),
    k = ident(index)
  const range = name !== "tan"
  const upper = range ? knownSign(bin("-", R, num(1)), budget) : undefined
  const lower = range ? knownSign(bin("+", R, num(1)), budget) : undefined
  if (upper === 1 || lower === -1) throw new NoRealSolutions("No real solutions — sine and cosine range from −1 to 1")
  const condition = conditions(
    range && (lower === undefined || upper === undefined) ? `−1 ≤ ${fmt(R)} ≤ 1` : undefined,
    `${index} is any integer`,
  )
  const offset = bin("*", range ? bin("*", num(2), pi) : pi, k)
  const angle = call("a" + name, [R])
  const other = name === "sin" ? bin("-", pi, angle) : un("-", angle)
  return {
    L: inner,
    R: bin("+", angle, offset),
    condition,
    note: !range
      ? "Tangent repeats every π radians"
      : upper === 0 || lower === 0
        ? "Repeat the angle every full turn"
        : "Include both angles in each full turn",
    branch: range && upper !== 0 && lower !== 0 ? { L: inner, R: bin("+", other, offset) } : undefined,
  }
}

/** The zero-product rule needs each other factor to be defined at a root. */
function polynomialFactor(node: AstNode): boolean {
  if (node.type === "identifier" || node.type === "number") return true
  if (node.type === "unary") return (node.op === "-" || node.op === "+") && polynomialFactor(node.expr)
  if (node.type !== "binary") return false
  if (node.op === "^")
    return (
      node.right.type === "number" &&
      Number.isInteger(node.right.value) &&
      node.right.value >= 0 &&
      polynomialFactor(node.left)
    )
  return ["+", "-", "*"].includes(node.op) && polynomialFactor(node.left) && polynomialFactor(node.right)
}

function peelOnce(L: AstNode, R: AstNode, v: string, budget: ExecutionBudget, index: () => string): Inversion | null {
  const f = fmt
  const inL = dependsOn(L, v)
  if (!inL) return null
  if (L.type === "binary" && (L.op === "+" || L.op === "-")) {
    const { left: a, right: b, op } = L
    const aHas = dependsOn(a, v),
      bHas = dependsOn(b, v)
    if (aHas && !bHas) {
      if (op === "+") return { L: a, R: bin("-", R, b), note: `Subtract ${f(b)} from both sides` }
      return { L: a, R: bin("+", R, b), note: `Add ${f(b)} to both sides` }
    }
    if (bHas && !aHas) {
      if (op === "+") return { L: b, R: bin("-", R, a), note: `Subtract ${f(a)} from both sides` }
      // a - b = R with v in b: b = a - R
      return { L: b, R: bin("-", a, R), note: `Isolate the subtracted term` }
    }
    return null
  }
  if (L.type === "unary" && L.op === "-") return { L: L.expr, R: un("-", R), note: "Multiply both sides by -1" }
  if (L.type === "binary" && L.op === "*") {
    const { left: a, right: b } = L
    const aHas = dependsOn(a, v),
      bHas = dependsOn(b, v)
    if (aHas && bHas && isNum(simplifyAst(R), 0) && polynomialFactor(L))
      return { L: a, R: num(0), branch: { L: b, R: num(0) }, note: "Set each factor equal to zero" }
    if (aHas !== bHas) {
      const factor = aHas ? b : a
      return {
        L: aHas ? a : b,
        R: bin("/", R, factor),
        note: `Divide both sides by ${f(factor)}`,
        condition: nonzero(factor),
      }
    }
    return null
  }
  if (L.type === "binary" && L.op === "/") {
    const { left: a, right: b } = L
    const aHas = dependsOn(a, v),
      bHas = dependsOn(b, v)
    if (aHas && !bHas) return { L: a, R: bin("*", R, b), note: `Multiply both sides by ${f(b)}`, condition: nonzero(b) }
    if (bHas && !aHas) {
      const resultSign = knownSign(R, budget),
        numeratorSign = knownSign(a, budget)
      if (numeratorSign === 0 && resultSign !== undefined && resultSign !== 0)
        throw new NoRealSolutions("No solutions — a zero numerator cannot give a nonzero fraction")
      if (resultSign === 0 && numeratorSign !== undefined && numeratorSign !== 0)
        throw new NoRealSolutions("No solutions — a nonzero numerator cannot give a zero fraction")
      // a / b = R implies b = a / R only when both a and R are nonzero.
      const condition = conditions(numeratorSign ? undefined : nonzero(a), resultSign ? undefined : nonzero(R))
      return { L: b, R: bin("/", a, R), note: `Invert both sides`, condition }
    }
    return null
  }
  if (L.type === "binary" && L.op === "^") {
    const { left: base, right: ex } = L
    if (dependsOn(base, v) && !dependsOn(ex, v)) return invertPower(base, ex, R, budget)
    if (!dependsOn(base, v) && dependsOn(ex, v)) {
      const condition = exponentialDomain(R, budget)
      if (base.type === "identifier" && base.name === "e")
        return { L: ex, R: call("ln", [R]), note: "Take the natural log of both sides", condition }
      const value = simplifyAst(base)
      if (value.type === "number" && (value.value <= 0 || value.value === 1))
        throw new Error("To take logarithms, the base must be positive and different from 1")
      const validBase = value.type === "number" ? undefined : `${f(value)} > 0 and ${f(value)} ≠ 1`
      return {
        L: ex,
        R: bin("/", call("ln", [R]), call("ln", [base])),
        note: "Take the log of both sides",
        condition: conditions(condition, validBase),
      }
    }
    return null
  }
  if (L.type === "call" && L.args.length === 1 && dependsOn(L.args[0], v)) {
    const inner = L.args[0]
    switch (L.name.toLowerCase()) {
      case "sqrt": {
        const sign = knownSign(R, budget)
        if (sign === -1) throw new NoRealSolutions("No real solutions — a square root is nonnegative")
        const condition = sign === undefined ? `${f(simplifyAst(R))} ≥ 0` : undefined
        return { L: inner, R: bin("^", R, num(2)), note: "Square both sides", condition }
      }
      case "cbrt":
        return { L: inner, R: bin("^", R, num(3)), note: "Cube both sides" }
      case "exp": {
        const condition = exponentialDomain(R, budget)
        return { L: inner, R: call("ln", [R]), note: "Take the natural log of both sides", condition }
      }
      case "ln":
        return { L: inner, R: call("exp", [R]), note: "Exponentiate both sides" }
      case "log":
        return { L: inner, R: bin("^", num(10), R), note: "Exponentiate both sides base 10" }
      case "sin":
      case "cos":
      case "tan":
        return periodicInverse(L.name.toLowerCase(), inner, R, index(), budget)
      case "abs": {
        const sign = knownSign(R, budget)
        if (sign === -1) throw new NoRealSolutions("No real solutions — an absolute value is nonnegative")
        if (sign === 0) return { L: inner, R: num(0), note: "Drop absolute value" }
        const condition = sign === undefined ? `${f(simplifyAst(R))} ≥ 0` : undefined
        return {
          L: inner,
          R,
          note: "Drop absolute value",
          condition,
          branch: { L: inner, R: un("-", R) },
        }
      }
    }
  }
  return null
}

const eqStr = (L: AstNode, R: AstNode) => `${fmt(L)} = ${fmt(R)}`

/** Collect coefficients of v^k in expanded polynomial-ish AST; null if degree > maxDeg or non-polynomial in v. */
function collectIn(node: AstNode, v: string, maxDeg: number): Map<number, AstNode> | null {
  const expanded = expandAst(node)
  const out = new Map<number, AstNode[]>()
  const terms = sumTerms(expanded)
  for (const t of terms) {
    const fz = factorize(t.node)
    let deg = 0
    const rest: typeof fz.factors = new Map()
    for (const [k, fac] of fz.factors) {
      if (fac.base.type === "identifier" && fac.base.name === v) {
        if (!Number.isInteger(fac.exp) || fac.exp < 0 || fac.exp > maxDeg) return null
        deg = fac.exp
      } else if (dependsOn(fac.base, v)) return null
      else rest.set(k, fac)
    }
    let coefNode = buildTerm({ coef: fz.coef * t.sign, factors: rest }) ?? num(fz.coef * t.sign)
    if (fz.coef === 1 && rest.size === 0) coefNode = num(t.sign)
    const arr = out.get(deg) ?? []
    arr.push(coefNode)
    out.set(deg, arr)
  }
  const res = new Map<number, AstNode>()
  for (const [deg, arr] of out) {
    res.set(
      deg,
      arr.reduce((acc, n) => bin("+", acc, n)),
    )
  }
  return res
}

/** Cancelling x in x²/x does not restore x = 0 to the original domain. */
function denominatorConditions(lhs: AstNode, rhs: AstNode, budget: ExecutionBudget) {
  const restrictions = new Set<string>()
  function visit(node: AstNode) {
    budget.check()
    if (node.type === "binary") {
      visit(node.left)
      visit(node.right)
      if (node.op === "/") {
        const restriction = nonzero(node.right)
        if (restriction) restrictions.add(restriction)
      }
    } else if (node.type === "unary" || node.type === "postfix") visit(node.expr)
    else if (node.type === "call") node.args.forEach(visit)
  }
  visit(lhs)
  visit(rhs)
  return [...restrictions]
}

export function symbolicSolve(
  lhs: AstNode,
  rhs: AstNode,
  variable: string,
  budget = new ExecutionBudget(),
  reserved: (name: string) => boolean = () => false,
): { solutions: AstNode[]; steps: SymbolicStep[]; notice?: string } | null {
  const steps: SymbolicStep[] = []
  let L = lhs,
    R = rhs
  if (!dependsOn(L, variable) && dependsOn(R, variable)) {
    const tmp = L
    L = R
    R = tmp
    steps.push({ expr: eqStr(L, R), note: "Swap sides" })
  }
  if (!dependsOn(L, variable)) return null
  steps.push({ expr: eqStr(L, R), note: `Solve for ${variable}` })
  const domain = denominatorConditions(L, R, budget)

  // Every branch must finish, prove itself impossible, or fail the solve.
  // Returning a subset after an unsupported step or a limit would lose roots.
  type Branch = { L: AstNode; R: AstNode; steps: SymbolicStep[]; required: string[] }
  let pending: Branch[] = [{ L, R, steps, required: domain }]
  const done: Branch[] = []
  const exceptions = new Set<string>()
  let impossible: NoRealSolutions | undefined
  for (let depth = 0; pending.length; depth++) {
    if (depth > 40) throw new ExecutionLimitError("Equation exceeds the symbolic step limit")
    const next: Branch[] = []
    for (const b of pending) {
      budget.check()
      const rightHasTarget = dependsOn(b.R, variable)
      if (!rightHasTarget && b.L.type === "identifier" && b.L.name === variable) {
        done.push(b)
        continue
      }
      let step: Inversion | null
      try {
        const inverse = rightHasTarget
          ? null
          : peelOnce(b.L, b.R, variable, budget, () => freshIndex(lhs, rhs, b.R, budget, reserved))
        step = inverse ?? polynomialStep(b.L, b.R, variable, budget)
      } catch (error) {
        if (!(error instanceof NoRealSolutions)) throw error
        impossible = error
        continue
      }
      if (!step) {
        if (depth === 0) return null
        throw new Error("Could not solve every branch — try simplifying the equation")
      }
      if (step.special) exceptions.add(step.special)
      const prefix = step.preparation ? [...b.steps, ...step.preparation] : b.steps
      for (const side of step.branch ? [step, step.branch] : [step]) {
        const condition = side.condition ?? step.condition
        const required = condition ? [...b.required, condition] : b.required
        const note = condition ? `${step.note} only when ${condition}` : step.note
        const st = { expr: eqStr(side.L, side.R), note }
        budget.check(st.expr.length + st.note.length)
        next.push({ L: side.L, R: side.R, required, steps: [...prefix, st] })
      }
      if (next.length + done.length > 64) throw new ExecutionLimitError("Equation has too many symbolic branches")
    }
    pending = next
  }
  if (!done.length) throw impossible ?? new Error("No real solutions")
  const solutions: AstNode[] = []
  const requirements: Set<string>[] = []
  for (const b of done) {
    const value = simplifyAst(b.R)
    let index = solutions.findIndex((existing) => sameAst(existing, value))
    if (index < 0) {
      index = solutions.push(value) - 1
      requirements.push(new Set())
    }
    requirements[index].add(
      [...new Set(b.required)].map((rule) => (rule.includes(" or ") ? `(${rule})` : rule)).join(" and "),
    )
  }
  // Restrictions on repeated solutions are alternatives, not simultaneous
  // requirements. Keep them alongside the corresponding formula in the answer.
  const restrictions = requirements.map((options) => (options.has("") ? "" : [...options].join(" or ")))
  const common = new Set(restrictions).size === 1
  const notice = [
    ...(common
      ? [restrictions[0] ? `Valid only when ${restrictions[0]}` : ""]
      : restrictions.map((rule, i) => (rule ? `${variable} = ${fmt(solutions[i])} only when ${rule}` : ""))),
    ...exceptions,
  ]
    .filter(Boolean)
    .join(". ")
  const finalSteps = dedupeSteps([...new Set(done.flatMap((branch) => branch.steps))])
  finalSteps.push({
    expr: solutions.map(fmt).join(", "),
    note: solutions.length > 1 ? "Combine solutions" : "Simplify",
  })
  return { solutions, steps: finalSteps, ...(notice && { notice }) }
}

function freshIndex(
  lhs: AstNode,
  rhs: AstNode,
  current: AstNode,
  budget: ExecutionBudget,
  reserved: (name: string) => boolean,
) {
  for (let i = 0; i <= 256; i++) {
    budget.check()
    const name = i === 0 ? "k" : `k${i}`
    if (!reserved(name) && ![lhs, rhs, current].some((node) => dependsOn(node, name))) return name
  }
  throw new ExecutionLimitError("No free integer parameter for this equation")
}

/** Solve a polynomial in x or x^d. Returning the power to the normal
 * inversion loop gives each quadratic root its own real-domain check. */
function polynomialStep(lhs: AstNode, rhs: AstNode, variable: string, budget: ExecutionBudget): Inversion | null {
  const diff = simplifyAst(bin("-", lhs, rhs))
  const coefficients = collectIn(diff, variable, 64)
  if (!coefficients) return null
  for (const [degree, coefficient] of coefficients) {
    const reduced = simplifyAst(coefficient)
    if (isNum(reduced, 0)) coefficients.delete(degree)
    else coefficients.set(degree, reduced)
  }
  const degrees = [...coefficients.keys()].filter((d) => d > 0).sort((a, b) => a - b)
  if (!degrees.length) return null
  const [d, highest] = degrees
  const x = ident(variable)
  const power = d === 1 ? x : bin("^", x, num(d))
  const preparation = [{ expr: eqStr(diff, num(0)), note: `Collect terms in ${variable}` }]
  const B = coefficients.get(d)!,
    C = coefficients.get(0) ?? num(0)
  if (degrees.length === 1) {
    const sol = simplifyAst(bin("/", un("-", C), B))
    return { L: power, R: sol, preparation, note: "Divide by the coefficient", condition: nonzero(B) }
  }
  if (!coefficients.has(0) && polynomialFactor(diff)) {
    let other: AstNode = B
    for (const degree of degrees.slice(1)) {
      const factor = degree - d === 1 ? x : bin("^", x, num(degree - d))
      other = bin("+", other, bin("*", coefficients.get(degree)!, factor))
    }
    return {
      L: x,
      R: num(0),
      branch: { L: other, R: num(0) },
      note: `Factor out ${fmt(power)} and set each factor equal to zero`,
    }
  }
  if (degrees.length !== 2 || highest !== 2 * d) return null
  const A = coefficients.get(highest)!
  const disc = expandAst(bin("-", bin("^", B, num(2)), bin("*", bin("*", num(4), A), C)))
  const sign = knownSign(disc, budget)
  if (sign === -1) throw new NoRealSolutions("No real solutions — the discriminant is negative")
  const condition = conditions(nonzero(A), sign === undefined ? `${fmt(disc)} ≥ 0` : undefined)
  const mk = (op: string) => bin("/", bin(op, un("-", B), call("sqrt", [disc])), bin("*", num(2), A))
  preparation.push({ expr: `Δ = ${fmt(disc)}`, note: "Find the discriminant" })
  preparation.push({ expr: `${fmt(power)} = (−(${fmt(B)}) ± √Δ) / (2 × (${fmt(A)}))`, note: "Apply quadratic formula" })
  return {
    L: power,
    R: mk("+"),
    branch: sign === 0 ? undefined : { L: power, R: mk("-") },
    note: sign === 0 ? "Use the repeated root" : "Evaluate each sign",
    condition,
    preparation,
  }
}

export function dedupeSteps(steps: SymbolicStep[]): SymbolicStep[] {
  const out: SymbolicStep[] = []
  for (const s of steps) if (!out.length || out[out.length - 1].expr !== s.expr) out.push(s)
  return out
}
