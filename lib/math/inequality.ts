import type { AstNode } from "./parser"
import { mentionsIdentifier } from "./parser"
import { sameRoot } from "./real-roots"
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
  /** A denominator can vanish on a whole branch, e.g. |x| − x for x ≥ 0. */
  excluded: ((x: number) => boolean)[]
}

const has = (list: number[], x: number) => list.some((y) => sameRoot(x, y))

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
  signAt: (node: AstNode, x: number) => number,
): { text: string; rounded: boolean; boundaries: string } {
  const boundaryOf = ({ lhs, rhs }: Inequality): Boundary => {
    const difference: AstNode = { type: "binary", op: "-", left: lhs, right: rhs }
    const folds = absoluteValues(difference, name)
    if (folds.length > 4) throw new Error(UNSUPPORTED)
    const zeros: number[] = []
    const poles: number[] = []
    const excluded: Boundary["excluded"] = []
    const inside = folds.map((fold) => (fold as Extract<AstNode, { type: "call" }>).args[0])
    const edges = inside.map((node) => {
      const roots = polynomialRoots(node)
      if (!roots) throw new Error(UNSUPPORTED)
      return roots === "all" ? [] : roots
    })
    const branchEnds = edges.flat()
    corners.push(...branchEnds)
    for (let signs = 0; signs < 1 << folds.length; signs++) {
      const branch = new Map<AstNode, AstNode>()
      folds.forEach((fold, i) =>
        branch.set(fold, signs & (1 << i) ? { type: "unary", op: "-", expr: inside[i] } : inside[i]),
      )
      // Both signs are valid at a fold. Away from it, a candidate zero or
      // pole only belongs to the branch whose sign agrees with the input.
      const belongs = (x: number) =>
        inside.every((node, i) => has(edges[i], x) || signAt(node, x) * (signs & (1 << i) ? -1 : 1) >= 0)
      const parts = rationalParts(replaceNode(difference, branch), name)
      if (!parts) throw new Error(UNSUPPORTED)
      for (const denominator of parts.denominators) {
        const roots = polynomialRoots(denominator)
        if (!roots) throw new Error(UNSUPPORTED)
        if (roots === "all") {
          if (!folds.length) throw new Error("No solution — the denominator is always zero")
          excluded.push(belongs)
        }
        poles.push(...(roots === "all" ? branchEnds : roots).filter(belongs))
      }
      const roots = polynomialRoots(parts.numerator)
      if (!roots) throw new Error(UNSUPPORTED)
      // The sides can coincide along a whole branch, as in |x| >= x. Never
      // evaluate the original fraction at a corner that might also be a pole.
      zeros.push(...(roots === "all" ? branchEnds : roots).filter(belongs))
    }
    return { zeros, poles, excluded }
  }
  const corners: number[] = []
  const boundaries = conditions.map(boundaryOf)
  const points: number[] = []
  for (const x of [...boundaries.flatMap((b) => [...b.zeros, ...b.poles]), ...corners].sort((a, b) => a - b))
    if (!points.length || !sameRoot(points[points.length - 1], x)) points.push(x)

  const compare = (difference: number, op: Inequality["op"]) => {
    if (!Number.isFinite(difference)) throw new Error(UNSUPPORTED)
    if (op === "<") return difference < 0
    if (op === ">") return difference > 0
    return op === "<=" ? difference <= 0 : difference >= 0
  }
  const holds = (x: number, atPoint: boolean) =>
    conditions.every((condition, i) => {
      if (boundaries[i].excluded.some((belongs) => belongs(x))) return false
      if (atPoint && has(boundaries[i].poles, x)) return false
      if (atPoint && has(boundaries[i].zeros, x)) return condition.op.length === 2
      return compare(signAt({ type: "binary", op: "-", left: condition.lhs, right: condition.rhs }, x), condition.op)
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

  // A narrow interval must never be printed as e.g. "1 < x < 1".
  const labels = points.map((x) => roundedNumber(x).text)
  const collisions = new Set(labels.filter((label, i) => i > 0 && labels[i - 1] === label))
  const boundaryLabel = (x: number) => {
    const shown = roundedNumber(x)
    return collisions.has(shown.text) ? { ...shown, text: String(x).replaceAll("-", "−") } : shown
  }
  let rounded = false
  const show = (x: number) => {
    const shown = boundaryLabel(x)
    rounded ||= shown.rounded
    return shown.text
  }
  const boundaryText = points
    .filter((x) => boundaries.some((b) => has(b.zeros, x) || has(b.poles, x)))
    .map((x) => {
      const shown = boundaryLabel(x)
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
