// Symbolic AST core: size budget, constructors, term algebra, simplify, expand and printing.

import type { AstNode } from "./parser"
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

export function assertSymbolicSize(node: AstNode, op = "Symbolic operation"): void {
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
export const num = (value: number): AstNode => ({ type: "number", value })
export const ident = (name: string): AstNode => ({ type: "identifier", name })
export const bin = (op: string, left: AstNode, right: AstNode): AstNode => ({ type: "binary", op, left, right })
export const un = (op: string, expr: AstNode): AstNode => ({ type: "unary", op, expr })
export const call = (name: string, args: AstNode[]): AstNode => ({ type: "call", name, args })

export const isNum = (n: AstNode, v?: number): n is Extract<AstNode, { type: "number" }> =>
  n.type === "number" && (v === undefined || n.value === v)
export const isIdent = (n: AstNode, name?: string): boolean =>
  n.type === "identifier" && (name === undefined || n.name === name)

export function sameAst(a: AstNode, b: AstNode): boolean {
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
export const key = (n: AstNode): string => JSON.stringify(stripMeta(n))

// --- term/factor algebra -----------------------------------------------------

export interface Term {
  coef: number
  factors: Map<string, { base: AstNode; exp: number }>
}

/** Split a sum/difference tree into signed term nodes. */
export function sumTerms(n: AstNode): { sign: 1 | -1; node: AstNode }[] {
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
export function factorize(n: AstNode): Term {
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

export function buildTerm(t: Term): AstNode | null {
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

export function distribute(node: AstNode, depth = 0, state: { ops: number } = { ops: 0 }): AstNode {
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

export function rebuildSum(terms: { sign: 1 | -1; node: AstNode }[]): AstNode {
  let out: AstNode | null = null
  for (const { sign, node } of terms) {
    if (!out) out = sign === -1 ? un("-", node) : node
    else out = bin(sign === -1 ? "-" : "+", out, node)
  }
  return out ?? num(0)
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

export function formatNumber(n: number): string {
  if (Number.isInteger(n)) return String(n)
  return String(Number(n.toPrecision(12)))
}
