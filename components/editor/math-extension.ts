import { toast } from "sonner"
import { MAX_NOTEBOOK_CHARACTERS } from "@/lib/math/limits"
import { Extension } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import type { CustomFunctionDefinition } from "@/lib/calculator"
import { registerSourcePosition, sourcePosition } from "./source-position"
import { MathWorkerClient } from "@/lib/math/worker-client"
import type { DataFramePreview } from "@/lib/math/transport"
import type { NotebookEvaluation, NotebookRequest } from "@/lib/math/notebook.worker"
import { codeMask } from "@/lib/math/source"
import { resolveUnit } from "@/lib/math/units"
import { ScopeReader, type ScopeHistory } from "@/lib/math/scope-history"
import { explainLine, type Work } from "@/lib/notebook/explain"
import { fencedLines } from "@/lib/notebook/diagrams"
import { closestName } from "@/lib/notebook/did-you-mean"
import { formatAnswer, formatAnswerDetails, formatValue, friendlyError, type AnswerPrecision } from "@/lib/notebook/format"
import { prettyName } from "@/lib/notebook/greek"
import { SPARK_H, SPARK_W, type Sparkline } from "@/lib/notebook/sparkline-types"
import type { PlotPayload } from "@/lib/notebook/plot-types"
import { CATALOG } from "@/lib/notebook/suggestions"
import { workToLatex } from "@/lib/notebook/latex"
import { typesetInto } from "@/lib/notebook/typeset"
import { typesetAnswer, typesetStep, type TypesetContext } from "@/lib/notebook/mathml"
import { hueStyle } from "@/lib/notebook/symbol-hue"
import { answerArrowIndex, isPictureLine, lineKind, type LineOutcome, type NotebookSnapshot } from "@/lib/notebook/lines"
import type { EvaluationResult } from "@/lib/math/types"
import { delocalize, getNumberStyle, type DecimalMark } from "@/lib/notebook/locale"
import { scrubbedNumber } from "@/lib/notebook/scrub"
import { sourceNumberTokens } from "@/lib/notebook/number-tokens"
import { notebookView } from "./notebook-view-mode"

export type { LineOutcome, NotebookSnapshot }

interface MathOptions {
  onEvaluate: (snapshot: NotebookSnapshot) => void
  /** Clicking a function's mini graph opens the full graph. Absent where no
   *  graph exists (the landing page): the spark renders as a static picture. */
  onOpenGraph?: (name: string) => void
}

export interface EvaluatedSnapshot extends NotebookSnapshot { text: string; decimal: DecimalMark }
interface WaitingEvaluation {doc: PMNode; decimal: DecimalMark; resolve: (snapshot: EvaluatedSnapshot) => void; reject: (error: Error) => void}
const evaluationWaiters = new WeakMap<EditorView, Set<WaitingEvaluation>>()

/** Export only a calculation belonging to this exact document and number grammar. */
export function evaluatedSnapshot(view: EditorView): Promise<EvaluatedSnapshot> {
  const state = mathPluginKey.getState(view.state)
  if (state?.snapshot && state.decimal === getNumberStyle().decimal) return Promise.resolve(state.snapshot)
  return new Promise((resolve, reject) => {
    const waiters = evaluationWaiters.get(view)
    if (!waiters || view.isDestroyed) { reject(new Error("This notebook is no longer open")); return }
    const timer = setTimeout(() => waiter.reject(new Error("Calculation is still running. Retry the export when the answers appear.")), 4000)
    const waiter: WaitingEvaluation = {
      doc: view.state.doc, decimal: getNumberStyle().decimal,
      resolve(snapshot) { clearTimeout(timer); waiters.delete(waiter); resolve(snapshot) },
      reject(error) { clearTimeout(timer); waiters.delete(waiter); reject(error) },
    }
    waiters.add(waiter)
  })
}

/** Evidence of one plain numeric edit, kept until the recalculated answers settle. */
interface InputEditEvidence {
  /** Line index of the edited textblock. */
  index: number
  /** The line as it was before the edit. */
  beforeLine: string
  /** The settled evaluation the edit started from. */
  beforeSnapshot: EvaluatedSnapshot
}

interface PluginState {
  decorations: DecorationSet
  cache: ScopeHistory | null
  evaluation?: NotebookEvaluation
  snapshot?: EvaluatedSnapshot
  /** The last simple numeric input edit awaiting its settled comparison. */
  inputEdit?: InputEditEvidence
  /** Quiet "what changed" lines per line index, derived once results settle. */
  changes?: Map<number, string>
  /** Previous results remain visible but cannot be used while recalculating. */
  pendingCalculation?: boolean
  /** A numeric drag uses a bounded sampling cadence. */
  pendingScrub?: boolean
  decimal: DecimalMark
  /** Names defined in the notebook (read by the suggestions plugin). */
  variables: Record<string, unknown>
  functions: Record<string, CustomFunctionDefinition>
  /** Start positions of lines whose work is unfolded. */
  open: number[]
  showAll: boolean
}

type WorkMeta = {evaluation: NotebookEvaluation} | { toggle: number } | { showAll: boolean } | { refresh: true } | {scrub: true; origin?: InputEditEvidence}

export const mathPluginKey = new PluginKey<PluginState>("mathpad")

const IDENT_RE = /\b[a-zA-Z_]\w*\b/g

/** Re-render answers after the number style changes. */
export function refreshMath(view: EditorView) {
  view.dispatch(view.state.tr.setMeta(mathPluginKey, { refresh: true } satisfies WorkMeta))
}

/**
 * The engine reads lines in point notation. This view of the document is
 * length-preserving, so engine positions match editor positions.
 */
function engineView(doc: PMNode, fenced: Set<number>) {
  // Diagram lines are not math: the engine sees them as blank.
  const lineText = (node: PMNode, index: number) => (fenced.has(index) ? "" : delocalize(node.textContent))
  const lines: string[] = []
  doc.forEach((node, _pos, index) => lines.push(lineText(node, index)))
  return {
    textContent: lines.join("\n"),
    descendants(fn: (node: { type: { name: string }; textContent: string }, pos: number) => void) {
      doc.forEach((node, pos, index) => fn({ type: node.type, textContent: lineText(node, index) }, pos))
    },
  }
}

/** Lines of the document as plain text. */
export function docLines(doc: PMNode): string[] {
  const lines: string[] = []
  doc.forEach((node) => lines.push(node.textContent))
  return lines
}

/** Toggle "show all work" from outside the editor (e.g. before printing). */
export function setShowAllWork(view: EditorView, showAll: boolean): boolean {
  const previous = mathPluginKey.getState(view.state)?.showAll ?? false
  view.dispatch(view.state.tr.setMeta(mathPluginKey, { showAll } satisfies WorkMeta))
  return previous
}

/**
 * Evidence of a provably simple edit: one textblock, same document shape, no
 * structural change. Anything else — a paste across lines, an undo span, a
 * notebook replacement — yields no evidence at all.
 */
function simpleLineEdit(before: PMNode, after: PMNode): { index: number; beforeLine: string } | null {
  if (before.childCount !== after.childCount) return null
  const start = before.content.findDiffStart(after.content)
  if (start === null || start === undefined) return null
  const endBefore = before.content.findDiffEnd(after.content)
  if (!endBefore) return null
  const a = before.resolve(Math.min(start, before.content.size))
  const b = before.resolve(Math.min(endBefore.a, before.content.size))
  // The whole diff must sit inside one shared textblock — nothing structural.
  if (a.depth < 1 || !a.sameParent(b) || !a.parent.isTextblock) return null
  const index = a.index(0)
  if (endBefore.a > a.before(1) + a.parent.nodeSize) return null
  return { index, beforeLine: a.parent.textContent }
}

/**
 * Exactly one differing numeric literal between two versions of a line, found
 * by enumerating the complete real tokens of each — never a character diff,
 * never a digit glued inside an identifier, and equally at home with an
 * appended digit (`2` → `20`) as with a replacement.
 */
function differingNumber(beforeLine: string, afterLine: string, decimal: DecimalMark): { before: string; after: string } | null {
  if (beforeLine === afterLine) return null
  if (lineKind(beforeLine) !== "math" || lineKind(afterLine) !== "math") return null
  // Real literals of the input part only — never past the answer arrow, never
  // digits inside comments, identifiers or strings (they are not number tokens).
  const tokens = (line: string) => {
    const arrow = answerArrowIndex(line)
    return sourceNumberTokens(arrow === -1 ? line : line.slice(0, arrow), decimal)
  }
  const beforeTokens = tokens(beforeLine)
  const afterTokens = tokens(afterLine)
  if (!beforeTokens.length || beforeTokens.length !== afterTokens.length) return null
  // Pairwise by position in the token stream: exactly one pair may differ.
  let differing = -1
  for (let i = 0; i < beforeTokens.length; i++) {
    if (beforeTokens[i].text === afterTokens[i].text) continue
    if (differing !== -1) return null
    differing = i
  }
  if (differing === -1) return null
  const bt = beforeTokens[differing]
  const at = afterTokens[differing]
  // The raw source apart from this one token is identical.
  if (beforeLine.slice(0, bt.start) !== afterLine.slice(0, at.start)) return null
  if (beforeLine.slice(bt.end) !== afterLine.slice(at.end)) return null
  return { before: bt.text, after: at.text }
}

// "What changed?" compares like with like: finite numbers with numbers,
// quantities of one dimension together — a conversion's number-with-unit and
// an ordinary quantity of the same dimension are the same kind of answer.
function comparisonKind(result: EvaluationResult | undefined): string | null {
  if (!result || (result.type !== "number" && result.type !== "quantity")) return null
  const quantity = result.type === "quantity"
  const value = quantity ? result.value?.val : result.value
  if (!Number.isFinite(value)) return null
  const unit = quantity ? result.value?.unit : result.unit
  if (!quantity && unit === undefined) return "number"
  const dimension = typeof unit === "string" ? resolveUnit(unit)?.type : undefined
  return dimension === undefined ? null : `quantity:${dimension}`
}

function comparableAnswers(a: EvaluationResult | undefined, b: EvaluationResult): boolean {
  const kind = comparisonKind(a)
  return kind !== null && kind === comparisonKind(b)
}

interface ChangeSeed {
  edit: InputEditEvidence
  /** Token computed once from the before/after edited line. */
  token: { before: string; after: string }
  beforeLines: string[]
}

function build(
  doc: PMNode,
  prev: Pick<PluginState, "cache" | "open" | "showAll" | "pendingCalculation" | "inputEdit" | "changes">,
  options: MathOptions,
  evaluation?: NotebookEvaluation,
  changeSeed?: ChangeSeed,
  /** The line whose work this very transaction explicitly opened — the only panel that animates. */
  openedLine?: number,
): PluginState {
  const allLines = docLines(doc)
  const fenced = fencedLines(allLines)
  allLines.forEach((line, i) => isPictureLine(line) && fenced.add(i)) // images aren't math either
  const empty: NotebookEvaluation = {
    doc: {variables: {}, functions: {}, results: new Map(), errors: new Map(), decorations: []},
    scopes: {lines: []},
    sparklines: {},
  }
  const {doc: processed, scopes: cache} = evaluation ?? empty
  const workScopes = new ScopeReader(cache)
  const decorations: Decoration[] = []
  const lines: LineOutcome[] = []
  const open = new Set(prev.open)
  // One document pass answers "what changed?": the comparison for each line is
  // derived where its own fresh answer is already in hand, never re-scanned.
  const changes = changeSeed ? new Map<number, string>() : prev.changes
  const inputPart = changeSeed ? `Input: ${changeSeed.token.before} → ${changeSeed.token.after}` : null
  let index = 0

  doc.forEach((node, pos) => {
    const lineIndex = index++
    const text = node.textContent
    const kind = lineKind(text)
    const outcome: LineOutcome = { line: lineIndex, kind }
    lines.push(outcome)
    if (fenced.has(lineIndex)) return // diagrams are drawn by the diagram plugin
    const from = pos + 1
    const end = pos + node.nodeSize - 1
    const lead = text.length - text.trimStart().length

    if (kind === "heading" || kind === "subheading" || kind === "note") {
      const trimmed = text.trimStart()
      const isBullet = kind === "note" && /^[-*]\s+\S/.test(trimmed)
      decorations.push(
        Decoration.node(pos, pos + node.nodeSize, {
          class: isBullet ? "np-note np-note-bullet" : `np-${kind}`,
        }),
      )
      const marker = kind === "note" ? (trimmed.startsWith("//") ? 2 : 0) : kind === "heading" ? 2 : 3
      if (marker) {
        decorations.push(
          Decoration.inline(from + lead, from + lead + marker, { class: "np-marker" }),
        )
      } else if (isBullet) {
        decorations.push(
          Decoration.inline(from + lead, from + lead + 1, { class: "np-bullet-marker" }),
        )
      }
      return
    }
    if (kind === "blank") return

    const arrow = answerArrowIndex(text)
    const input = arrow === -1 ? text : text.slice(0, arrow)

    const code = codeMask(input)
    for (const m of sourceNumberTokens(input, getNumberStyle().decimal)) {
      const start = from + m.start
      decorations.push(
        Decoration.inline(start, start + m.text.length, { class: "np-num", "data-np-num": "" }, { sourceVisible: true }),
      )
    }

    for (const m of code.matchAll(IDENT_RE)) {
      const name = m[0]
      const isFn = processed.functions[name] !== undefined || processed.functions[name.toLowerCase()] !== undefined
      const isVar = !isFn && processed.variables[name] !== undefined
      if (!isVar && !isFn) continue
      const start = from + m.index!
      decorations.push(
        Decoration.inline(start, start + name.length, { class: isFn ? "np-fn" : "np-var", style: hueStyle(name) }, { sourceVisible: true }),
      )
    }

    // f(x) = … gets a mini graph of its shape.
    const fnDef = input.match(/^\s*([a-zA-Z_]\w*)\s*\(\s*[a-zA-Z_]\w*\s*\)\s*=(?!>)/)
    const fn = fnDef ? processed.functions[fnDef[1].toLowerCase()] ?? processed.functions[fnDef[1]] : undefined
    if (fn && fn.params.length === 1) {
      const spark = evaluation?.sparklines[pos]
      if (spark) {
        decorations.push(
          Decoration.widget(end, () => sparkEl(fn.name, spark, options.onOpenGraph ? () => options.onOpenGraph?.(fn.name) : undefined), {
            side: 1,
            key: `s:${spark.path}`,
            ignoreSelection: true,
          }),
        )
      }
    }

    const result = processed.results.get(pos)
    const engineError = processed.errors.get(pos)
    const errorMessage =
      engineError ?? (result?.type === "error" ? String(result.value) : undefined)

    if (arrow !== -1) {
      decorations.push(Decoration.inline(from + arrow, from + arrow + 2, { class: "np-arrow" }, { sourceVisible: true }))
    }

    if (errorMessage) {
      outcome.error = errorMessage
      const friendly = friendlyError(errorMessage)
      // A typo? Offer the closest name the notebook (or MathPad) knows.
      const unknown = errorMessage.match(/^(?:Undefined variable|Unknown function): (\w+)$/)?.[1]
      // Only offer a fix the button can apply: the typo must be on this line.
      const onThisLine = unknown && new RegExp(`\\b${unknown}\\b`).test(text)
      // A one- or two-letter name is a symbol of its own: only the notebook's
      // own names can be what it meant (`a` for `A`), never a unit like N.
      const candidates = unknown && unknown.length <= 2 && !errorMessage.startsWith("Unknown function")
        ? Object.keys(processed.variables)
        : knownNames(processed, errorMessage.startsWith("Unknown function"))
      const fix = onThisLine ? closestName(unknown, candidates) : null
      const hint = fix ? `Did you mean ${prettyName(fix)}?` : friendly.hint
      // Not a typo, just missing: one click defines it on a new line above.
      const isCall = errorMessage.startsWith("Unknown function")
      const define = !fix && unknown && onThisLine ? unknown : null
      decorations.push(
        Decoration.widget(
          end,
          (view, getPos) =>
            errorEl(
              friendly.title,
              hint,
              fix && unknown
                ? { label: `Use ${prettyName(fix)}?`, apply: () => replaceWord(view, getPos(), unknown, fix) }
                : define
                  ? { label: isCall ? `Define ${define}(x)` : `Define ${prettyName(define)}`, apply: () => defineAbove(view, getPos(), define, isCall) }
                  : undefined,
            ),
          { side: 1, key: `e:${friendly.title}:${fix ?? ""}:${define ?? ""}`, ignoreSelection: true, sourceVisible: true },
        ),
      )
      return
    }

    if (arrow === -1 || !result) return
    outcome.result = result
    const {text: shown, precision, notice} = formatAnswerDetails(input, result)
    if (changeSeed && changes && inputPart && lineIndex >= changeSeed.edit.index) {
      const beforeInput = changeSeed.beforeLines[lineIndex]
      // Downstream lines only describe answers whose own source is untouched.
      if (beforeInput !== undefined && (lineIndex === changeSeed.edit.index || beforeInput === text)) {
        const beforeOutcome = changeSeed.edit.beforeSnapshot.lines[lineIndex]
        if (comparableAnswers(beforeOutcome?.result, result)) {
          const beforeArrow = answerArrowIndex(beforeInput)
          const beforeShown = beforeArrow === -1 ? null : formatAnswer(beforeInput.slice(0, beforeArrow), beforeOutcome!.result!)
          // Only an answer that observably changed is worth a quiet line — an
          // unchanged answer is no answer to "what changed?".
          if (beforeShown !== null && beforeShown !== shown) {
            changes.set(lineIndex, `${inputPart} · Answer: ${beforeShown} → ${shown}`)
          }
        }
      }
    }
    const isOpen = prev.showAll || open.has(pos)
    // Exact wide integers only survive in the text form — keep it for those.
    const answerMath = notice || result.exactIntegers || result.exactInteger !== undefined ? null : typesetAnswer(result.value, shown, {
      decimal: getNumberStyle().decimal,
      variables: new Set(Object.keys(processed.variables)),
      functions: new Set(Object.keys(processed.functions)),
    }, (entry) => formatValue(entry))
    decorations.push(
      Decoration.widget(end, (view, getPos) => {
        const answer = answerEl(shown, pos, isOpen, precision, result.type === "dataframe", answerMath)
        registerSourcePosition(answer, () => {
          const at = getPos()
          if (at === undefined) return undefined
          const resolved = view.state.doc.resolve(at)
          return resolved.depth ? resolved.before(1) : undefined
        })
        return answer
      }, {
        side: 1,
        key: `r:${shown}:${isOpen}:${precision}`,
        ignoreSelection: true,
        sourceAnswer: shown,
        approximate: precision !== "unqualified",
      }),
    )

    if (result.type === "plot" && result.value && typeof result.value === "object" &&
        (result.value as Record<string, unknown>).__custom_type === "plot") {
      const payload = result.value as PlotPayload
      decorations.push(
        Decoration.widget(end, () => inlinePlotEl(payload), {
          side: 2,
          key: `p:${payload.kind ?? "line"}:${payload.data.length}:${payload.data[0]?.x ?? ""}:${payload.data.at(-1)?.x ?? ""}:${payload.segments?.length ?? 0}`,
          ignoreSelection: true,
        }),
      )
    }

    if (isOpen) {
      const preview: DataFramePreview | undefined = result.type === "dataframe" ? result.value?.preview : undefined
      if (preview) {
        decorations.push(Decoration.widget(end, () => {
          const element = dataFramePreviewEl(preview)
          if (pos !== openedLine) element.classList.add("np-work-static")
          return element
        }, {side: 2, key: `table:${JSON.stringify(preview)}`, ignoreSelection: true}))
        return
      }
      const scope = workScopes.at(lineIndex - 1)
      const work = explainLine(delocalize(text), scope?.variables ?? {}, scope?.functions ?? {}, result)
      if (work) {
        // The quiet "what changed" line only ever describes the settled
        // evaluation it was derived from — never a pending placeholder.
        const change = prev.pendingCalculation ? undefined : changes?.get(lineIndex)
        decorations.push(
          Decoration.widget(end, () => {
            const element = workEl(work, shown, {
              decimal: getNumberStyle().decimal,
              variables: new Set(Object.keys(processed.variables)),
              functions: new Set(Object.keys(processed.functions)),
            }, change)
            if (pos !== openedLine) element.classList.add("np-work-static")
            return element
          }, {
            side: 2,
            key: `w:${shown}:${JSON.stringify(work)}:${change ?? ""}`,
            ignoreSelection: true,
          }),
        )
      }
    }
  })

  const snapshot = evaluation ? {text: allLines.join("\n"), decimal: getNumberStyle().decimal, variables: processed.variables, functions: processed.functions, lines} : undefined
  // Report after the transaction settles so React state updates are safe.
  if (evaluation && cache !== prev.cache) queueMicrotask(() =>
    options.onEvaluate({
      variables: processed.variables as Record<string, unknown>,
      functions: processed.functions,
      lines,
    }),
  )

  return {
    decorations: DecorationSet.create(doc, decorations),
    cache,
    evaluation,
    snapshot,
    decimal: getNumberStyle().decimal,
    variables: processed.variables as Record<string, unknown>,
    functions: processed.functions,
    open: [...open],
    showAll: prev.showAll,
    inputEdit: prev.inputEdit,
    changes,
  }
}

function markApproximate(element: HTMLElement, decorative = false) {
  element.dataset.approximate = ""
  const relation = document.createElement("span")
  relation.className = "np-answer-relation"
  relation.textContent = "≈"
  if (decorative) relation.setAttribute("aria-hidden", "true")
  element.append(relation)
}

function answerEl(text: string, linePos: number, isOpen: boolean, precision: AnswerPrecision, isDataFrame = false, mathml: string | null = null) {
  const el = document.createElement("button")
  el.type = "button"
  el.className = "np-answer"
  el.contentEditable = "false"
  el.dataset.npAnswer = String(linePos)
  el.setAttribute("aria-expanded", String(isOpen))
  const detail = isDataFrame ? "table preview" : "the work"
  const approximate = precision !== "unqualified"
  if (approximate) markApproximate(el, true)
  el.setAttribute("aria-label", `Answer ${text}. ${approximate ? "Approximate answer. " : ""}${isOpen ? "Hide" : "Show"} ${detail}`)
  el.title = approximate ? `Approximate answer. ${isOpen ? "Hide" : "Show"} ${detail} (⌘↵)`
    : `${isOpen ? "Hide" : "Show"} ${detail} (⌘↵)`
  const value = document.createElement("span")
  value.className = "np-answer-value"
  if (mathml) {
    // Notation answers read as notation; the label above keeps the text form.
    value.classList.add("np-answer-math")
    value.innerHTML = `<math>${mathml}</math>`
  } else value.textContent = text
  el.appendChild(value)
  // Without this, mousedown moves the caret onto the line first — collapsing a
  // typeset fraction into wider raw text and shifting the button before mouseup.
  el.addEventListener("mousedown", (e) => e.preventDefault())
  el.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault()
      event.stopPropagation()
      el.click()
    }
  })
  return el
}

function dataFramePreviewEl(preview: DataFramePreview) {
  const el = document.createElement("span")
  el.className = "np-work np-data-preview"
  el.contentEditable = "false"
  const scroll = document.createElement("span")
  scroll.className = "np-data-scroll"
  scroll.tabIndex = 0
  scroll.setAttribute("role", "region")
  scroll.setAttribute("aria-label", "Scrollable table preview")
  const table = document.createElement("table")
  const caption = document.createElement("caption")
  caption.textContent = "Table preview"
  table.appendChild(caption)
  const head = document.createElement("thead")
  const headings = document.createElement("tr")
  for (const name of preview.columns) {
    const th = document.createElement("th")
    th.scope = "col"
    th.textContent = name
    headings.appendChild(th)
  }
  head.appendChild(headings)
  table.appendChild(head)
  const body = document.createElement("tbody")
  for (const values of preview.rows) {
    const row = document.createElement("tr")
    for (const value of values) {
      const cell = document.createElement("td")
      cell.textContent = value
      row.appendChild(cell)
    }
    body.appendChild(row)
  }
  table.appendChild(body)
  scroll.appendChild(table)
  el.appendChild(scroll)
  const note = document.createElement("span")
  note.className = "np-data-note"
  const details = [`Showing ${preview.rows.length} of ${preview.totalRows} rows and ${preview.columns.length} of ${preview.totalColumns} columns`]
  if (preview.truncatedText) details.push("Long text shortened")
  note.textContent = details.join(". ") + "."
  el.appendChild(note)
  return el
}

const PLOT_W = 460
const PLOT_H = 200

/** Interactive inline graph card for plot/scatter/parametric/polar/implicit results. */
function inlinePlotEl(plot: PlotPayload) {
  const el = document.createElement("span")
  el.className = "np-inline-plot"
  el.contentEditable = "false"

  const xs: number[] = []
  const ys: number[] = []
  for (const p of plot.data) {
    // Gap sentinels ({x: 0, y: null}) and non-finite samples never pull bounds.
    if (p.y !== null && Number.isFinite(p.x) && typeof p.y === "number" && Number.isFinite(p.y)) {
      xs.push(p.x)
      ys.push(p.y)
    }
  }
  if (plot.segments) {
    for (const [x1, y1, x2, y2] of plot.segments) { xs.push(x1, x2); ys.push(y1, y2) }
  }
  if (!xs.length || !ys.length) {
    el.textContent = "Empty plot"
    return el
  }
  let xMin = Math.min(...xs), xMax = Math.max(...xs)
  let yMin = Math.min(...ys), yMax = Math.max(...ys)
  if (plot.bounds) [xMin, xMax, yMin, yMax] = plot.bounds
  const padX = Math.max((xMax - xMin) * 0.06, 1e-9)
  const padY = Math.max((yMax - yMin) * 0.1, 1e-9)
  xMin -= padX; xMax += padX; yMin -= padY; yMax += padY

  const sx = (x: number) => ((x - xMin) / (xMax - xMin)) * PLOT_W
  const sy = (y: number) => PLOT_H - ((y - yMin) / (yMax - yMin)) * PLOT_H

  const svg = document.createElementNS(SVG_NS, "svg")
  svg.setAttribute("viewBox", `0 0 ${PLOT_W} ${PLOT_H}`)
  svg.setAttribute("width", "100%")
  svg.setAttribute("height", "100%")
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet")

  const mk = (tag: string, attrs: Record<string, string>) => {
    const node = document.createElementNS(SVG_NS, tag)
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
    return node
  }

  const fmt = (v: number) => {
    const r = Math.abs(v) < 1e-12 ? 0 : v
    return String(Math.round(r * 100) / 100)
  }

  // Gridlines + tick labels
  const xStep = (xMax - xMin) / 4
  const yStep = (yMax - yMin) / 3
  for (let i = 1; i < 4; i++) {
    const tx = xMin + xStep * i
    svg.appendChild(mk("line", { x1: String(sx(tx)), x2: String(sx(tx)), y1: "0", y2: String(PLOT_H), stroke: "var(--grid)" }))
    const label = mk("text", { x: String(sx(tx)), y: String(PLOT_H - 4), "font-size": "9", "text-anchor": "middle", fill: "var(--ink-soft)" })
    label.textContent = fmt(tx)
    svg.appendChild(label)
  }
  for (let i = 1; i < 3; i++) {
    const ty = yMin + yStep * i
    svg.appendChild(mk("line", { x1: "0", x2: String(PLOT_W), y1: String(sy(ty)), y2: String(sy(ty)), stroke: "var(--grid)" }))
    const label = mk("text", { x: "4", y: String(sy(ty) - 3), "font-size": "9", fill: "var(--ink-soft)" })
    label.textContent = fmt(ty)
    svg.appendChild(label)
  }
  // Axes
  if (yMin < 0 && yMax > 0)
    svg.appendChild(mk("line", { x1: "0", x2: String(PLOT_W), y1: String(sy(0)), y2: String(sy(0)), stroke: "var(--ink-soft)", "stroke-opacity": "0.5" }))
  if (xMin < 0 && xMax > 0)
    svg.appendChild(mk("line", { x1: String(sx(0)), x2: String(sx(0)), y1: "0", y2: String(PLOT_H), stroke: "var(--ink-soft)", "stroke-opacity": "0.5" }))

  const ink = "var(--var-ink)"
  if (plot.kind === "implicit" && plot.segments) {
    for (const [x1, y1, x2, y2] of plot.segments) {
      svg.appendChild(mk("line", {
        x1: String(sx(x1)), y1: String(sy(y1)), x2: String(sx(x2)), y2: String(sy(y2)),
        stroke: ink, "stroke-width": "1.75",
      }))
    }
  } else if (plot.kind === "scatter" || plot.chartType === "scatter") {
    for (const p of plot.data) {
      if (p.y === null) continue
      svg.appendChild(mk("circle", { cx: String(sx(p.x)), cy: String(sy(p.y)), r: "3", fill: ink, "fill-opacity": "0.85" }))
    }
  } else {
    const segments: string[] = []
    let run: string[] = []
    let prevY: number | null = null
    const ySpan = yMax - yMin
    for (const p of plot.data) {
      // Vertical asymptotes break the line instead of smearing across the card,
      // but the finite point right after the jump starts the new run.
      const finite = p.y !== null && Number.isFinite(p.x) && Number.isFinite(p.y)
      const jump = finite && prevY !== null && Math.abs((p.y as number) - prevY) > ySpan * 0.75
      if (!finite || jump) {
        if (run.length) {
          segments.push(run.join(" "))
          run = []
        }
      }
      if (finite) run.push(`${sx(p.x).toFixed(1)},${sy(p.y as number).toFixed(1)}`)
      prevY = p.y
    }
    if (run.length) segments.push(run.join(" "))
    for (const pts of segments)
      svg.appendChild(mk("polyline", { points: pts, fill: "none", stroke: ink, "stroke-width": "2", "stroke-linejoin": "round", "stroke-linecap": "round" }))
  }

  // Hover coordinate readout
  const readout = document.createElement("span")
  readout.className = "np-inline-plot-readout"
  svg.addEventListener("pointermove", (e) => {
    const rect = svg.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const x = xMin + ((e.clientX - rect.left) / rect.width) * (xMax - xMin)
    const y = yMin + (1 - (e.clientY - rect.top) / rect.height) * (yMax - yMin)
    readout.textContent = `(${fmt(x)}, ${fmt(y)})`
    readout.classList.add("np-inline-plot-readout-on")
  })
  svg.addEventListener("pointerleave", () => readout.classList.remove("np-inline-plot-readout-on"))

  const frame = document.createElement("span")
  frame.className = "np-inline-plot-frame"
  frame.appendChild(svg)
  el.appendChild(frame)
  el.appendChild(readout)
  return el
}

const SVG_NS = "http://www.w3.org/2000/svg"

function sparkEl(name: string, spark: Sparkline, onOpen?: () => void) {
  // With nowhere to open, the spark is a labelled picture, not a dead control.
  const button = document.createElement(onOpen ? "button" : "span")
  if (onOpen) (button as HTMLButtonElement).type = "button"
  button.className = "np-spark"
  button.contentEditable = "false"
  if (onOpen) {
    button.title = `Graph of ${name} — click to open`
    button.setAttribute("aria-label", `Open the graph of ${name}`)
  } else {
    button.setAttribute("role", "img")
    button.setAttribute("aria-label", `Graph of ${name}`)
  }
  const svg = document.createElementNS(SVG_NS, "svg")
  svg.setAttribute("viewBox", `0 0 ${SPARK_W} ${SPARK_H}`)
  svg.setAttribute("width", String(SPARK_W))
  svg.setAttribute("height", String(SPARK_H))
  if (spark.axisY !== null) {
    const axis = document.createElementNS(SVG_NS, "line")
    axis.setAttribute("x1", "0")
    axis.setAttribute("x2", String(SPARK_W))
    axis.setAttribute("y1", String(spark.axisY))
    axis.setAttribute("y2", String(spark.axisY))
    axis.setAttribute("class", "np-spark-axis")
    svg.appendChild(axis)
  }
  const path = document.createElementNS(SVG_NS, "path")
  path.setAttribute("d", spark.path)
  path.setAttribute("class", "np-spark-line")
  svg.appendChild(path)
  button.appendChild(svg)
  button.addEventListener("mousedown", (e) => e.preventDefault())
  if (onOpen) {
    button.addEventListener("click", onOpen)
    // Inside the editable host Enter never reaches the button's native
    // activation — the editor consumes the keydown first — so activate
    // explicitly; preventDefault keeps the native click from double-firing.
    button.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key !== "Enter" && (e as KeyboardEvent).key !== " ") return
      e.preventDefault()
      e.stopPropagation()
      onOpen()
    })
  }
  return button
}

function errorEl(title: string, hint?: string, fix?: { label: string; apply: () => void }) {
  const el = document.createElement("span")
  el.className = "np-answer np-answer-error"
  el.contentEditable = "false"
  el.setAttribute("role", "status")
  const value = document.createElement("span")
  value.className = "np-answer-value"
  value.textContent = title
  el.appendChild(value)
  // With a one-click fix the button says it all; a second "Did you mean" is noise.
  if (hint && !fix) {
    const h = document.createElement("span")
    h.className = "np-answer-hint"
    h.textContent = hint
    el.appendChild(h)
  }
  if (fix) {
    const button = document.createElement("button")
    button.type = "button"
    button.className = "np-fix"
    button.textContent = fix.label
    button.addEventListener("mousedown", (e) => e.preventDefault())
    button.addEventListener("click", fix.apply)
    el.appendChild(button)
  }
  return el
}

/**
 * Names a typo could have meant. A misspelled *value* can only have meant a
 * value (variable, constant, unit); a misspelled *call* only a function.
 */
function knownNames(
  processed: { variables: Record<string, unknown>; functions: Record<string, CustomFunctionDefinition> },
  isCall: boolean,
): string[] {
  if (isCall) {
    return [...Object.values(processed.functions).map((f) => f.name), ...CATALOG.filter((c) => c.call).map((c) => c.label)]
  }
  return [...Object.keys(processed.variables), ...CATALOG.filter((c) => !c.call).map((c) => c.label)]
}

/** Replace the first whole-word `from` with `to` on the line that holds `pos`. */
function replaceWord(view: EditorView, pos: number | undefined, from: string, to: string) {
  if (pos === undefined) return
  const $pos = view.state.doc.resolve(pos)
  const lineStart = $pos.start()
  const text = $pos.parent.textContent
  const m = new RegExp(`\\b${from}\\b`).exec(text)
  if (!m) return
  view.dispatch(view.state.tr.insertText(to, lineStart + m.index, lineStart + m.index + from.length))
  view.focus()
}

/**
 * "x isn't defined yet" → `x = 1` on a new line above, with the 1 selected so
 * the real value is one keystroke away. A missing function gets `f(x) = x`
 * with its body selected.
 */
function defineAbove(view: EditorView, pos: number | undefined, name: string, isCall: boolean) {
  if (pos === undefined) return
  const $pos = view.state.doc.resolve(pos)
  if ($pos.depth < 1) return
  const at = $pos.before(1)
  const head = isCall ? `${name}(x) = ` : `${name} = `
  const value = isCall ? "x" : "1"
  const line = view.state.schema.nodes.paragraph.create(null, view.state.schema.text(head + value))
  const tr = view.state.tr.insert(at, line)
  const start = at + 1 + head.length
  tr.setSelection(TextSelection.create(tr.doc, start, start + value.length))
  view.dispatch(tr.scrollIntoView())
  view.focus()
}

function workEl(work: Work, answer: string, notation: Omit<TypesetContext, "styleSymbols">, change?: string) {
  const el = document.createElement("span")
  el.className = "np-work"
  el.contentEditable = "false"
  if (change) {
    const whatChanged = document.createElement("span")
    whatChanged.className = "np-work-change"
    whatChanged.textContent = change
    el.appendChild(whatChanged)
  }
  work.steps.forEach((step, i) => {
    const row = document.createElement("span")
    row.className = "np-work-row"
    const lhs = document.createElement("span")
    lhs.className = "np-work-lhs"
    // Equations (solve) are whole lines; otherwise rows read "= value".
    const relation = work.approximate && i === work.steps.length - 1 ? "≈" : "="
    lhs.textContent = work.equations ? (i === 0 && work.label ? `${work.label}:` : "") : i === 0 ? (work.label ? `${work.label} =` : "") : relation
    const rhs = document.createElement("span")
    rhs.className = i === work.steps.length - 1 ? "np-work-rhs np-work-final" : "np-work-rhs"
    // Notation when the step is plain math; otherwise the light text form.
    const mathml = typesetStep(step, notation)
    if (mathml) {
      rhs.classList.add("np-work-math")
      rhs.innerHTML = `<math>${mathml}</math>`
    } else {
      typesetInto(rhs, step)
    }
    const note = document.createElement("span")
    note.className = "np-work-note"
    note.textContent = work.notes?.[i] ?? ""
    row.append(lhs, rhs, note)
    el.appendChild(row)
  })

  const actions = document.createElement("span")
  actions.className = "np-work-actions"
  const copyButton = (label: string, text: () => string, errorTitle: string) => {
    const copy = document.createElement("button")
    copy.type = "button"
    copy.className = "np-work-copy"
    copy.textContent = label
    copy.addEventListener("mousedown", (e) => e.preventDefault())
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(text())
        copy.textContent = "Copied"
        setTimeout(() => (copy.textContent = label), 1200)
      } catch {
        copy.textContent = label
        toast.error(errorTitle, { description: "Check your browser’s clipboard permission and try again." })
      }
    })
    return copy
  }
  actions.append(copyButton("Copy answer", () => answer, "Couldn’t copy the answer"), copyButton("Copy LaTeX", () => workToLatex(work), "Couldn’t copy the LaTeX"))
  el.appendChild(actions)
  return el
}

/** Drag a number horizontally to change it. Click without dragging selects the value for replacement. */
function startScrub(view: EditorView, target: HTMLElement, event: PointerEvent) {
  const original = target.textContent ?? ""
  const initial = Number(original.replaceAll("_", "").replace(",", "."))
  if (!Number.isFinite(initial)) return false
  // Typeset numbers carry their source position; plain ones are found in the DOM.
  const from = sourcePosition(target) ?? view.posAtDOM(target, 0)
  if (from < 0) return false
  // The comparison baseline for the whole gesture: the settled state right
  // now, captured once — intermediate drag snapshots never become the origin.
  const gestureOrigin = (() => {
    const state = mathPluginKey.getState(view.state)
    if (!state?.snapshot || state.pendingCalculation || state.decimal !== getNumberStyle().decimal) return undefined
    const resolved = view.state.doc.resolve(Math.min(from, view.state.doc.content.size))
    if (resolved.depth < 1 || !resolved.parent.isTextblock) return undefined
    return { index: resolved.index(0), beforeLine: resolved.parent.textContent, beforeSnapshot: state.snapshot } satisfies InputEditEvidence
  })()

  const startX = event.clientX
  const startY = event.clientY
  let length = original.length
  let dragging = false

  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== event.pointerId) return
    if (view.isDestroyed) { cleanup(); return }
    const dx = e.clientX - startX
    if (!dragging && event.pointerType === "touch" && Math.abs(e.clientY - startY) > Math.abs(dx)) { cleanup(); return }
    if (!dragging && Math.abs(dx) < (event.pointerType === "touch" ? 8 : 3)) return
    if (!dragging) document.body.classList.add("np-scrubbing")
    dragging = true
    const text = scrubbedNumber(original, dx, { altKey: e.altKey, shiftKey: e.shiftKey }, getNumberStyle().decimal)
    if (text === view.state.doc.textBetween(from, from + length)) return
    view.dispatch(view.state.tr.insertText(text, from, from + length).setMeta(mathPluginKey, {scrub: true, origin: gestureOrigin} satisfies WorkMeta))
    length = text.length
  }

  const cleanup = () => {
    window.removeEventListener("pointermove", onMove)
    window.removeEventListener("pointerup", onUp)
    window.removeEventListener("pointercancel", onUp)
    document.body.classList.remove("np-scrubbing")
  }
  const onUp = (e: PointerEvent) => {
    if (e.pointerId !== event.pointerId) return
    cleanup()
    if (e.type === "pointercancel" || view.isDestroyed) return
    if (!dragging) {
      // A noneditable MathML widget has no reliable DOM caret position. Use
      // the captured source range so typing replaces this number, not a line break.
      const to = Math.min(from + length, view.state.doc.content.size)
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)))
      view.focus()
    }
  }

  // Window listeners: the number's DOM node may be re-rendered mid-drag.
  window.addEventListener("pointermove", onMove)
  window.addEventListener("pointerup", onUp)
  window.addEventListener("pointercancel", onUp)
  return true
}

/**
 * Non-widget source decorations for one line: heading/note classes and markers,
 * number/variable/function ink, and the answer arrow. Widgets (answers, work,
 * sparks, errors) come from the evaluation and are handled separately.
 */
function lineSourceDecorations(
  node: PMNode,
  pos: number,
  variables: Record<string, unknown>,
  functions: Record<string, CustomFunctionDefinition>,
): Decoration[] {
  const decorations: Decoration[] = []
  const text = node.textContent
  const kind = lineKind(text)
  const from = pos + 1
  const lead = text.length - text.trimStart().length

  if (kind === "heading" || kind === "subheading" || kind === "note") {
    const trimmed = text.trimStart()
    const isBullet = kind === "note" && /^[-*]\s+\S/.test(trimmed)
    decorations.push(
      Decoration.node(pos, pos + node.nodeSize, {
        class: isBullet ? "np-note np-note-bullet" : `np-${kind}`,
      }),
    )
    const marker = kind === "note" ? (trimmed.startsWith("//") ? 2 : 0) : kind === "heading" ? 2 : 3
    if (marker) {
      decorations.push(Decoration.inline(from + lead, from + lead + marker, { class: "np-marker" }))
    } else if (isBullet) {
      decorations.push(Decoration.inline(from + lead, from + lead + 1, { class: "np-bullet-marker" }))
    }
    return decorations
  }
  if (kind !== "math") return decorations

  const arrow = answerArrowIndex(text)
  const input = arrow === -1 ? text : text.slice(0, arrow)
  const code = codeMask(input)
  for (const m of sourceNumberTokens(input, getNumberStyle().decimal)) {
    const start = from + m.start
    decorations.push(
      Decoration.inline(start, start + m.text.length, { class: "np-num", "data-np-num": "" }, { sourceVisible: true }),
    )
  }
  for (const m of code.matchAll(IDENT_RE)) {
    const name = m[0]
    const isFn = functions[name] !== undefined || functions[name.toLowerCase()] !== undefined
    const isVar = !isFn && variables[name] !== undefined
    if (!isVar && !isFn) continue
    const start = from + m.index!
    decorations.push(
      Decoration.inline(start, start + name.length, { class: isFn ? "np-fn" : "np-var", style: hueStyle(name) }, { sourceVisible: true }),
    )
  }
  if (arrow !== -1) {
    decorations.push(Decoration.inline(from + arrow, from + arrow + 2, { class: "np-arrow" }, { sourceVisible: true }))
  }
  return decorations
}

/**
 * Keystroke fast path: instead of rebuilding every line's decorations, map the
 * set forward and re-emit source decorations only for the paragraph(s) the edit
 * touched. Inert result/work/spark widgets survive untouched elsewhere; on the
 * edited line they survive only while the line still asks for them (the `=>`
 * arrow or math kind was not deleted). Returns null when the edit crosses a
 * fence or image boundary and the whole document must be rebuilt.
 */
function patchSourceDecorations(
  tr: Transaction,
  prev: PluginState,
): DecorationSet | null {
  const mapped = prev.decorations.map(tr.mapping, tr.doc)

  // Touched ranges in new-document coordinates.
  const touched: [number, number][] = []
  for (const step of tr.steps) {
    step.getMap().forEach((_os, _oe, ns, ne) => touched.push([ns, Math.max(ne, ns + 1)]))
  }
  if (!touched.length) return mapped

  // Paragraphs overlapping the edit.
  const targets: { node: PMNode; pos: number; index: number }[] = []
  tr.doc.forEach((node, pos, index) => {
    const end = pos + node.nodeSize
    for (const [ts, te] of touched) {
      if (ts <= end && te >= pos) { targets.push({ node, pos, index }); break }
    }
  })
  if (!targets.length) return mapped

  // Fence or image involvement re-shapes lines beyond the edit: rebuild fully.
  for (const { node } of targets) {
    const text = node.textContent
    if (text.includes("```") || isPictureLine(text)) return null
  }
  // Editing inside a fence, or shifting line indices across one, is structural.
  const allLines = docLines(tr.doc)
  const fenced = fencedLines(allLines)
  allLines.forEach((line, i) => isPictureLine(line) && fenced.add(i))
  if (fenced.size > 0) {
    if (tr.before.childCount !== tr.doc.childCount) return null
    for (const { index } of targets) if (fenced.has(index)) return null
  }

  let decorations = mapped

  for (const { node, pos } of targets) {
    const end = pos + node.nodeSize
    const text = node.textContent
    const stillMath = lineKind(text) === "math"
    const hasArrow = answerArrowIndex(text) !== -1
    const existing = decorations.find(pos, end)
    const keep: Decoration[] = []
    for (const decoration of existing) {
      const key = decoration.spec.key as string | undefined
      if (!key || !/^(?:r:|w:|table:|e:|s:)/.test(key)) continue // source decorations are re-emitted
      // Inert widgets survive only while the line still produces them.
      if (/^(?:r:|w:|table:)/.test(key) ? hasArrow : stillMath) keep.push(decoration)
    }
    const removal = existing.filter((d) => !keep.includes(d))
    if (removal.length) decorations = decorations.remove(removal)
    const fresh = lineSourceDecorations(node, pos, prev.variables, prev.functions)
    if (fresh.length) decorations = decorations.add(tr.doc, fresh)
  }
  return decorations
}

function mapOpen(open: number[], tr: Transaction) {
  return open
    .map((p) => tr.mapping.mapResult(p))
    .filter((r) => !r.deleted)
    .map((r) => r.pos)
}

export const MathExtension = Extension.create<MathOptions>({
  name: "mathpad",
  // Runs before the suggestions plugin, which reads the names it defines.
  priority: 1100,

  addOptions() {
    return { onEvaluate: () => {} }
  },

  addKeyboardShortcuts() {
    return {
      // Keyboard access to show-your-work: ⌘/Ctrl+Enter on a line with an answer.
      "Mod-Enter": ({ editor }) => {
        const { $from } = editor.state.selection
        // In Source the work is never visible — toggling it would be a dead action.
        if (notebookView(editor.state) === "source") return false
        if ($from.depth < 1 || !$from.parent.textContent.includes("=>")) return false
        editor.view.dispatch(
          editor.state.tr.setMeta(mathPluginKey, { toggle: $from.before(1) } satisfies WorkMeta),
        )
        return true
      },
    }
  },

  addProseMirrorPlugins() {
    const options = this.options
    // Source mode projects the live decoration set down to ink-only source
    // decorations plus a plain-text answer per line. Cached on the exact
    // DecorationSet + document so selection and menu transactions cost nothing.
    let sourceCache: { raw: DecorationSet; doc: PMNode; projected: DecorationSet } | null = null
    const projectForSource = (state: EditorState, raw: DecorationSet): DecorationSet => {
      if (sourceCache && sourceCache.raw === raw && sourceCache.doc === state.doc) return sourceCache.projected
      const found = raw.find(undefined, undefined, (spec) => spec.sourceVisible === true || typeof spec.sourceAnswer === "string")
      const source = found.map((d) => {
        if (typeof d.spec.sourceAnswer !== "string") return d
        const answer = d.spec.sourceAnswer as string
        const approximate = d.spec.approximate === true
        return Decoration.widget(d.from, () => {
          const el = document.createElement("span")
          el.className = "np-answer np-source-answer"
          el.contentEditable = "false"
          if (approximate) markApproximate(el)
          const value = document.createElement("span")
          value.className = "np-answer-value"
          value.textContent = answer
          el.append(value)
          return el
        }, { side: 1, key: `source:${d.from}:${answer}:${approximate}`, ignoreSelection: true })
      })
      const projected = DecorationSet.create(state.doc, source)
      sourceCache = { raw, doc: state.doc, projected }
      return projected
    }
    return [
      new Plugin<PluginState>({
        key: mathPluginKey,
        filterTransaction(transaction) {
          if (transaction.docChanged && transaction.doc.content.size > MAX_NOTEBOOK_CHARACTERS) {
            toast.error("Notebook is too large", {description: "Split it into smaller notebooks before adding more text."})
            return false
          }
          return true
        },
        state: {
          init: (_, state) =>
            build(state.doc, { cache: null, open: [], showAll: false }, options),
          apply(tr, prev) {
            const meta = tr.getMeta(mathPluginKey) as WorkMeta | undefined
            if (!tr.docChanged && !meta) return prev
            let open = tr.docChanged ? mapOpen(prev.open, tr) : prev.open
            let showAll = prev.showAll
            if (tr.docChanged) {
              const scrub = Boolean(meta && "scrub" in meta)
              const mapped = prev.decorations.map(tr.mapping, tr.doc)
              // Rebuild source decorations on ordinary edits, so old number and
              // notation ranges cannot obscure newly typed text. Only result
              // widgets survive as an inert, display-only placeholder.
              let decorations = mapped
              if (!scrub) {
                const patched = patchSourceDecorations(tr, prev)
                if (patched) {
                  decorations = patched
                } else {
                  // Fence/image structure changed: rebuild source decorations fully.
                  const source = build(tr.doc, {cache: null, open, showAll}, options)
                  const widgets = mapped.find().filter(decoration => {
                    const key = decoration.spec.key as string | undefined
                    if (!key || !/^(?:r:|w:|table:|e:|s:)/.test(key)) return false
                    const text = tr.doc.resolve(decoration.from).parent.textContent
                    return /^(?:r:|w:|table:)/.test(key) ? answerArrowIndex(text) !== -1 : lineKind(text) === "math"
                  })
                  decorations = source.decorations.add(tr.doc, widgets)
                }
              }
              // Evidence of one plain numeric line edit, tied to the last
              // settled snapshot. The snapshot lifecycle is the proof: it is
              // cleared by every document change, so its presence here means it
              // describes exactly tr.before — no per-keystroke text comparison.
              let inputEdit: InputEditEvidence | undefined
              if (scrub) {
                // A drag repeats its gesture origin on every move — the baseline
                // is the settled state the drag started from, never an
                // intermediate snapshot of the drag itself.
                inputEdit = meta && "origin" in meta ? meta.origin : undefined
              } else {
                // A raw step spanning the whole document — setContent, a notebook
                // switch, replace-all — is never a simple line edit.
                const wholeDoc = tr.steps.some((step) => {
                  const from = (step as { from?: number }).from
                  const to = (step as { to?: number }).to
                  return from !== undefined && to !== undefined && from <= 1 && to >= tr.before.content.size - 1 && tr.before.content.size > 2
                })
                const line = wholeDoc ? null : simpleLineEdit(tr.before, tr.doc)
                if (line) {
                  if (prev.pendingCalculation) {
                    // Mid-pending keystrokes: only continued typing on the same
                    // line keeps the original baseline.
                    inputEdit = prev.inputEdit?.index === line.index ? prev.inputEdit : undefined
                  } else if (prev.snapshot && prev.decimal === getNumberStyle().decimal) {
                    inputEdit = { index: line.index, beforeLine: line.beforeLine, beforeSnapshot: prev.snapshot }
                  }
                }
              }
              return {...prev, open, decorations, evaluation: undefined, snapshot: undefined,
                pendingCalculation: true, pendingScrub: scrub, inputEdit, changes: undefined}
            }
            if (meta && "toggle" in meta) {
              open = open.includes(meta.toggle)
                ? open.filter((p) => p !== meta.toggle)
                : [...open, meta.toggle]
            }
            if (prev.pendingCalculation && meta && !("evaluation" in meta)) {
              if ("showAll" in meta) return {...prev, showAll: meta.showAll}
              // A grammar change invalidates every comparison, even mid-pending.
              if ("refresh" in meta) return {...prev, decimal: getNumberStyle().decimal, inputEdit: undefined, changes: undefined}
              return {...prev, open}
            }
            // { refresh } just rebuilds: answers re-format in the new style.
            if (meta && "showAll" in meta) {
              showAll = meta.showAll
            }
            const evaluation = meta && "evaluation" in meta ? meta.evaluation : tr.docChanged || prev.decimal !== getNumberStyle().decimal ? undefined : prev.evaluation
            // One settled evaluation answers the pending question: what changed?
            // The token is derived once here; the per-line comparisons happen in
            // build's single document pass below.
            let inputEdit = prev.inputEdit
            let changes = prev.changes
            if (prev.decimal !== getNumberStyle().decimal) { inputEdit = undefined; changes = undefined }
            let seed: ChangeSeed | undefined
            if (meta && "evaluation" in meta && inputEdit && evaluation) {
              const afterLine = docLines(tr.doc)[inputEdit.index]
              const token = afterLine !== undefined && inputEdit.beforeSnapshot.decimal === getNumberStyle().decimal
                ? differingNumber(inputEdit.beforeLine, afterLine, getNumberStyle().decimal)
                : null
              if (token) {
                seed = { edit: inputEdit, token, beforeLines: inputEdit.beforeSnapshot.text.split("\n") }
              }
              inputEdit = undefined
              if (!seed) changes = undefined
            }
            const openedLine = meta && "toggle" in meta && !prev.open.includes(meta.toggle) && !prev.showAll ? meta.toggle : undefined
            return build(tr.doc, { cache: prev.cache, open, showAll, pendingCalculation: !evaluation && prev.pendingCalculation, inputEdit, changes }, options, evaluation, seed, openedLine)
          },
        },
        view(view) {
          let timer: ReturnType<typeof setTimeout> | undefined
          let submitted = view.state.doc
          let submittedDecimal = getNumberStyle().decimal
          const waiters = new Set<WaitingEvaluation>()
          evaluationWaiters.set(view, waiters)
          const client = new MathWorkerClient<NotebookRequest, NotebookEvaluation>(
            (evaluation) => {
              if (!view.isDestroyed && view.state.doc === submitted && submittedDecimal === getNumberStyle().decimal)
                view.dispatch(view.state.tr.setMeta(mathPluginKey, {evaluation} satisfies WorkMeta))
            },
            (message) => {
              if (view.isDestroyed || view.state.doc !== submitted || submittedDecimal !== getNumberStyle().decimal) return
              const errors = new Map<number, string>()
              submitted.forEach((node, pos) => { if (lineKind(node.textContent) === "math") errors.set(pos, message) })
              const evaluation: NotebookEvaluation = {
                doc: {variables: {}, functions: {}, results: new Map(), errors, decorations: []},
                scopes: {lines: []},
                sparklines: {},
              }
              view.dispatch(view.state.tr.setMeta(mathPluginKey, {evaluation} satisfies WorkMeta))
            },
          )
          const submit = () => {
            submitted = view.state.doc
            submittedDecimal = getNumberStyle().decimal
            const lines: NotebookRequest["lines"] = []
            const fenced = fencedLines(docLines(submitted))
            const source = engineView(submitted, fenced)
            source.descendants((node, pos) => lines.push({text: node.textContent, pos}))
            client.request({kind: "notebook", lines, rawLines: docLines(submitted), decimal: getNumberStyle().decimal})
          }
          submit()
          return {
            update(_view, previous) {
              const current = mathPluginKey.getState(view.state)
              if (current?.pendingCalculation || Boolean(current?.pendingCalculation) !== Boolean(mathPluginKey.getState(previous)?.pendingCalculation)) {
                const pending = Boolean(current?.pendingCalculation)
                if (pending) view.dom.setAttribute("aria-busy", "true")
                else view.dom.removeAttribute("aria-busy")
                // Keep stale results visible but prevent opening/copying old
                // working. The notebook itself remains fully editable.
                for (const widget of view.dom.querySelectorAll<HTMLElement>(".np-answer, .np-work, .np-spark")) {
                  widget.inert = pending
                  if (pending && widget.classList.contains("np-work")) widget.classList.add("np-work-static")
                }
              }
              for (const waiter of waiters) {
                if (waiter.doc !== view.state.doc || waiter.decimal !== getNumberStyle().decimal) waiter.reject(new Error("The notebook changed during export. Retry with the current calculation."))
                else if (current?.snapshot) waiter.resolve(current.snapshot)
              }
              if (previous.doc === view.state.doc && mathPluginKey.getState(previous)?.decimal === current?.decimal) return
              // Typing waits for a pause; scrubbing samples the latest number at
              // a bounded cadence even when pointer events keep arriving.
              if (current?.pendingScrub && timer !== undefined) return
              clearTimeout(timer)
              timer = setTimeout(() => { timer = undefined; submit() }, 30)
            },
            destroy() { clearTimeout(timer); client.dispose(); for (const waiter of waiters) waiter.reject(new Error("This notebook is no longer open")); evaluationWaiters.delete(view) },
          }
        },
        props: {
          decorations(state) {
            const pluginState = mathPluginKey.getState(state)
            if (!pluginState) return undefined
            if (notebookView(state) === "source") return projectForSource(state, pluginState.decorations)
            return pluginState.decorations
          },
          handleDOMEvents: {
            click(view, event) {
              if (mathPluginKey.getState(view.state)?.pendingCalculation) return false
              const target = event.target as HTMLElement
              const answer = target.closest?.<HTMLElement>("[data-np-answer]")
              if (!answer) return false
              event.preventDefault()
              const toggle = sourcePosition(answer) ?? Number(answer.dataset.npAnswer)
              const restoreFocus = answer.ownerDocument.activeElement === answer
              view.dispatch(view.state.tr.setMeta(mathPluginKey, {toggle} satisfies WorkMeta))
              if (restoreFocus) {
                const line = view.nodeDOM(toggle)
                if (line instanceof Element) {
                  line.querySelector<HTMLElement>("[data-np-answer]")?.focus({preventScroll: true})
                }
              }
              return true
            },
            keydown(_view, event) {
              return !!(event.target as HTMLElement).closest?.("[data-np-answer]")
            },
            pointerdown(view, event) {
              if (event.button !== 0) return false
              const el = event.target as HTMLElement
              if (!el.closest) return false
              const answer = el.closest<HTMLElement>("[data-np-answer]")
              if (answer) return false
              const num = el.closest<HTMLElement>("[data-np-num]")
              if (!num || !view.editable) return false
              // On the line being edited a number is just text: a click places
              // the caret between digits and a drag selects. Scrubbing (and
              // click-to-select-the-number) works on every other line.
              if (sourcePosition(num) === undefined && view.hasFocus()) {
                const at = view.posAtDOM(num, 0)
                const end = at + (num.textContent ?? "").length
                const { from, to } = view.state.selection
                if (from >= at && to <= end) return false
              }
              if (startScrub(view, num, event)) {
                // The release selects this number. A compatibility mousedown
                // on the newly rendered math would collapse that selection.
                // Native vertical scrolling is controlled by touch-action.
                event.preventDefault()
                return true
              }
              return false
            },
          },
        },
      }),
    ]
  },
})
