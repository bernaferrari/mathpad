import {
  applyAssignmentOperator,
  evaluateExpression,
  parseFunctionDefinition,
  parseFunctionHeader,
  parseVariableAssignment,
  type CustomFunctionDefinition,
  type EvaluationResult,
} from "@/lib/math/evaluator"
import { ExecutionBudget, ExecutionLimitError } from "./math/limits"
import { ScopeReader, type ScopeHistory, type ScopeChange, type VariableChange } from "./math/scope-history"
import { fencedLines } from "@/lib/notebook/diagrams"
import { answerArrowIndex, isPictureLine, lineKind } from "@/lib/notebook/lines"

export interface MathEngineOptions {
  showSteps: boolean
}

/** Values include quantities, dates, matrices and objects as well as numbers. */
type Variables = Record<string, unknown>
type Functions = Record<string, CustomFunctionDefinition>

export interface MathDocument {
  textContent: string
  descendants: (visit: (node: { type: { name: string }; textContent: string }, pos: number) => void) => void
}

export interface ProcessedDocument {
  variables: Variables
  functions: Functions
  results: Map<number, EvaluationResult>
  errors: Map<number, string>
  decorations: unknown[]
}

/** Worker-owned state reused across notebook edits; never sent back to the editor. */
export interface MathEngineCache {
  showSteps?: boolean
  limited?: boolean
  lineKeys: string[]
  /** Binding changes after each processed line, inclusive. */
  scopes: ScopeHistory
  resultsByPos: Record<number, EvaluationResult>
  errorsByPos: Record<number, string>
}

interface WorkItem {
  pos: number
  key: string
  kind: "para" | "skip"
  text: string
  error?: string
  definition?: CustomFunctionDefinition
}

function cloneVars(variables: Variables): Variables {
  return Object.assign(Object.create(null), variables)
}

function humanError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error)
  if (/division by zero/i.test(msg)) return "Division by zero"
  if (msg === "Empty") return "Empty expression"
  return msg.replace(/^Error:\s*/i, "")
}

/** One pass owns line classification and function-body boundaries, so function bodies never run as assignments. */
function analyzeDocument(doc: MathDocument): { items: WorkItem[] } {
  const lines: { text: string; pos: number }[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === "paragraph") lines.push({ text: node.textContent.trim(), pos })
  })
  const fenced = fencedLines(lines.map((line) => line.text))
  let current: { item: WorkItem; name: string; params: string[]; body: string[] } | null = null
  const items: WorkItem[] = []
  for (const [index, { text, pos }] of lines.entries()) {
    const item: WorkItem = { text, pos, key: `${pos}:${text}`, kind: "skip" }
    items.push(item)
    if (fenced.has(index) || isPictureLine(text)) continue
    if (current) {
      if (text.toLowerCase() === "end") {
        if (current.body.length) {
          current.item.definition = { name: current.name, params: current.params, body: current.body.join("\n") }
        } else current.item.error = `Function ${current.name} needs a body before end`
        current = null
      } else if (text && !text.startsWith("//")) current.body.push(text)
      continue
    }
    const kind = lineKind(text)
    if (kind !== "math") continue
    try {
      const header = parseFunctionHeader(text)
      if (header && /\)\s*=\s*$/.test(text)) {
        current = { item, name: header.name, params: header.params, body: [] }
        continue
      }
      const inline = parseFunctionDefinition(text)
      if (inline) item.definition = inline
      else item.kind = "para"
    } catch (error) { item.error = humanError(error) }
  }
  if (current) current.item.error = `Function ${current.name} needs a closing end`
  for (const item of items) item.key += `:${item.kind}:${item.error ?? ""}:${JSON.stringify(item.definition)}`
  return { items }
}

export function collectWorkItems(doc: MathDocument): WorkItem[] {
  return analyzeDocument(doc).items
}

export class MathEngine {
  private variables: Variables = Object.create(null)
  private functions: Functions = Object.create(null)
  private results = new Map<number, EvaluationResult>()
  private budget = new ExecutionBudget()
  private errors = new Map<number, string>()

  constructor(private options: MathEngineOptions = { showSteps: false }) {}

  public process(doc: MathDocument, cache?: MathEngineCache | null): { doc: ProcessedDocument; cache: MathEngineCache } {
    this.budget = new ExecutionBudget()
    const { items } = analyzeDocument(doc)
    const keys = items.map((item) => item.key)
    const canIncrement = cache && !cache.limited && cache.scopes && cache.showSteps === this.options.showSteps
    let start = 0
    if (canIncrement) {
      const n = Math.min(keys.length, cache.lineKeys.length)
      while (start < n && keys[start] === cache.lineKeys[start]) start++
      // Positions and paragraph boundaries matter even when textContent is identical.
      if (start === keys.length && start === cache.lineKeys.length) {
        const scope = new ScopeReader(cache.scopes).at(cache.scopes.lines.length - 1)
        this.variables = cloneVars(scope?.variables ?? {})
        this.functions = Object.assign(Object.create(null), scope?.functions)
        this.results = new Map(Object.entries(cache.resultsByPos).map(([k, v]) => [Number(k), v]))
        this.errors = new Map(Object.entries(cache.errorsByPos).map(([k, v]) => [Number(k), v]))
        return { doc: this.snapshotDoc(), cache }
      }
    }
    const prefix = cache ? new ScopeReader(cache.scopes).at(start - 1) : undefined
    this.variables = cloneVars(prefix?.variables ?? {})
    this.functions = Object.assign(Object.create(null), prefix?.functions)
    this.results = new Map()
    this.errors = new Map()
    const scopes: ScopeHistory = {lines: start > 0 ? cache!.scopes.lines.slice(0, start) : []}
    for (let i = 0; i < start; i++) {
      const pos = items[i].pos
      if (cache!.resultsByPos[pos]) this.results.set(pos, cache!.resultsByPos[pos])
      if (cache!.errorsByPos[pos]) this.errors.set(pos, cache!.errorsByPos[pos])
    }
    let limited = false
    for (let i = start; i < items.length; i++) {
      if (i > 10_000) {
        limited = true
        for (const rest of items.slice(i)) {
          if (rest.kind === "para") this.errors.set(rest.pos, "Notebook memory limit exceeded — split this notebook into smaller notebooks")
        }
        break
      }
      const item = items[i]
      const change: ScopeChange = {}
      if (item.error) this.errors.set(item.pos, item.error)
      else if (item.definition) {
        const name = item.definition.name.toLowerCase()
        this.functions[name] = item.definition
        change.function = [name, item.definition]
      } else if (item.kind === "para") {
        const variable = this.processLine(item.text, item.pos)
        if (variable) change.variable = variable
      }
      scopes.lines[i] = change
    }
    const nextCache: MathEngineCache = {
      showSteps: this.options.showSteps,
      limited: limited || this.budget.exhausted,
      lineKeys: keys,
      scopes,
      resultsByPos: Object.fromEntries(this.results),
      errorsByPos: Object.fromEntries(this.errors),
    }
    return { doc: this.snapshotDoc(), cache: nextCache }
  }

  private snapshotDoc(): ProcessedDocument {
    return { variables: this.variables, functions: this.functions, results: this.results, errors: this.errors, decorations: [] }
  }

  private processLine(text: string, pos: number): VariableChange | undefined {
    const arrowIndex = answerArrowIndex(text)
    const expression = (arrowIndex < 0 ? text : text.slice(0, arrowIndex)).trim()
    // Same grammar for assignment detection and answer display; == is a comparison.
    const target = expression.match(/^([a-zA-Z_]\w*)\s*(?:[=:](?![=>])|\+=|-=|\*=|\/=)/)?.[1]
    let failure: string | null = null
    if (target) {
      try {
        const assignment = parseVariableAssignment(expression, this.variables, this.functions, this.budget)
        if (!assignment) throw new Error("The assignment needs a value after the operator")
        if (assignment.result.type === "error") throw new Error(String(assignment.result.value))
        this.variables[target] = applyAssignmentOperator(this.variables[target], assignment.value, assignment.operator)
      } catch (error) {
        if (error instanceof ExecutionLimitError) this.budget.exhausted = true
        // A failed new definition must not quietly reuse an earlier answer.
        delete this.variables[target]
        failure = humanError(error)
      }
    }
    if (failure) {
      if (arrowIndex < 0) this.errors.set(pos, failure)
      else this.results.set(pos, { type: "error", value: failure })
      return target ? [target] : undefined
    }
    const change: VariableChange | undefined = target ? [target, this.variables[target]] : undefined
    if (arrowIndex < 0) return change
    try {
      this.results.set(pos, evaluateExpression(target ?? expression, this.variables, this.options.showSteps, this.functions, this.budget))
    } catch (error) {
      if (error instanceof ExecutionLimitError) this.budget.exhausted = true
      this.errors.set(pos, humanError(error))
    }
    return change
  }
}
