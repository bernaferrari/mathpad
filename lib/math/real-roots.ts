import { ExecutionBudget, ExecutionLimitError, PrecisionError } from "./limits"
import type { AstNode } from "./parser"
import { exactPolynomial } from "./polynomial"
import { abs, addRational, divideRational, fromLiteral, integer, projectRational, type Rational } from "./rational"
import type { ExecutionContext } from "./types"

/** Don't silently merge distinct boundaries when their gap is at machine precision. */
export function sameRoot(a: number, b: number) {
  if (a === b) return true
  const gap = Math.abs(a - b)
  if (gap === Number.MIN_VALUE || gap <= 2 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b)))
    throw new PrecisionError()
  return false
}

// Ascending powers. Dividing by positive content preserves every sign in
// Sturm's sequence and keeps the integer remainders small.
type Polynomial = bigint[]

function gcd(a: bigint, b: bigint) {
  while (b) [a, b] = [b, a % b]
  return abs(a)
}

function primitive(p: Polynomial) {
  while (p.length && p.at(-1) === 0n) p.pop()
  const content = p.reduce(gcd, 0n)
  return content > 1n ? p.map((c) => c / content) : p
}

function derivative(p: Polynomial) {
  return p.slice(1).map((c, i) => c * BigInt(i + 1))
}

function sturm(coefficients: Rational[], budget: ExecutionBudget) {
  let denominator = 1n
  for (const c of coefficients) {
    denominator *= c.denominator / gcd(denominator, c.denominator)
    if (denominator.toString(2).length > 4096) return null
  }
  const first = primitive(coefficients.map((c) => c.numerator * (denominator / c.denominator)))
  const chain = [first, derivative(first)]
  while (chain.at(-1)!.length > 1) {
    const divisor = chain.at(-1)!
    const lead = divisor.at(-1)!
    let remainder = chain.at(-2)!
    // Pseudo-division by |lead| avoids rational rounding and sign flips.
    while (remainder.length >= divisor.length) {
      budget.check(remainder.length)
      const shift = remainder.length - divisor.length
      const scale = remainder.at(-1)! * (lead < 0n ? -1n : 1n)
      remainder = primitive(remainder.map((c, i) => c * abs(lead) - scale * (divisor[i - shift] ?? 0n)))
      if (remainder.some((c) => abs(c).toString(2).length > 8192)) return null
    }
    if (!remainder.length) break
    chain.push(remainder.map((c) => -c))
  }
  return chain
}

function sign(p: Polynomial, x: Rational) {
  let value = p.at(-1)!
  let denominator = 1n
  for (let i = p.length - 2; i >= 0; i--) {
    denominator *= x.denominator
    value = value * x.numerator + p[i] * denominator
  }
  return value === 0n ? 0 : value < 0n ? -1 : 1
}

function decimal(x: number) {
  if (!x) return integer(0n)
  const value = fromLiteral(String(Math.abs(x)))!
  return x < 0 ? { ...value, numerator: -value.numerator } : value
}

/** Count distinct real zeros exactly. Only the final location is rounded.
 * null means unsupported input, [] means the polynomial has no real zeros. */
export function isolateRealRoots(node: AstNode, name: string, budget: ExecutionBudget) {
  const coefficients = exactPolynomial(node, name, 12)
  if (!coefficients || coefficients.length < 4) return null
  return isolate(coefficients, budget)
}

/** All factors in one solve must use the same precision. Resolve names such
 * as π before multiplying out a factor shared by numerator and denominator. */
export function boundaryRootsFor(name: string, ctx: ExecutionContext) {
  const budget = (ctx.budget ??= new ExecutionBudget())
  const linearRoots = new Map<number, Rational>()
  const resolve = (leaf: AstNode) => {
    try {
      const value = ctx.evaluateAst(leaf, ctx)
      return typeof value === "number" && Number.isFinite(value) ? decimal(value) : null
    } catch (error) {
      if (error instanceof ExecutionLimitError) throw error
      return null
    }
  }
  return (node: AstNode): number[] | "all" | null => {
    const coefficients = exactPolynomial(node, name, 12, resolve)
    if (!coefficients) return null
    if (coefficients.length === 1) return coefficients[0].numerator === 0n ? "all" : []
    if (coefficients.length === 2) {
      const root = divideRational({ ...coefficients[0], numerator: -coefficients[0].numerator }, coefficients[1])
      const { value } = projectRational(root)
      // Distinct decimal endpoints can project to the very same double.
      const previous = linearRoots.get(value)
      if (previous && (previous.numerator !== root.numerator || previous.denominator !== root.denominator))
        throw new PrecisionError()
      linearRoots.set(value, root)
      return [value]
    }
    return isolate(coefficients, budget)?.map((root) => root.value) ?? null
  }
}

function isolate(coefficients: Rational[], budget: ExecutionBudget) {
  const chain = sturm(coefficients, budget)
  if (!chain) return null
  const variations = (x: Rational) => {
    budget.check(chain.length)
    let previous = 0,
      changes = 0
    for (let p of chain) {
      let s = sign(p, x)
      // Use the right limit at an endpoint. Even at a multiple root,
      // where the whole sequence vanishes, V(a)-V(b) counts (a,b].
      while (!s) {
        p = derivative(p)
        s = sign(p, x)
      }
      if (previous && previous !== s) changes++
      previous = s
    }
    return changes
  }
  const p = chain[0]
  const leading = abs(p.at(-1)!)
  const largest = p.reduce((m, c) => (abs(c) > m ? abs(c) : m), 0n)
  // Strict Cauchy bound rounded outwards to a power of two.
  const bound = 2 ** ((largest / leading).toString(2).length + 1)
  if (!Number.isFinite(bound)) return null
  const first = variations(decimal(-bound)),
    last = variations(decimal(bound))
  type Interval = [number, number]
  const pending = [{ lo: -bound, hi: bound, first, last, bracket: undefined as Interval | undefined }]
  const roots: { value: number; exact: boolean; interval: Interval }[] = []
  while (pending.length) {
    const { lo, hi, first, last, bracket } = pending.pop()!
    if (first === last) continue
    const interval: Interval = bracket ?? [lo, hi]
    const nextBracket = first - last === 1 && hi - lo <= 1 ? interval : undefined
    const mid = lo < 0 && hi > 0 ? 0 : lo + (hi - lo) / 2
    if (first - last === 1 && sign(p, decimal(hi)) === 0) {
      roots.push({ value: hi, exact: true, interval })
    } else if (mid === lo || mid === hi) {
      if (first - last !== 1) throw new Error("The roots are too close to distinguish at this precision")
      const sum = addRational(decimal(lo), decimal(hi))
      const value = variations({ numerator: sum.numerator, denominator: 2n * sum.denominator }) === last ? lo : hi
      if (value === 0) throw new Error("The solution is outside the representable numeric range")
      roots.push({ value, exact: false, interval })
    } else {
      const split = variations(decimal(mid))
      if (split > last) pending.push({ lo: mid, hi, first: split, last, bracket: nextBracket })
      if (first > split) pending.push({ lo, hi: mid, first, last: split, bracket: nextBracket })
    }
  }
  if (roots.some((root, i) => i && root.value === roots[i - 1].value))
    throw new Error("The roots are too close to distinguish at this precision")
  return roots
}
