import type { Bindings } from "../math/bindings"
import { parseExpression } from "../math/parse"
import type { CustomFunctionDefinition, EvaluationResult } from "../math/types"
import { arithmeticSteps } from "./arithmetic-steps"
import { conversion } from "./conversion-steps"
import { statistics } from "./statistics-steps"
import type { Row } from "./work-values"

/** The worker owns the answer. A presentation limit never hides it. */
export function calculationSteps(
  source: string,
  scope: Bindings,
  lookup: (name: string) => CustomFunctionDefinition | undefined,
  result: EvaluationResult,
): Row[] {
  if (result.type !== "number" || typeof result.value !== "number") return []
  try {
    const node = parseExpression(source)
    if (node.type === "convert") return conversion(node, scope)
    if (result.unit) return []
    if (node.type === "call" && !lookup(node.name) && !Object.hasOwn(scope, node.name)) {
      const rows = statistics(node, scope)
      if (rows.length) return rows
    }
    return arithmeticSteps(node, scope, lookup, result)
  } catch {
    return []
  }
}
