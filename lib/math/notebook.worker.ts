import { MathEngine, type MathEngineCache } from "../math-engine"
import { evaluateExpression, graphFunctionSampler, type CustomFunctionDefinition } from "../calculator"
import { applyVariableChange, copyBindings } from "./bindings"
import { transport } from "./transport"
import { WORKER_READY } from "./types"
import { ExecutionBudget } from "./limits"
import { findFences, interpolate, type Interpolated } from "../notebook/diagrams"
import { delocalize, type DecimalMark } from "../notebook/locale"
import { sparklineBudget, cachedSparkline, type Sparkline } from "../notebook/sparkline"
import { explanationScopes, ScopeReader, type NotebookScope, type ScopeHistory } from "./scope-history"
import { sampleSelection } from "../notebook/selection-graph"
import type { SelectionGraphRequest } from "../notebook/selection-graph-types"

export interface NotebookRequest {
  kind: "notebook"
  rawLines?: string[]
  decimal?: DecimalMark
  lines: { text: string; pos: number }[]
}
export interface GraphFocus {
  line: number
  definition: CustomFunctionDefinition
}
export interface GraphRequest {
  kind: "graph"
  source?: string
  functions: Record<string, CustomFunctionDefinition>
  variables: Record<string, unknown>
  functionNames?: string[]
  focus?: GraphFocus
  min: number
  max: number
  samples: number
}
/** Display contract: the incremental engine cache remains inside the worker. */
export interface NotebookEvaluation {
  doc: ReturnType<MathEngine["process"]>["doc"]
  scopes: ScopeHistory
  sparklines: Record<number, Sparkline>
  diagrams?: Record<number, Interpolated>
}

let cache: MathEngineCache | undefined

/** Pan/zoom reuses the notebook scope — only a source change re-evaluates. */
let graphCache:
  | {
      source: string
      variables: Record<string, unknown>
      functions: Record<string, CustomFunctionDefinition>
      engineCache: MathEngineCache
    }
  | undefined

/** Selections on the same notebook reuse one evaluation. */
let selectionCache: { source: string; engineCache: MathEngineCache } | undefined

function notebookDoc(source: string) {
  const paragraphs = source.split("\n")
  return {
    textContent: source,
    descendants(visit: (n: any, pos: number) => void) {
      let pos = 0
      for (const text of paragraphs) {
        visit({ type: { name: "paragraph" }, textContent: text }, pos)
        pos += text.length + 2
      }
    },
  }
}

self.onmessage = (
  event: MessageEvent<NotebookRequest | GraphRequest | SelectionGraphRequest | typeof WORKER_READY>,
) => {
  const request = event.data
  if (request === WORKER_READY) {
    self.postMessage(WORKER_READY)
    return
  }
  if (request.kind === "selection") {
    let engineCache = selectionCache?.source === request.source ? selectionCache.engineCache : undefined
    if (!engineCache) {
      engineCache = new MathEngine().process(notebookDoc(request.source), selectionCache?.engineCache).cache
      selectionCache = { source: request.source, engineCache }
    }
    const scope = new ScopeReader(engineCache.scopes).at(request.line - 1)
    self.postMessage(
      scope
        ? sampleSelection(request.expression, scope.variables, scope.functions, {
            params: request.params,
            variable: request.variable,
          })
        : null,
    )
    return
  }
  if (request.kind === "graph") {
    const budget = new ExecutionBudget()
    let variables = request.variables
    let functions = request.functions
    if (request.source) {
      let baseVariables: Record<string, unknown>
      if (graphCache && graphCache.source === request.source) {
        baseVariables = graphCache.variables
        functions = graphCache.functions
      } else {
        const paragraphs = request.source.split("\n")
        const makeDoc = () => ({
          textContent: request.source!,
          descendants(visit: (n: any, pos: number) => void) {
            let pos = 0
            for (const text of paragraphs) {
              visit({ type: { name: "paragraph" }, textContent: text }, pos)
              pos += text.length + 2
            }
          },
        })
        const evaluated = new MathEngine().process(makeDoc(), graphCache?.engineCache)
        graphCache = {
          source: request.source,
          variables: copyBindings(evaluated.doc.variables),
          functions: evaluated.doc.functions,
          engineCache: evaluated.cache,
        }
        baseVariables = graphCache.variables
        functions = evaluated.doc.functions
      }
      // Always apply request.variables overrides on top of the cached notebook bindings
      // so changing slider/external variables never serves stale graph values.
      const merged = copyBindings(baseVariables)
      for (const [name, value] of Object.entries(request.variables)) {
        if (Object.is(value, merged[name])) continue
        if (
          value === null ||
          typeof value !== "object" ||
          Array.isArray(value) ||
          value instanceof Date ||
          ((value as Record<string, unknown>).__custom_type &&
            (value as Record<string, unknown>).__custom_type !== "display")
        )
          applyVariableChange(merged, [name, value])
      }
      variables = merged
    }
    const finalFunctions = functions
    let focusedScope: NotebookScope | undefined
    let focusedDefinition: CustomFunctionDefinition | undefined
    if (request.focus && graphCache?.source === request.source && graphCache) {
      const { definition, line } = request.focus
      const name = definition.name.toLowerCase()
      const lines = graphCache.engineCache.scopes.lines
      const matchingLine = lines.findIndex(
        (change) => change.function?.[0] === name && change.function[1].body === definition.body,
      )
      const scopedLine =
        lines[line]?.function?.[1].body === definition.body ? line : matchingLine >= 0 ? matchingLine : line
      const scoped = new ScopeReader(graphCache.engineCache.scopes).at(scopedLine)
      if (scoped && lines[scopedLine]?.function?.[0] === name) {
        focusedScope = scoped
        focusedDefinition = scoped.functions[name]
        functions = { ...functions, [name]: focusedDefinition }
      }
    }
    const candidates = Object.values(functions).filter((f) => f.params.length === 1)
    const selected = request.functionNames
      ? request.functionNames.slice(0, 4).flatMap((name) => candidates.find((fn) => fn.name === name) ?? [])
      : candidates.slice(0, 4)
    const intervals = Number.isFinite(request.samples) ? Math.max(1, Math.min(500, Math.floor(request.samples))) : 1
    const span = request.max - request.min
    const points = selected.map((fn) => {
      const ys: (number | null)[] = []
      const scope = fn === focusedDefinition ? focusedScope : undefined
      const sample = graphFunctionSampler(
        fn.name,
        scope?.variables ?? variables,
        scope?.functions ?? finalFunctions,
        budget,
      )
      for (let i = 0; i <= intervals; i++) {
        const fraction = i / intervals
        const x =
          i === intervals
            ? request.max
            : Number.isFinite(span)
              ? request.min + span * fraction
              : request.min * (1 - fraction) + request.max * fraction
        ys.push(sample(x))
        if (budget.operations > budget.maxOperations || Date.now() - budget.started > budget.maxTimeMs) break
      }
      return { name: fn.name, points: ys }
    })
    self.postMessage(points)
    return
  }
  const evaluated = new MathEngine().process(
    {
      textContent: request.lines.map((l) => l.text).join("\n"),
      descendants(visit) {
        request.lines.forEach((l) => visit({ type: { name: "paragraph" }, textContent: l.text }, l.pos))
      },
    },
    cache,
  )
  cache = evaluated.cache
  const diagramBudget = new ExecutionBudget(100_000, 200)
  const diagrams: Record<number, Interpolated> = {}
  const diagramScopes = new ScopeReader(evaluated.cache.scopes)
  for (const fence of findFences(request.rawLines ?? [])) {
    const scope = diagramScopes.at(fence.start - 1)
    const variables = scope?.variables ?? {}
    const functions = scope?.functions ?? {}
    diagrams[fence.start] = interpolate(fence.source, (expression) => {
      const result = evaluateExpression(
        delocalize(expression, request.decimal ?? "."),
        variables,
        false,
        functions,
        diagramBudget,
      )
      return result.type === "error" ? { error: String(result.value) } : { value: result.value }
    })
  }
  const budget = sparklineBudget()
  const sparklines: Record<number, Sparkline> = {}
  const sparkScopes = new ScopeReader(evaluated.cache.scopes)
  const fenced = new Set<number>()
  for (const fence of findFences(request.rawLines ?? [])) {
    for (let idx = fence.start; idx <= fence.end; idx++) fenced.add(idx)
  }
  let inFnBody = false
  request.lines.forEach((line, i) => {
    if (fenced.has(i)) {
      inFnBody = false
      return
    }
    const trimmed = line.text.trim()
    if (!trimmed) {
      inFnBody = false
      return
    }
    if (inFnBody) {
      if (/^\s+/.test(line.text)) return
      inFnBody = false
    }
    if (/^\s*[a-zA-Z_]\w*\s*\([^)]*\)\s*=\s*$/.test(line.text)) {
      inFnBody = true
      return
    }
    const match = line.text.match(/^\s*([a-zA-Z_]\w*)\s*\(\s*[a-zA-Z_]\w*\s*\)\s*=(?![=>])/)
    if (!match || Date.now() - budget.started > budget.maxTimeMs || budget.operations > budget.maxOperations) return
    const scope = sparkScopes.at(i)
    if (!scope) return
    const spark = cachedSparkline(match[1], scope.variables, scope.functions, budget)
    if (spark) sparklines[line.pos] = spark
  })
  const response: NotebookEvaluation = {
    doc: evaluated.doc,
    scopes: explanationScopes(evaluated.cache.scopes),
    sparklines,
    diagrams,
  }
  self.postMessage(transport(response))
}
