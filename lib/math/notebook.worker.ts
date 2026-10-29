import { MathEngine, type MathEngineCache } from "../math-engine"
import { evaluateExpression, type CustomFunctionDefinition } from "../calculator"
import { transport } from "./transport"
import { ExecutionBudget } from "./limits"
import { findFences, interpolate, type Interpolated } from "../notebook/diagrams"
import { delocalize, type DecimalMark } from "../notebook/locale"
import { cachedSparkline, type Sparkline } from "../notebook/sparkline"

export interface NotebookRequest {
  kind: "notebook"
  rawLines?: string[]
  decimal?: DecimalMark
  lines: {text: string; pos: number}[]
}
export interface GraphRequest {
  kind: "graph"
  source?: string
  functions: Record<string, CustomFunctionDefinition>
  variables: Record<string, unknown>
  functionNames?: string[]
  min: number
  max: number
  samples: number
}
export type NotebookEvaluation = ReturnType<MathEngine["process"]> & {sparklines: Record<number, Sparkline>; diagrams?: Record<number, Interpolated>}

let cache: MathEngineCache | undefined

self.onmessage = (event: MessageEvent<NotebookRequest | GraphRequest>) => {
  const request = event.data
  if (request.kind === "graph") {
    const budget = new ExecutionBudget()
    let variables = request.variables
    let functions = request.functions
    if (request.source) {
      const paragraphs = request.source.split("\n")
      const {doc} = new MathEngine().process({textContent: request.source, descendants(visit) {
        let pos = 0
        for (const text of paragraphs) { visit({type: {name: "paragraph"}, textContent: text}, pos); pos += text.length + 2 }
      }})
      variables = {...doc.variables}
      for (const [name, value] of Object.entries(request.variables)) {
        if (value === null || typeof value !== "object" || Array.isArray(value) || value instanceof Date ||
            (value as Record<string, unknown>).__custom_type && (value as Record<string, unknown>).__custom_type !== "display") variables[name] = value
      }
      functions = doc.functions
    }
    const candidates = Object.values(functions).filter(f => f.params.length === 1)
    const selected = request.functionNames
      ? request.functionNames.slice(0, 4).flatMap(name => candidates.find(fn => fn.name === name) ?? [])
      : candidates.slice(0, 4)
    const points = selected.map(fn => {
      const ys: (number | null)[] = []
      for (let i = 0; i <= Math.min(request.samples, 500); i++) {
        const x = request.min + (request.max - request.min) * i / request.samples
        const r = evaluateExpression(`${fn.name}(${x})`, variables, false, functions, budget)
        ys.push(typeof r.value === "number" && Number.isFinite(r.value) ? r.value : null)
        if (budget.operations > budget.maxOperations || Date.now() - budget.started > budget.maxTimeMs) break
      }
      return {name: fn.name, points: ys}
    })
    self.postMessage(points)
    return
  }
  const evaluated = new MathEngine().process({
    textContent: request.lines.map(l => l.text).join("\n"),
    descendants(visit) { request.lines.forEach(l => visit({type: {name: "paragraph"}, textContent: l.text}, l.pos)) },
  }, cache)
  cache = evaluated.cache
  const diagramBudget = new ExecutionBudget(100_000, 200)
  const diagrams: Record<number, Interpolated> = {}
  for (const fence of findFences(request.rawLines ?? [])) {
    const variables = evaluated.cache.varSnapshots[fence.start - 1] ?? {}
    const functions = evaluated.cache.functionSnapshots[fence.start - 1] ?? {}
    diagrams[fence.start] = interpolate(fence.source, expression => {
      const result = evaluateExpression(delocalize(expression, request.decimal ?? "."), variables, false, functions, diagramBudget)
      return result.type === "error" ? {error: String(result.value)} : {value: result.value}
    })
  }
  const budget = new ExecutionBudget(100_000, 200)
  const sparklines: Record<number, Sparkline> = {}
  request.lines.forEach((line, i) => {
    const match = line.text.match(/^\s*([a-zA-Z_]\w*)\s*\(\s*[a-zA-Z_]\w*\s*\)\s*=(?![=>])/)
    if (!match || Date.now() - budget.started > budget.maxTimeMs || budget.operations > budget.maxOperations) return
    const scope = evaluated.cache.varSnapshots[i], functions = evaluated.cache.functionSnapshots[i]
    if (!scope || !functions) return
    const spark = cachedSparkline(match[1], scope, functions, budget)
    if (spark) sparklines[line.pos] = spark
  })
  // Work steps substitute only numeric values/quantities. Avoid cloning large lists/text
  // into every historical scope; full values remain in the worker and final snapshot.
  const scopes = evaluated.cache.varSnapshots.map(scope => Object.fromEntries(Object.entries(scope).filter(([,value]) =>
    typeof value === "number" || value && typeof value === "object" && "__custom_type" in value && value.__custom_type === "quantity")))
  self.postMessage(transport({...evaluated, cache: {...evaluated.cache, varSnapshots: scopes}, sparklines, diagrams}))
}
