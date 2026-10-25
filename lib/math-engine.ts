import {
  applyAssignmentOperator,
  evaluateExpression,
  parseFunctionDefinition,
  parseFunctionHeader,
  parseVariableAssignment,
  type CustomFunctionDefinition,
  type EvaluationResult,
} from "@/lib/calculator"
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

/** Persisted across keystrokes on TipTap extension.storage for incremental eval. */
export interface MathEngineCache {
  showSteps?: boolean
  lineKeys: string[]
  /** Snapshot of variables after processing line index i (inclusive). */
  varSnapshots: Variables[]
  resultsByPos: Record<number, EvaluationResult>
  errorsByPos: Record<number, string>
  functions: Functions
  fullText: string
}

interface WorkItem {
  pos: number
  key: string
  kind: "para" | "skip"
  text: string
  error?: string
}

function cloneVars(variables: Variables): Variables {
  return Object.assign(Object.create(null), variables)
}

function humanError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error)
  if (/division by zero/i.test(msg)) return "Division by zero"
  if (/Empty/i.test(msg)) return "Empty expression"
  return msg.replace(/^Error:\s*/i, "")
}

/** One pass owns line classification and hoisting, so function bodies never run as assignments. */
function analyzeDocument(doc: MathDocument): { items: WorkItem[]; functions: Functions } {
  const lines: { text: string; pos: number }[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === "paragraph") lines.push({ text: node.textContent.trim(), pos })
  })
  const fenced = fencedLines(lines.map((line) => line.text))
  const functions: Functions = Object.create(null)
  let current: { item: WorkItem; name: string; params: string[]; body: string[] } | null = null
  const items: WorkItem[] = []
  for (const [index, { text, pos }] of lines.entries()) {
    const item: WorkItem = { text, pos, key: `${pos}:${text}`, kind: "skip" }
    items.push(item)
    if (fenced.has(index) || isPictureLine(text)) continue
    if (current) {
      if (text.toLowerCase() === "end") {
        if (current.body.length) {
          functions[current.name.toLowerCase()] = { name: current.name, params: current.params, body: current.body.join(" ") }
        } else current.item.error = `Function ${current.name} needs a body before end`
        current = null
      } else if (text && !text.startsWith("//")) current.body.push(text)
      continue
    }
    const kind = lineKind(text)
    if (kind !== "math") continue
    const header = parseFunctionHeader(text)
    if (header && /\)\s*=\s*$/.test(text)) {
      current = { item, name: header.name, params: header.params, body: [] }
      continue
    }
    const inline = parseFunctionDefinition(text)
    if (inline) functions[inline.name.toLowerCase()] = inline
    else item.kind = "para"
  }
  if (current) current.item.error = `Function ${current.name} needs a closing end`
  for (const item of items) item.key += `:${item.kind}:${item.error ?? ""}`
  return { items, functions }
}

export function collectWorkItems(doc: MathDocument): WorkItem[] {
  return analyzeDocument(doc).items
}

export class MathEngine {
  private variables: Variables = Object.create(null)
  private functions: Functions = Object.create(null)
  private results = new Map<number, EvaluationResult>()
  private errors = new Map<number, string>()

  constructor(private options: MathEngineOptions = { showSteps: false }) {}

  public process(doc: MathDocument, cache?: MathEngineCache | null): { doc: ProcessedDocument; cache: MathEngineCache } {
    const { items, functions } = analyzeDocument(doc)
    const keys = items.map((item) => item.key)
    // Hoisted definitions affect every line, including calls above the definition.
    const canIncrement = cache && cache.showSteps === this.options.showSteps &&
      JSON.stringify(cache.functions) === JSON.stringify(functions)
    let start = 0
    if (canIncrement) {
      const n = Math.min(keys.length, cache.lineKeys.length)
      while (start < n && keys[start] === cache.lineKeys[start]) start++
      // Positions and paragraph boundaries matter even when textContent is identical.
      if (start === keys.length && start === cache.lineKeys.length) {
        this.variables = cloneVars(cache.varSnapshots.at(-1) ?? {})
        this.functions = functions
        this.results = new Map(Object.entries(cache.resultsByPos).map(([k, v]) => [Number(k), v]))
        this.errors = new Map(Object.entries(cache.errorsByPos).map(([k, v]) => [Number(k), v]))
        return { doc: this.snapshotDoc(), cache }
      }
    }
    this.variables = cloneVars(start > 0 ? cache!.varSnapshots[start - 1] : {})
    this.functions = functions
    this.results = new Map()
    this.errors = new Map()
    const varSnapshots = start > 0 ? cache!.varSnapshots.slice(0, start) : []
    for (let i = 0; i < start; i++) {
      const pos = items[i].pos
      if (cache!.resultsByPos[pos]) this.results.set(pos, cache!.resultsByPos[pos])
      if (cache!.errorsByPos[pos]) this.errors.set(pos, cache!.errorsByPos[pos])
    }
    for (let i = start; i < items.length; i++) {
      const item = items[i]
      if (item.error) this.errors.set(item.pos, item.error)
      else if (item.kind === "para") this.processLine(item.text, item.pos)
      varSnapshots[i] = cloneVars(this.variables)
    }
    const nextCache: MathEngineCache = {
      showSteps: this.options.showSteps,
      lineKeys: keys,
      varSnapshots,
      resultsByPos: Object.fromEntries(this.results),
      errorsByPos: Object.fromEntries(this.errors),
      functions: { ...functions },
      fullText: doc.textContent,
    }
    return { doc: this.snapshotDoc(), cache: nextCache }
  }

  private snapshotDoc(): ProcessedDocument {
    return { variables: this.variables, functions: this.functions, results: this.results, errors: this.errors, decorations: [] }
  }

  private processLine(text: string, pos: number) {
    const arrowIndex = answerArrowIndex(text)
    const expression = (arrowIndex < 0 ? text : text.slice(0, arrowIndex)).trim()
    // Same grammar for assignment detection and answer display; == is a comparison.
    const target = expression.match(/^([a-zA-Z_]\w*)\s*(?:[=:](?![=>])|\+=|-=|\*=|\/=)/)?.[1]
    let failure: string | null = null
    if (target) {
      try {
        const assignment = parseVariableAssignment(expression, this.variables, this.functions)
        if (!assignment) throw new Error("The assignment needs a value after the operator")
        if (assignment.result.type === "error") throw new Error(String(assignment.result.value))
        this.variables[target] = applyAssignmentOperator(this.variables[target], assignment.value, assignment.operator)
      } catch (error) {
        // A failed new definition must not quietly reuse an earlier answer.
        delete this.variables[target]
        failure = humanError(error)
      }
    }
    if (failure) {
      if (arrowIndex < 0) this.errors.set(pos, failure)
      else this.results.set(pos, { type: "error", value: failure })
      return
    }
    if (arrowIndex < 0) return
    try {
      this.results.set(pos, evaluateExpression(target ?? expression, this.variables, this.options.showSteps, this.functions))
    } catch (error) {
      this.errors.set(pos, humanError(error))
    }
  }
}
