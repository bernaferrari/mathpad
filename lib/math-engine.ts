import { identifiersIn, parseExpression, type CustomFunctionDefinition } from "@/lib/math/evaluator"
import {
  assignVariable,
  evaluateExpression,
  parseFunctionDefinition,
  parseFunctionHeader,
  parseVariableAssignment,
  type EvaluationResult,
} from "@/lib/math/expression"
import { ExecutionBudget, ExecutionLimitError } from "./math/limits"
import { captureDependencies, dependenciesMatch, type DependencyStamp } from "./math/dependencies"
import { ScopeReader, type ScopeHistory, type ScopeChange } from "./math/scope-history"
import { applyVariableChange, copyBindings, ownMetadata, readBinding, type VariableChange } from "./math/bindings"
import { fencedLines } from "@/lib/notebook/diagrams"
import { answerArrowIndex, isPictureLine, lineKind } from "@/lib/notebook/lines"
import { spellGreek } from "@/lib/notebook/greek"
import { unitVocabularyVersion } from "./math/units"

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
  unitVocabularyVersion?: number
  limited?: boolean
  lineKeys: string[]
  lines: CachedLine[]
  /** Binding changes after each processed line, inclusive. */
  scopes: ScopeHistory
  resultsByPos: Record<number, EvaluationResult>
  errorsByPos: Record<number, string>
}

interface CachedLine {
  key: string
  pos: number
  dependencies: DependencyStamp | null
  operations: number
}

interface WorkItem {
  pos: number
  key: string
  kind: "para" | "skip"
  text: string
  error?: string
  definition?: CustomFunctionDefinition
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
    if (node.type.name === "paragraph") lines.push({ text: spellGreek(node.textContent.trim()), pos })
  })
  const fenced = fencedLines(lines.map((line) => line.text))
  let current: { item: WorkItem; name: string; params: string[]; body: string[] } | null = null
  const items: WorkItem[] = []
  for (const [index, { text, pos }] of lines.entries()) {
    const item: WorkItem = { text, pos, key: text, kind: "skip" }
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
    } catch (error) {
      item.error = humanError(error)
    }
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

  public process(
    doc: MathDocument,
    cache?: MathEngineCache | null,
  ): { doc: ProcessedDocument; cache: MathEngineCache } {
    this.budget = new ExecutionBudget()
    const { items } = analyzeDocument(doc)
    const keys = items.map((item) => `${item.pos}:${item.key}`)
    const previous =
      cache &&
      !cache.limited &&
      cache.lines &&
      cache.showSteps === this.options.showSteps &&
      cache.unitVocabularyVersion === unitVocabularyVersion
        ? cache
        : undefined
    if (previous && keys.length === previous.lineKeys.length && keys.every((key, i) => key === previous.lineKeys[i])) {
      const scope = new ScopeReader(previous.scopes).at(previous.scopes.lines.length - 1)
      this.variables = copyBindings(scope?.variables ?? {})
      this.functions = Object.assign(Object.create(null), scope?.functions)
      this.results = new Map(Object.entries(previous.resultsByPos).map(([key, value]) => [Number(key), value]))
      this.errors = new Map(Object.entries(previous.errorsByPos).map(([key, value]) => [Number(key), value]))
      return { doc: this.snapshotDoc(), cache: previous }
    }
    // Match logical lines independently of paragraph offsets. Reordering or inserting
    // notes moves results without forcing unrelated calculations to run again.
    const candidates = new Map<string, { indexes: number[]; next: number }>()
    previous?.lines.forEach((line, index) => {
      let group = candidates.get(line.key)
      if (!group) {
        group = { indexes: [], next: 0 }
        candidates.set(line.key, group)
      }
      group.indexes.push(index)
    })
    this.variables = Object.create(null)
    this.functions = Object.create(null)
    this.results = new Map()
    this.errors = new Map()
    const scopes: ScopeHistory = { lines: [] }
    const lines: CachedLine[] = []
    let retainedBindings = 0
    let limited = false
    for (let i = 0; i < items.length; i++) {
      if (i > 10_000) {
        limited = true
        for (const rest of items.slice(i)) {
          if (rest.kind === "para")
            this.errors.set(rest.pos, "Notebook memory limit exceeded — split this notebook into smaller notebooks")
        }
        break
      }
      const item = items[i]
      const group = candidates.get(item.key)
      const oldIndex = group?.indexes[group.next++]
      const old = oldIndex === undefined ? undefined : previous!.lines[oldIndex]
      const before = this.budget.operations
      let change: ScopeChange
      let dependencies: DependencyStamp | null
      let reuse =
        old &&
        dependenciesMatch(old.dependencies, this.variables, this.functions) &&
        this.budget.operations + old.operations <= this.budget.maxOperations
      if (reuse && old!.operations) {
        try {
          this.budget.check(old!.operations)
        } catch {
          this.budget.exhausted = true
          reuse = false
        }
      }
      if (reuse) {
        change = previous!.scopes.lines[oldIndex!]
        dependencies = old!.dependencies
        if (change.variable) applyVariableChange(this.variables, change.variable)
        if (change.function) this.functions[change.function[0]] = change.function[1]
        const result = previous!.resultsByPos[old!.pos]
        const error = previous!.errorsByPos[old!.pos]
        if (result) this.results.set(item.pos, result)
        if (error) this.errors.set(item.pos, error)
      } else {
        change = {}
        dependencies = { variables: [], functions: [] }
        if (item.error) this.errors.set(item.pos, item.error)
        else if (item.definition) {
          const name = item.definition.name.toLowerCase()
          this.functions[name] = item.definition
          change.function = [name, item.definition]
        } else if (item.kind === "para") {
          const arrow = answerArrowIndex(item.text)
          const expression = (arrow < 0 ? item.text : item.text.slice(0, arrow)).trim()
          const assignment = expression.match(/^([a-zA-Z_]\w*)\s*([=:](?![=>])|\+=|-=|\*=|\/=)\s*(.*)$/)
          dependencies = captureDependencies(assignment?.[3] ?? expression, this.variables, this.functions)
          if (dependencies && assignment && assignment[2] !== "=" && assignment[2] !== ":") {
            dependencies.variables.push([
              assignment[1],
              this.variables[assignment[1]],
              ownMetadata(this.variables, assignment[1]),
            ])
          }
          const variable = this.processLine(item.text, item.pos)
          if (variable) change.variable = variable
        }
      }
      retainedBindings += dependencies ? dependencies.variables.length + dependencies.functions.length : 0
      // Dependency metadata is optional. Bound it independently of result history;
      // very broad expressions safely run again rather than retaining huge stamps.
      if (retainedBindings > 250_000) dependencies = null
      scopes.lines[i] = change
      lines[i] = { key: item.key, pos: item.pos, dependencies, operations: this.budget.operations - before }
    }
    const nextCache: MathEngineCache = {
      showSteps: this.options.showSteps,
      unitVocabularyVersion,
      limited: limited || this.budget.exhausted,
      lineKeys: keys,
      lines,
      scopes,
      resultsByPos: Object.fromEntries(this.results),
      errorsByPos: Object.fromEntries(this.errors),
    }
    return { doc: this.snapshotDoc(), cache: nextCache }
  }

  private snapshotDoc(): ProcessedDocument {
    return {
      variables: this.variables,
      functions: this.functions,
      results: this.results,
      errors: this.errors,
      decorations: [],
    }
  }

  private processLine(text: string, pos: number): VariableChange | undefined {
    const arrowIndex = answerArrowIndex(text)
    const expression = (arrowIndex < 0 ? text : text.slice(0, arrowIndex)).trim()
    // Same grammar for assignment detection and answer display; == is a comparison.
    const assignMatch = expression.match(/^([a-zA-Z_]\w*)\s*(=|:(?!=)|\+=|-=|\*=|\/=)(?![=>])\s*(.*)$/)
    let target = assignMatch?.[1]
    if (target && assignMatch?.[2] === "=" && readBinding(this.variables, target) === undefined) {
      // `x = 2*x - 5 =>` where `x` is unbound and appears on the RHS is an
      // equation to solve, not a self-referential variable assignment.
      try {
        const rhsAst = parseExpression(assignMatch[3])
        if (identifiersIn(rhsAst).has(target)) target = undefined
      } catch {
        /* fall through to normal assignment handling */
      }
    }
    let failure: string | null = null
    let assignedResult: EvaluationResult | undefined
    let change: VariableChange | undefined
    if (target) {
      try {
        const assignment = parseVariableAssignment(expression, this.variables, this.functions, this.budget)
        if (!assignment) throw new Error("The assignment needs a value after the operator")
        if (assignment.result.type === "error") throw new Error(String(assignment.result.value))
        assignedResult = assignment.result
        change = assignVariable(this.variables, assignment, this.budget)
      } catch (error) {
        if (error instanceof ExecutionLimitError) this.budget.exhausted = true
        // A failed new definition must not quietly reuse an earlier answer.
        applyVariableChange(this.variables, [target])
        failure = humanError(error)
      }
    }
    if (failure) {
      if (arrowIndex < 0) this.errors.set(pos, failure)
      else this.results.set(pos, { type: "error", value: failure })
      return target ? [target] : undefined
    }
    if (arrowIndex < 0) return change
    try {
      const result = evaluateExpression(
        target ?? expression,
        this.variables,
        this.options.showSteps,
        this.functions,
        this.budget,
      )
      this.results.set(
        pos,
        assignedResult
          ? {
              ...result,
              ...(assignedResult.notice && { notice: assignedResult.notice }),
              ...(assignedResult.isolation && { isolation: assignedResult.isolation }),
              ...(assignedResult.stepEquations && { stepEquations: true }),
              ...(assignedResult.method && { method: assignedResult.method }),
              ...(assignedResult.precision && { precision: assignedResult.precision }),
              ...(assignedResult.steps?.length && { steps: assignedResult.steps }),
            }
          : result,
      )
    } catch (error) {
      if (error instanceof ExecutionLimitError) this.budget.exhausted = true
      this.errors.set(pos, humanError(error))
    }
    return change
  }
}
