import { toast } from "sonner"
import { MAX_NOTEBOOK_CHARACTERS } from "@/lib/math/limits"
import { Extension } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import { Plugin, PluginKey, TextSelection, type Transaction } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import type { CustomFunctionDefinition } from "@/lib/calculator"
import { registerSourcePosition, sourcePosition } from "./source-position"
import { MathWorkerClient } from "@/lib/math/worker-client"
import type { DataFramePreview } from "@/lib/math/transport"
import type { NotebookEvaluation, NotebookRequest } from "@/lib/math/notebook.worker"
import { codeMask } from "@/lib/math/source"
import { ScopeReader, type ScopeHistory } from "@/lib/math/scope-history"
import { explainLine, type Work } from "@/lib/notebook/explain"
import { fencedLines } from "@/lib/notebook/diagrams"
import { closestName } from "@/lib/notebook/did-you-mean"
import { formatAnswer, friendlyError } from "@/lib/notebook/format"
import { prettyName } from "@/lib/notebook/greek"
import { SPARK_H, SPARK_W, type Sparkline } from "@/lib/notebook/sparkline"
import { CATALOG } from "@/lib/notebook/suggestions"
import { workToLatex } from "@/lib/notebook/latex"
import { typesetInto } from "@/lib/notebook/typeset"
import { answerArrowIndex, isPictureLine, lineKind, type LineOutcome, type NotebookSnapshot } from "@/lib/notebook/lines"
import { delocalize, getNumberStyle, localizeNumberText, type DecimalMark } from "@/lib/notebook/locale"

export type { LineOutcome, NotebookSnapshot }

interface MathOptions {
  onEvaluate: (snapshot: NotebookSnapshot) => void
  /** Clicking a function's mini graph opens the full graph. */
  onOpenGraph: (name: string) => void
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

interface PluginState {
  decorations: DecorationSet
  cache: ScopeHistory | null
  evaluation?: NotebookEvaluation
  snapshot?: EvaluatedSnapshot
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

type WorkMeta = {evaluation: NotebookEvaluation} | { toggle: number } | { showAll: boolean } | { refresh: true } | {scrub: true}

export const mathPluginKey = new PluginKey<PluginState>("mathpad")

// In comma mode `12,5` is one number; in point mode `1,2` is two (a list).
const NUMBER_RE = {
  // A letter may follow (2x = 2·x); 6.02e23 is one number.
  ".": /(?<![\w.])\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?![\d.])/g,
  ",": /(?<![\w.,])\d+(?:[.,]\d+)?(?:[eE][+-]?\d+)?(?![\d.])/g,
}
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

function build(
  doc: PMNode,
  prev: Pick<PluginState, "cache" | "open" | "showAll" | "pendingCalculation">,
  options: MathOptions,
  evaluation?: NotebookEvaluation,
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
  const numberRe = NUMBER_RE[getNumberStyle().decimal]
  const decorations: Decoration[] = []
  const lines: LineOutcome[] = []
  const open = new Set(prev.open)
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
    for (const m of code.matchAll(numberRe)) {
      const start = from + m.index!
      decorations.push(
        Decoration.inline(start, start + m[0].length, { class: "np-num", "data-np-num": "" }),
      )
    }

    for (const m of code.matchAll(IDENT_RE)) {
      const name = m[0]
      const isFn = processed.functions[name] !== undefined || processed.functions[name.toLowerCase()] !== undefined
      const isVar = !isFn && processed.variables[name] !== undefined
      if (!isVar && !isFn) continue
      const start = from + m.index!
      decorations.push(
        Decoration.inline(start, start + name.length, { class: isFn ? "np-fn" : "np-var" }),
      )
    }

    // f(x) = … gets a mini graph of its shape.
    const fnDef = input.match(/^\s*([a-zA-Z_]\w*)\s*\(\s*[a-zA-Z_]\w*\s*\)\s*=(?!>)/)
    const fn = fnDef ? processed.functions[fnDef[1].toLowerCase()] ?? processed.functions[fnDef[1]] : undefined
    if (fn && fn.params.length === 1) {
      const spark = evaluation?.sparklines[pos]
      if (spark) {
        decorations.push(
          Decoration.widget(end, () => sparkEl(fn.name, spark, () => options.onOpenGraph(fn.name)), {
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
      decorations.push(Decoration.inline(from + arrow, from + arrow + 2, { class: "np-arrow" }))
    }

    if (errorMessage) {
      outcome.error = errorMessage
      const friendly = friendlyError(errorMessage)
      // A typo? Offer the closest name the notebook (or MathPad) knows.
      const unknown = errorMessage.match(/^(?:Undefined variable|Unknown function): (\w+)$/)?.[1]
      // Only offer a fix the button can apply: the typo must be on this line.
      const onThisLine = unknown && new RegExp(`\\b${unknown}\\b`).test(text)
      const fix = onThisLine ? closestName(unknown, knownNames(processed, errorMessage.startsWith("Unknown function"))) : null
      const hint = fix ? `Did you mean ${prettyName(fix)}?` : friendly.hint
      decorations.push(
        Decoration.widget(
          end,
          (view, getPos) =>
            errorEl(friendly.title, hint, fix && unknown ? { label: `Use ${fix}`, apply: () => replaceWord(view, getPos(), unknown, fix) } : undefined),
          { side: 1, key: `e:${friendly.title}:${fix ?? ""}`, ignoreSelection: true },
        ),
      )
      return
    }

    if (arrow === -1 || !result) return
    outcome.result = result
    const shown = formatAnswer(input, result)
    const isOpen = prev.showAll || open.has(pos)
    decorations.push(
      Decoration.widget(end, (view, getPos) => {
        const answer = answerEl(shown, pos, isOpen, result.type === "dataframe")
        registerSourcePosition(answer, () => {
          const at = getPos()
          if (at === undefined) return undefined
          const resolved = view.state.doc.resolve(at)
          return resolved.depth ? resolved.before(1) : undefined
        })
        return answer
      }, {
        side: 1,
        key: `r:${shown}:${isOpen}`,
        ignoreSelection: true,
      }),
    )

    if (isOpen) {
      const preview: DataFramePreview | undefined = result.type === "dataframe" ? result.value?.preview : undefined
      if (preview) {
        decorations.push(Decoration.widget(end, () => {
          const element = dataFramePreviewEl(preview)
          if (prev.pendingCalculation) element.classList.add("np-work-static")
          return element
        }, {side: 2, key: `table:${JSON.stringify(preview)}`, ignoreSelection: true}))
        return
      }
      const scope = workScopes.at(lineIndex - 1)
      const work = explainLine(delocalize(text), scope?.variables ?? {}, scope?.functions ?? {}, result)
      if (work) {
        decorations.push(
          Decoration.widget(end, () => {
            const element = workEl(work)
            if (prev.pendingCalculation) element.classList.add("np-work-static")
            return element
          }, {
            side: 2,
            key: `w:${JSON.stringify(work)}`,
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
  }
}

function answerEl(text: string, linePos: number, isOpen: boolean, isDataFrame = false) {
  const el = document.createElement("button")
  el.type = "button"
  el.className = "np-answer"
  el.contentEditable = "false"
  el.dataset.npAnswer = String(linePos)
  el.setAttribute("aria-expanded", String(isOpen))
  const detail = isDataFrame ? "table preview" : "the work"
  el.setAttribute("aria-label", `Answer ${text}. ${isOpen ? "Hide" : "Show"} ${detail}`)
  el.title = `${isOpen ? "Hide" : "Show"} ${detail} (⌘↵)`
  const value = document.createElement("span")
  value.className = "np-answer-value"
  value.textContent = text
  el.appendChild(value)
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

const SVG_NS = "http://www.w3.org/2000/svg"

function sparkEl(name: string, spark: Sparkline, onOpen: () => void) {
  const button = document.createElement("button")
  button.type = "button"
  button.className = "np-spark"
  button.contentEditable = "false"
  button.title = `Graph of ${name} — click to open`
  button.setAttribute("aria-label", `Open the graph of ${name}`)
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
  button.addEventListener("click", onOpen)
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
  if (hint) {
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

function workEl(work: Work) {
  const el = document.createElement("span")
  el.className = "np-work"
  el.contentEditable = "false"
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
    typesetInto(rhs, step)
    const note = document.createElement("span")
    note.className = "np-work-note"
    note.textContent = work.notes?.[i] ?? ""
    row.append(lhs, rhs, note)
    el.appendChild(row)
  })

  const copy = document.createElement("button")
  copy.type = "button"
  copy.className = "np-work-copy"
  copy.textContent = "Copy LaTeX"
  copy.addEventListener("mousedown", (e) => e.preventDefault())
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(workToLatex(work))
      copy.textContent = "Copied"
      setTimeout(() => (copy.textContent = "Copy LaTeX"), 1200)
    } catch {
      copy.textContent = "Copy LaTeX"
      toast.error("Couldn’t copy the LaTeX", { description: "Check your browser’s clipboard permission and try again." })
    }
  })
  el.appendChild(copy)
  return el
}

/** Drag a number horizontally to change it. Click without dragging selects the value for replacement. */
function startScrub(view: EditorView, target: HTMLElement, event: PointerEvent) {
  const original = target.textContent ?? ""
  const initial = Number.parseFloat(original.replace(",", "."))
  if (!Number.isFinite(initial)) return false
  // Typeset numbers carry their source position; plain ones are found in the DOM.
  const from = sourcePosition(target) ?? view.posAtDOM(target, 0)
  if (from < 0) return false

  // Write back with the mark the student used (12,50 stays 12,xx).
  const mark: DecimalMark = original.includes(",") ? "," : original.includes(".") ? "." : getNumberStyle().decimal
  const decimals = original.split(/[.,]/)[1]?.length ?? 0
  const baseStep = decimals === 0 ? 1 : 10 ** -Math.min(decimals, 1)
  const whole = /^\d{1,309}$/.test(original) ? BigInt(original) : undefined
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
    const steps = Math.round(dx / 6)
    let nextText: string
    if (whole !== undefined) {
      const scale = e.altKey ? 10n : 1n
      const delta = BigInt(steps) * (e.shiftKey ? 10n : 1n)
      const scaled = whole * scale + delta
      const next = scaled < 0n ? 0n : scaled
      nextText = e.altKey ? `${next / 10n}.${next % 10n}` : String(next)
    } else {
      const step = baseStep * (e.shiftKey ? 10 : 1) / (e.altKey ? 10 : 1)
      const next = Math.max(0, initial + steps * step)
      const shownDecimals = e.altKey ? decimals + 1 : decimals
      nextText = next.toFixed(Math.min(shownDecimals, 6))
    }
    const text = localizeNumberText(nextText, mark)
    if (text === view.state.doc.textBetween(from, from + length)) return
    view.dispatch(view.state.tr.insertText(text, from, from + length).setMeta(mathPluginKey, {scrub: true} satisfies WorkMeta))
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
    return { onEvaluate: () => {}, onOpenGraph: () => {} }
  },

  addKeyboardShortcuts() {
    return {
      // Keyboard access to show-your-work: ⌘/Ctrl+Enter on a line with an answer.
      "Mod-Enter": ({ editor }) => {
        const { $from } = editor.state.selection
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
                const source = build(tr.doc, {cache: null, open, showAll}, options)
                const widgets = mapped.find().filter(decoration => {
                  const key = decoration.spec.key as string | undefined
                  if (!key || !/^(?:r:|w:|table:|e:|s:)/.test(key)) return false
                  const text = tr.doc.resolve(decoration.from).parent.textContent
                  return /^(?:r:|w:|table:)/.test(key) ? answerArrowIndex(text) !== -1 : lineKind(text) === "math"
                })
                decorations = source.decorations.add(tr.doc, widgets)
              }
              return {...prev, open, decorations, evaluation: undefined, snapshot: undefined,
                pendingCalculation: true, pendingScrub: scrub}
            }
            if (meta && "toggle" in meta) {
              open = open.includes(meta.toggle)
                ? open.filter((p) => p !== meta.toggle)
                : [...open, meta.toggle]
            }
            if (prev.pendingCalculation && meta && !("evaluation" in meta)) {
              if ("showAll" in meta) return {...prev, showAll: meta.showAll}
              if ("refresh" in meta) return {...prev, decimal: getNumberStyle().decimal}
              return {...prev, open}
            }
            // { refresh } just rebuilds: answers re-format in the new style.
            if (meta && "showAll" in meta) {
              showAll = meta.showAll
            }
            const evaluation = meta && "evaluation" in meta ? meta.evaluation : tr.docChanged || prev.decimal !== getNumberStyle().decimal ? undefined : prev.evaluation
            return build(tr.doc, { cache: prev.cache, open, showAll, pendingCalculation: prev.pendingCalculation }, options, evaluation)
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
            return mathPluginKey.getState(state)?.decorations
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
              if (startScrub(view, num, event)) {
                if (event.pointerType !== "touch") event.preventDefault()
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
