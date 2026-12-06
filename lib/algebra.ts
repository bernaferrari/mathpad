import { evaluateExpression, solveEquationDetails } from "./calculator"
import { explainSolve } from "./notebook/solve-steps"
import { formatValue } from "./notebook/format"
import { LinearSimplifier } from "./math/simplify"
import type { Step, AlgebraResult } from "./math/types"
export type { Step, AlgebraResult } from "./math/types"

export class Algebra {
  static canSimplify = LinearSimplifier.canSimplify
  static canSolve = LinearSimplifier.canSolve
  static simplify = LinearSimplifier.simplify

  /** Compatibility adapter: answers and work use the same solver as the notebook. */
  static solve(eq: string | string[]): AlgebraResult {
    if (Array.isArray(eq)) return Algebra.solveSystem(eq)
    const steps: Step[] = [{ latex: eq, description: "Original equation" }]
    try {
      const solved = solveEquationDetails(eq)
      if ("identity" in solved) return { result: solved.identity, steps }
      const { roots, name } = solved
      const work = explainSolve(eq, {}, name)
      if (work)
        work.steps
          .slice(1)
          .forEach((latex, i) => steps.push({ latex, description: work.notes[i + 1] ?? "Equivalent equation" }))
      const value = roots.length === 1 ? roots[0] : roots
      const result = `${name} = ${formatValue(value).replace(/−/g, "-")}`
      steps.push({ latex: result, description: "Verified solution" })
      return { result, steps }
    } catch (error) {
      return { result: error instanceof Error ? error.message : "Couldn't solve this equation", steps }
    }
  }

  static solveSystem(eqs: string[]): AlgebraResult {
    const steps: Step[] = [{ latex: eqs.join("; "), description: "System of Equations" }]
    const evaluated = evaluateExpression(`solve(${JSON.stringify(eqs)})`)
    const result = String(evaluated.value)
    if (evaluated.type !== "error") steps.push({ latex: result, description: "Verified solution" })
    return { result, steps }
  }
}
