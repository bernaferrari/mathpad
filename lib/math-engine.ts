import {
  evaluateExpression,
  parseExpressionAssignment,
  parseFunctionDefinition,
  parseFunctionHeader,
  parseVariableAssignment,
} from "@/lib/calculator"
import type {
  CustomFunctionDefinition,
  EvaluationResult,
} from "@/lib/calculator"
import {
  evaluateLineStarlark,
  type MathEngineKind,
} from "@/lib/starlark/engine"

export type { MathEngineKind }

export interface MathEngineOptions {
  showSteps: boolean
  normalizeToSI: boolean
  /** `native` = Calca TS engine; `starlark` = starlark-rust via WASM. */
  engine?: MathEngineKind
}

export interface ProcessedDocument {
  variables: Record<string, number | number[]>
  functions: Record<string, CustomFunctionDefinition>
  results: Map<number, EvaluationResult>
  errors: Map<number, string>
  decorations: unknown[]
}

/** Persisted across keystrokes on TipTap extension.storage for incremental eval. */
export interface MathEngineCache {
  engine?: MathEngineKind
  showSteps?: boolean
  lineKeys: string[]
  /** Snapshot of variables *after* processing line index i (inclusive). */
  varSnapshots: Record<string, number | number[]>[]
  resultsByPos: Record<number, EvaluationResult>
  errorsByPos: Record<number, string>
  functions: Record<string, CustomFunctionDefinition>
  fullText: string
}

type WorkItem = {
  pos: number
  key: string
  kind: "para" | "starlark-cell" | "skip"
  text: string
}

function lineKey(kind: string, text: string, pos: number) {
  // pos included so reordering invalidates; text drives content
  return `${kind}@${pos}:${text}`
}

function cloneVars(v: Record<string, number | number[]>) {
  return { ...v }
}

function humanError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error)
  if (/division by zero/i.test(msg)) return "Division by zero"
  if (/Empty/i.test(msg)) return "Empty expression"
  return msg.replace(/^Error:\s*/i, "")
}

/**
 * Collect top-to-bottom work items from a ProseMirror doc.
 */
export function collectWorkItems(doc: {
  descendants: (f: (node: { type: { name: string }; textContent: string; attrs?: Record<string, string> }, pos: number) => void) => void
}): WorkItem[] {
  const items: WorkItem[] = []
  const functionLines = new Set<number>()

  // Pass A: mark multi-line function bodies (native hoist positions)
  let inFn = false
  doc.descendants((node, pos) => {
    if (node.type.name !== "paragraph") return
    const text = node.textContent.trim()
    if (inFn) {
      functionLines.add(pos)
      if (text.toLowerCase() === "end") inFn = false
      return
    }
    const header = parseFunctionHeader(text)
    if (header && !text.match(/\)\s*=\s*\S/)) {
      // multi-line header only (no body on same line) — parseFunctionHeader may match both
    }
    if (parseFunctionHeader(text) && /\)\s*=\s*$/.test(text)) {
      inFn = true
      functionLines.add(pos)
      return
    }
    if (parseFunctionDefinition(text)) {
      functionLines.add(pos)
    }
  })

  // Pass B: work list
  let multi: { name: string; params: string[]; body: string[] } | null = null
  doc.descendants((node, pos) => {
    if (node.type.name === "codeBlock" || node.type.name === "code_block") {
      const lang = (node.attrs?.language || node.attrs?.lang || "").toLowerCase()
      const text = node.textContent
      if (lang === "starlark" || lang === "star" || lang === "bzl") {
        items.push({
          pos,
          key: lineKey("star", text, pos),
          kind: "starlark-cell",
          text,
        })
      }
      return
    }
    if (node.type.name !== "paragraph") return
    const text = node.textContent.trim()
    if (!text || text.startsWith("//") || text.startsWith("#")) {
      items.push({
        pos,
        key: lineKey("skip", text, pos),
        kind: "skip",
        text,
      })
      return
    }

    // Multi-line function accumulation for hoist is handled in process; mark skip for body lines
    if (functionLines.has(pos) && !parseFunctionDefinition(text) && !parseFunctionHeader(text)) {
      // might be body or end — still need in stream for cache keys
      items.push({
        pos,
        key: lineKey("fnmeta", text, pos),
        kind: "skip",
        text,
      })
      return
    }

    if (parseFunctionDefinition(text) || (parseFunctionHeader(text) && /\)\s*=\s*$/.test(text))) {
      items.push({
        pos,
        key: lineKey("fn", text, pos),
        kind: "skip",
        text,
      })
      return
    }

    items.push({
      pos,
      key: lineKey("para", text, pos),
      kind: "para",
      text,
    })
  })

  void multi
  return items
}

export class MathEngine {
  private variables: Record<string, number | number[]> = {}
  private functions: Record<string, CustomFunctionDefinition> = {}
  private results = new Map<number, EvaluationResult>()
  private errors = new Map<number, string>()

  constructor(
    private options: MathEngineOptions = {
      showSteps: false,
      normalizeToSI: false,
      engine: "native",
    },
  ) {}

  /**
   * Full or incremental process. Pass `cache` from extension.storage.mathCache
   * to reuse prefix results when only a suffix of the document changed.
   */
  public process(
    doc: any,
    cache?: MathEngineCache | null,
  ): { doc: ProcessedDocument; cache: MathEngineCache } {
    const useStarlark = this.options.engine === "starlark"
    const fullText = typeof doc.textContent === "string" ? doc.textContent : ""

    // Fast path: identical document text + options
    if (
      cache &&
      cache.fullText === fullText &&
      cache.engine === this.options.engine &&
      cache.showSteps === this.options.showSteps
    ) {
      this.variables = cloneVars(
        cache.varSnapshots[cache.varSnapshots.length - 1] || {},
      )
      this.functions = { ...cache.functions }
      this.results = new Map(
        Object.entries(cache.resultsByPos).map(([k, v]) => [Number(k), v]),
      )
      this.errors = new Map(
        Object.entries(cache.errorsByPos).map(([k, v]) => [Number(k), v]),
      )
      return {
        doc: this.snapshotDoc(),
        cache,
      }
    }

    this.variables = {}
    this.functions = {}
    this.results = new Map()
    this.errors = new Map()

    // Always hoist functions (cheap; definitions rare)
    if (!useStarlark) {
      this.hoistFunctions(doc)
    }

    const items = collectWorkItems(doc)
    const keys = items.map((i) => i.key)

    let start = 0
    const canIncrement =
      cache &&
      cache.engine === this.options.engine &&
      cache.showSteps === this.options.showSteps &&
      !useStarlark // starlark cells + line mode: full pass for simplicity

    if (canIncrement && cache) {
      const n = Math.min(keys.length, cache.lineKeys.length)
      while (start < n && keys[start] === cache.lineKeys[start]) start++
      if (start > 0 && cache.varSnapshots[start - 1]) {
        this.variables = cloneVars(cache.varSnapshots[start - 1])
        // restore prefix results/errors
        for (let i = 0; i < start; i++) {
          const pos = items[i]?.pos
          if (pos === undefined) continue
          if (cache.resultsByPos[pos]) this.results.set(pos, cache.resultsByPos[pos])
          if (cache.errorsByPos[pos]) this.errors.set(pos, cache.errorsByPos[pos])
        }
        // functions from cache (hoist already ran; merge)
        this.functions = { ...cache.functions, ...this.functions }
      } else {
        start = 0
        this.variables = {}
      }
    }

    const varSnapshots: Record<string, number | number[]>[] = canIncrement && cache && start > 0
      ? cache.varSnapshots.slice(0, start)
      : []

    for (let i = start; i < items.length; i++) {
      const item = items[i]
      if (item.kind === "para") {
        if (useStarlark) this.processStarlarkLine(item.text, item.pos)
        else this.processNativeLine(item.text, item.pos)
      } else if (item.kind === "starlark-cell") {
        this.processStarlarkCell(item.text, item.pos)
      }
      varSnapshots[i] = cloneVars(this.variables)
    }

    // Fill any missing snapshots for prefix length alignment
    while (varSnapshots.length < items.length) {
      varSnapshots.push(cloneVars(this.variables))
    }

    const resultsByPos: Record<number, EvaluationResult> = {}
    const errorsByPos: Record<number, string> = {}
    for (const [k, v] of this.results) resultsByPos[k] = v
    for (const [k, v] of this.errors) errorsByPos[k] = v

    const nextCache: MathEngineCache = {
      engine: this.options.engine,
      showSteps: this.options.showSteps,
      lineKeys: keys,
      varSnapshots,
      resultsByPos,
      errorsByPos,
      functions: { ...this.functions },
      fullText,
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

  private hoistFunctions(doc: any) {
    let currentFunction: {
      name: string
      params: string[]
      bodyLines: string[]
    } | null = null

    doc.descendants((node: any, pos: number) => {
      if (node.type.name !== "paragraph") return
      const text = node.textContent.trim()

      if (currentFunction) {
        if (text.toLowerCase() === "end") {
          const body = currentFunction.bodyLines.join(" ").trim()
          if (body) {
            this.functions[currentFunction.name.toLowerCase()] = {
              name: currentFunction.name,
              params: currentFunction.params,
              body,
            }
          }
          currentFunction = null
        } else if (text) {
          currentFunction.bodyLines.push(text)
        }
        return
      }

      const header = parseFunctionHeader(text)
      if (header && /\)\s*=\s*$/.test(text)) {
        currentFunction = {
          name: header.name,
          params: header.params,
          bodyLines: [],
        }
        return
      }

      const inlineFn = parseFunctionDefinition(text)
      if (inlineFn) {
        this.functions[inlineFn.name.toLowerCase()] = inlineFn
      }
    })
  }

  private processStarlarkCell(source: string, pos: number) {
    const env = this.variables as Record<string, unknown>
    let lastResult: EvaluationResult | undefined
    let lastError: string | undefined
    for (const line of source.split("\n")) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith("#")) continue
      try {
        const { result } = evaluateLineStarlark(trimmed, env)
        if (result) lastResult = result
        lastError = undefined
      } catch (error) {
        lastError =
          error instanceof Error ? error.message : "Starlark cell error"
      }
    }
    for (const [k, v] of Object.entries(env)) {
      if (typeof v === "number" || Array.isArray(v)) {
        this.variables[k] = v as number | number[]
      } else if (typeof v === "boolean") {
        this.variables[k] = v ? 1 : 0
      }
    }
    if (lastError) this.errors.set(pos, lastError)
    else if (lastResult) this.results.set(pos, lastResult)
  }

  private processStarlarkLine(text: string, pos: number) {
    const arrowIndex = text.indexOf("=>")
    try {
      const env = this.variables as Record<string, unknown>
      const { result } = evaluateLineStarlark(text, env)
      for (const [k, v] of Object.entries(env)) {
        if (typeof v === "number" || Array.isArray(v)) {
          this.variables[k] = v as number | number[]
        } else if (typeof v === "boolean") {
          this.variables[k] = v ? 1 : 0
        }
      }
      if (arrowIndex !== -1 && result) {
        this.results.set(pos, result)
      }
    } catch (error) {
      this.errors.set(pos, humanError(error))
    }
  }

  private processNativeLine(text: string, pos: number) {
    const arrowIndex = text.indexOf("=>")
    const assignmentPart =
      arrowIndex === -1 ? text : text.slice(0, arrowIndex).trim()

    const inputMatch = assignmentPart.match(
      /^([a-zA-Z_]\w*)\s*=\s*(checkbox|slider)\(([^)]*)\)$/,
    )

    if (inputMatch) {
      const [, varName] = inputMatch
      try {
        const result = evaluateExpression(
          assignmentPart,
          this.variables,
          false,
          this.functions,
        )
        this.variables[varName] = result.value
      } catch {
        // ignore input widget errors
      }
    } else {
      const varAssignment = parseVariableAssignment(assignmentPart)
      if (varAssignment) {
        const prevValue = this.variables[varAssignment.name]
        const newValue = this.applyOperator(
          prevValue,
          varAssignment.value,
          varAssignment.operator,
        )
        this.variables[varAssignment.name] = newValue
      } else {
        const exprAssignment = parseExpressionAssignment(
          assignmentPart,
          this.variables,
          this.functions,
        )
        if (exprAssignment) {
          const prevValue = this.variables[exprAssignment.name]
          const newValue = this.applyOperator(
            prevValue,
            exprAssignment.value,
            exprAssignment.operator,
          )
          this.variables[exprAssignment.name] = newValue
        }
      }
    }

    if (arrowIndex !== -1) {
      const expression = text.slice(0, arrowIndex).trim()
      try {
        let evalExpr = expression
        const assignMatch = expression.match(
          /^([a-zA-Z_]\w*)\s*([=:]|\+=|-=|\*=|\/=)\s*(.+)$/,
        )
        if (assignMatch) evalExpr = assignMatch[1]

        const result = evaluateExpression(
          evalExpr,
          this.variables,
          this.options.showSteps,
          this.functions,
        )
        this.results.set(pos, result)
      } catch (error) {
        this.errors.set(pos, humanError(error))
      }
    }
  }

  private applyOperator(prev: any, next: any, op: string): any {
    if (op === "=" || op === ":") return next
    const p = typeof prev === "number" ? prev : 0
    const n = typeof next === "number" ? next : 0
    switch (op) {
      case "+=":
        return p + n
      case "-=":
        return p - n
      case "*=":
        return p * n
      case "/=":
        return n === 0 ? p : p / n
      default:
        return next
    }
  }
}
