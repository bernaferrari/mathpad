import { LinearAlgebra } from "../matrix"
import type { AstNode } from "./parser"
import { linearCoefficients } from "./polynomial"
import { roundedNumber } from "./round-number"
import type { EquationSides } from "./solver"
import { findEquationSign } from "./source"
import { formatSymbolicAst } from "./symbolic-algebra"
import type { Bindings, CustomFunctions, ExecutionContext } from "./types"
import { assertFiniteValue as checkFinite } from "./values"

interface Runtime {
  parseExpression: (source: string) => AstNode
  evaluateAst: (node: AstNode, context: ExecutionContext) => unknown
  unknownsIn: (source: string, vars: Bindings, funcs: CustomFunctions | undefined) => string[]
  cleanRoot: (root: number) => number
}

/** Linear systems of 2 to 32 equations, from text or parsed equations. */
export function createLinearSystems({ parseExpression, evaluateAst, unknownsIn, cleanRoot }: Runtime) {
  const sidesOf = (eq: string | EquationSides) => {
    if (typeof eq !== "string") return [eq.lhs, eq.rhs] as const
    const p = findEquationSign(eq)
    if (p < 0) throw new Error(`"${eq}" isn't an equation`)
    return [parseExpression(eq.slice(0, p)), parseExpression(eq.slice(p + 1))] as const
  }
  const systemNames = (parts: (readonly [AstNode, AstNode])[], vars: Bindings, funcs: CustomFunctions | undefined) =>
    [
      ...new Set(
        parts.flatMap(([l, r]) => unknownsIn(`${formatSymbolicAst(l)} + ${formatSymbolicAst(r)}`, vars, funcs)),
      ),
    ].sort()
  const written = (names: string[], values: number[]) =>
    names
      .map((name, k) => {
        const { text, rounded } = roundedNumber(values[k])
        return `${name} ${rounded ? "≈" : "="} ${text}`
      })
      .join(", ")

  /** N×N linear system for 2 <= N <= 32. Returns "x = 5, y = 0". */
  function solveLinearSystem(eqs: (string | EquationSides)[], ctx: ExecutionContext, targets?: string[]): string {
    if (eqs.length < 2 || eqs.length > 32) throw new Error("solve can handle systems of 2 to 32 equations")
    if (eqs.length !== 2) return solveLinearSystemNxN(eqs, ctx, targets)
    const vars = ctx.variables || {}
    const funcs = ctx.customFunctions
    const parts = eqs.map(sidesOf)
    const names = targets ?? systemNames(parts, vars, funcs)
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
    if (ctx.diagnostics) {
      const equation = ([left, right]: readonly [AstNode, AstNode]) =>
        `${formatSymbolicAst(left)} = ${formatSymbolicAst(right)}`
      const back = Math.abs(e1.a) >= Math.abs(e2.a) ? 0 : 1
      const solved = roundedNumber(y)
      ctx.diagnostics.steps = [
        { latex: equation(parts[0]), description: "First equation" },
        { latex: equation(parts[1]), description: "Second equation" },
        { latex: `${v} ${solved.rounded ? "≈" : "="} ${solved.text}`, description: `Combine them so ${u} cancels` },
        {
          latex: written([u], [x]),
          description: `Put ${v} into the ${back ? "second" : "first"} equation`,
        },
      ]
      ctx.diagnostics.stepEquations = true
    }
    return written([u, v], [x, y])
  }

  /** General N×N linear system via Gaussian elimination with partial pivoting. */
  function solveLinearSystemNxN(eqs: (string | EquationSides)[], ctx: ExecutionContext, targets?: string[]): string {
    const vars = ctx.variables || {}
    const funcs = ctx.customFunctions
    const parts = eqs.map(sidesOf)
    const names = targets ?? systemNames(parts, vars, funcs)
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
    return written(names, cleaned)
  }

  return { solveLinearSystem }
}
