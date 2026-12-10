// Polynomials and factoring over the rationals.

import type { AstNode } from "./parser"
import {
  type Term,
  bin,
  distribute,
  factorize,
  ident,
  key,
  num,
  rebuildSum,
  simplifyAst,
  sumTerms,
  un,
} from "./symbolic-core"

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
