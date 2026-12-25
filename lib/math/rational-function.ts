import type { AstNode } from "./parser"
import { mentionsIdentifier } from "./parser"
import { exactPolynomial } from "./polynomial"
import { addRational, divideRational, integer, multiplyRational, type Rational } from "./rational"

const ONE: AstNode = { type: "number", value: 1, literal: "1" }
const isOne = (node: AstNode) => node.type === "number" && node.value === 1
const times = (a: AstNode, b: AstNode): AstNode =>
  isOne(a) ? b : isOne(b) ? a : { type: "binary", op: "*", left: a, right: b }

export interface RationalParts {
  numerator: AstNode
  denominator: AstNode
  /** Every written divisor holding the variable, even one that would cancel. */
  denominators: AstNode[]
}

/** Write an expression as one fraction, from syntax alone. Null when it isn't a ratio of polynomials. */
export function rationalParts(node: AstNode, variable: string): RationalParts | null {
  if (!mentionsIdentifier(node, variable)) return { numerator: node, denominator: ONE, denominators: [] }
  if (node.type === "identifier") return { numerator: node, denominator: ONE, denominators: [] }
  if (node.type === "unary" && (node.op === "-" || node.op === "+")) {
    const inner = rationalParts(node.expr, variable)
    return inner && { ...inner, numerator: { ...node, expr: inner.numerator } }
  }
  if (node.type !== "binary") return null
  if (node.op === "^") {
    const negative = node.right.type === "unary" && node.right.op === "-"
    const exponent = node.right.type === "unary" ? node.right.expr : node.right
    if (exponent.type !== "number" || !Number.isInteger(exponent.value) || exponent.value > 12) return null
    if (node.right.type === "unary" && !negative) return null
    const base = rationalParts(node.left, variable)
    if (!base) return null
    const raise = (part: AstNode): AstNode =>
      isOne(part) ? part : { type: "binary", op: "^", left: part, right: exponent }
    const up = raise(base.numerator)
    const down = raise(base.denominator)
    return negative
      ? { numerator: down, denominator: up, denominators: [...base.denominators, base.numerator] }
      : { numerator: up, denominator: down, denominators: base.denominators }
  }
  const left = rationalParts(node.left, variable)
  const right = rationalParts(node.right, variable)
  if (!left || !right) return null
  const denominators = [...left.denominators, ...right.denominators]
  if (node.op === "+" || node.op === "-") {
    if (JSON.stringify(left.denominator) === JSON.stringify(right.denominator))
      return {
        numerator: { ...node, left: left.numerator, right: right.numerator },
        denominator: left.denominator,
        denominators,
      }
    return {
      numerator: {
        ...node,
        left: times(left.numerator, right.denominator),
        right: times(right.numerator, left.denominator),
      },
      denominator: times(left.denominator, right.denominator),
      denominators,
    }
  }
  if (node.op === "*")
    return {
      numerator: times(left.numerator, right.numerator),
      denominator: times(left.denominator, right.denominator),
      denominators,
    }
  if (node.op === "/")
    return {
      numerator: times(left.numerator, right.denominator),
      denominator: times(left.denominator, right.numerator),
      denominators: mentionsIdentifier(right.numerator, variable) ? [...denominators, right.numerator] : denominators,
    }
  return null
}

const isZero = (r: Rational) => r.numerator === 0n
const negate = (r: Rational): Rational => ({ numerator: -r.numerator, denominator: r.denominator })

function divide(a: Rational[], b: Rational[]): { quotient: Rational[]; remainder: Rational[] } {
  const remainder = [...a]
  const quotient = Array<Rational>(Math.max(1, a.length - b.length + 1)).fill(integer(0n))
  while (remainder.length >= b.length && remainder.some((r) => !isZero(r))) {
    const shift = remainder.length - b.length
    const factor = divideRational(remainder[remainder.length - 1], b[b.length - 1])
    quotient[shift] = factor
    b.forEach((r, i) => {
      remainder[i + shift] = addRational(remainder[i + shift], negate(multiplyRational(factor, r)))
    })
    while (remainder.length && isZero(remainder[remainder.length - 1])) remainder.pop()
  }
  while (remainder.length && isZero(remainder[remainder.length - 1])) remainder.pop()
  return { quotient, remainder }
}

function polynomialAst(coefficients: Rational[], variable: string): AstNode | null {
  let out: AstNode | null = null
  for (let power = coefficients.length - 1; power >= 0; power--) {
    const value = coefficients[power]
    if (isZero(value)) continue
    if (value.denominator !== 1n) return null
    const size = value.numerator < 0n ? -value.numerator : value.numerator
    if (size > BigInt(Number.MAX_SAFE_INTEGER)) return null
    const number: AstNode = { type: "number", value: Number(size), literal: String(size) }
    const name: AstNode = { type: "identifier", name: variable }
    const symbol: AstNode =
      power > 1
        ? { type: "binary", op: "^", left: name, right: { type: "number", value: power, literal: String(power) } }
        : name
    const term = power === 0 ? number : size === 1n ? symbol : times(number, symbol)
    if (!out) out = value.numerator < 0n ? { type: "unary", op: "-", expr: term } : term
    else out = { type: "binary", op: value.numerator < 0n ? "-" : "+", left: out, right: term }
  }
  return out ?? { type: "number", value: 0, literal: "0" }
}

/** Cancel a common polynomial factor: (x² − 1)/(x − 1) is x + 1 where x − 1 ≠ 0. */
export function cancelCommonFactor(
  node: AstNode,
  variable: string,
): { numerator: AstNode; denominator: AstNode; excluded: AstNode } | null {
  const parts = rationalParts(node, variable)
  if (!parts?.denominators.length) return null
  const top = exactPolynomial(parts.numerator, variable, 12)
  const bottom = exactPolynomial(parts.denominator, variable, 12)
  if (!top || !bottom || bottom.length < 2 || top.every(isZero)) return null
  let a = top
  let b = bottom
  while (b.length) [a, b] = [b, divide(a, b).remainder]
  if (a.length < 2) return null
  // An integer multiple of the common factor keeps whole coefficients whole.
  const lead = a[a.length - 1]
  const monic = a.map((r) => divideRational(r, lead))
  const numerator = divide(top, monic).quotient
  const denominator = divide(bottom, monic).quotient
  // Remove a shared whole-number factor: (2x + 2)/4 is (x + 1)/2.
  const all = [...numerator, ...denominator]
  if (all.some((r) => r.denominator !== 1n)) return null
  let content = 0n
  for (const { numerator: n } of all) {
    let [x, y] = [n < 0n ? -n : n, content]
    while (y) [x, y] = [y, x % y]
    content = x
  }
  if (denominator[denominator.length - 1].numerator < 0n) content = -content
  const reduce = (list: Rational[]) => list.map((r) => divideRational(r, integer(content)))
  const shown = [
    polynomialAst(reduce(numerator), variable),
    polynomialAst(reduce(denominator), variable),
    polynomialAst(monic, variable),
  ]
  if (shown.some((part) => part === null)) return null
  return { numerator: shown[0]!, denominator: shown[1]!, excluded: shown[2]! }
}
