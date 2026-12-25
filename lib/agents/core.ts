import { processText } from "../notebook/document"
import { ScopeReader } from "../math/scope-history"
import { explainLine } from "../notebook/explain"
import { formatAnswerDetails, friendlyError } from "../notebook/format"
import { lineHint, silentLines } from "../notebook/line-hint"
import { answerArrowIndex } from "../notebook/lines"
import { buildShareUrl } from "../notebook/share"
import { titleFromText, UNTITLED_NOTEBOOK } from "../notebook/titles"
import { transport } from "../math/transport"

export interface Answer {
  line: number
  expression: string
  type: string
  value: unknown
  unit?: string
  display: string
  precision: "unqualified" | "approximate" | "numerical-search"
  exact?: unknown
  exactInteger?: string
  exactIntegers?: unknown
  notice?: string
  steps?: string[]
  notes?: (string | null)[]
}
export interface NotebookResult {
  valid: boolean
  answers: Answer[]
  errors: { line: number; message: string; hint?: string }[]
  /** Lines that calculate something but never ask for the answer. */
  hints?: { line: number; message: string }[]
}

// JSON expands shared array references. Limit expanded output as well as engine work.
function jsonValue(value: unknown, budget: { remaining: number }): unknown {
  const encoded = JSON.stringify(transport(value), (_, item: unknown) => {
    budget.remaining -= typeof item === "string" ? item.length + 1 : 1
    if (budget.remaining < 0) throw new Error("Result too large. Split the notebook or request fewer answers.")
    if (typeof item === "bigint" || (typeof item === "number" && !Number.isFinite(item))) return String(item)
    return item
  })
  return encoded === undefined ? null : JSON.parse(encoded)
}

export function evaluateNotebook(source: string, options: { explain?: boolean } = {}): NotebookResult {
  const text = source.replace(/\r\n?/g, "\n")
  const { doc, cache, positions, paragraphs: lines } = processText(text, options.explain)
  const scopes = new ScopeReader(cache.scopes)
  const answers: Answer[] = []
  const errors: NotebookResult["errors"] = []
  const hints: { line: number; message: string }[] = []
  const silent = silentLines(lines)
  const budget = { remaining: 250000 }
  for (const [index, raw] of lines.entries()) {
    const line = index + 1
    const pos = positions[index]
    const result = doc.results.get(pos)
    const error = doc.errors.get(pos) ?? (result?.type === "error" ? String(result.value) : undefined)
    if (error !== undefined) {
      const { title, hint } = friendlyError(error)
      errors.push({ line, message: title, hint })
    } else if (!result) {
      const missed = silent.has(index) ? null : lineHint(raw, scopes.at(index - 1)?.variables)
      if (missed)
        hints.push({ line, message: missed.kind === "ask" ? "Add => at the end to see the answer" : missed.text })
    } else {
      const expression = raw.slice(0, answerArrowIndex(raw)).trim()
      const { value: display, precision, notice } = formatAnswerDetails(expression, result)
      const scope = options.explain && scopes.at(index - 1)
      const work = scope && explainLine(raw, scope.variables, scope.functions, result)
      const { type, unit, exact, exactInteger, exactIntegers } = result
      answers.push({
        line,
        expression,
        type,
        unit,
        display,
        precision,
        notice,
        exact,
        exactInteger,
        exactIntegers,
        value: jsonValue(result.value, budget),
        ...(work && { steps: work.steps, notes: work.notes?.map((note) => note ?? null) }),
      })
    }
  }
  return { valid: !errors.length, answers, errors, ...(hints.length && { hints }) }
}

export function evaluateExpression(expression: string, options: { explain?: boolean } = {}): NotebookResult {
  const text = expression.trim()
  if (!text || /[\r\n]/.test(text)) throw new Error("Expected a single expression")
  const result = evaluateNotebook(answerArrowIndex(text) < 0 ? text + " =>" : text, options)
  if (result.valid && !result.answers.length) throw new Error("Expected an expression that produces an answer")
  return result
}

export async function createShareLink(source: string, origin: string): Promise<string> {
  const url = new URL(origin)
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
    throw new Error("Expected an HTTP(S) site origin")
  const text = source.replace(/\r\n?/g, "\n")
  return buildShareUrl({ text, decimal: ".", title: titleFromText(text) ?? UNTITLED_NOTEBOOK }, url.origin)
}
