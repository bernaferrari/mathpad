import type { AstNode } from "./parser"

/** Coefficients c + bx + ax², derived from syntax rather than sampled guesses. */
export function polynomialCoefficients(node: AstNode, variable: string, constant: (node: AstNode) => number | null): number[] | null {
  const trim = (p: number[]) => { while (p.length > 1 && p.at(-1) === 0) p.pop(); return p }
  const multiply = (a: number[], b: number[]) => {
    if (a.length + b.length > 4) return null
    const out = Array(a.length + b.length - 1).fill(0)
    a.forEach((x, i) => b.forEach((y, j) => { out[i + j] += x * y }))
    return trim(out)
  }
  const visit = (n: AstNode): number[] | null => {
    if (n.type === "identifier" && n.name === variable) return [0, 1]
    if (n.type === "number" || n.type === "identifier") {
      const value = constant(n)
      return value !== null && Number.isFinite(value) ? [value] : null
    }
    if (n.type === "unary" && ["+", "-"].includes(n.op)) {
      const p = visit(n.expr)
      return p && p.map((x) => n.op === "-" ? -x : x)
    }
    if (n.type !== "binary") return null
    const left = visit(n.left), right = visit(n.right)
    if (!left || !right) return null
    if (n.op === "+" || n.op === "-") {
      const out = Array.from({length: Math.max(left.length, right.length)}, (_, i) => (left[i] ?? 0) + (n.op === "+" ? 1 : -1) * (right[i] ?? 0))
      return trim(out)
    }
    if (n.op === "*") return multiply(left, right)
    if (n.op === "/" && right.length === 1 && right[0] !== 0) return left.map((x) => x / right[0])
    if (n.op === "^" && right.length === 1 && [0, 1, 2].includes(right[0])) {
      if (right[0] === 0) return [1]
      return right[0] === 1 ? left : multiply(left, left)
    }
    return null
  }
  const result = visit(node)
  return result && result.every(Number.isFinite) ? result : null
}

/** Constant and first-degree coefficients for a system; rejects products of unknowns. */
export function linearCoefficients(node: AstNode, variables: string[], constant: (node: AstNode) => number | null): number[] | null {
  const visit = (n: AstNode): number[] | null => {
    if (n.type === "number" || n.type === "identifier") {
      const index = n.type === "identifier" ? variables.indexOf(n.name) : -1
      const value = index < 0 ? constant(n) : 0
      if (value === null || !Number.isFinite(value)) return null
      return [value, ...variables.map((_, i) => i === index ? 1 : 0)]
    }
    if (n.type === "unary" && ["+", "-"].includes(n.op)) {
      const p = visit(n.expr)
      return p && p.map((x) => n.op === "-" ? -x : x)
    }
    if (n.type !== "binary") return null
    const left = visit(n.left), right = visit(n.right)
    if (!left || !right) return null
    const leftConstant = left.slice(1).every((v) => v === 0)
    const rightConstant = right.slice(1).every((v) => v === 0)
    if (n.op === "+" || n.op === "-") return left.map((v, i) => v + (n.op === "+" ? 1 : -1) * right[i])
    if (n.op === "*" && (leftConstant || rightConstant)) return leftConstant ? right.map((v) => v * left[0]) : left.map((v) => v * right[0])
    if (n.op === "/" && rightConstant && right[0] !== 0) return left.map((v) => v / right[0])
    if (n.op === "^" && rightConstant && right[0] === 1) return left
    return null
  }
  const result = visit(node)
  return result && result.every(Number.isFinite) ? result : null
}
