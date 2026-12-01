/**
 * Graph-on-selection, worker side: find the input a selected expression
 * varies with and sample it. A free name (`x` in `x^2 − 4`) runs over
 * −10…10; a notebook value (`L` in `2π sqrt(L/g)`) runs from 0 to twice
 * its value, with the notebook's own point marked — "what if L were
 * different?" answered by a glance.
 */
import { evaluateExpression, parseExpression, type AstNode, type CustomFunctionDefinition } from "@/lib/calculator"
import { childBindings, readBinding } from "../math/bindings"
import { ExecutionBudget } from "../math/limits"
import { spellGreek } from "./greek"
import type { SelectionGraph } from "./selection-graph-types"

const SAMPLES = 160

type Scalar = { val: number; unit?: string }

function scalar(value: unknown): Scalar | null {
  if (typeof value === "number") return Number.isFinite(value) ? { val: value } : null
  if (value && typeof value === "object" && (value as { __custom_type?: string }).__custom_type === "quantity") {
    const q = value as { val: number; unit: string }
    return Number.isFinite(q.val) ? { val: q.val, unit: q.unit } : null
  }
  return null
}

/** Names the expression reads, in reading order (calls' names excluded). */
function identifiers(node: AstNode, out: string[] = []): string[] {
  if (node.type === "identifier") {
    if (!out.includes(node.name)) out.push(node.name)
    return out
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item && typeof item === "object" && "type" in item) identifiers(item as AstNode, out)
        else if (item && typeof item === "object" && "value" in item) identifiers((item as { value: AstNode }).value, out)
      }
    } else if (value && typeof value === "object" && "type" in value) identifiers(value as AstNode, out)
  }
  return out
}

export function sampleSelection(
  rawExpression: string,
  variables: Record<string, unknown>,
  functions: Record<string, CustomFunctionDefinition>,
  options: { params?: string[]; variable?: string } = {},
  budget = new ExecutionBudget(200_000, 250),
): SelectionGraph | null {
  const expression = spellGreek(rawExpression)
  let ast: AstNode
  try {
    ast = parseExpression(expression)
  } catch {
    return null
  }
  const params = new Set((options.params ?? []).map(spellGreek))
  const free: string[] = []
  const defined: { name: string; value: Scalar }[] = []
  for (const name of identifiers(ast)) {
    if (params.has(name)) {
      free.push(name)
      continue
    }
    const bound = readBinding(variables, name)
    if (bound !== undefined) {
      const value = scalar(bound)
      if (value) defined.push({ name, value })
      continue
    }
    // Constants and units evaluate on their own; an unknown name doesn't.
    const alone = evaluateExpression(name, variables, false, functions, budget)
    if (alone.type === "error") free.push(name)
  }
  if (free.length > 1) return null
  const candidates = free.length === 1 ? free : defined.map((d) => d.name)
  if (candidates.length === 0) return null
  const variable = options.variable && candidates.includes(options.variable) ? options.variable : candidates[0]
  const own = defined.find((d) => d.name === variable)?.value ?? null
  const xUnit = own?.unit
  let min = -10
  let max = 10
  if (own) {
    const v = own.val
    ;[min, max] = v > 0 ? [0, 2 * v] : v < 0 ? [2 * v, 0] : [-1, 1]
  }

  let yUnit: string | undefined
  let unitSeen = false
  const at = (x: number): number | null => {
    const input = xUnit ? { val: x, unit: xUnit, __custom_type: "quantity" } : x
    const scope = childBindings(variables, [variable], [input])
    const r = evaluateExpression(expression, scope, false, functions, budget)
    if (r.type === "error") return null
    const y = scalar(r.value)
    if (!y) return null
    if (!unitSeen) {
      unitSeen = true
      yUnit = y.unit
    } else if (y.unit !== yUnit) return null
    return y.val
  }

  const points: (number | null)[] = []
  for (let i = 0; i <= SAMPLES; i++) {
    const x = i === SAMPLES ? max : min + ((max - min) * i) / SAMPLES
    points.push(at(x))
    if (budget.operations > budget.maxOperations || Date.now() - budget.started > budget.maxTimeMs) return null
  }
  const finite = points.filter((y): y is number => y !== null)
  if (finite.length < SAMPLES / 4) return null
  // A flat line says the input cancels out: nothing worth drawing.
  const lo = Math.min(...finite)
  const hi = Math.max(...finite)
  if (hi - lo <= 1e-12 * Math.max(1, Math.abs(hi))) return null
  const currentY = own ? at(own.val) : null
  return {
    expression: rawExpression,
    variable,
    candidates,
    free: free.length === 1,
    min,
    max,
    points,
    current: own && currentY !== null ? { x: own.val, y: currentY } : null,
    ...(xUnit ? { xUnit } : {}),
    ...(yUnit ? { yUnit } : {}),
  }
}
