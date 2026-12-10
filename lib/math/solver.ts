import { opaqueNumber } from "./numeric-recipe"
import { applyVariableChange, childBindings, readBinding } from "./bindings"
import { LinearAlgebra } from "../matrix"
import { exactQuadraticDiscriminant, isLiteralZeroPolynomial, literalPolynomialCoefficients } from "./polynomial"
import { formatSymbolicAst } from "./symbolic-algebra"
import { builtinCallName, tokenize, type AstNode } from "./parser"
import { polynomialCoefficients, linearCoefficients } from "./polynomial"
import { ExecutionBudget, ExecutionLimitError } from "./limits"
import { assertFiniteValue as checkFinite } from "./values"
import type { Bindings, Complex, CustomFunctions, ExecutionContext, Quantity } from "./types"

interface SolverRuntime {
  parseExpression: (source: string) => AstNode
  evaluateAst: (node: AstNode, context: ExecutionContext) => unknown
  evalBinary: (operator: string, left: unknown, right: unknown) => unknown
  isQuantity: (value: unknown) => value is Quantity
  complex: (re: number, im: number) => Complex
  isComplex: (value: unknown) => value is Complex
  knownIdentifier: (name: string) => boolean
  unitIdentifier: (name: string) => boolean
}

// --- Equation solving --------------------------------------------------------

/** Index of the single top-level `=` (not ==, !=, <=, >=, =>) or -1. */
export function findEquationSign(s: string): number {
  let found = -1
  let quote: string | null = null
  let depth = 0
  for (let k = 0; k < s.length; k++) {
    const ch = s[k]
    if (quote) {
      if (ch === "\\") k++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === "#" || (ch === "/" && s[k + 1] === "/")) {
      while (k < s.length && s[k] !== "\n") k++
      continue
    }
    if (ch === '"' || ch === "'") quote = ch
    else if (ch === "(" || ch === "[" || ch === "{") depth++
    else if (ch === ")" || ch === "]" || ch === "}") depth--
    else if (ch === "=" && depth === 0) {
      const prev = s[k - 1],
        nxt = s[k + 1]
      if (nxt === "=" || nxt === ">" || prev === "=" || prev === "!" || prev === "<" || prev === ">") continue
      if (found !== -1) return -2 // more than one
      found = k
    }
  }
  return found
}

export function createSolver({
  parseExpression,
  evaluateAst,
  evalBinary,
  isQuantity,
  isComplex,
  complex,
  knownIdentifier,
  unitIdentifier,
}: SolverRuntime) {
  function unknownsIn(src: string, vars: Bindings, funcs: CustomFunctions | undefined): string[] {
    const tokens = tokenize(src)
    const out = new Set<string>()
    tokens.forEach((t, k) => {
      if (t.type !== "identifier") return
      const v = t.value!
      if (tokens[k + 1]?.type === "lparen" && (knownIdentifier(v) || funcs?.[v.toLowerCase()])) return // function call
      if (readBinding(vars, v) !== undefined) return
      if (knownIdentifier(v) || funcs?.[v.toLowerCase()]) return
      out.add(v)
    })
    return [...out]
  }

  function unknownsInNode(node: AstNode, target: string): boolean {
    if (node.type === "identifier") return node.name === target
    return Object.values(node).some((value) => {
      if (Array.isArray(value))
        return value.some((child) => child && typeof child === "object" && unknownsInNode(child, target))
      return value && typeof value === "object" && unknownsInNode(value, target)
    })
  }

  /** Degree of `node` as a polynomial in `name`, or null when it isn't one. */
  function polynomialDegree(node: AstNode, name: string): number | null {
    switch (node.type) {
      case "number":
        return 0
      case "identifier":
        return node.name === name ? 1 : 0
      case "unary":
        return node.op === "-" || node.op === "+" ? polynomialDegree(node.expr, name) : null
      case "binary": {
        const left = polynomialDegree(node.left, name)
        if (left === null) return null
        if (node.op === "^") {
          if (node.right.type !== "number" || !Number.isInteger(node.right.value) || node.right.value < 0)
            return left === 0 && !unknownsInNode(node.right, name) ? 0 : null
          return left * node.right.value
        }
        const right = polynomialDegree(node.right, name)
        if (right === null) return null
        if (node.op === "+" || node.op === "-") return Math.max(left, right)
        if (node.op === "*") return left + right
        if (node.op === "/") return right === 0 ? left : null
        return null
      }
      default:
        return unknownsInNode(node, name) ? null : 0
    }
  }

  function cleanRoot(r: number, residual?: (x: number) => number): number {
    const rounded = Math.round(r)
    if (rounded !== 0 && Math.abs(r - rounded) < 1e-12 * Math.abs(r)) {
      if (!residual) return rounded
      const fRound = Math.abs(residual(rounded))
      const fRaw = Math.abs(residual(r))
      if (Number.isFinite(fRound) && (!Number.isFinite(fRaw) || fRound <= fRaw)) return rounded
    }
    const snapped = Number(r.toPrecision(12))
    if (residual) {
      const fSnap = Math.abs(residual(snapped))
      const fRaw = Math.abs(residual(r))
      if (Number.isFinite(fRaw) && (!Number.isFinite(fSnap) || fSnap > fRaw * 100 + 1e-15)) return r
    }
    return snapped
  }

  /**
   * Solve `lhs = rhs` for one unknown. Exact for linear/quadratic equations,
   * numeric (bracketing + bisection) otherwise. Throws when there's no real
   * solution or the equation isn't solvable in one unknown.
   */
  function solveForRoots(
    eq: string,
    vars: Bindings,
    funcs: CustomFunctions | undefined,
    explicitTarget?: string,
    guess?: number,
    budget = new ExecutionBudget(),
  ):
    | { name: string; identity: string }
    | { roots: (number | Complex)[]; name: string; numerical?: true; completeSearch?: true; periodic?: string } {
    const pos = findEquationSign(eq)
    if (pos < 0) throw new Error(`"${eq}" isn't an equation — it needs exactly one "="`)
    const lhsSrc = eq.slice(0, pos),
      rhsSrc = eq.slice(pos + 1)
    if (!lhsSrc.trim() || !rhsSrc.trim()) throw new Error("The equation needs something on both sides of =")

    let target = explicitTarget
    if (!target) {
      const allNames = [...new Set([...unknownsIn(lhsSrc, {}, funcs), ...unknownsIn(rhsSrc, {}, funcs)])]
      const unknowns = allNames.includes("x") ? ["x"] : allNames.filter((n) => readBinding(vars, n) === undefined)
      if (!unknowns.length && allNames.length === 1) unknowns.push(allNames[0])
      if (!unknowns.length) {
        // Compact coefficient notation can name a variable that is also a unit.
        const tokens = tokenize(eq)
        const compactNames = new Set(
          tokens.flatMap((token, i) =>
            token.type === "identifier" &&
            !token.spaced &&
            tokens[i - 1]?.type === "number" &&
            unitIdentifier(token.value!) &&
            readBinding(vars, token.value!) === undefined
              ? [token.value!]
              : [],
          ),
        )
        if (compactNames.size === 1) unknowns.push(...compactNames)
      }
      if (unknowns.length === 0) throw new Error("The equation has no unknown to solve for")
      if (unknowns.length > 1) throw new Error(`Can only solve for one unknown (found ${unknowns.join(", ")})`)
      target = unknowns[0]
    }
    // `solve(f(x) = 0)` with `f(x) = x^2 - 5x + 6` defined above: solve the
    // body itself, so the exact polynomial path applies.
    const inline = (node: AstNode, depth = 0): AstNode => {
      if (depth > 8) return node
      if (node.type === "call") {
        const fn = funcs?.[node.name] ?? funcs?.[node.name.toLowerCase()]
        const args = node.args.map((arg) => inline(arg, depth + 1))
        if (
          fn &&
          Array.isArray(fn.params) &&
          fn.params.length === args.length &&
          typeof fn.body === "string" &&
          !fn.body.includes("\n")
        ) {
          try {
            const params: string[] = fn.params
            const substitute = (n: AstNode): AstNode => {
              if (n.type === "identifier") {
                const at = params.indexOf(n.name)
                return at >= 0 ? args[at] : n
              }
              const copy: Record<string, unknown> = { ...n }
              for (const [key, value] of Object.entries(n)) {
                if (Array.isArray(value))
                  copy[key] = value.map((v) => (v && typeof v === "object" ? substitute(v as AstNode) : v))
                else if (value && typeof value === "object") copy[key] = substitute(value as AstNode)
              }
              return copy as AstNode
            }
            return inline(substitute(parseExpression(fn.body)), depth + 1)
          } catch {
            /* keep the call */
          }
        }
        return { ...node, args }
      }
      if (node.type === "binary")
        return { ...node, left: inline(node.left, depth + 1), right: inline(node.right, depth + 1) }
      if (node.type === "unary") return { ...node, expr: inline(node.expr, depth + 1) }
      return node
    }
    const lhs = inline(parseExpression(lhsSrc)),
      rhs = inline(parseExpression(rhsSrc))
    const baseCtx: ExecutionContext = {
      variables: vars ?? Object.create(null),
      customFunctions: funcs,
      budget,
      evaluateAst,
      opsCount: 0,
      startTime: Date.now(),
      depth: 0,
    }
    const name = target
    const ctx = { ...baseCtx, variables: childBindings(baseCtx.variables, [], []) }
    const f = (x: number): number => {
      applyVariableChange(ctx.variables, [name, x, opaqueNumber])
      const l = evaluateAst(lhs, ctx),
        r = evaluateAst(rhs, ctx)
      if (isComplex(l) || isComplex(r)) {
        if ((isComplex(l) && l.im !== 0) || (isComplex(r) && r.im !== 0)) return NaN
      }
      const realLeft = isComplex(l) ? l.re : l
      const realRight = isComplex(r) ? r.re : r
      if (![realLeft, realRight].every((value) => typeof value === "number" || isQuantity(value)))
        throw new Error("solve works with plain numbers")
      const d = evalBinary("-", realLeft, realRight)
      if (isQuantity(d)) return d.val
      if (typeof d !== "number") throw new Error("solve works with plain numbers")
      return d
    }
    const safe = (x: number): number => {
      budget.check()
      try {
        return f(x)
      } catch (e: unknown) {
        if (
          e instanceof ExecutionLimitError ||
          /plain numbers|Undefined variable|Unknown function/.test(e instanceof Error ? e.message : "")
        )
          throw e
        return NaN
      }
    }
    const constant = (node: AstNode): number | null => {
      if (unknownsInNode(node, name)) return null
      try {
        const v = evaluateAst(node, baseCtx)
        return typeof v === "number" && Number.isFinite(v) ? v : null
      } catch (error) {
        if (error instanceof ExecutionLimitError) throw error
        return null
      }
    }
    const rightConstant = constant(rhs)
    if (lhs.type === "binary" && lhs.op === "^" && rightConstant === 0) {
      const power = constant(lhs.right)
      if (power !== null && power > 0) {
        const coefficients = polynomialCoefficients(lhs.left, name, constant)
        if (coefficients?.length === 2 && coefficients[1] !== 0)
          return { roots: [-coefficients[0] / coefficients[1] || 0], name }
      }
    }
    if (
      lhs.type === "call" &&
      lhs.args.length === 1 &&
      rightConstant !== null &&
      lhs.args[0].type === "identifier" &&
      lhs.args[0].name === name &&
      !funcs?.[lhs.name.toLowerCase()] &&
      !funcs?.[lhs.name] &&
      readBinding(vars, lhs.name) === undefined
    ) {
      const functionName = builtinCallName(lhs.name)
      if (
        (functionName === "asin" && Math.abs(rightConstant) > Math.PI / 2) ||
        (functionName === "acos" && (rightConstant < 0 || rightConstant > Math.PI)) ||
        (functionName === "atan" && Math.abs(rightConstant) >= Math.PI / 2) ||
        (functionName === "sqrt" && rightConstant < 0) ||
        (functionName === "exp" && rightConstant <= 0) ||
        (["sin", "cos"].includes(functionName) && Math.abs(rightConstant) > 1)
      )
        throw new Error("No real solutions")
      const inverse: Record<string, (x: number) => number> = {
        ln: Math.exp,
        log: (x) => 10 ** x,
        exp: Math.log,
        asin: Math.sin,
        acos: Math.cos,
        atan: Math.tan,
        sqrt: (x) => x * x,
      }
      const invert = inverse[functionName]
      if (invert && (functionName !== "exp" || rightConstant > 0)) {
        const root = invert(rightConstant)
        if (Number.isFinite(root) && Math.abs(safe(root)) <= 1e-10 * Math.max(1, Math.abs(rightConstant)))
          return { roots: [root], name }
      }
    }

    // Clearing a denominator can prove an identity, but the original
    // denominator still defines which real inputs are allowed.
    for (const [side, other] of [
      [lhs, rhs],
      [rhs, lhs],
    ]) {
      if (side.type !== "binary" || side.op !== "/" || !unknownsInNode(side.right, name)) continue
      const product: AstNode = { type: "binary", op: "*", left: side.right, right: other }
      const residual: AstNode = { type: "binary", op: "-", left: side.left, right: product }
      if (!isLiteralZeroPolynomial(residual, name)) continue
      if (isLiteralZeroPolynomial(side.right, name)) throw new Error("No solution — the denominator is always zero")
      return { name, identity: `Every real value of ${name} is a solution where ${formatSymbolicAst(side.right)} ≠ 0` }
    }

    // 1) Derive polynomial coefficients from syntax; sampling can mistake oscillations for constants.
    const residual: AstNode = { type: "binary", op: "-", left: lhs, right: rhs }
    const coefficients =
      literalPolynomialCoefficients(residual, target) ??
      polynomialCoefficients(residual, target, (node) => {
        try {
          const value = evaluateAst(node, baseCtx)
          return typeof value === "number" ? value : null
        } catch (error) {
          if (error instanceof ExecutionLimitError) throw error
          return null
        }
      })
    if (coefficients) {
      const [rawC = 0, rawB = 0, rawA = 0] = coefficients
      if (rawA === 0) {
        if (rawB === 0) {
          if (rawC === 0) throw new Error(`Every value of ${name} is a solution`)
          throw new Error("No solution — the two sides can never be equal")
        }
        const root = -rawC / rawB
        if (!Number.isFinite(root) || (root === 0 && rawC !== 0))
          throw new Error("The solution is outside the representable numeric range")
        return { roots: [root === 0 ? 0 : root], name }
      }
      if (rawB === 0) {
        if (rawC === 0) return { roots: [0], name }
        // Taking square roots first avoids overflowing or underflowing c/a.
        const magnitude = Math.sqrt(Math.abs(rawC)) / Math.sqrt(Math.abs(rawA))
        if (!Number.isFinite(magnitude) || magnitude === 0)
          throw new Error("The solutions are outside the representable numeric range")
        if (Math.sign(rawA) === Math.sign(rawC))
          return { roots: [complex(0, -cleanRoot(magnitude)), complex(0, cleanRoot(magnitude))], name }
        const roots = [-cleanRoot(magnitude, safe), cleanRoot(magnitude, safe)]
        if (guess !== undefined) {
          roots.sort((a, b) => Math.abs(a - guess) - Math.abs(b - guess))
          return { roots: [roots[0]], name }
        }
        return { roots, name }
      }
      const coefficientScale = Math.max(...coefficients.map(Math.abs)) || 1
      const scaled = coefficients.map((v) => v / coefficientScale)
      if (scaled.some((value, i) => value === 0 && coefficients[i] !== 0))
        throw new Error("The coefficient scales exceed numeric precision — rescale the equation")
      const [c = 0, b = 0, a = 0] = scaled
      const approximateDisc = b * b - 4 * a * c
      const disc =
        Math.abs(approximateDisc) <= 8 * Number.EPSILON * (b * b + Math.abs(4 * a * c))
          ? (exactQuadraticDiscriminant(lhs, rhs, name, coefficientScale) ?? approximateDisc)
          : approximateDisc
      if (disc === 0) return { roots: [cleanRoot(-b / (2 * a), safe)], name }
      if (disc < 0) {
        const re = cleanRoot(-b / (2 * a)),
          im = cleanRoot(Math.sqrt(-disc) / (2 * Math.abs(a)))
        return { roots: [complex(re, -im), complex(re, im)], name }
      }
      const sq = Math.sqrt(disc)
      const qv = -(b + (b >= 0 ? sq : -sq)) / 2
      const rawRoots = [qv / a, c / qv].sort((x, y) => x - y)
      if (rawRoots[0] === rawRoots[1]) throw new Error("The roots are too close to distinguish at this precision")
      const rounded = rawRoots.map((r) => cleanRoot(r, safe))
      const roots = rounded[0] === rounded[1] ? rawRoots : rounded
      if (guess !== undefined) {
        const nearest = Math.abs(rawRoots[0] - guess) <= Math.abs(rawRoots[1] - guess) ? 0 : 1
        return { roots: [roots[nearest]], name }
      }
      return { roots, name }
    }

    // 1.5) Periodic trig equations: sin/cos/tan(a*x + b) = c with linear argument.
    {
      let trigResult: { roots: number[]; periodic?: string } | null = null
      for (const [side, other] of [
        [lhs, rhs],
        [rhs, lhs],
      ] as const) {
        if (trigResult) break
        if (side.type !== "call" || side.args.length !== 1) continue
        const fn = side.name.toLowerCase()
        if (!["sin", "cos", "tan"].includes(fn) || funcs?.[fn] || funcs?.[side.name]) continue
        const c = constant(other)
        if (c === null) continue
        if ((fn === "sin" || fn === "cos") && Math.abs(c) > 1) throw new Error("No real solutions")
        const linear = polynomialCoefficients(side.args[0], name, constant)
        if (!linear || linear.length !== 2 || linear[1] === 0) continue
        const [bCoeff, aCoeff] = linear
        const norm = (t: number) => ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
        let angles: number[]
        if (fn === "sin") {
          const t1 = Math.asin(c)
          angles = [norm(t1), norm(Math.PI - t1)]
        } else if (fn === "cos") {
          const t1 = Math.acos(c)
          angles = [norm(t1), norm(2 * Math.PI - t1)]
        } else {
          const t1 = Math.atan(c)
          angles = [norm(t1), norm(t1 + Math.PI)]
        }
        const unique: number[] = []
        for (const t of angles)
          if (
            !unique.some(
              (u) =>
                Math.abs(u - t) < 1e-12 ||
                Math.abs(u - t - 2 * Math.PI) < 1e-12 ||
                Math.abs(u - t + 2 * Math.PI) < 1e-12,
            )
          )
            unique.push(t)
        if (guess !== undefined) {
          let best: number | null = null
          for (const theta of unique) {
            const k = Math.round((aCoeff * guess + bCoeff - theta) / (2 * Math.PI))
            const x = (theta + 2 * Math.PI * k - bCoeff) / aCoeff
            if (best === null || Math.abs(x - guess) < Math.abs(best - guess)) best = x
          }
          return { roots: [cleanRoot(best!)], name }
        }
        const angularPeriod = fn === "tan" ? Math.PI : 2 * Math.PI
        const period = angularPeriod / Math.abs(aCoeff)
        const inPeriod = new Set<number>()
        for (const theta of unique) {
          // x = (theta + angularPeriod*k - b)/a normalized into [0, period)
          const x0 = (theta - bCoeff) / aCoeff
          const wrapped = ((x0 % period) + period) % period
          const eps = 1e-14 * Math.max(1, period)
          const nearZero = wrapped === period || Math.abs(wrapped) < eps || Math.abs(wrapped - period) < eps
          const cleaned = cleanRoot(nearZero ? 0 : wrapped)
          inPeriod.add(cleaned)
        }
        const roots = [...inPeriod].sort((p, q2) => p - q2)
        const periodic = aCoeff === 1 ? (fn === "tan" ? "periodic (+ πk)" : "periodic (+ 2πk)") : "periodic"
        trigResult = { roots, periodic }
        break
      }
      if (trigResult) return { roots: trigResult.roots, name, periodic: trigResult.periodic }
    }

    // 2) Numeric root finding
    const isRoot = (x: number, y = safe(x)) => {
      if (!Number.isFinite(y)) return false
      // Near a continuous zero the neighboring residuals shrink as the probe
      // closes in. A jump or pole does not pass this check.
      const span = 1e-5 * Math.max(1, Math.abs(x))
      const innerLeft = safe(x - span / 16),
        innerRight = safe(x + span / 16)
      if (y === 0) {
        // An isolated zero has a nonzero sample on each side within the domain.
        // Underflow can turn an entire interval into zeros, even for exp(x).
        return innerLeft !== 0 && innerRight !== 0 && (Number.isFinite(innerLeft) || Number.isFinite(innerRight))
      }
      if (!Number.isFinite(innerLeft) || !Number.isFinite(innerRight) || Math.sign(innerLeft) === Math.sign(innerRight))
        return false
      const outer = Math.max(Math.abs(safe(x - span)), Math.abs(safe(x + span)))
      const inner = Math.max(Math.abs(innerLeft), Math.abs(innerRight))
      return Number.isFinite(outer) && outer > 0 && inner < outer / 2 && Math.abs(y) <= outer * 1e-4
    }
    const isTangentRoot = (x: number, y: number): boolean => {
      if (!Number.isFinite(y)) return false
      if (y === 0) return isRoot(x, y)
      const span = 1e-5 * Math.max(1, Math.abs(x))
      const innerLeft = safe(x - span / 16),
        innerRight = safe(x + span / 16)
      const outerLeft = safe(x - span),
        outerRight = safe(x + span)
      if (![innerLeft, innerRight, outerLeft, outerRight].every(Number.isFinite)) return false
      const inner = Math.max(Math.abs(innerLeft), Math.abs(innerRight))
      const outer = Math.max(Math.abs(outerLeft), Math.abs(outerRight))
      if (inner <= 0 || outer <= 0 || inner >= outer / 4) return false
      // A genuine quadratic tangency at an inexact float x has residual
      // O(|f''(x)| * (EPSILON * |x|)^2); strictly nonzero minima like
      // x^4 + 1e-30 = 0 (x = 0) or (x - 1)^2 + 1e-20 = 0 stay rejected.
      const curvature = Math.abs(outerLeft + outerRight - 2 * y) / (span * span)
      const roundoffFloor = 64 * curvature * (Number.EPSILON * Math.abs(x)) ** 2
      return Math.abs(y) <= roundoffFloor && Math.abs(y) <= inner * 1e-8
    }
    const bisect = (lo: number, hi: number, flo: number): number | null => {
      for (let k = 0; k < 200; k++) {
        const mid = (lo + hi) / 2
        const fm = safe(mid)
        if (!Number.isFinite(fm)) return null
        if (fm === 0 || hi - lo <= 1e-15 * Math.max(1, Math.abs(mid))) {
          lo = hi = mid
          break
        }
        if (Math.sign(fm) === Math.sign(flo)) {
          lo = mid
          flo = fm
        } else hi = mid
      }
      const r = (lo + hi) / 2
      // reject sign changes across poles (e.g. 1/x, tan)
      const fr = safe(r)
      if (!isRoot(r, fr)) return null
      return r
    }

    if (guess !== undefined) {
      // Secant from the guess, verified
      let x0 = guess,
        x1 = guess + (Math.abs(guess) > 1 ? guess * 1e-3 : 1e-3)
      for (let k = 0; k < 100; k++) {
        const y0 = safe(x0),
          y1 = safe(x1)
        if (!Number.isFinite(y0) || !Number.isFinite(y1)) break
        if (y1 === 0) break
        if (y1 === y0) break
        const x2 = x1 - (y1 * (x1 - x0)) / (y1 - y0)
        x0 = x1
        x1 = x2
        if (Math.abs(x1 - x0) <= 1e-14 * Math.max(1, Math.abs(x1))) break
      }
      if (Number.isFinite(x1)) {
        if (isRoot(x1) || isTangentRoot(x1, safe(x1))) return { roots: [cleanRoot(x1, safe)], name, numerical: true }
        // Secant converges slowly near even-multiplicity tangent roots and may
        // stall ~1e-8 away from the minimum. Polish |f(x)| locally around x1.
        const pad = 1e-5 * Math.max(1, Math.abs(x1))
        let tLo = x1 - pad,
          tHi = x1 + pad
        for (let i = 0; i < 64; i++) {
          const m1 = tLo + (tHi - tLo) / 3,
            m2 = tHi - (tHi - tLo) / 3
          if (m1 === tLo || m2 === tHi || m1 >= m2) break
          const fm1 = safe(m1),
            fm2 = safe(m2)
          if (!Number.isFinite(fm1) || !Number.isFinite(fm2)) break
          if (Math.abs(fm1) <= Math.abs(fm2)) tHi = m2
          else tLo = m1
        }
        const polished = (tLo + tHi) / 2
        if (isTangentRoot(polished, safe(polished)))
          return { roots: [cleanRoot(polished, safe)], name, numerical: true }
      }
    }

    const grid = new Set<number>()
    for (let k = -2000; k <= 2000; k++) grid.add(k / 100) // -20..20
    for (let k = -1000; k <= 1000; k++) grid.add(k) // -1000..1000
    for (let k = 11; k < 100; k++) {
      grid.add(k * 100)
      grid.add(-k * 100)
    }
    for (const p of [1e4, 1e5, 1e6, 1e7]) {
      grid.add(p)
      grid.add(-p)
    }
    const xs = [...grid].sort((p, q2) => p - q2)
    const found: number[] = []
    const addRoot = (r: number) => {
      if (!found.some((x) => Math.abs(x - r) <= 1e-7 * Math.max(1, Math.abs(r)))) found.push(r)
    }
    // Search a bounded number of valleys/peaks for pairs of roots or tangencies
    // that fall between the grid points.
    let refinements = 0
    const refineExtremum = (lo: number, hi: number, left: number, center: number, right: number) => {
      if (refinements >= 48 || ![left, center, right].every(Number.isFinite)) return
      const sign = Math.sign(left)
      if (!sign || sign !== Math.sign(right) || sign * center >= Math.min(Math.abs(left), Math.abs(right))) return
      refinements++
      let a = lo,
        b = hi
      for (let i = 0; i < 96; i++) {
        const p = a + (b - a) / 3,
          q = b - (b - a) / 3
        if (p === a || q === b || p >= q) break
        const fp = safe(p),
          fq = safe(q)
        if (!Number.isFinite(fp) || !Number.isFinite(fq)) return
        if (fp === 0 && isRoot(p, fp)) {
          addRoot(p)
          return
        }
        if (fq === 0 && isRoot(q, fq)) {
          addRoot(q)
          return
        }
        if (sign * fp <= sign * fq) b = q
        else a = p
      }
      const candidate = (a + b) / 2
      const y = safe(candidate)
      if (!Number.isFinite(y) || (Math.abs(y) > Math.abs(center) && sign * y > 0)) return
      if (Math.sign(y) === -sign) {
        const first = bisect(lo, candidate, left),
          second = bisect(candidate, hi, y)
        if (first !== null) addRoot(first)
        if (second !== null) addRoot(second)
      } else if (y === 0 && isRoot(candidate, y)) {
        addRoot(candidate)
      } else {
        // Polish the extremum by bisecting the numerical derivative f'(x) = 0,
        // which converges to full 53-bit precision for tangent roots like (x - 1.234)^2 = 0
        // while still rejecting strictly nonzero minima like x^4 + 1e-30 = 0.
        const derivSign = (x: number): number => {
          const h = 1e-7 * Math.max(1, Math.abs(x))
          const d = (safe(x + h) - safe(x - h)) / (2 * h)
          return Number.isFinite(d) ? Math.sign(d) : 0
        }
        let dLo = lo,
          dHi = hi
        const sLo = derivSign(dLo),
          sHi = derivSign(dHi)
        if (sLo !== 0 && sHi !== 0 && sLo !== sHi) {
          for (let i = 0; i < 64; i++) {
            const mid = (dLo + dHi) / 2
            if (mid === dLo || mid === dHi) break
            const sm = derivSign(mid)
            if (sm === 0) {
              dLo = dHi = mid
              break
            }
            if (sm === sLo) dLo = mid
            else dHi = mid
          }
          let polished = (dLo + dHi) / 2
          // Remove O(h^2) bias from finite-difference derivSign by minimizing |f(x)|
          // locally to machine precision around the candidate extremum.
          const pad = Math.min((hi - lo) / 2, 1e-11 * Math.max(1, Math.abs(polished)))
          let tLo = polished - pad,
            tHi = polished + pad
          for (let i = 0; i < 48; i++) {
            const m1 = tLo + (tHi - tLo) / 3,
              m2 = tHi - (tHi - tLo) / 3
            if (m1 === tLo || m2 === tHi || m1 >= m2) break
            const fm1 = safe(m1),
              fm2 = safe(m2)
            if (!Number.isFinite(fm1) || !Number.isFinite(fm2)) break
            if (Math.abs(fm1) <= Math.abs(fm2)) tHi = m2
            else tLo = m1
          }
          const refined = (tLo + tHi) / 2
          if (Math.abs(safe(refined)) < Math.abs(safe(polished))) polished = refined
          const yp = safe(polished)
          if (isTangentRoot(polished, yp)) addRoot(polished)
          else {
            const rounded = Number(polished.toPrecision(12))
            const yr = safe(rounded)
            if (isTangentRoot(rounded, yr)) addRoot(rounded)
          }
        }
      }
    }
    let prevX = xs[0],
      prevY = safe(prevX),
      earlierY = NaN
    const valleys: [number, number, number, number, number, number][] = []
    if (prevY === 0 && isRoot(prevX, prevY)) addRoot(prevX)
    for (let k = 1; k < xs.length; k++) {
      const x = xs[k],
        y = safe(x)
      if (y === 0) {
        if (isRoot(x, y)) addRoot(x)
      } else if (Number.isFinite(y) && Number.isFinite(prevY) && prevY !== 0 && Math.sign(y) !== Math.sign(prevY)) {
        const r = bisect(prevX, x, prevY)
        if (r !== null) addRoot(r)
      }
      if (k >= 2 && prevY !== 0 && Math.sign(prevY) === Math.sign(y)) {
        valleys.push([xs[k - 2], xs[k - 1], x, earlierY, prevY, y])
      }
      earlierY = prevY
      prevX = x
      prevY = y
      if (found.length > 20) break
    }
    if (found.length <= 20 && valleys.length) {
      // Refine valleys closest to the origin first so periodic functions on
      // [-1e7, 1e7] never exhaust the refinement budget far out on the grid.
      valleys.sort((a, b) => Math.abs(a[1]) - Math.abs(b[1]))
      for (const [lo, , hi, left, center, right] of valleys) {
        refineExtremum(lo, hi, left, center, right)
        if (found.length > 20) break
      }
    }
    if (found.length > 10)
      throw new Error(`Too many solutions to list — give a starting guess: solve("${eq.trim()}", "${name}", 1)`)
    if (!found.length)
      throw new Error(
        "No root located in the search range — this does not prove there is no real solution. Try solve(equation, variable, guess).",
      )
    let roots = found.map((r) => cleanRoot(r, safe)).sort((p, q2) => p - q2)
    if (guess !== undefined) {
      roots.sort((p, q2) => Math.abs(p - guess) - Math.abs(q2 - guess))
      roots = [roots[0]]
    }
    // A degree-n polynomial has at most n roots: finding n distinct ones is complete.
    const degree = polynomialDegree({ type: "binary", op: "-", left: lhs, right: rhs }, name)
    if (degree !== null && guess === undefined && roots.length === degree)
      return { roots, name, numerical: true, completeSearch: true }
    return { roots, name, numerical: true }
  }

  /** N×N linear system for 2 <= N <= 32. Returns "x = 5, y = 0". */
  function solveLinearSystem(eqs: string[], ctx: ExecutionContext): string {
    if (eqs.length < 2 || eqs.length > 32) throw new Error("solve can handle systems of 2 to 32 equations")
    if (eqs.length !== 2) return solveLinearSystemNxN(eqs, ctx)
    const vars = ctx.variables || {}
    const funcs = ctx.customFunctions
    const parts = eqs.map((eq) => {
      const p = findEquationSign(eq)
      if (p < 0) throw new Error(`"${eq}" isn't an equation`)
      return [parseExpression(eq.slice(0, p)), parseExpression(eq.slice(p + 1))] as const
    })
    const names = [...new Set(eqs.flatMap((eq) => unknownsIn(eq.replace("=", " + "), vars, funcs)))].sort()
    if (names.length !== 2)
      throw new Error(`A system of 2 equations needs exactly 2 unknowns (found ${names.join(", ") || "none"})`)
    const [u, v] = names
    const coeffs = parts.map(([left, right]) => {
      const coefficients = linearCoefficients({ type: "binary", op: "-", left, right }, names, (node) => {
        const value = evaluateAst(node, {
          variables: vars,
          customFunctions: funcs,
          budget: ctx.budget,
          evaluateAst,
          opsCount: 0,
          startTime: Date.now(),
          depth: 0,
        })
        return typeof value === "number" ? value : null
      })
      if (!coefficients) throw new Error("solve can only handle linear systems of equations")
      const scale = Math.max(...coefficients.map(Math.abs)) || 1
      return { c: -coefficients[0] / scale, a: coefficients[1] / scale, b: coefficients[2] / scale }
    })
    const [e1, e2] = coeffs
    const forward = e1.a * e2.b,
      backward = e2.a * e1.b
    const D = forward - backward
    if (Math.abs(D) <= 4 * Number.EPSILON * (Math.abs(forward) + Math.abs(backward)))
      throw new Error("The system has no unique solution")
    const x = cleanRoot((e1.c * e2.b - e2.c * e1.b) / D)
    const y = cleanRoot((e1.a * e2.c - e2.a * e1.c) / D)
    checkFinite([x, y])
    return `${u} = ${x}, ${v} = ${y}`
  }

  /** General N×N linear system via Gaussian elimination with partial pivoting. */
  function solveLinearSystemNxN(eqs: string[], ctx: ExecutionContext): string {
    const vars = ctx.variables || {}
    const funcs = ctx.customFunctions
    const parts = eqs.map((eq) => {
      const p = findEquationSign(eq)
      if (p < 0) throw new Error(`"${eq}" isn't an equation`)
      return [parseExpression(eq.slice(0, p)), parseExpression(eq.slice(p + 1))] as const
    })
    const names = [...new Set(eqs.flatMap((eq) => unknownsIn(eq.replace("=", " + "), vars, funcs)))].sort()
    const n = eqs.length
    if (names.length !== n)
      throw new Error(`A system of ${n} equations needs exactly ${n} unknowns (found ${names.join(", ") || "none"})`)
    const evalCtx = {
      variables: vars,
      customFunctions: funcs,
      budget: ctx.budget,
      evaluateAst,
      opsCount: 0,
      startTime: Date.now(),
      depth: 0,
    }
    const A: number[][] = []
    const b: number[] = []
    for (const [left, right] of parts) {
      const coefficients = linearCoefficients({ type: "binary", op: "-", left, right }, names, (node) => {
        const value = evaluateAst(node, evalCtx)
        return typeof value === "number" ? value : null
      })
      if (!coefficients) throw new Error("solve can only handle linear systems of equations")
      const scale = Math.max(...coefficients.map(Math.abs)) || 1
      b.push(-coefficients[0] / scale)
      A.push(coefficients.slice(1).map((coefficient) => coefficient / scale))
    }
    const solution = LinearAlgebra.solve(A, b)
    const cleaned = solution.map((r) => cleanRoot(r))
    checkFinite(cleaned)
    return names.map((unknown, k) => `${unknown} = ${cleaned[k]}`).join(", ")
  }

  return { solveForRoots, solveLinearSystem }
}
