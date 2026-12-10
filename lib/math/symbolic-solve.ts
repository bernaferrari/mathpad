// Solving one equation for one variable by peeling inverse operations.

import type { AstNode } from "./parser"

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

// --- symbolicSolve ------------------------------------------------------------

function peelOnce(
  L: AstNode,
  R: AstNode,
  v: string,
): {
  L: AstNode
  R: AstNode
  note: string
  condition?: string
  principal?: true
  branch?: { L: AstNode; R: AstNode }
} | null {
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
    if (aHas && !bHas) return { L: a, R: bin("/", R, b), note: `Divide both sides by ${f(b)}` }
    if (bHas && !aHas) return { L: b, R: bin("/", R, a), note: `Divide both sides by ${f(a)}` }
    return null
  }
  if (L.type === "binary" && L.op === "/") {
    const { left: a, right: b } = L
    const aHas = dependsOn(a, v),
      bHas = dependsOn(b, v)
    if (aHas && !bHas) return { L: a, R: bin("*", R, b), note: `Multiply both sides by ${f(b)}` }
    if (bHas && !aHas) {
      const right = simplifyAst(R)
      if (right.type === "number" && right.value === 0)
        throw new Error("No solutions — a fraction can't equal zero unless its numerator is zero")
      const condition = right.type === "number" ? undefined : `${f(right)} ≠ 0`
      return { L: b, R: bin("/", a, R), note: `Invert both sides`, condition }
    }
    return null
  }
  if (L.type === "binary" && L.op === "^") {
    const { left: base, right: ex } = L
    if (dependsOn(base, v) && !dependsOn(ex, v)) {
      const exNum = ex.type === "number" ? ex.value : null
      const right = simplifyAst(R)
      if (exNum === 2) {
        if (right.type === "number" && right.value < 0) throw new Error("No real solutions — a square is nonnegative")
        if (right.type === "number" && right.value === 0)
          return { L: base, R: num(0), note: "Take the square root of both sides" }
        const condition = right.type === "number" ? undefined : `${f(right)} ≥ 0`
        return {
          L: base,
          R: call("sqrt", [R]),
          note: "Take the square root of both sides",
          condition,
          branch: { L: base, R: un("-", call("sqrt", [R])) },
        }
      }
      if (exNum === -1) {
        if (right.type === "number" && right.value === 0)
          throw new Error("No solutions — a reciprocal can't equal zero")
        const condition = right.type === "number" ? undefined : `${f(right)} ≠ 0`
        return { L: base, R: bin("/", num(1), R), note: "Invert both sides", condition }
      }
      if (exNum !== null && Number.isInteger(exNum) && exNum > 2) {
        const root = bin("^", R, bin("/", num(1), ex))
        if (exNum % 2 === 1) return { L: base, R: root, note: `Take the ${exNum}th root` }
        if (right.type === "number" && right.value < 0)
          throw new Error("No real solutions — an even power is nonnegative")
        if (right.type === "number" && right.value === 0)
          return { L: base, R: num(0), note: `Take the ${exNum}th root` }
        const condition = right.type === "number" ? undefined : `${f(right)} ≥ 0`
        return { L: base, R: root, note: `Take the ${exNum}th root`, condition, branch: { L: base, R: un("-", root) } }
      }
      // Check fractional even roots like x^0.5 or x^(1/2): real values are nonnegative.
      const reciprocal =
        exNum !== null && exNum > 0 && exNum < 1
          ? 1 / exNum
          : ex.type === "binary" && ex.op === "/" && isNum(ex.left, 1) && isNum(ex.right) && ex.right.value > 0
            ? ex.right.value
            : null
      if (
        reciprocal !== null &&
        Math.abs(reciprocal - Math.round(reciprocal)) < 1e-12 &&
        Math.round(reciprocal) % 2 === 0
      ) {
        if (right.type === "number" && right.value < 0)
          throw new Error("No real solutions — an even root is nonnegative")
        const condition = right.type === "number" ? undefined : `${f(right)} ≥ 0`
        return {
          L: base,
          R: bin("^", R, num(Math.round(reciprocal))),
          note: `Raise both sides to ${Math.round(reciprocal)}`,
          condition,
        }
      }
      return { L: base, R: bin("^", R, bin("/", num(1), ex)), note: `Raise both sides to 1/${f(ex)}` }
    }
    if (!dependsOn(base, v) && dependsOn(ex, v)) {
      const right = simplifyAst(R)
      if (right.type === "number" && right.value <= 0)
        throw new Error("No real solutions — an exponential is always positive")
      const condition = right.type === "number" ? undefined : `${f(right)} > 0`
      if (base.type === "identifier" && base.name === "e")
        return { L: ex, R: call("ln", [R]), note: "Take the natural log of both sides", condition }
      return { L: ex, R: bin("/", call("ln", [R]), call("ln", [base])), note: "Take the log of both sides", condition }
    }
    return null
  }
  if (L.type === "call" && L.args.length === 1 && dependsOn(L.args[0], v)) {
    const inner = L.args[0]
    switch (L.name.toLowerCase()) {
      case "sqrt": {
        const right = simplifyAst(R)
        if (right.type === "number" && right.value < 0)
          throw new Error("No real solutions — a square root is nonnegative")
        const condition = right.type === "number" ? undefined : `${f(right)} ≥ 0`
        return { L: inner, R: bin("^", R, num(2)), note: "Square both sides", condition }
      }
      case "cbrt":
        return { L: inner, R: bin("^", R, num(3)), note: "Cube both sides" }
      case "exp": {
        const right = simplifyAst(R)
        if (right.type === "number" && right.value <= 0)
          throw new Error("No real solutions — an exponential is always positive")
        const condition = right.type === "number" ? undefined : `${f(right)} > 0`
        return { L: inner, R: call("ln", [R]), note: "Take the natural log of both sides", condition }
      }
      case "ln":
        return { L: inner, R: call("exp", [R]), note: "Exponentiate both sides" }
      case "log":
        return { L: inner, R: bin("^", num(10), R), note: "Exponentiate both sides base 10" }
      case "sin":
        return {
          L: inner,
          R: call("asin", [R]),
          note: "Apply arcsin to both sides on the principal branch",
          principal: true,
          condition: `−1 ≤ ${f(R)} ≤ 1`,
        }
      case "cos":
        return {
          L: inner,
          R: call("acos", [R]),
          note: "Apply arccos to both sides on the principal branch",
          principal: true,
          condition: `−1 ≤ ${f(R)} ≤ 1`,
        }
      case "tan":
        return {
          L: inner,
          R: call("atan", [R]),
          note: "Apply arctan to both sides on the principal branch",
          principal: true,
        }
      case "abs": {
        const right = simplifyAst(R)
        if (right.type === "number" && right.value < 0)
          throw new Error("No real solutions — an absolute value is nonnegative")
        if (right.type === "number" && right.value === 0) return { L: inner, R: num(0), note: "Drop absolute value" }
        const condition = right.type === "number" ? undefined : `${f(right)} ≥ 0`
        return {
          L: inner,
          R,
          note: "Drop absolute value (positive branch)",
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

export function symbolicSolve(
  lhs: AstNode,
  rhs: AstNode,
  variable: string,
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

  // Case A: single-occurrence peeling
  const count = countOccurrences(L, variable)
  if (!dependsOn(R, variable) && count === 1) {
    type Branch = { L: AstNode; R: AstNode; steps: SymbolicStep[]; conditions: string[]; principal: boolean }
    let branches: Branch[] = [{ L, R, steps: [...steps], conditions: [], principal: false }]
    const done: Branch[] = []
    let branchError: unknown
    let guard = 0
    const MAX_SOLVE_BRANCHES = 64
    while (branches.length && guard++ < 40) {
      const next: Branch[] = []
      for (const b of branches) {
        if (b.L.type === "identifier" && b.L.name === variable) {
          done.push(b)
          continue
        }
        let step: ReturnType<typeof peelOnce>
        try {
          step = peelOnce(b.L, b.R, variable)
        } catch (err) {
          branchError ??= err
          continue
        }
        if (!step) {
          done.push(b)
          continue
        } // stuck — filtered below
        const note = step.condition ? `${step.note} only when ${step.condition}` : step.note
        const st: SymbolicStep = { expr: eqStr(step.L, step.R), note }
        const progress = {
          steps: [...b.steps, st],
          conditions: step.condition ? [...b.conditions, step.condition] : b.conditions,
          principal: b.principal || !!step.principal,
        }
        next.push({ ...progress, L: step.L, R: step.R })
        if (step.branch) next.push({ ...progress, ...step.branch })
        if (next.length + done.length > MAX_SOLVE_BRANCHES) {
          throw new Error("Equation has too many symbolic branches")
        }
      }
      branches = next
    }
    const solved = done.filter((b) => b.L.type === "identifier" && b.L.name === variable && !dependsOn(b.R, variable))
    if (solved.length) {
      const rawSolutions = solved.map((b) => simplifyAst(b.R))
      const solutions: AstNode[] = []
      for (const s of rawSolutions) {
        if (!solutions.some((existing) => sameAst(existing, s))) solutions.push(s)
      }
      const finalSteps = solved[0].steps
      finalSteps.push({ expr: solutions.map(fmt).join(", "), note: "Simplify" })
      const conditions = solved.map(({ conditions }) => conditions.join(" and "))
      const alternatives = [...new Set(conditions)]
      const required =
        alternatives.length === 1 && alternatives[0]
          ? `Valid only when ${alternatives[0]}`
          : alternatives.some(Boolean)
            ? "Check the conditions shown in the working"
            : ""
      const principal = solved.some((b) => b.principal) ? "Principal branch only" : ""
      const notice = [principal, required].filter(Boolean).join(". ")
      return { solutions, steps: dedupeSteps(finalSteps).slice(0, 10), ...(notice && { notice }) }
    }
    if (branchError && done.length === 0) throw branchError
  }

  // Case B/C: polynomial in variable via expand + collect
  const diff = simplifyAst(bin("-", lhs, rhs))
  for (const maxDeg of [1, 2]) {
    const coeffs = collectIn(diff, variable, maxDeg)
    if (!coeffs) continue
    // verify no higher-degree dependence sneaked through: reconstruct and compare degrees
    const highestDeg = Math.max(...coeffs.keys())
    if (highestDeg > maxDeg) continue
    if (maxDeg === 1 && coeffs.get(1) && !coeffs.get(2)) {
      const A = simplifyAst(coeffs.get(1)!),
        B = simplifyAst(coeffs.get(0) ?? num(0))
      if (isNum(A, 0)) continue
      const stepsOut: SymbolicStep[] = [
        ...steps,
        {
          expr: `${fmt(simplifyAst(bin("+", bin("*", A, ident(variable)), B)))} = 0`,
          note: `Collect terms in ${variable}`,
        },
      ]
      const sol = simplifyAst(bin("/", un("-", B), A))
      if (dependsOn(sol, variable)) return null
      stepsOut.push({ expr: `${variable} = ${fmt(sol)}`, note: "Divide by the coefficient" })
      return { solutions: [sol], steps: dedupeSteps(stepsOut).slice(0, 10) }
    }
    if (maxDeg === 2 && coeffs.get(2)) {
      const A = simplifyAst(coeffs.get(2)!),
        B = simplifyAst(coeffs.get(1) ?? num(0)),
        C = simplifyAst(coeffs.get(0) ?? num(0))
      if (isNum(A, 0)) continue
      const disc = bin("-", bin("^", B, num(2)), bin("*", bin("*", num(4), A), C))
      const mk = (sign: 1 | -1) =>
        simplifyAst(bin("/", bin(sign === 1 ? "+" : "-", un("-", B), call("sqrt", [disc])), bin("*", num(2), A)))
      const s1 = mk(1),
        s2 = mk(-1)
      if (dependsOn(s1, variable) || dependsOn(s2, variable)) return null
      const solutions = sameAst(s1, s2) ? [s1] : [s1, s2]
      const stepsOut: SymbolicStep[] = [
        ...steps,
        {
          expr: `${fmt(A)} * ${variable}^2 + ${fmt(B)} * ${variable} + ${fmt(C)} = 0`,
          note: `Collect terms in ${variable}`,
        },
        {
          expr: `${variable} = (-${fmt(B)} ± sqrt(${fmt(B)}^2 - 4 * ${fmt(A)} * ${fmt(C)})) / (2 * ${fmt(A)})`,
          note: "Apply quadratic formula",
        },
        { expr: solutions.map(fmt).join(", "), note: "Simplify" },
      ]
      return { solutions, steps: dedupeSteps(stepsOut).slice(0, 10) }
    }
  }
  return null
}

function countOccurrences(n: AstNode, v: string): number {
  switch (n.type) {
    case "identifier":
      return n.name === v ? 1 : 0
    case "binary":
    case "pipe":
      return countOccurrences(n.left, v) + countOccurrences(n.right, v)
    case "unary":
    case "postfix":
    case "convert":
      return countOccurrences(n.expr, v)
    case "call":
      return n.args.reduce((s, a) => s + countOccurrences(a, v), 0)
    case "member":
      return countOccurrences(n.object, v)
    case "index":
      return countOccurrences(n.object, v) + countOccurrences(n.index, v)
    case "comparison":
      return n.operands.reduce((s, o) => s + countOccurrences(o, v), 0)
    case "array":
      return n.elements.reduce((s, e) => s + countOccurrences(e, v), 0)
    case "object":
      return n.properties.reduce((s, p) => s + countOccurrences(p.value, v), 0)
    case "invocation":
      return countOccurrences(n.callee, v) + n.args.reduce((s, a) => s + countOccurrences(a, v), 0)
    default:
      return 0
  }
}

export function dedupeSteps(steps: SymbolicStep[]): SymbolicStep[] {
  const out: SymbolicStep[] = []
  for (const s of steps) if (!out.length || out[out.length - 1].expr !== s.expr) out.push(s)
  return out
}
