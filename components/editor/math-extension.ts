import { Extension } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import { Plugin, PluginKey, TextSelection, type Transaction } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import type { CustomFunctionDefinition } from "@/lib/calculator"
import { MathEngine, type MathEngineCache } from "@/lib/math-engine"
import { explainLine, type Work } from "@/lib/notebook/explain"
import { fencedLines } from "@/lib/notebook/diagrams"
import { closestName } from "@/lib/notebook/did-you-mean"
import { formatResult, friendlyError, isComparison } from "@/lib/notebook/format"
import { prettyName } from "@/lib/notebook/greek"
import { SPARK_H, SPARK_W, cachedSparkline, type Sparkline } from "@/lib/notebook/sparkline"
import { CATALOG } from "@/lib/notebook/suggestions"
import { workToLatex } from "@/lib/notebook/latex"
import { typesetInto } from "@/lib/notebook/typeset"
import { answerArrowIndex, isPictureLine, lineKind, type LineOutcome, type NotebookSnapshot } from "@/lib/notebook/lines"
import { delocalize, getNumberStyle, localizeNumberText, type DecimalMark } from "@/lib/notebook/locale"

export type { LineOutcome, NotebookSnapshot }

interface MathOptions {
  onEvaluate: (snapshot: NotebookSnapshot) => void
  /** Clicking a function's mini graph opens the full graph. */
  onOpenGraph: () => void
}

interface PluginState {
  decorations: DecorationSet
  cache: MathEngineCache | null
  /** Names defined in the notebook (read by the suggestions plugin). */
  variables: Record<string, unknown>
  functions: Record<string, CustomFunctionDefinition>
  /** Start positions of lines whose work is unfolded. */
  open: number[]
  showAll: boolean
}

type WorkMeta = { toggle: number } | { showAll: boolean } | { refresh: true }

export const mathPluginKey = new PluginKey<PluginState>("mathpad")

// In comma mode `12,5` is one number; in point mode `1,2` is two (a list).
const NUMBER_RE = {
  // A letter may follow (2x = 2·x); 6.02e23 is one number.
  ".": /(?<![\w.])\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?![\d.])/g,
  ",": /(?<![\w.,])\d+(?:[.,]\d+)?(?:[eE][+-]?\d+)?(?![\d.])/g,
}
const IDENT_RE = /\b[a-zA-Z_]\w*\b/g

/** Unfold or fold the work under the answer on line `lineIndex`. */
export function toggleWorkOnLine(view: EditorView, lineIndex: number) {
  let pos = -1
  view.state.doc.forEach((_node, offset, index) => {
    if (index === lineIndex) pos = offset
  })
  if (pos >= 0) view.dispatch(view.state.tr.setMeta(mathPluginKey, { toggle: pos } satisfies WorkMeta))
}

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
export function setShowAllWork(view: EditorView, showAll: boolean) {
  view.dispatch(view.state.tr.setMeta(mathPluginKey, { showAll } satisfies WorkMeta))
}

function build(
  doc: PMNode,
  prev: Pick<PluginState, "cache" | "open" | "showAll">,
  options: MathOptions,
): PluginState {
  const engine = new MathEngine({ showSteps: false })
  const allLines = docLines(doc)
  const fenced = fencedLines(allLines)
  allLines.forEach((line, i) => isPictureLine(line) && fenced.add(i)) // images aren't math either
  const { doc: processed, cache } = engine.process(engineView(doc, fenced), prev.cache)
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
      decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: `np-${kind}` }))
      const marker = kind === "note" ? 2 : kind === "heading" ? 2 : 3
      decorations.push(
        Decoration.inline(from + lead, from + lead + marker, { class: "np-marker" }),
      )
      return
    }
    if (kind === "blank") return

    const arrow = answerArrowIndex(text)
    const input = arrow === -1 ? text : text.slice(0, arrow)

    for (const m of input.matchAll(numberRe)) {
      const start = from + m.index!
      decorations.push(
        Decoration.inline(start, start + m[0].length, { class: "np-num", "data-np-num": "" }),
      )
    }

    for (const m of input.matchAll(IDENT_RE)) {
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
      const spark = cachedSparkline(fn.name, processed.variables, processed.functions)
      if (spark) {
        decorations.push(
          Decoration.widget(end, () => sparkEl(fn.name, spark, options.onOpenGraph), {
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
    // `x > 3 =>` and `a == b =>` read as true/false, not 1/0.
    const asked = input.replace(/^\s*[a-zA-Z_]\w*\s*=(?!=)/, "")
    const shown =
      isComparison(asked) && (result.value === 0 || result.value === 1 || typeof result.value === "boolean")
        ? result.value
          ? "true"
          : "false"
        : formatResult(result)
    const isOpen = prev.showAll || open.has(pos)
    decorations.push(
      Decoration.widget(end, () => answerEl(shown, pos, isOpen), {
        side: 1,
        key: `r:${shown}:${isOpen}`,
        ignoreSelection: true,
      }),
    )

    if (isOpen) {
      const scope = (cache.varSnapshots[lineIndex - 1] ?? {}) as Record<string, unknown>
      const work = explainLine(delocalize(text), scope, processed.functions, result)
      if (work) {
        decorations.push(
          Decoration.widget(end, () => workEl(work), {
            side: 2,
            key: `w:${work.steps.join("|")}`,
            ignoreSelection: true,
          }),
        )
      }
    }
  })

  // Report after the transaction settles so React state updates are safe.
  queueMicrotask(() =>
    options.onEvaluate({
      variables: processed.variables as Record<string, unknown>,
      functions: processed.functions,
      lines,
    }),
  )

  return {
    decorations: DecorationSet.create(doc, decorations),
    cache,
    variables: processed.variables as Record<string, unknown>,
    functions: processed.functions,
    open: [...open],
    showAll: prev.showAll,
  }
}

function answerEl(text: string, linePos: number, isOpen: boolean) {
  const el = document.createElement("button")
  el.type = "button"
  el.className = "np-answer"
  el.contentEditable = "false"
  el.dataset.npAnswer = String(linePos)
  el.setAttribute("aria-expanded", String(isOpen))
  el.setAttribute("aria-label", `Answer ${text}. ${isOpen ? "Hide" : "Show"} the work`)
  el.title = isOpen ? "Hide the work (⌘↵)" : "Show the work (⌘↵)"
  const value = document.createElement("span")
  value.className = "np-answer-value"
  value.textContent = text
  el.appendChild(value)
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
    lhs.textContent = work.equations ? (i === 0 && work.label ? `${work.label}:` : "") : i === 0 ? (work.label ? `${work.label} =` : "") : "="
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
  copy.addEventListener("click", () => {
    void navigator.clipboard?.writeText(workToLatex(work))
    copy.textContent = "Copied"
    setTimeout(() => (copy.textContent = "Copy LaTeX"), 1200)
  })
  el.appendChild(copy)
  return el
}

/** Drag a number horizontally to change it. Click without dragging places the caret. */
function startScrub(view: EditorView, target: HTMLElement, event: PointerEvent) {
  const original = target.textContent ?? ""
  const initial = Number.parseFloat(original.replace(",", "."))
  if (!Number.isFinite(initial)) return false
  // Typeset numbers carry their source position; plain ones are found in the DOM.
  const from = target.dataset.npFrom !== undefined ? Number(target.dataset.npFrom) : view.posAtDOM(target, 0)
  if (from < 0) return false

  // Write back with the mark the student used (12,50 stays 12,xx).
  const mark: DecimalMark = original.includes(",") ? "," : original.includes(".") ? "." : getNumberStyle().decimal
  const decimals = original.split(/[.,]/)[1]?.length ?? 0
  const baseStep = decimals === 0 ? 1 : 10 ** -Math.min(decimals, 1)
  const startX = event.clientX
  let length = original.length
  let dragging = false

  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== event.pointerId) return
    const dx = e.clientX - startX
    if (!dragging && Math.abs(dx) < 3) return
    if (!dragging) document.body.classList.add("np-scrubbing")
    dragging = true
    let step = baseStep
    if (e.shiftKey) step *= 10
    if (e.altKey) step /= 10
    const next = Math.max(0, initial + Math.round(dx / 6) * step)
    const shownDecimals = e.altKey ? decimals + 1 : decimals
    const text = localizeNumberText(next.toFixed(Math.min(shownDecimals, 6)), mark)
    if (text === view.state.doc.textBetween(from, from + length)) return
    view.dispatch(view.state.tr.insertText(text, from, from + length))
    length = text.length
  }

  const onUp = (e: PointerEvent) => {
    if (e.pointerId !== event.pointerId) return
    window.removeEventListener("pointermove", onMove)
    window.removeEventListener("pointerup", onUp)
    window.removeEventListener("pointercancel", onUp)
    document.body.classList.remove("np-scrubbing")
    if (!dragging) {
      const hit = view.posAtCoords({ left: e.clientX, top: e.clientY })
      if (hit) {
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, hit.pos)))
      }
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
        state: {
          init: (_, state) =>
            build(state.doc, { cache: null, open: [], showAll: false }, options),
          apply(tr, prev) {
            const meta = tr.getMeta(mathPluginKey) as WorkMeta | undefined
            if (!tr.docChanged && !meta) return prev
            let open = tr.docChanged ? mapOpen(prev.open, tr) : prev.open
            let showAll = prev.showAll
            if (meta && "toggle" in meta) {
              open = open.includes(meta.toggle)
                ? open.filter((p) => p !== meta.toggle)
                : [...open, meta.toggle]
            }
            // { refresh } just rebuilds: answers re-format in the new style.
            if (meta && "showAll" in meta) {
              showAll = meta.showAll
              open = []
            }
            return build(tr.doc, { cache: prev.cache, open, showAll }, options)
          },
        },
        props: {
          decorations(state) {
            return mathPluginKey.getState(state)?.decorations
          },
          handleDOMEvents: {
            pointerdown(view, event) {
              if (event.button !== 0) return false
              const el = event.target as HTMLElement
              if (!el.closest) return false
              const answer = el.closest<HTMLElement>("[data-np-answer]")
              if (answer) {
                event.preventDefault()
                const toggle = Number(answer.dataset.npAnswer)
                view.dispatch(view.state.tr.setMeta(mathPluginKey, { toggle } satisfies WorkMeta))
                return true
              }
              const num = el.closest<HTMLElement>("[data-np-num]")
              if (!num || !view.editable) return false
              if (startScrub(view, num, event)) {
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
