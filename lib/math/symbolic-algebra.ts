/**
 * Symbolic algebra on parser ASTs: simplify, expand, factor, differentiate,
 * integrate, and a readable printer. Works purely on syntax trees — no
 * evaluation — so unbound identifiers stay symbolic.
 */
import type { AstNode } from "./parser"
import { literalPolynomialCoefficients } from "./polynomial"
import {
  addRational,
  divideRational,
  fromLiteral,
  multiplyRational,
  power,
  projectRational,
  type Rational,
} from "./rational"

// --- symbolic complexity budget ----------------------------------------------
const MAX_SYMBOLIC_NODES = 20_000
const MAX_SYMBOLIC_DEPTH = 64

function countAstNodes(node: AstNode, limit = MAX_SYMBOLIC_NODES): number {
  let count = 0
  const stack: AstNode[] = [node]
  while (stack.length) {
    const n = stack.pop()!
    if (++count > limit) return count
    switch (n.type) {
      case "binary":
      case "pipe":
        stack.push(n.left, n.right)
        break
      case "unary":
      case "postfix":
      case "convert":
        stack.push(n.expr)
        break
      case "call":
        for (const a of n.args) stack.push(a)
        break
      case "comparison":
        for (const o of n.operands) stack.push(o)
        break
      case "array":
        for (const e of n.elements) stack.push(e)
        break
      case "object":
        for (const p of n.properties) stack.push(p.value)
        break
      case "member":
        stack.push(n.object)
        break
      case "index":
        stack.push(n.object, n.index)
        break
      case "invocation":
        stack.push(n.callee, ...n.args)
        break
    }
  }
  return count
}

function assertSymbolicSize(node: AstNode, op = "Symbolic operation"): void {
  if (countAstNodes(node) > MAX_SYMBOLIC_NODES) {
    throw new Error(`${op} exceeded the symbolic complexity limit`)
  }
}

function toExactRational(n: number): Rational | null {
  if (!Number.isFinite(n)) return null
  if (n === 0) return { numerator: 0n, denominator: 1n }
  try {
    const neg = n < 0
    const r = fromLiteral(String(Math.abs(n)))
    if (!r) return null
    return neg ? { numerator: -r.numerator, denominator: r.denominator } : r
  } catch {
    return null
  }
}

function rationalToNumber(r: Rational): number {
  if (r.numerator === 0n) return 0
  return projectRational(r).value
}

function exactBinary(op: string, a: number, b: number): number | null {
  const ra = toExactRational(a)
  const rb = toExactRational(b)
  if (!ra || !rb) return null
  try {
    let r: Rational
    if (op === "+") r = addRational(ra, rb)
    else if (op === "-") r = addRational(ra, { numerator: -rb.numerator, denominator: rb.denominator })
    else if (op === "*") r = multiplyRational(ra, rb)
    else if (op === "/") {
      if (rb.numerator === 0n) return null
      r = divideRational(ra, rb)
    } else if (op === "^" && Number.isInteger(b) && Math.abs(b) <= 64) {
      r = power(ra, BigInt(b))
    } else return null
    return rationalToNumber(r)
  } catch {
    return null
  }
}

// --- constructors ------------------------------------------------------------
const num = (value: number): AstNode => ({ type: "number", value })
const ident = (name: string): AstNode => ({ type: "identifier", name })
const bin = (op: string, left: AstNode, right: AstNode): AstNode => ({ type: "binary", op, left, right })
const un = (op: string, expr: AstNode): AstNode => ({ type: "unary", op, expr })
const call = (name: string, args: AstNode[]): AstNode => ({ type: "call", name, args })

const isNum = (n: AstNode, v?: number): n is Extract<AstNode, { type: "number" }> =>
  n.type === "number" && (v === undefined || n.value === v)
const isIdent = (n: AstNode, name?: string): boolean =>
  n.type === "identifier" && (name === undefined || n.name === name)

function sameAst(a: AstNode, b: AstNode): boolean {
  return JSON.stringify(stripMeta(a)) === JSON.stringify(stripMeta(b))
}
function stripMeta(n: AstNode): unknown {
  if (n.type === "number") return { t: "n", v: n.value }
  if (n.type === "string") return { t: "s", v: n.value }
  if (n.type === "identifier") return { t: "i", n: n.name }
  if (n.type === "unary") return { t: "u", o: n.op, e: stripMeta(n.expr) }
  if (n.type === "postfix") return { t: "pf", o: n.op, e: stripMeta(n.expr) }
  if (n.type === "convert") return { t: "cv", e: stripMeta(n.expr), u: n.unit, k: n.keyword }
  if (n.type === "binary") return { t: "b", o: n.op, l: stripMeta(n.left), r: stripMeta(n.right) }
  if (n.type === "pipe") return { t: "p", l: stripMeta(n.left), r: stripMeta(n.right) }
  if (n.type === "call") return { t: "c", n: n.name, a: n.args.map(stripMeta) }
  if (n.type === "member") return { t: "m", o: stripMeta(n.object), p: n.property }
  if (n.type === "index") return { t: "ix", o: stripMeta(n.object), i: stripMeta(n.index) }
  if (n.type === "comparison") return { t: "cmp", o: n.operators, a: n.operands.map(stripMeta) }
  if (n.type === "array") return { t: "arr", e: n.elements.map(stripMeta) }
  if (n.type === "invocation") return { t: "inv", c: stripMeta(n.callee), a: n.args.map(stripMeta) }
  return JSON.parse(JSON.stringify(n))
}
const key = (n: AstNode): string => JSON.stringify(stripMeta(n))

// --- term/factor algebra -----------------------------------------------------

interface Term {
  coef: number
  factors: Map<string, { base: AstNode; exp: number }>
}

/** Split a sum/difference tree into signed term nodes. */
function sumTerms(n: AstNode): { sign: 1 | -1; node: AstNode }[] {
  if (n.type === "binary" && n.op === "+") return [...sumTerms(n.left), ...sumTerms(n.right)]
  if (n.type === "binary" && n.op === "-") {
    const right = sumTerms(n.right).map((t) => ({ sign: -t.sign as 1 | -1, node: t.node }))
    return [...sumTerms(n.left), ...right]
  }
  if (n.type === "unary" && n.op === "-")
    return sumTerms(n.expr).map((t) => ({ sign: -t.sign as 1 | -1, node: t.node }))
  return [{ sign: 1, node: n }]
}

/** Decompose a product/quotient into a numeric coefficient and base^exp factors. */
function factorize(n: AstNode): Term {
  const factors = new Map<string, { base: AstNode; exp: number }>()
  let coef = 1
  let exactCoef: Rational | null = { numerator: 1n, denominator: 1n }
  const addFactor = (base: AstNode, exp: number) => {
    if (isNum(base)) {
      // 0 to a negative power is a pole, not Infinity times the coefficient:
      // keep it as a factor so x / 0 and 0 / 0 never become "Infinityx" / "NaN".
      if (base.value === 0 && exp < 0) {
        const k = key(base)
        const existing = factors.get(k)
        if (existing) existing.exp += exp
        else factors.set(k, { base, exp })
        return
      }
      if (base.value === 0 && exp > 0) {
        coef = 0
        exactCoef = { numerator: 0n, denominator: 1n }
        return
      }
      if (exactCoef !== null && Number.isInteger(exp) && Math.abs(exp) <= 64) {
        const rb = toExactRational(base.value)
        if (rb) {
          try {
            const p = power(rb, BigInt(exp))
            const nextExact = multiplyRational(exactCoef, p)
            const nextVal = rationalToNumber(nextExact)
            if (Number.isFinite(nextVal)) {
              exactCoef = nextExact
              coef = nextVal
              return
            }
          } catch {
            /* fall through to float */
          }
        }
      }
      exactCoef = null
      const powered = base.value ** exp
      const nextCoef = coef * powered
      if (!Number.isFinite(powered) || !Number.isFinite(nextCoef)) {
        const k = key(base)
        const existing = factors.get(k)
        if (existing) existing.exp += exp
        else factors.set(k, { base, exp })
        return
      }
      coef = nextCoef
      return
    }
    const k = key(base)
    const existing = factors.get(k)
    if (existing) {
      existing.exp += exp
      if (existing.exp === 0) factors.delete(k)
    } else factors.set(k, { base, exp })
  }
  const walk = (node: AstNode, sign: 1 | -1) => {
    if (node.type === "binary" && node.op === "*") {
      walk(node.left, sign)
      walk(node.right, sign)
      return
    }
    if (node.type === "binary" && node.op === "/") {
      walk(node.left, sign)
      walk(node.right, -sign as 1 | -1)
      return
    }
    if (
      node.type === "binary" &&
      node.op === "^" &&
      isNum(node.right) &&
      Number.isInteger(node.right.value) &&
      Math.abs(node.right.value) <= 32
    ) {
      let base = node.left
      // (-base)^k: strip the minus, flipping the coefficient for odd k.
      if (base.type === "unary" && base.op === "-") {
        if (node.right.value % 2 !== 0) {
          coef = -coef
          if (exactCoef) exactCoef = { numerator: -exactCoef.numerator, denominator: exactCoef.denominator }
        }
        base = base.expr
      }
      addFactor(base, sign * node.right.value)
      return
    }
    if (node.type === "unary" && node.op === "-") {
      // (-1)^1 and (-1)^(-1) are both -1: the sign always flips.
      coef = -coef
      if (exactCoef) exactCoef = { numerator: -exactCoef.numerator, denominator: exactCoef.denominator }
      walk(node.expr, sign)
      return
    }
    addFactor(node, sign)
  }
  walk(n, 1)
  return { coef, factors }
}

function buildTerm(t: Term): AstNode | null {
  const positive: { base: AstNode; exp: number }[] = []
  const negative: { base: AstNode; exp: number }[] = []
  for (const f of t.factors.values()) (f.exp > 0 ? positive : negative).push({ base: f.base, exp: Math.abs(f.exp) })
  const powerOf = (f: { base: AstNode; exp: number }): AstNode => (f.exp === 1 ? f.base : bin("^", f.base, num(f.exp)))
  let numerator: AstNode | null = null
  const coefSign = t.coef < 0 ? -1 : 1
  const absCoef = Math.abs(t.coef)
  if (absCoef !== 1 || positive.length === 0) numerator = num(absCoef)
  for (const f of positive) numerator = numerator ? bin("*", numerator, powerOf(f)) : powerOf(f)
  if (!numerator) return null
  let out: AstNode = numerator
  if (negative.length) {
    let denominator: AstNode | null = null
    for (const f of negative) denominator = denominator ? bin("*", denominator, powerOf(f)) : powerOf(f)
    out = bin("/", out, denominator!)
  }
  if (coefSign === -1) out = un("-", out)
  return out
}

/** Combine like terms of a sum; returns a rebuilt sum node (or null if zero). */
function combineLikeTerms(n: AstNode): AstNode | null {
  const terms = sumTerms(n)
  const merged = new Map<string, Term & { exact: Rational | null }>()
  const order: string[] = []
  for (const { sign, node } of terms) {
    const t = factorize(node)
    t.coef *= sign
    if (t.coef === 0) continue
    const fk = [...t.factors.entries()]
      .sort()
      .map(([k2, f]) => `${k2}^${f.exp}`)
      .join("*")
    const existing = merged.get(fk)
    const tExact = toExactRational(t.coef)
    if (existing) {
      if (existing.exact !== null && tExact !== null) {
        try {
          existing.exact = addRational(existing.exact, tExact)
          existing.coef = rationalToNumber(existing.exact)
        } catch {
          existing.exact = null
          existing.coef += t.coef
        }
      } else {
        existing.exact = null
        existing.coef += t.coef
      }
    } else {
      merged.set(fk, { ...t, exact: tExact })
      order.push(fk)
    }
  }
  let out: AstNode | null = null
  for (const fk of order) {
    const t = merged.get(fk)!
    if (t.coef === 0 || (t.exact !== null && t.exact.numerator === 0n)) continue
    const built = buildTerm(t)
    if (!built) continue
    if (!out) out = built
    else if (built.type === "unary" && built.op === "-") out = bin("-", out, built.expr)
    else out = bin("+", out, built)
  }
  return out
}

// --- simplifier ---------------------------------------------------------------

const FOLD1: Record<string, (x: number) => number | null> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  exp: Math.exp,
  ln: Math.log,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  log: Math.log10,
  floor: Math.floor,
  ceil: Math.ceil,
}

function foldable(n: number, f: (x: number) => number | null): number | null {
  const out = f(n)
  if (!Number.isFinite(out)) return null
  // Only fold when exact or harmless — integers and halves stay exact.
  return out
}

export function simplifyAst(node: AstNode): AstNode {
  let current = node
  for (let pass = 0; pass < 12; pass++) {
    const next = simplifyOnce(current)
    if (sameAst(next, current)) return next
    current = next
  }
  return current
}

function simplifyOnce(node: AstNode): AstNode {
  switch (node.type) {
    case "binary": {
      const l = simplifyOnce(node.left)
      const r = simplifyOnce(node.right)
      const op = node.op
      if (isNum(l) && isNum(r) && ["+", "-", "*", "/", "^"].includes(op)) {
        const exact = exactBinary(op, l.value, r.value)
        if (exact !== null && Number.isFinite(exact)) return num(exact)
        const v =
          op === "+"
            ? l.value + r.value
            : op === "-"
              ? l.value - r.value
              : op === "*"
                ? l.value * r.value
                : op === "/"
                  ? r.value !== 0
                    ? l.value / r.value
                    : NaN
                  : l.value ** r.value
        if (Number.isFinite(v)) return num(v)
      }
      if (op === "+") {
        if (isNum(l, 0)) return r
        if (isNum(r, 0)) return l
        const combined = combineLikeTerms(bin("+", l, r))
        if (combined) return combined
        return num(0)
      }
      if (op === "-") {
        if (isNum(r, 0)) return l
        if (isNum(l, 0)) return un("-", r)
        if (sameAst(l, r)) return num(0)
        const combined = combineLikeTerms(bin("-", l, r))
        if (combined) return combined
        return num(0)
      }
      if (op === "*") {
        if (isNum(l, 0) || isNum(r, 0)) return num(0)
        if (isNum(l, 1)) return r
        if (isNum(r, 1)) return l
        if (isNum(l, -1)) return un("-", r)
        if (isNum(r, -1)) return un("-", l)
        // merge coefficient/product structure
        const t = factorize(bin("*", l, r))
        const rebuilt = buildTerm(t)
        if (rebuilt) {
          // normalize a leading negative: (-x)*y stays -(x*y)
          if (!sameAst(rebuilt, bin("*", l, r))) return simplifyOnce(rebuilt)
        }
        return bin("*", l, r)
      }
      if (op === "/") {
        if (isNum(r)) {
          if (r.value === 0) return bin("/", l, r)
          if (isNum(l, 0) && r.value > 0) return num(0)
          if (r.value === 1) return l
        }
        const t = factorize(bin("/", l, r))
        if (t.factors.size === 0 && Number.isFinite(t.coef)) return num(t.coef)
        const rebuilt = buildTerm(t)
        if (rebuilt && !sameAst(rebuilt, bin("/", l, r))) return simplifyOnce(rebuilt)
        return bin("/", l, r)
      }
      if (op === "^") {
        const exponent = r.type === "number" ? r.value : null
        // (-base)^k: even powers drop the sign, odd powers hoist it out.
        if (l.type === "unary" && l.op === "-" && exponent !== null && Number.isInteger(exponent)) {
          const simplifiedInner = simplifyOnce(bin("^", l.expr, r))
          return exponent % 2 === 0 ? simplifiedInner : un("-", simplifiedInner)
        }
        // 0^positive is 0, but 0^(-1) and 0^x are undefined/indeterminate — leave them.
        if (isNum(l, 0) && exponent !== null && exponent > 0) return num(0)
        if (exponent === 0) return num(1)
        if (exponent === 1) return l
        if (isNum(l, 1)) return num(1)
        if (l.type === "binary" && l.op === "^" && isNum(l.right) && exponent !== null) {
          // Symbolic variables are real. A square root of a square is the magnitude.
          if (l.right.value === 2 && exponent === 0.5) return simplifyOnce(call("abs", [l.left]))
          // A fractional outer power can change the branch. Preserve the grouping.
          if (Number.isInteger(exponent) && exponent > 0)
            return simplifyOnce(bin("^", l.left, num(l.right.value * exponent)))
        }
        return bin("^", l, r)
      }
      return { type: "binary", op, left: l, right: r }
    }
    case "unary": {
      const e = simplifyOnce(node.expr)
      if (node.op === "-") {
        if (isNum(e)) return num(-e.value)
        if (e.type === "unary" && e.op === "-") return e.expr
        // fold negative products: -(2x) -> -2x via coefficient merge
        const t = factorize(un("-", e))
        const rebuilt = buildTerm(t)
        if (rebuilt && !(rebuilt.type === "unary" && sameAst(rebuilt.expr, e))) {
          if (!(rebuilt.type === "unary")) return rebuilt
        }
      }
      return un(node.op, e)
    }
    case "call": {
      const args = node.args.map(simplifyOnce)
      const name = node.name.toLowerCase()
      const arg = args[0]
      if (name === "sqrt" && args.length === 1 && arg.type === "binary" && arg.op === "^" && isNum(arg.right, 2))
        return simplifyOnce(call("abs", [arg.left]))
      if (args.length === 1 && isNum(args[0])) {
        // trig/log/exp identities at exact values
        const x = args[0].value
        if (name === "sin" && x === 0) return num(0)
        if ((name === "cos" || name === "cosh" || name === "exp") && x === 0) return num(1)
        if (name === "ln" && x === 1) return num(0)
        if (name === "ln" && args[0].type === "number" && x === Math.E) return num(1)
        if (name === "tan" && x === 0) return num(0)
        const f = FOLD1[name]
        if (f) {
          const v = foldable(x, f)
          if (v !== null && Number.isInteger(v) && Math.abs(v) < 1e15) return num(v)
        }
      }
      if (args.length === 1 && args[0].type === "identifier" && args[0].name === "e" && name === "ln") return num(1)
      return { type: "call", name: node.name, args }
    }
    default:
      return node
  }
}

// --- expand -------------------------------------------------------------------

export function expandAst(node: AstNode): AstNode {
  assertSymbolicSize(node, "expand")
  const state = { ops: 0 }
  const expanded = distribute(node, 0, state)
  assertSymbolicSize(expanded, "expand")
  return simplifyAst(expanded)
}

function distribute(node: AstNode, depth = 0, state: { ops: number } = { ops: 0 }): AstNode {
  if (depth > MAX_SYMBOLIC_DEPTH || ++state.ops > 50_000) {
    throw new Error("Expression is too large to expand symbolically")
  }
  switch (node.type) {
    case "binary": {
      const l = distribute(node.left, depth + 1, state)
      const r = distribute(node.right, depth + 1, state)
      const op = node.op
      if (op === "*") {
        // distribute products over sums
        if (isSum(l)) {
          const lt = sumTerms(l)
          const rtCount = isSum(r) ? sumTerms(r).length : 1
          if (lt.length * rtCount > 2000) throw new Error("Expression is too large to expand symbolically")
          return rebuildSum(lt.map((t) => ({ sign: t.sign, node: distribute(bin("*", t.node, r), depth + 1, state) })))
        }
        if (isSum(r)) {
          const rt = sumTerms(r)
          if (rt.length > 2000) throw new Error("Expression is too large to expand symbolically")
          return rebuildSum(rt.map((t) => ({ sign: t.sign, node: distribute(bin("*", l, t.node), depth + 1, state) })))
        }
        return bin("*", l, r)
      }
      if (op === "/") {
        if (isSum(l) && !isSum(r))
          return rebuildSum(
            sumTerms(l).map((t) => ({ sign: t.sign, node: distribute(bin("/", t.node, r), depth + 1, state) })),
          )
        return bin("/", l, r)
      }
      if (op === "^" && isNum(r) && Number.isInteger(r.value) && r.value >= 0 && r.value <= 12) {
        if (r.value === 0) return num(1)
        let out: AstNode = l
        for (let k = 1; k < r.value; k++) {
          out = simplifyAst(distribute(bin("*", out, l), depth + 1, state))
          assertSymbolicSize(out, "expand")
        }
        return out
      }
      if (op === "+" || op === "-") return bin(op, l, r)
      return { type: "binary", op, left: l, right: r }
    }
    case "unary": {
      const e = distribute(node.expr, depth + 1, state)
      if (node.op === "-" && isSum(e))
        return rebuildSum(sumTerms(e).map((t) => ({ sign: -t.sign as 1 | -1, node: t.node })))
      return un(node.op, e)
    }
    case "call":
      return { type: "call", name: node.name, args: node.args.map((a) => distribute(a, depth + 1, state)) }
    default:
      return node
  }
}

function isSum(n: AstNode): boolean {
  return n.type === "binary" && (n.op === "+" || n.op === "-")
}

function rebuildSum(terms: { sign: 1 | -1; node: AstNode }[]): AstNode {
  let out: AstNode | null = null
  for (const { sign, node } of terms) {
    if (!out) out = sign === -1 ? un("-", node) : node
    else out = bin(sign === -1 ? "-" : "+", out, node)
  }
  return out ?? num(0)
}

// --- polynomials ---------------------------------------------------------------

/** Dense coefficients (ascending order) of a univariate polynomial, or null. */
export function polynomialDense(node: AstNode, variable: string): number[] | null {
  const terms = sumTerms(node)
  const coeffs: number[] = []
  const depends = (n: AstNode): boolean => {
    if (n.type === "identifier") return n.name === variable
    return Object.values(n).some((v) =>
      Array.isArray(v)
        ? v.some((c) => c && typeof c === "object" && depends(c as AstNode))
        : v && typeof v === "object" && depends(v as AstNode),
    )
  }
  for (const { sign, node: term } of terms) {
    const t = factorize(term)
    let degree = 0
    let rest: Term = { coef: t.coef, factors: new Map(t.factors) }
    const vk = key(ident(variable))
    const vf = rest.factors.get(vk)
    if (vf) {
      if (!Number.isInteger(vf.exp) || vf.exp < 0) {
        if (depends(term)) return null
      } else {
        degree = vf.exp
        rest.factors.delete(vk)
      }
    } else if (depends(term)) return null
    if (rest.factors.size > 0) return null // non-polynomial factor present
    while (coeffs.length <= degree) coeffs.push(0)
    coeffs[degree] += sign * rest.coef
  }
  while (coeffs.length > 1 && coeffs[coeffs.length - 1] === 0) coeffs.pop()
  return coeffs.length ? coeffs : [0]
}

// --- factor -------------------------------------------------------------------

export function factorAst(node: AstNode): AstNode {
  const simplified = simplifyAst(expandForFactor(node))
  const variable = singleVariable(simplified)
  if (!variable) return simplified
  const coeffs = polynomialDense(simplified, variable)
  if (!coeffs || coeffs.length < 2) return simplified
  // reject fractions beyond rational capability: scale to integers using the max decimal places
  const maxDecimals = coeffs.reduce((m, c) => {
    const str = String(c)
    if (/[eE]/.test(str)) return 7
    const decimals = str.includes(".") ? str.split(".")[1].length : 0
    return Math.max(m, decimals)
  }, 0)
  if (maxDecimals > 6) return simplified
  const scale = 10 ** maxDecimals
  const ints = coeffs.map((c) => Math.round(c * scale))
  if (ints.some((c, i) => (coeffs[i] !== 0 && c === 0) || Math.abs(c - coeffs[i] * scale) > 1e-12)) return simplified
  // extract numeric gcd and common x^k
  const gcd = ints.reduce((g, c) => (c === 0 ? g : g === 0 ? Math.abs(c) : gcdOf(g, Math.abs(c))), 0)
  let rest = ints.map((c) => c / (gcd || 1))
  let monoPower = 0
  while (rest[0] === 0) {
    rest = rest.slice(1)
    monoPower++
  }
  if (!rest.length) return simplified

  const x = ident(variable)
  // factor the remaining polynomial via rational roots
  const factors: { coef: number; root: number; rootQ?: number; multiplicity: number }[] = []
  let current = rest
  while (current.length > 1) {
    const degree = current.length - 1
    if (degree === 1) {
      // linear a*x + b -> root -b/a
      factors.push({ coef: current[1], root: -current[0] / current[1], multiplicity: 1 })
      current = [1]
      break
    }
    const rat = findRationalRoot(current)
    if (rat === null) break
    const root = rat.p / rat.q
    // exact division by (q*x - p): keeps quotients integral for rational roots
    const divideOnce = (poly: number[]): number[] | null => {
      const out: number[] = []
      let acc = 0
      for (let k = poly.length - 1; k >= 1; k--) {
        const next = (poly[k] + rat.p * acc) / rat.q
        if (!Number.isSafeInteger(next) || !Number.isSafeInteger(rat.p * acc)) return null
        acc = next
        out.unshift(acc)
      }
      return Number.isSafeInteger(rat.p * acc) && poly[0] + rat.p * acc === 0 ? out : null
    }
    let multiplicity = 0
    let quotient = current
    while (quotient.length > 1 && Math.abs(polyEval(quotient, root)) < 1e-9) {
      const next = divideOnce(quotient)
      if (!next || next.some((c) => !Number.isInteger(c) || Math.abs(c) > 1e15)) break
      quotient = next
      multiplicity++
    }
    if (multiplicity === 0) break
    factors.push({ coef: 1, root, rootQ: rat.q, multiplicity })
    current = quotient
  }
  // any leftover irreducible part
  let irreducible: AstNode | null = null
  const leftoverIsConstant = current.length === 1
  if (!leftoverIsConstant) {
    irreducible = polyToAst(current, variable)
  }

  // build factor product: leading coefficient * x^mono * (x - r)^m ...
  const leadCoef = (leftoverIsConstant ? current[0] * (gcd || 1) : gcd || 1) / scale
  const parts: AstNode[] = []
  const absLead = Math.abs(leadCoef)
  if (absLead !== 1 || (monoPower === 0 && factors.length === 0)) parts.push(num(absLead))
  if (monoPower > 0) parts.push(monoPower === 1 ? x : bin("^", x, num(monoPower)))
  const factorTerm = (root: number): AstNode => {
    const absRoot = Math.abs(root)
    if (absRoot === 0) return x
    return root > 0 ? bin("-", x, num(absRoot)) : bin("+", x, num(absRoot))
  }
  const ordered = [...factors].sort((p, q2) => {
    const da = Math.abs(p.root) - Math.abs(q2.root)
    if (da !== 0) return da
    return q2.root - p.root
  })
  const rationalTerm = (root: number, q: number): AstNode => {
    // (q*x - p) with p = root*q, signs folded cleanly
    const p = Math.round(root * q)
    const qx = q === 1 ? x : bin("*", num(q), x)
    if (p === 0) return qx
    return p > 0 ? bin("-", qx, num(p)) : bin("+", qx, num(-p))
  }
  for (const f of ordered) {
    if (f.rootQ && f.rootQ > 1) {
      const term = rationalTerm(f.root, f.rootQ)
      parts.push(f.multiplicity === 1 ? term : bin("^", term, num(f.multiplicity)))
    } else if (f.coef !== 1) {
      // linear factor coef*x + b kept as-is (b = -coef*root)
      const bval = -f.coef * f.root
      const linearNode =
        bval === 0 ? bin("*", num(f.coef), x) : bin(bval > 0 ? "+" : "-", bin("*", num(f.coef), x), num(Math.abs(bval)))
      parts.push(linearNode)
    } else {
      const term = factorTerm(f.root)
      parts.push(f.multiplicity === 1 ? term : bin("^", term, num(f.multiplicity)))
    }
  }
  if (irreducible) parts.push(irreducible)
  if (!parts.length) return num(leadCoef)
  let out = parts[0]
  for (let k = 1; k < parts.length; k++) out = bin("*", out, parts[k])
  if (leadCoef < 0) out = un("-", out)
  return out
}

function expandForFactor(node: AstNode): AstNode {
  // factor needs the expanded dense form, but avoid re-expanding plain input
  return distribute(node)
}

function gcdOf(a: number, b: number): number {
  a = Math.abs(a)
  b = Math.abs(b)
  while (b) {
    ;[a, b] = [b, a % b]
  }
  return a || 1
}

function polyEval(coeffs: number[], x: number): number {
  let acc = 0
  for (let k = coeffs.length - 1; k >= 0; k--) acc = acc * x + coeffs[k]
  return acc
}

function findRationalRoot(coeffs: number[]): { p: number; q: number } | null {
  const a0 = Math.abs(coeffs[0])
  const an = Math.abs(coeffs[coeffs.length - 1])
  const divisors = (m: number): number[] => {
    const out: number[] = []
    for (let d = 1; d <= Math.min(m, 1000); d++) if (m % d === 0) out.push(d)
    return m === 0 ? [1] : out
  }
  const ps = divisors(a0 || 1)
  const qs = divisors(an || 1)
  for (const q of qs) {
    for (const p of ps) {
      for (const sign of [1, -1]) {
        const r = (sign * p) / q
        if (Math.abs(polyEval(coeffs, r)) < 1e-9) {
          // reduced form with positive denominator
          const g = gcdOf(p, q)
          const qq = q / g
          const pp = (sign * p) / g
          return qq < 0 ? { p: -pp, q: -qq } : { p: pp, q: qq }
        }
      }
    }
  }
  // integer zero constant: x=0 already extracted upstream
  if (a0 === 0) return { p: 0, q: 1 }
  return null
}

function polyToAst(coeffs: number[], variable: string): AstNode {
  const x = ident(variable)
  const terms: { sign: 1 | -1; node: AstNode }[] = []
  for (let degree = coeffs.length - 1; degree >= 0; degree--) {
    const c = coeffs[degree]
    if (c === 0) continue
    const powerNode =
      degree === 0
        ? num(Math.abs(c))
        : degree === 1
          ? Math.abs(c) === 1
            ? x
            : bin("*", num(Math.abs(c)), x)
          : Math.abs(c) === 1
            ? bin("^", x, num(degree))
            : bin("*", num(Math.abs(c)), bin("^", x, num(degree)))
    terms.push({ sign: c < 0 ? -1 : 1, node: powerNode })
  }
  return rebuildSum(terms.length ? terms : [{ sign: 1, node: num(0) }])
}

function singleVariable(node: AstNode): string | null {
  const names = new Set<string>()
  const walk = (n: AstNode) => {
    switch (n.type) {
      case "identifier":
        names.add(n.name)
        break
      case "binary":
      case "pipe":
        walk(n.left)
        walk(n.right)
        break
      case "unary":
      case "postfix":
      case "convert":
        walk(n.expr)
        break
      case "call":
        n.args.forEach(walk)
        break
      case "member":
        walk(n.object)
        break
      case "index":
        walk(n.object)
        walk(n.index)
        break
      case "comparison":
        n.operands.forEach(walk)
        break
      case "array":
        n.elements.forEach(walk)
        break
      case "object":
        n.properties.forEach((p) => walk(p.value))
        break
      case "invocation":
        walk(n.callee)
        n.args.forEach(walk)
        break
    }
  }
  walk(node)
  const filtered = [...names].filter((n2) => !["pi", "e", "π", "tau", "phi"].includes(n2))
  return filtered.length === 1 ? filtered[0] : null
}

// --- differentiate --------------------------------------------------------------

export function differentiateAst(node: AstNode, variable: string): AstNode {
  const out = simplifyAst(deriveRaw(node, variable))
  return out
}

export const dependsOn = (n: AstNode, variable: string): boolean => {
  switch (n.type) {
    case "identifier":
      return n.name === variable
    case "binary":
    case "pipe":
      return dependsOn(n.left, variable) || dependsOn(n.right, variable)
    case "unary":
    case "postfix":
    case "convert":
      return dependsOn(n.expr, variable)
    case "call":
      return n.args.some((a) => dependsOn(a, variable))
    case "member":
      return dependsOn(n.object, variable)
    case "index":
      return dependsOn(n.object, variable) || dependsOn(n.index, variable)
    case "comparison":
      return n.operands.some((o) => dependsOn(o, variable))
    case "array":
      return n.elements.some((e) => dependsOn(e, variable))
    case "object":
      return n.properties.some((p) => dependsOn(p.value, variable))
    case "invocation":
      return dependsOn(n.callee, variable) || n.args.some((a) => dependsOn(a, variable))
    default:
      return false
  }
}

function deriveRaw(node: AstNode, v: string): AstNode {
  switch (node.type) {
    case "number":
      return num(0)
    case "identifier":
      return num(node.name === v ? 1 : 0)
    case "unary": {
      if (node.op === "-") return un("-", deriveRaw(node.expr, v))
      throw new Error(`Can't differentiate ${formatSymbolicAst(node)}`)
    }
    case "binary": {
      const { op, left: l, right: r } = node
      if (op === "+" || op === "-") return bin(op, deriveRaw(l, v), deriveRaw(r, v))
      if (op === "*") {
        if (!dependsOn(l, v)) return bin("*", l, deriveRaw(r, v))
        if (!dependsOn(r, v)) return bin("*", deriveRaw(l, v), r)
        return bin("+", bin("*", deriveRaw(l, v), r), bin("*", l, deriveRaw(r, v)))
      }
      if (op === "/") {
        if (!dependsOn(r, v)) return bin("/", deriveRaw(l, v), r)
        return bin("/", bin("-", bin("*", deriveRaw(l, v), r), bin("*", l, deriveRaw(r, v))), bin("^", r, num(2)))
      }
      if (op === "^") {
        if (isNum(r) && !dependsOn(l, v)) return num(0)
        if (isNum(r)) {
          // power rule: n * f^(n-1) * f'
          return bin("*", bin("*", r, bin("^", l, num(r.value - 1))), deriveRaw(l, v))
        }
        if (!dependsOn(r, v) && !dependsOn(l, v)) return num(0)
        if (!dependsOn(l, v) && dependsOn(r, v)) {
          // a^g -> a^g * ln(a) * g'
          return bin("*", bin("*", node, call("ln", [l])), deriveRaw(r, v))
        }
        // general f^g -> f^g * (g' ln f + g f'/f)
        return bin(
          "*",
          node,
          bin("+", bin("*", deriveRaw(r, v), call("ln", [l])), bin("/", bin("*", r, deriveRaw(l, v)), l)),
        )
      }
      throw new Error(`Can't differentiate ${formatSymbolicAst(node)}`)
    }
    case "call": {
      if (node.args.length !== 1) throw new Error(`Can't differentiate ${node.name}`)
      const u = node.args[0]
      const du = deriveRaw(u, v)
      if (!dependsOn(u, v)) return num(0)
      const name = node.name.toLowerCase()
      const chain = (inner: AstNode): AstNode => bin("*", inner, du)
      switch (name) {
        case "sin":
          return chain(call("cos", [u]))
        case "cos":
          return chain(un("-", call("sin", [u])))
        case "tan":
          return chain(bin("/", num(1), bin("^", call("cos", [u]), num(2))))
        case "asin":
          return chain(bin("/", num(1), call("sqrt", [bin("-", num(1), bin("^", u, num(2)))])))
        case "acos":
          return chain(un("-", bin("/", num(1), call("sqrt", [bin("-", num(1), bin("^", u, num(2)))]))))
        case "atan":
          return chain(bin("/", num(1), bin("+", num(1), bin("^", u, num(2)))))
        case "sinh":
          return chain(call("cosh", [u]))
        case "cosh":
          return chain(call("sinh", [u]))
        case "tanh":
          return chain(bin("/", num(1), bin("^", call("cosh", [u]), num(2))))
        case "exp":
          return chain(call("exp", [u]))
        case "ln":
          return chain(bin("/", num(1), u))
        case "log":
          return chain(bin("/", num(1), bin("*", u, call("ln", [num(10)]))))
        case "sqrt":
          return chain(bin("/", num(1), bin("*", num(2), call("sqrt", [u]))))
        case "cbrt":
          return chain(bin("/", num(1), bin("*", num(3), bin("^", call("cbrt", [u]), num(2)))))
        case "abs":
          throw new Error("abs isn't differentiable")
        default:
          throw new Error(`Can't differentiate ${node.name}(…)`)
      }
    }
    default:
      throw new Error(`Can't differentiate ${formatSymbolicAst(node)}`)
  }
}

// --- integrate ------------------------------------------------------------------

export function integrateAst(node: AstNode, variable: string): AstNode | null {
  const simplified = simplifyAst(node)
  return integrateInner(simplified, variable)
}

function integrateInner(node: AstNode, v: string): AstNode | null {
  if (!dependsOn(node, v)) return bin("*", node, ident(v))
  const x = ident(v)

  // linearity: integrate term by term
  if (node.type === "binary" && (node.op === "+" || node.op === "-")) {
    const terms = sumTerms(node)
    const integrated: { sign: 1 | -1; node: AstNode }[] = []
    for (const t of terms) {
      const i = integrateInner(t.node, v)
      if (i === null) return null
      integrated.push({ sign: t.sign, node: i })
    }
    return rebuildSum(integrated)
  }

  // constant multiple: pull numeric (or x-independent) factors out
  const t = factorize(node)
  const independent: Term = { coef: t.coef, factors: new Map() }
  const dependent: Term = { coef: 1, factors: new Map() }
  for (const [k2, f] of t.factors) {
    if (dependsOn(f.base, v)) dependent.factors.set(k2, f)
    else independent.factors.set(k2, f)
  }
  if (independent.factors.size > 0 || t.coef !== 1) {
    if (dependent.factors.size === 0) {
      const rebuilt = buildTerm({ coef: t.coef, factors: independent.factors })
      return bin("*", rebuilt ?? num(t.coef), x)
    }
    const depNode = buildTerm({ coef: 1, factors: dependent.factors })
    if (!depNode) return null
    const inner = integrateInner(depNode, v)
    if (inner === null) return null
    const coefNode = buildTerm({ coef: t.coef, factors: independent.factors })
    return coefNode ? simplifyAst(bin("*", coefNode, inner)) : inner
  }

  // single-factor cases
  if (t.factors.size === 1) {
    const [f] = t.factors.values()
    // x^n power rule
    if (sameAst(f.base, x) && Number.isInteger(f.exp)) {
      if (f.exp === -1) return call("ln", [call("abs", [x])])
      return bin("/", bin("^", x, num(f.exp + 1)), num(f.exp + 1))
    }
    if (f.exp === 1) {
      // f.base is a function of x — try the elementary patterns
      return integrateComposite(f.base, v)
    }
    // (linear)^n power rule with substitution
    if (Number.isInteger(f.exp) && f.exp !== -1) {
      const lin = linearIn(f.base, v)
      if (lin) {
        const power = bin("^", f.base, num(f.exp + 1))
        return bin("/", power, num((f.exp + 1) * lin.a))
      }
    }
    if (f.exp === -1) {
      const lin = linearIn(f.base, v)
      if (lin && !sameAst(f.base, x)) return bin("/", call("ln", [call("abs", [f.base])]), num(lin.a))
    }
    return integrateComposite(node, v) ?? uSubstitution(node, v)
  }
  return uSubstitution(node, v)
}

function integrateComposite(node: AstNode, v: string): AstNode | null {
  if (node.type !== "call" || node.args.length !== 1) return null
  const u = node.args[0]
  const name = node.name.toLowerCase()
  const lin = linearIn(u, v)
  if (!lin) {
    // special argument forms in x directly
    if (name === "ln" && isIdent(u, v)) return bin("-", bin("*", ident(v), call("ln", [ident(v)])), ident(v))
    return null
  }
  const { a } = lin
  const div = (inner: AstNode) => (a === 1 ? inner : bin("/", inner, num(a)))
  switch (name) {
    case "exp":
      return div(call("exp", [u]))
    case "sin":
      return div(un("-", call("cos", [u])))
    case "cos":
      return div(call("sin", [u]))
    case "sinh":
      return div(call("cosh", [u]))
    case "cosh":
      return div(call("sinh", [u]))
    case "ln":
      if (a === 1 && isIdent(u, v)) return bin("-", bin("*", ident(v), call("ln", [ident(v)])), ident(v))
      return null
    default:
      return null
  }
}

/** 1/(a^2 + x^2), 1/sqrt(1 - x^2), 1/cos(u)^2 patterns and u-substitution. */
function uSubstitution(node: AstNode, v: string): AstNode | null {
  const x = ident(v)
  const t = factorize(node)
  // 1/cos(ax+b)^2 -> tan(ax+b)/a
  for (const f of t.factors.values()) {
    if (f.exp === -2 && f.base.type === "call" && f.base.name.toLowerCase() === "cos" && f.base.args.length === 1) {
      const lin = linearIn(f.base.args[0], v)
      if (lin && t.factors.size === 1) {
        const tanNode = call("tan", [f.base.args[0]])
        return t.coef === 1 && lin.a === 1
          ? tanNode
          : bin("/", t.coef === 1 ? tanNode : bin("*", num(t.coef), tanNode), num(lin.a))
      }
    }
  }
  if (t.factors.size === 1) {
    const [f] = t.factors.values()
    if (f.exp === -1 && t.coef === 1) {
      // 1/(a^2 + x^2) -> atan(x/a)/a
      if (f.base.type === "binary" && f.base.op === "+") {
        const [l, r] = [f.base.left, f.base.right]
        const xsq = (n: AstNode) => n.type === "binary" && n.op === "^" && isIdent(n.left, v) && isNum(n.right, 2)
        const constTerm = xsq(l) ? r : xsq(r) ? l : null
        if (constTerm && !dependsOn(constTerm, v)) {
          try {
            const a2 = constTerm.type === "number" ? constTerm.value : null
            if (a2 && a2 > 0) {
              const root = Math.sqrt(a2)
              const aNode: AstNode =
                Number.isInteger(root) && root * root === a2 ? num(root) : call("sqrt", [constTerm])
              return bin("/", call("atan", [bin("/", x, aNode)]), aNode)
            }
          } catch {
            /* fall through */
          }
        }
      }
      // 1/sqrt(1 - x^2) -> asin(x)
      if (f.base.type === "call" && f.base.name.toLowerCase() === "sqrt" && f.base.args.length === 1) {
        const inner = f.base.args[0]
        if (
          inner.type === "binary" &&
          inner.op === "-" &&
          isNum(inner.left, 1) &&
          inner.right.type === "binary" &&
          inner.right.op === "^" &&
          isIdent(inner.right.left, v) &&
          isNum(inner.right.right, 2)
        )
          return call("asin", [x])
      }
    }
  }
  // u-substitution: g'(x) * h(g(x)) — look for a composite factor whose inner
  // derivative matches the remaining factors up to a constant.
  const entries = [...t.factors.values()]
  for (let i = 0; i < entries.length; i++) {
    const comp = entries[i]
    if (comp.exp !== 1) continue
    const innerArg = compositeInner(comp.base)
    if (!innerArg) continue
    let du: AstNode
    try {
      du = simplifyAst(deriveRaw(innerArg, v))
    } catch {
      continue
    }
    const others = entries.filter((_, j) => j !== i)
    const restNode = buildTerm({ coef: t.coef, factors: new Map(others.map((o) => [key(o.base), o])) })
    if (!restNode) continue
    // restNode should be du up to a constant factor
    const ratio = constantRatio(restNode, du)
    if (ratio === null) continue
    // Pick a fresh substitution variable that does not collide with any parameter in comp.base or innerArg.
    let subName = "__u"
    let suffix = 1
    while (dependsOn(comp.base, subName) || dependsOn(innerArg, subName) || subName === v) {
      subName = `__u${suffix++}`
    }
    const uIdent = ident(subName)
    const hu = substitute(comp.base, innerArg, uIdent)
    const integrated = integrateInner(hu, subName)
    if (integrated === null) return null
    const back = substitute(integrated, uIdent, innerArg)
    return ratio === 1 ? back : bin("*", num(ratio), back)
  }
  return null
}

function compositeInner(n: AstNode): AstNode | null {
  if (n.type === "call" && n.args.length === 1) return n.args[0]
  if (n.type === "binary" && n.op === "^") return n.left
  return null
}

function substitute(node: AstNode, from: AstNode, to: AstNode): AstNode {
  if (sameAst(node, from)) return to
  if (node.type === "binary")
    return { ...node, left: substitute(node.left, from, to), right: substitute(node.right, from, to) }
  if (node.type === "unary") return { ...node, expr: substitute(node.expr, from, to) }
  if (node.type === "call") return { ...node, args: node.args.map((a) => substitute(a, from, to)) }
  return node
}

/** Returns c when a = c*b for constant c, else null. */
function constantRatio(a: AstNode, b: AstNode): number | null {
  if (sameAst(a, b)) return 1
  const ta = factorize(a)
  const tb = factorize(b)
  if (ta.factors.size !== tb.factors.size) return null
  for (const [k2, fa] of ta.factors) {
    const fb = tb.factors.get(k2)
    if (!fb || fb.exp !== fa.exp) return null
  }
  if (tb.coef === 0) return null
  const r = ta.coef / tb.coef
  return Number.isFinite(r) ? r : null
}

/** If node is linear in v returns {a, b} for a*v + b with a != 0, else null. */
function linearIn(node: AstNode, v: string): { a: number; b: number } | null {
  const dense = polynomialDense(node, v)
  if (!dense || dense.length !== 2 || dense[1] === 0) return null
  return { a: dense[1], b: dense[0] }
}

// --- printer --------------------------------------------------------------------

export function formatSymbolicAst(node: AstNode): string {
  return print(node, 0)
}

function precedence(n: AstNode): number {
  if (n.type === "binary") {
    if (n.op === "+" || n.op === "-") return 1
    if (n.op === "*" || n.op === "/") return 2
    if (n.op === "^") return 3
    return 1
  }
  if (n.type === "unary" || (n.type === "number" && n.value < 0)) return 2
  return 4
}

function print(node: AstNode, parentPrec: number): string {
  const my = precedence(node)
  let out: string
  switch (node.type) {
    case "number":
      out = formatNumber(node.value)
      break
    case "identifier":
      out = node.name
      break
    case "unary":
      out = node.op + print(node.expr, my)
      break
    case "binary": {
      if (node.op === "*") out = printProduct(node)
      else if (node.op === "/") out = printQuotient(node)
      else if (node.op === "^") out = `${print(node.left, my + 1)}^${print(node.right, my + 1)}`
      else out = `${print(node.left, my)} ${node.op} ${print(node.right, my + (node.op === "-" ? 1 : 0))}`
      break
    }
    case "call":
      out = `${node.name}(${node.args.map((a) => print(a, 0)).join(", ")})`
      break
    case "postfix":
      out = `${print(node.expr, 4)}${node.op}`
      break
    case "convert":
      out = `${print(node.expr, 1)} ${node.keyword} ${node.unit}`
      break
    case "member":
      out = `${print(node.object, 4)}.${node.property}`
      break
    case "index":
      out = `${print(node.object, 4)}[${print(node.index, 0)}]`
      break
    case "pipe":
      out = `${print(node.left, 0)} | ${print(node.right, 0)}`
      break
    case "string":
      out = JSON.stringify(node.value)
      break
    case "array":
      out = `[${node.elements.map((e) => print(e, 0)).join(", ")}]`
      break
    case "comparison":
      out = node.operands.map((o, i) => (i === 0 ? print(o, 0) : `${node.operators[i - 1]} ${print(o, 0)}`)).join(" ")
      break
    case "invocation":
      out = `${print(node.callee, 4)}(${node.args.map((a) => print(a, 0)).join(", ")})`
      break
    case "object":
      out = `{${node.properties.map((p) => `${p.key}: ${print(p.value, 0)}`).join(", ")}}`
      break
    default:
      out = ""
  }
  return my < parentPrec ? `(${out})` : out
}

function printProduct(node: Extract<AstNode, { type: "binary" }>): string {
  // flatten the product chain, then print with juxtaposition
  const factors: AstNode[] = []
  const walk = (n: AstNode) => {
    if (n.type === "binary" && n.op === "*") {
      walk(n.left)
      walk(n.right)
    } else factors.push(n)
  }
  walk(node)
  // Juxtapose only when standard and re-parseable: number × identifier/call/paren
  // (2x, 3cos(3x), 2(x + 1)) or paren × paren ((x - 2)(x - 3)). Everything else
  // (x ln(x), sin(x) cos(x), a b) needs an explicit `*` or it won't re-parse.
  const printed = factors.map((f) => print(f, precedence(node)))
  let out = printed[0] ?? ""
  for (let k = 1; k < printed.length; k++) {
    const prev = factors[k - 1]
    const prevStr = printed[k - 1]
    const nextStr = printed[k]
    const juxtapose =
      (prev.type === "number" && /^[A-Za-z(]/.test(nextStr)) ||
      (prevStr.endsWith(")") && nextStr.startsWith("(")) ||
      // x^2(2x + 3): a power can't parse as a function call, so juxtaposition re-parses
      (prev.type === "binary" && prev.op === "^" && nextStr.startsWith("("))
    out += juxtapose ? nextStr : ` * ${nextStr}`
  }
  return out
}

function printQuotient(node: Extract<AstNode, { type: "binary" }>): string {
  const left = print(node.left, precedence(node))
  const rightNeedsParens =
    node.right.type === "binary" &&
    (node.right.op === "*" || node.right.op === "/" || node.right.op === "+" || node.right.op === "-")
  const right = print(node.right, precedence(node) + (rightNeedsParens ? 1 : 0))
  return `${left} / ${right}`
}

function formatNumber(n: number): string {
  if (Number.isInteger(n)) return String(n)
  return String(Number(n.toPrecision(12)))
}

// ============================================================================
// Step-by-step symbolic calculus, solving, Taylor series, and limits
// ============================================================================

export interface SymbolicStep {
  expr: string
  note: string
}

const fmt = formatSymbolicAst
const dOf = (n: AstNode, v: string) => `d/d${v}(${fmt(n)})`

/** Differentiate with pedagogical steps. Result matches differentiateAst exactly. */
export function differentiateWithSteps(node: AstNode, variable: string): { result: AstNode; steps: SymbolicStep[] } {
  const steps: SymbolicStep[] = [{ expr: dOf(node, variable), note: "Differentiate" }]
  const raw = deriveAnnotated(node, variable, steps, 0)
  const result = simplifyAst(raw)
  const rawStr = fmt(raw)
  const resultStr = fmt(result)
  if (steps.length === 1 || steps[steps.length - 1].expr !== rawStr)
    steps.push({ expr: rawStr, note: ruleName(node, variable) })
  if (resultStr !== steps[steps.length - 1].expr) steps.push({ expr: resultStr, note: "Simplify" })
  // Cap: keep first, the main rule steps, and simplify
  return { result, steps: steps.slice(0, 8) }
}

function ruleName(node: AstNode, v: string): string {
  if (node.type === "binary") {
    if (node.op === "+" || node.op === "-") return "Sum/difference rule"
    if (node.op === "*") {
      if (!dependsOn(node.left, v) || !dependsOn(node.right, v)) return "Constant multiple rule"
      return "Product rule"
    }
    if (node.op === "/") return "Quotient rule"
    if (node.op === "^") {
      if (!dependsOn(node.left, v) && dependsOn(node.right, v)) return "Exponential rule"
      if (dependsOn(node.left, v) && dependsOn(node.right, v)) return "Logarithmic differentiation"
      return "Power rule"
    }
  }
  if (node.type === "call") {
    const inner = node.args[0]
    if (inner && dependsOn(inner, v) && !(inner.type === "identifier" && inner.name === v)) return "Chain rule"
    return `${node.name} rule`
  }
  if (node.type === "identifier") return "Variable rule"
  return "Constant rule"
}

function deriveAnnotated(node: AstNode, v: string, steps: SymbolicStep[], depth: number): AstNode {
  const raw = deriveRaw(node, v)
  if (depth < 2 && dependsOn(node, v)) {
    const note = ruleName(node, v)
    const exprStr = fmt(lightClean(raw))
    if (steps[steps.length - 1].expr !== exprStr) steps.push({ expr: exprStr, note })
  }
  return raw
}

/** Cosmetic cleanup for intermediate steps: drop * 1, ^ 1, + 0 without full simplification. */
function lightClean(n: AstNode): AstNode {
  if (n.type === "binary") {
    const l = lightClean(n.left),
      r = lightClean(n.right)
    if (n.op === "*") {
      if (isNum(l, 1)) return r
      if (isNum(r, 1)) return l
      if (isNum(l, 0) || isNum(r, 0)) return num(0)
    }
    if (n.op === "+") {
      if (isNum(l, 0)) return r
      if (isNum(r, 0)) return l
    }
    if (n.op === "-") {
      if (isNum(r, 0)) return l
    }
    if (n.op === "^" && isNum(r, 1)) return l
    return { ...n, left: l, right: r }
  }
  if (n.type === "unary") return { ...n, expr: lightClean(n.expr) }
  if (n.type === "call") return { ...n, args: n.args.map(lightClean) }
  return n
}

/** Integrate with pedagogical steps; null when no closed form exists. */
export function integrateWithSteps(node: AstNode, variable: string): { result: AstNode; steps: SymbolicStep[] } | null {
  const result = integrateAst(node, variable)
  if (result === null) return null
  const x = variable
  const steps: SymbolicStep[] = [{ expr: `∫ ${fmt(node)} d${x}`, note: "Integrate" }]
  const terms = sumTerms(node)
  if (terms.length > 1)
    steps.push({
      expr: terms
        .map((t, idx) => `${idx === 0 ? (t.sign < 0 ? "-" : "") : t.sign < 0 ? " - " : " + "}∫ ${fmt(t.node)} d${x}`)
        .join(""),
      note: "Linearity: integrate term by term",
    })
  else {
    const note = integralRuleName(node, x)
    if (note) steps.push({ expr: fmt(result), note })
  }
  const finalStr = `${fmt(result)} + C`
  if (steps[steps.length - 1].expr !== finalStr && steps[steps.length - 1].expr !== fmt(result))
    steps.push({
      expr: fmt(result),
      note:
        steps.length > 1 && steps[steps.length - 1].note === "Linearity: integrate term by term"
          ? (integralRuleName(node, x) ?? "Apply integration rules")
          : "Integrate",
    })
  steps.push({ expr: finalStr, note: "Add the constant of integration" })
  // dedupe consecutive identical exprs
  const out: SymbolicStep[] = []
  for (const s of steps) if (!out.length || out[out.length - 1].expr !== s.expr) out.push(s)
  return { result, steps: out.slice(0, 8) }
}

function integralRuleName(node: AstNode, v: string): string | null {
  const simplified = simplifyAst(node)
  const t = factorize(simplified)
  for (const f of t.factors.values()) {
    if (!dependsOn(f.base, v)) continue
    if (f.base.type === "identifier" && Number.isInteger(f.exp))
      return f.exp === -1 ? "1/x integrates to ln(abs(x))" : "Power rule"
    if (f.base.type === "call") {
      const name = f.base.name.toLowerCase()
      if (["sin", "cos", "tan"].includes(name)) return "Trig rule"
      if (name === "exp") return "Exponential rule"
      if (name === "ln") return "Integration by parts"
      return "u-substitution"
    }
    if (f.base.type === "binary" && f.base.op === "+") return "u-substitution"
    if (dependsOn(f.base, v)) return "u-substitution"
  }
  return null
}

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

function dedupeSteps(steps: SymbolicStep[]): SymbolicStep[] {
  const out: SymbolicStep[] = []
  for (const s of steps) if (!out.length || out[out.length - 1].expr !== s.expr) out.push(s)
  return out
}

// --- taylorAst ----------------------------------------------------------------

const FACTORIAL = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800, 479001600]

/** Snap x to a simple rational p/q with small denominator, or null. */
function snapRational(x: number): { p: number; q: number } | null {
  if (!Number.isFinite(x)) return null
  const tolerance = 8 * Number.EPSILON * Math.min(Math.abs(x), 1)
  const ri = Math.round(x)
  if (Math.abs(x - ri) <= tolerance) return { p: ri, q: 1 }
  for (let q = 2; q <= 720; q++) {
    const p = Math.round(x * q)
    if (Math.abs(x - p / q) <= tolerance && Math.abs(p) < 1e9) return { p, q }
  }
  return null
}

export function taylorAst(
  node: AstNode,
  variable: string,
  center: number,
  order: number,
  evalAtCenter: (ast: AstNode) => number,
): { result: AstNode; steps: SymbolicStep[] } {
  if (!Number.isFinite(center)) throw new Error("taylor center must be a finite number")
  if (!Number.isInteger(order) || order < 0 || order > 12)
    throw new Error("taylor order must be an integer between 0 and 12")
  const x = ident(variable)
  const shifted = center === 0 ? x : bin("-", x, num(center))
  const steps: SymbolicStep[] = []
  let cur: AstNode = node
  // Signed terms assembled without constant folding, so coefficients stay exact
  // fractions: x - x^3 / 6 + x^5 / 120.
  const signed: { sign: 1 | -1; ast: AstNode }[] = []
  for (let k = 0; k <= order; k++) {
    const val = evalAtCenter(cur)
    if (!Number.isFinite(val)) throw new Error(`taylor: the ${k}th derivative isn't finite at the center`)
    const coefVal = val / FACTORIAL[k]
    if (coefVal !== 0) {
      const snapped = snapRational(coefVal)
      const p = snapped ? snapped.p : 0
      const q = snapped ? snapped.q : 0
      const sign: 1 | -1 = coefVal < 0 ? -1 : 1
      const power = k === 0 ? null : k === 1 ? shifted : bin("^", shifted, num(k))
      let absTerm: AstNode
      if (snapped) {
        const absP = Math.abs(p)
        if (power === null) absTerm = q === 1 ? num(absP) : bin("/", num(absP), num(q))
        else if (q === 1) absTerm = absP === 1 ? power : bin("*", num(absP), power)
        else absTerm = absP === 1 ? bin("/", power, num(q)) : bin("/", bin("*", num(absP), power), num(q))
      } else {
        const coefNode = num(Number(Math.abs(coefVal).toPrecision(12)))
        absTerm = power === null ? coefNode : isNum(coefNode, 1) ? power : bin("*", coefNode, power)
      }
      signed.push({ sign, ast: absTerm })
      const derivLabel = k === 0 ? `f(${fmtNum(center)})` : `f^(${k})(${fmtNum(center)}) / ${k}!`
      steps.push({ expr: (sign < 0 ? "-" : "") + fmt(absTerm), note: `${derivLabel} term` })
    }
    if (k < order) {
      cur = differentiateAst(cur, variable)
      assertSymbolicSize(cur, "taylor")
    }
  }
  let result: AstNode
  if (!signed.length) result = num(0)
  else {
    result = signed[0].sign < 0 ? un("-", signed[0].ast) : signed[0].ast
    for (let i = 1; i < signed.length; i++) result = bin(signed[i].sign < 0 ? "-" : "+", result, signed[i].ast)
  }
  steps.push({ expr: fmt(result), note: "Taylor polynomial" })
  return { result, steps: dedupeSteps(steps) }
}

const fmtNum = (n: number) => formatNumber(n)

// --- limitSymbolic --------------------------------------------------------------

// A known coefficient gives f(x) ~ coefficient * |x|^degree. A null
// coefficient gives only an upper bound O(|x|^degree), e.g. for sin(x).
interface Growth {
  degree: number
  coefficient: number | null
}

function growthAtInfinity(
  node: AstNode,
  variable: string,
  sign: number,
  evalNumeric: (ast: AstNode, x: number) => number,
): Growth | null {
  const growthOf = (part: AstNode) => growthAtInfinity(part, variable, sign, evalNumeric)
  const constant = (coefficient: number): Growth => ({ degree: 0, coefficient })
  const polynomial = literalPolynomialCoefficients(node, variable, 32)
  if (polynomial) {
    const degree = polynomial.length - 1
    return { degree, coefficient: polynomial[degree] * sign ** degree }
  }
  if (node.type === "number") return constant(node.value)
  if (node.type === "identifier") {
    if (node.name === variable) return { degree: 1, coefficient: sign }
    const value = safeEval(evalNumeric, node, 0)
    return Number.isFinite(value) ? constant(value) : null
  }
  if (node.type === "unary" && (node.op === "-" || node.op === "+")) {
    const inner = growthOf(node.expr)
    return (
      inner && {
        degree: inner.degree,
        coefficient: inner.coefficient === null ? null : inner.coefficient * (node.op === "-" ? -1 : 1),
      }
    )
  }
  if (node.type === "call" && node.args.length === 1) {
    const argument = growthOf(node.args[0])
    if (!argument) return null
    const { degree, coefficient } = argument
    if (node.name === "sin" || node.name === "cos") {
      if (degree < 0) return node.name === "sin" ? argument : constant(1)
      const angle = degree === 0 ? coefficient : null
      return angle === null
        ? { degree: 0, coefficient: null }
        : constant(node.name === "sin" ? Math.sin(angle) : Math.cos(angle))
    }
    if (coefficient === null) return null
    if (node.name === "sqrt" && coefficient > 0) return { degree: degree / 2, coefficient: Math.sqrt(coefficient) }
    if (node.name === "abs") return { degree, coefficient: Math.abs(coefficient) }
    if (node.name === "atan") {
      if (degree > 0 && coefficient !== 0) return constant((Math.sign(coefficient) * Math.PI) / 2)
      return degree < 0 ? argument : constant(Math.atan(coefficient))
    }
    if (node.name === "exp") {
      if (degree < 0) return constant(1)
      if (degree > 0 && coefficient < 0) return { degree: -Infinity, coefficient: null }
      if (degree === 0 && Number.isFinite(Math.exp(coefficient)) && Math.exp(coefficient) > 0)
        return constant(Math.exp(coefficient))
    }
    return null
  }
  if (node.type !== "binary") return null
  // exp(g) outgrows every fixed power if g grows like a positive power.
  if (node.op === "/" && node.right.type === "call" && node.right.name === "exp" && node.right.args.length === 1) {
    const exponent = growthOf(node.right.args[0])
    if (
      exponent &&
      exponent.degree > 0 &&
      exponent.coefficient !== null &&
      exponent.coefficient > 0 &&
      growthOf(node.left)
    )
      return { degree: -Infinity, coefficient: null }
  }
  const right = growthOf(node.right)
  if (!right) return null
  // log of a positive power grows more slowly than any positive power.
  if (
    node.op === "/" &&
    right.degree > 0 &&
    right.coefficient &&
    node.left.type === "call" &&
    ["ln", "log"].includes(node.left.name) &&
    node.left.args.length === 1
  ) {
    const argument = growthOf(node.left.args[0])
    if (argument && argument.coefficient !== null && argument.coefficient > 0 && Number.isFinite(argument.degree))
      return { degree: -right.degree / 2, coefficient: null }
  }
  const left = growthOf(node.left)
  if (!left) return null
  const a = left.coefficient,
    b = right.coefficient
  if (node.op === "+" || node.op === "-") {
    const signedB = b === null ? null : node.op === "-" ? -b : b
    if (left.degree > right.degree) return left
    if (right.degree > left.degree) return { degree: right.degree, coefficient: signedB }
    // Without an exact polynomial, cancellation can leave floating-point noise
    // whose sign and magnitude cannot establish a leading term.
    if (
      a === null ||
      signedB === null ||
      Math.abs(a + signedB) <= 8 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(signedB))
    )
      return { degree: left.degree, coefficient: null }
    return { degree: left.degree, coefficient: a + signedB }
  }
  if (node.op === "*" || node.op === "/") {
    if (node.op === "/" && (b === null || b === 0)) return null
    const degree = node.op === "*" ? left.degree + right.degree : left.degree - right.degree
    if (a === null || b === null) return { degree, coefficient: null }
    const coefficient = node.op === "*" ? a * b : a / b
    return Number.isFinite(coefficient) && (coefficient !== 0 || a === 0 || b === 0) ? { degree, coefficient } : null
  }
  if (node.op === "^") {
    const exponent = isNum(node.right)
      ? node.right.value
      : node.right.type === "unary" && node.right.op === "-" && isNum(node.right.expr)
        ? -node.right.expr.value
        : null
    if (exponent === null || exponent === 0 || (!Number.isInteger(exponent) && (a === null || a <= 0))) return null
    if (exponent < 0 && (a === null || a === 0)) return null
    const degree = left.degree * exponent
    if (a === null) return { degree, coefficient: null }
    const coefficient = a ** exponent
    return Number.isFinite(coefficient) && (coefficient !== 0 || a === 0) ? { degree, coefficient } : null
  }
  return null
}

export function limitSymbolic(
  node: AstNode,
  variable: string,
  point: number | "infinity" | "-infinity",
  dir: "+" | "-" | null,
  evalNumeric: (ast: AstNode, x: number) => number,
): { value: number | string; steps: SymbolicStep[] } {
  const steps: SymbolicStep[] = [{ expr: `lim ${fmt(node)} as ${variable} → ${point}`, note: "Evaluate the limit" }]

  if (point === "infinity" || point === "-infinity") {
    const sign = point === "infinity" ? 1 : -1
    const growthOf = (part: AstNode) => growthAtInfinity(part, variable, sign, evalNumeric)
    // Rationalize a difference of leading terms before taking their orders.
    let expression = node
    if (
      node.type === "binary" &&
      node.op === "-" &&
      node.left.type === "call" &&
      node.left.name === "sqrt" &&
      node.left.args.length === 1
    ) {
      const numerator = bin("-", node.left.args[0], bin("*", node.right, node.right))
      const conjugate = bin("+", node.left, node.right)
      if (growthOf(conjugate)?.coefficient) expression = bin("/", numerator, conjugate)
    }
    const growth = growthOf(expression)
    if (growth && (growth.degree < 0 || (growth.coefficient !== null && Number.isFinite(growth.coefficient)))) {
      const coefficient = growth.coefficient ?? 0
      const value =
        growth.degree < 0
          ? 0
          : growth.degree === 0
            ? coefficient
            : coefficient > 0
              ? "∞"
              : coefficient < 0
                ? "-∞"
                : null
      if (value !== null) {
        steps.push({ expr: String(value), note: "Compare the leading powers at infinity" })
        return { value, steps }
      }
    }
    if (node.type === "call" && ["ln", "log", "exp"].includes(node.name) && node.args.length === 1) {
      const argument = growthOf(node.args[0])
      if (argument && argument.degree > 0 && argument.coefficient) {
        const value = argument.coefficient > 0 ? "∞" : node.name === "exp" ? 0 : null
        if (value !== null) {
          steps.push({ expr: String(value), note: "Apply the function limit to its argument" })
          return { value, steps }
        }
      }
    }
    throw new Error(`Couldn't evaluate the limit at ${point}`)
  }

  // Extrapolate three geometrically spaced samples before treating their trend
  // as evidence for a value. Falling error alone also occurs at a jump.
  const extrapolate = (samples: number[]) => {
    const [a, b, c] = samples
    if (![a, b, c].every(Number.isFinite)) return null
    const first = b - a,
      last = c - b
    if (last === 0) return c
    const ratio = last / first
    if (!Number.isFinite(ratio) || Math.abs(ratio) >= 0.8) return null
    return c + (last * ratio) / (1 - ratio)
  }

  const approaches = (expr: AstNode, target: number, side: number) => {
    const scale = Math.max(1, Math.abs(point))
    const samples = [1e-7, 1e-9, 1e-11, 1e-13].map((h) => safeEval(evalNumeric, expr, point + side * scale * h))
    const estimate = extrapolate(samples.slice(1))
    const previous = extrapolate(samples.slice(0, 3))
    if (estimate === null || previous === null) return false
    // Scale by the nearby values at a zero so small nonzero jumps remain visible.
    const tolerance = 1e-7 * Math.max(Math.abs(target), Math.abs(estimate), Math.abs(samples[2] - samples[3]))
    return Math.abs(target - estimate) <= tolerance && Math.abs(previous - estimate) <= tolerance
  }
  const direct = safeEval(evalNumeric, node, point)
  if (Number.isFinite(direct)) {
    if ((dir === "+" || approaches(node, direct, -1)) && (dir === "-" || approaches(node, direct, 1))) {
      steps.push({ expr: formatNumber(direct), note: "Direct substitution" })
      return { value: direct, steps }
    }
  }

  // indeterminate: try algebraic cancellation then L'Hôpital on quotients
  if (node.type === "binary" && node.op === "/") {
    let numN: AstNode = node.left,
      denN: AstNode = node.right
    const n0 = safeEval(evalNumeric, numN, point)
    const d0 = safeEval(evalNumeric, denN, point)
    const zeroZero = n0 === 0 && d0 === 0
    const isInfinity = (value: number) => Math.abs(value) === Infinity
    const infInf = isInfinity(n0) && isInfinity(d0)
    if (zeroZero) {
      // algebraic cancellation: factor out (x - point) from both if polynomial
      const simplified = simplifyAst(node)
      if (!sameAst(simplified, node)) {
        const retry = safeEval(evalNumeric, simplified, point)
        if (Number.isFinite(retry) && approaches(simplified, retry, -1) && approaches(simplified, retry, 1)) {
          steps.push({ expr: fmt(simplified), note: "Simplify / cancel common factor" })
          steps.push({ expr: formatNumber(retry), note: "Direct substitution" })
          return { value: retry, steps }
        }
      }
    }
    if (zeroZero || infInf) {
      try {
        let curN = numN,
          curD = denN
        let form = zeroZero ? "0/0" : "∞/∞"
        const ruleSteps: SymbolicStep[] = []
        for (let round = 0; round < 4; round++) {
          curN = differentiateAst(curN, variable)
          curD = differentiateAst(curD, variable)
          ruleSteps.push({ expr: `${fmt(curN)} / ${fmt(curD)}`, note: `L'Hôpital's rule (${form})` })
          const vn = safeEval(evalNumeric, curN, point)
          const vd = safeEval(evalNumeric, curD, point)
          if (Number.isFinite(vn) && Number.isFinite(vd) && vd !== 0 && Number.isFinite(vn / vd)) {
            const val = vn / vd
            const scale = Math.max(1, Math.abs(point))
            const definedOnSide = (side: -1 | 1) =>
              [1e-3, 1e-4, 1e-5].every((h) => Number.isFinite(safeEval(evalNumeric, node, point + side * scale * h)))
            const leftOk = dir === "+" || definedOnSide(-1)
            const rightOk = dir === "-" || definedOnSide(1)
            if (leftOk && rightOk) {
              steps.push(...ruleSteps, { expr: formatNumber(val), note: "Direct substitution" })
              return { value: val, steps }
            }
            break
          }
          if (vn === 0 && vd === 0) form = "0/0"
          else if (isInfinity(vn) && isInfinity(vd)) form = "∞/∞"
          else break
        }
      } catch {
        /* not differentiable symbolically (e.g. abs) — fall back to numerical probing */
      }
    }
  } else {
    // non-quotient indeterminate: try simplify + resubstitute
    const simplified = simplifyAst(node)
    if (!sameAst(simplified, node)) {
      const retry = safeEval(evalNumeric, simplified, point)
      if (Number.isFinite(retry) && approaches(simplified, retry, -1) && approaches(simplified, retry, 1)) {
        steps.push({ expr: fmt(simplified), note: "Simplify / cancel common factor" })
        steps.push({ expr: formatNumber(retry), note: "Direct substitution" })
        return { value: retry, steps }
      }
    }
  }

  // numerical fallback
  const hs = [1e-3, 1e-5, 1e-7, 1e-9, 1e-11, 1e-13, 1e-15].filter((h) => point + h !== point && point - h !== point)
  const converge = (side: -1 | 1): number | string | null => {
    const vals = hs.map((h) => safeEval(evalNumeric, node, point + side * h))
    const finite = vals.filter((v) => Number.isFinite(v)) as number[]
    if (finite.length < 2) {
      if (finite.length === 0) {
        const last = vals[vals.length - 1]
        // only genuine infinities diverge — NaN means the function is undefined there
        if (last === Infinity) return "∞"
        if (last === -Infinity) return "-∞"
      }
      return null
    }
    const last2 = finite.slice(-2)
    if (Math.abs(last2[1] - last2[0]) <= 1e-7 * Math.max(...last2.map(Math.abs), Number.MIN_VALUE)) {
      const decayingToZero =
        last2[1] === 0 ||
        (Math.abs(last2[1]) <= 1e-12 && Math.abs(last2[0]) <= 1e-12 && Math.abs(last2[1]) < 0.5 * Math.abs(finite[0]))
      if (decayingToZero) return 0
      const snapped = snapRational(finite[finite.length - 1])
      return snapped ? snapped.p / snapped.q : finite[finite.length - 1]
    }
    const estimate = extrapolate(vals.slice(-3)),
      previous = extrapolate(vals.slice(-4, -1))
    if (
      estimate !== null &&
      previous !== null &&
      Math.abs(estimate - previous) <= 1e-7 * Math.max(Math.abs(estimate), Math.abs(previous))
    ) {
      return estimate
    }
    // divergence check: magnitudes growing
    if (finite.length >= 3) {
      const tail = finite.slice(-3).map(Math.abs)
      const sameSign = finite.slice(-3).every((v) => Math.sign(v) === Math.sign(finite.at(-1)!))
      if (sameSign && tail[2] > tail[1] * 5 && tail[1] > tail[0] * 5) {
        const s = finite[finite.length - 1] >= 0 ? "∞" : "-∞"
        return s
      }
    }
    // slow logarithmic-style divergence: steady same-sign monotonic growth
    if (finite.length >= 4) {
      const tail4 = finite.slice(-4)
      const sameSign = tail4.every((v) => v > 0) || tail4.every((v) => v < 0)
      const growing = tail4.every((v, i) => i === 0 || Math.abs(v) > Math.abs(tail4[i - 1]) + 1)
      const last = tail4[tail4.length - 1]
      if (sameSign && growing && Math.abs(last) > 10) return last > 0 ? "∞" : "-∞"
    }
    return null
  }
  const leftL = converge(-1)
  const rightL = converge(1)
  const pick = dir === "+" ? rightL : dir === "-" ? leftL : null
  if (dir && typeof pick === "number") {
    steps.push({ expr: formatNumber(pick), note: `Approach from the ${dir === "+" ? "right" : "left"}` })
    return { value: pick, steps }
  }
  if (dir && typeof pick === "string") {
    steps.push({ expr: pick, note: `Approach from the ${dir === "+" ? "right" : "left"}` })
    return { value: pick, steps }
  }
  if (!dir) {
    if (
      typeof leftL === "number" &&
      typeof rightL === "number" &&
      Math.abs(leftL - rightL) <= 1e-7 * Math.max(Math.abs(leftL), Math.abs(rightL))
    ) {
      const val = leftL === 0 && rightL === 0 ? 0 : rightL
      steps.push({ expr: formatNumber(val), note: "Approach from both sides" })
      return { value: val, steps }
    }
    if (leftL === rightL && typeof leftL === "string") {
      steps.push({ expr: leftL, note: "Diverges" })
      return { value: leftL, steps }
    }
    throw new Error("Limit does not exist (left and right limits differ)")
  }
  throw new Error("Couldn't evaluate the limit")
}

function safeEval(evalNumeric: (ast: AstNode, x: number) => number, ast: AstNode, x: number): number {
  try {
    const v = evalNumeric(ast, x)
    return typeof v === "number" ? v : NaN
  } catch {
    return NaN
  }
}
