import type { AstNode } from "./parser"
import { mentionsIdentifier } from "./parser"
import { roundedNumber } from "./round-number"
import { rationalParts } from "./rational-function"

export type Inequality = { lhs: AstNode; rhs: AstNode; op: "<" | ">" | "<=" | ">=" }

const UNSUPPORTED =
  "MathPad solves inequalities made of powers, fractions and |x| — try plotting both sides to compare them"

/** `a < x < b` as separate conditions, or null when this isn't an inequality. */
export function inequalitiesIn(node: AstNode): Inequality[] | null {
  // Brackets around a comparison leave a harmless unary plus.
  if (node.type === "unary" && node.op === "+") return inequalitiesIn(node.expr)
  if (node.type !== "comparison") return null
  if (!node.operators.every((op) => ["<", ">", "<=", ">="].includes(op))) return null
  return node.operators.map((op, i) => ({
    lhs: node.operands[i],
    rhs: node.operands[i + 1],
    op: op as Inequality["op"],
  }))
}

interface Boundary {
  zeros: number[]
  /** Inputs where a denominator vanishes; never part of a solution. */
  poles: number[]
}

const same = (a: number, b: number) => Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(a), Math.abs(b))
const has = (list: number[], x: number) => list.some((y) => same(x, y))

function absoluteValues(node: AstNode, variable: string, out: AstNode[] = []): AstNode[] {
  if (node.type === "call" && node.name === "abs" && node.args.length === 1 && mentionsIdentifier(node, variable))
    out.push(node)
  else if (node.type === "binary") {
    absoluteValues(node.left, variable, out)
    absoluteValues(node.right, variable, out)
  } else if (node.type === "unary") absoluteValues(node.expr, variable, out)
  return out
}

function replaceNode(node: AstNode, map: Map<AstNode, AstNode>): AstNode {
  const found = map.get(node)
  if (found) return found
  if (node.type === "binary") return { ...node, left: replaceNode(node.left, map), right: replaceNode(node.right, map) }
  if (node.type === "unary") return { ...node, expr: replaceNode(node.expr, map) }
  return node
}

/**
 * Solve by finding every point where the sides meet or a denominator vanishes,
 * then testing one value between each pair. That is complete because the roots
 * of a polynomial are all found; anything else is refused rather than guessed.
 */
export function solveInequalities(
  conditions: Inequality[],
  name: string,
  /** Every real root, "all" for the zero polynomial, null when it isn't a polynomial. */
  polynomialRoots: (node: AstNode) => number[] | "all" | null,
  valueAt: (node: AstNode, x: number) => number,
): { text: string; rounded: boolean; boundaries: string } {
  const boundaryOf = ({ lhs, rhs }: Inequality): Boundary => {
    const difference: AstNode = { type: "binary", op: "-", left: lhs, right: rhs }
    const folds = absoluteValues(difference, name)
    if (folds.length > 4) throw new Error(UNSUPPORTED)
    const zeros: number[] = []
    const poles: number[] = []
    for (let signs = 0; signs < 1 << folds.length; signs++) {
      const branch = new Map<AstNode, AstNode>()
      const inside = folds.map((fold) => (fold as Extract<AstNode, { type: "call" }>).args[0])
      folds.forEach((fold, i) =>
        branch.set(fold, signs & (1 << i) ? { type: "unary", op: "-", expr: inside[i] } : inside[i]),
      )
      const parts = rationalParts(replaceNode(difference, branch), name)
      if (!parts) throw new Error(UNSUPPORTED)
      for (const denominator of parts.denominators) {
        const roots = polynomialRoots(denominator)
        if (!roots) throw new Error(UNSUPPORTED)
        if (roots === "all") throw new Error("No solution — the denominator is always zero")
        poles.push(...roots)
      }
      const roots = polynomialRoots(parts.numerator)
      if (!roots) throw new Error(UNSUPPORTED)
      const belongs = (x: number) =>
        inside.every((node, i) => valueAt(node, x) * (signs & (1 << i) ? -1 : 1) >= -1e-9 * Math.max(1, Math.abs(x)))
      if (roots !== "all") zeros.push(...roots.filter(belongs))
      // The sides can coincide along a whole branch, as in |x| >= x.
      for (const node of inside) {
        const edges = polynomialRoots(node)
        if (!edges) throw new Error(UNSUPPORTED)
        if (edges !== "all") zeros.push(...edges.filter((x) => Math.abs(valueAt(difference, x)) <= 1e-12))
        if (edges !== "all") corners.push(...edges)
      }
    }
    return { zeros, poles }
  }
  const corners: number[] = []
  const boundaries = conditions.map(boundaryOf)
  const points: number[] = []
  for (const x of [...boundaries.flatMap((b) => [...b.zeros, ...b.poles]), ...corners].sort((a, b) => a - b))
    if (!has(points, x)) points.push(x)

  const compare = (difference: number, op: Inequality["op"]) => {
    if (!Number.isFinite(difference)) throw new Error(UNSUPPORTED)
    if (op === "<") return difference < 0
    if (op === ">") return difference > 0
    return op === "<=" ? difference <= 0 : difference >= 0
  }
  const holds = (x: number, atPoint: boolean) =>
    conditions.every((condition, i) => {
      if (atPoint && has(boundaries[i].poles, x)) return false
      if (atPoint && has(boundaries[i].zeros, x)) return condition.op.length === 2
      return compare(valueAt({ type: "binary", op: "-", left: condition.lhs, right: condition.rhs }, x), condition.op)
    })

  // Alternate open intervals and points: gap 0, point 0, gap 1, point 1, …
  const between = (i: number) => {
    if (!points.length) return 0
    if (i === 0) return points[0] - Math.max(1, Math.abs(points[0]))
    if (i === points.length) return points[i - 1] + Math.max(1, Math.abs(points[i - 1]))
    return (points[i - 1] + points[i]) / 2
  }
  const cells: boolean[] = []
  for (let i = 0; i <= points.length; i++) {
    cells.push(holds(between(i), false))
    if (i < points.length) cells.push(holds(points[i], true))
  }

  let rounded = false
  const show = (x: number) => {
    const shown = roundedNumber(x)
    rounded ||= shown.rounded
    return shown.text
  }
  const boundaryText = points
    .filter((x) => boundaries.some((b) => has(b.zeros, x) || has(b.poles, x)))
    .map((x) => {
      const shown = roundedNumber(x)
      return `${name} ${shown.rounded ? "≈" : "="} ${shown.text}`
    })
    .join(", ")

  if (cells.every(Boolean)) return { text: `Every real value of ${name}`, rounded, boundaries: boundaryText }
  if (!cells.some(Boolean)) throw new Error("No real solutions")
  if (cells.every((cell, i) => cell || i % 2)) {
    const excluded = points.filter((_, i) => !cells[2 * i + 1])
    return { text: excluded.map((x) => `${name} ≠ ${show(x)}`).join(" and "), rounded, boundaries: boundaryText }
  }
  const pieces: string[] = []
  for (let start = 0; start < cells.length; start++) {
    if (!cells[start]) continue
    let end = start
    while (cells[end + 1]) end++
    if (start === end && start % 2) pieces.push(`${name} = ${show(points[(start - 1) / 2])}`)
    else {
      const closedLeft = start % 2 === 1
      const closedRight = end % 2 === 1
      const left = closedLeft ? points[(start - 1) / 2] : points[start / 2 - 1]
      const right = closedRight ? points[(end - 1) / 2] : points[end / 2]
      if (left === undefined) pieces.push(`${name} ${closedRight ? "≤" : "<"} ${show(right)}`)
      else if (right === undefined) pieces.push(`${name} ${closedLeft ? "≥" : ">"} ${show(left)}`)
      else pieces.push(`${show(left)} ${closedLeft ? "≤" : "<"} ${name} ${closedRight ? "≤" : "<"} ${show(right)}`)
    }
    start = end
  }
  return { text: pieces.join(" or "), rounded, boundaries: boundaryText }
}
