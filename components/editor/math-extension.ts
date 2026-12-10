import { toast } from "sonner"
import { MAX_NOTEBOOK_CHARACTERS } from "@/lib/math/limits"
import { Extension } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import { Plugin, type EditorState, type Transaction } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import { sourcePosition } from "./source-position"
import { MathWorkerClient } from "@/lib/math/worker-client"
import type { NotebookEvaluation, NotebookRequest } from "@/lib/math/notebook.worker"
import { fencedLines } from "@/lib/notebook/diagrams"
import { markApproximate } from "./answer-widgets"
import {
  answerArrowIndex,
  lineKind,
  sanitizePendingEditLine,
  type LineOutcome,
  type NotebookSnapshot,
} from "@/lib/notebook/lines"
import { delocalize, getNumberStyle, type DecimalMark } from "@/lib/notebook/locale"
import { notebookView } from "./notebook-view-mode"
import { type ChangeSeed, build, differingNumber, patchSourceDecorations } from "./math-decorations"
import {
  type EvaluatedSnapshot,
  type InputEditEvidence,
  type MathOptions,
  type PluginState,
  type WorkMeta,
  docLines,
  mathPluginKey,
} from "./math-state"
import { startScrub } from "./math-actions"

export type { LineOutcome, NotebookSnapshot }
interface WaitingEvaluation {
  doc: PMNode
  decimal: DecimalMark
  resolve: (snapshot: EvaluatedSnapshot) => void
  reject: (error: Error) => void
}
const evaluationWaiters = new WeakMap<EditorView, Set<WaitingEvaluation>>()

/** Export only a calculation belonging to this exact document and number grammar. */
export function evaluatedSnapshot(view: EditorView): Promise<EvaluatedSnapshot> {
  const state = mathPluginKey.getState(view.state)
  if (state?.snapshot && state.decimal === getNumberStyle().decimal) return Promise.resolve(state.snapshot)
  return new Promise((resolve, reject) => {
    const waiters = evaluationWaiters.get(view)
    if (!waiters || view.isDestroyed) {
      reject(new Error("This notebook is no longer open"))
      return
    }
    const timer = setTimeout(
      () => waiter.reject(new Error("Calculation is still running. Retry the export when the answers appear.")),
      4000,
    )
    const waiter: WaitingEvaluation = {
      doc: view.state.doc,
      decimal: getNumberStyle().decimal,
      resolve(snapshot) {
        clearTimeout(timer)
        waiters.delete(waiter)
        resolve(snapshot)
      },
      reject(error) {
        clearTimeout(timer)
        waiters.delete(waiter)
        reject(error)
      },
    }
    waiters.add(waiter)
  })
}

/** Re-render answers after the number style changes. */
export function refreshMath(view: EditorView) {
  view.dispatch(view.state.tr.setMeta(mathPluginKey, { refresh: true } satisfies WorkMeta))
}

/**
 * The engine reads lines in point notation. This view of the document is
 * length-preserving, so engine positions match editor positions.
 */
function engineView(
  doc: PMNode,
  fenced: Set<number>,
  rawLines: string[],
  pending: { index: number; caret?: number } | null,
) {
  // Diagram lines are not math: the engine sees them as blank.
  // An actively edited line with a trailing pending operator (`L =`, `L = 1 m =`,
  // `f(5) =`) or a caret resting on a missing operand (`sqrt(L*48 +| / g) =>`)
  // is sanitized only while the caret stays there.
  const lineText = (node: PMNode, index: number) => {
    if (fenced.has(index)) return ""
    const text = delocalize(node.textContent)
    return pending && index === pending.index ? sanitizePendingEditLine(text, index, rawLines, pending.caret) : text
  }
  const lines: string[] = []
  doc.forEach((node, _pos, index) => lines.push(lineText(node, index)))
  return {
    textContent: lines.join("\n"),
    descendants(fn: (node: { type: { name: string }; textContent: string }, pos: number) => void) {
      doc.forEach((node, pos, index) => fn({ type: node.type, textContent: lineText(node, index) }, pos))
    },
  }
}

/** Actively edited line currently mid-typing a pending operator or missing operand, or null. */
function activePendingEdit(view: EditorView): { index: number; caret?: number } | null {
  if (!view.editable || !view.hasFocus()) return null
  const { $from, $to, empty } = view.state.selection
  if ($from.depth < 1 || !$from.sameParent($to)) return null
  const index = $from.index(0)
  const rawLines = docLines(view.state.doc)
  if (fencedLines(rawLines).has(index)) return null
  const text = delocalize($from.parent.textContent)
  const caret = empty ? $from.parentOffset : undefined
  return sanitizePendingEditLine(text, index, rawLines, caret) !== text ? { index, caret } : null
}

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
        editor.view.dispatch(editor.state.tr.setMeta(mathPluginKey, { toggle: $from.before(1) } satisfies WorkMeta))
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
      const found = raw.find(
        undefined,
        undefined,
        (spec) => spec.sourceVisible === true || typeof spec.sourceAnswer === "string",
      )
      const source = found.map((d) => {
        if (typeof d.spec.sourceAnswer !== "string") return d
        const answer = d.spec.sourceAnswer as string
        const approximate = d.spec.approximate === true
        return Decoration.widget(
          d.from,
          () => {
            const el = document.createElement("span")
            el.className = "np-answer np-source-answer"
            el.contentEditable = "false"
            if (approximate) markApproximate(el)
            const value = document.createElement("span")
            value.className = "np-answer-value"
            value.textContent = answer
            el.append(value)
            return el
          },
          { side: 1, key: `source:${d.from}:${answer}:${approximate}`, ignoreSelection: true },
        )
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
            toast.error("Notebook is too large", {
              description: "Split it into smaller notebooks before adding more text.",
            })
            return false
          }
          return true
        },
        state: {
          init: (_, state) => build(state.doc, { cache: null, open: [], showAll: false }, options),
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
                  const source = build(tr.doc, { cache: null, open, showAll }, options)
                  const widgets = mapped.find().filter((decoration) => {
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
                  return (
                    from !== undefined &&
                    to !== undefined &&
                    from <= 1 &&
                    to >= tr.before.content.size - 1 &&
                    tr.before.content.size > 2
                  )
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
              return {
                ...prev,
                open,
                decorations,
                evaluation: undefined,
                snapshot: undefined,
                pendingCalculation: true,
                pendingScrub: scrub,
                inputEdit,
                changes: undefined,
              }
            }
            if (meta && "toggle" in meta) {
              open = open.includes(meta.toggle) ? open.filter((p) => p !== meta.toggle) : [...open, meta.toggle]
            }
            if (prev.pendingCalculation && meta && !("evaluation" in meta)) {
              if ("showAll" in meta) return { ...prev, showAll: meta.showAll }
              // A grammar change invalidates every comparison, even mid-pending.
              if ("refresh" in meta)
                return { ...prev, decimal: getNumberStyle().decimal, inputEdit: undefined, changes: undefined }
              return { ...prev, open }
            }
            // { refresh } just rebuilds: answers re-format in the new style.
            if (meta && "showAll" in meta) {
              showAll = meta.showAll
            }
            const evaluation =
              meta && "evaluation" in meta
                ? meta.evaluation
                : tr.docChanged || prev.decimal !== getNumberStyle().decimal
                  ? undefined
                  : prev.evaluation
            // One settled evaluation answers the pending question: what changed?
            // The token is derived once here; the per-line comparisons happen in
            // build's single document pass below.
            let inputEdit = prev.inputEdit
            let changes = prev.changes
            if (prev.decimal !== getNumberStyle().decimal) {
              inputEdit = undefined
              changes = undefined
            }
            let seed: ChangeSeed | undefined
            if (meta && "evaluation" in meta && inputEdit && evaluation) {
              const afterLine = docLines(tr.doc)[inputEdit.index]
              const token =
                afterLine !== undefined && inputEdit.beforeSnapshot.decimal === getNumberStyle().decimal
                  ? differingNumber(inputEdit.beforeLine, afterLine, getNumberStyle().decimal)
                  : null
              if (token) {
                seed = { edit: inputEdit, token, beforeLines: inputEdit.beforeSnapshot.text.split("\n") }
              }
              inputEdit = undefined
              if (!seed) changes = undefined
            }
            const openedLine =
              meta && "toggle" in meta && !prev.open.includes(meta.toggle) && !prev.showAll ? meta.toggle : undefined
            return build(
              tr.doc,
              {
                cache: prev.cache,
                open,
                showAll,
                pendingCalculation: !evaluation && prev.pendingCalculation,
                inputEdit,
                changes,
              },
              options,
              evaluation,
              seed,
              openedLine,
            )
          },
        },
        view(view) {
          let timer: ReturnType<typeof setTimeout> | undefined
          let submitted = view.state.doc
          let submittedDecimal = getNumberStyle().decimal
          let submittedPendingIndex: number | null = null
          const waiters = new Set<WaitingEvaluation>()
          evaluationWaiters.set(view, waiters)
          const client = new MathWorkerClient<NotebookRequest, NotebookEvaluation>(
            (evaluation) => {
              if (
                !view.isDestroyed &&
                view.state.doc === submitted &&
                submittedDecimal === getNumberStyle().decimal &&
                (activePendingEdit(view)?.index ?? null) === submittedPendingIndex
              )
                view.dispatch(view.state.tr.setMeta(mathPluginKey, { evaluation } satisfies WorkMeta))
            },
            (message) => {
              if (
                view.isDestroyed ||
                view.state.doc !== submitted ||
                submittedDecimal !== getNumberStyle().decimal ||
                (activePendingEdit(view)?.index ?? null) !== submittedPendingIndex
              )
                return
              const errors = new Map<number, string>()
              submitted.forEach((node, pos) => {
                if (lineKind(node.textContent) === "math") errors.set(pos, message)
              })
              const evaluation: NotebookEvaluation = {
                doc: { variables: {}, functions: {}, results: new Map(), errors, decorations: [] },
                scopes: { lines: [] },
                sparklines: {},
              }
              view.dispatch(view.state.tr.setMeta(mathPluginKey, { evaluation } satisfies WorkMeta))
            },
          )
          const submit = () => {
            submitted = view.state.doc
            submittedDecimal = getNumberStyle().decimal
            const pending = activePendingEdit(view)
            submittedPendingIndex = pending?.index ?? null
            const lines: NotebookRequest["lines"] = []
            const rawLines = docLines(submitted)
            const fenced = fencedLines(rawLines)
            const source = engineView(submitted, fenced, rawLines, pending)
            source.descendants((node, pos) => lines.push({ text: node.textContent, pos }))
            client.request({
              kind: "notebook",
              lines,
              rawLines,
              decimal: getNumberStyle().decimal,
            })
          }
          const syncFocus = () => {
            if (view.isDestroyed) return
            if ((activePendingEdit(view)?.index ?? null) === submittedPendingIndex) return
            clearTimeout(timer)
            timer = undefined
            submit()
          }
          view.dom.addEventListener("focus", syncFocus)
          view.dom.addEventListener("blur", syncFocus)
          submit()
          return {
            update(_view, previous) {
              const current = mathPluginKey.getState(view.state)
              if (
                current?.pendingCalculation ||
                Boolean(current?.pendingCalculation) !== Boolean(mathPluginKey.getState(previous)?.pendingCalculation)
              ) {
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
                if (waiter.doc !== view.state.doc || waiter.decimal !== getNumberStyle().decimal)
                  waiter.reject(new Error("The notebook changed during export. Retry with the current calculation."))
                else if (current?.snapshot) waiter.resolve(current.snapshot)
              }
              const docUnchanged =
                previous.doc === view.state.doc && mathPluginKey.getState(previous)?.decimal === current?.decimal
              const pendingChanged = (activePendingEdit(view)?.index ?? null) !== submittedPendingIndex
              if (docUnchanged && !pendingChanged) return
              if (docUnchanged && pendingChanged) {
                clearTimeout(timer)
                timer = undefined
                submit()
                return
              }
              // Typing waits for a pause; scrubbing samples the latest number at
              // a bounded cadence even when pointer events keep arriving.
              if (current?.pendingScrub && timer !== undefined) return
              clearTimeout(timer)
              timer = setTimeout(() => {
                timer = undefined
                submit()
              }, 30)
            },
            destroy() {
              clearTimeout(timer)
              view.dom.removeEventListener("focus", syncFocus)
              view.dom.removeEventListener("blur", syncFocus)
              client.dispose()
              for (const waiter of waiters) waiter.reject(new Error("This notebook is no longer open"))
              evaluationWaiters.delete(view)
            },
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
              view.dispatch(view.state.tr.setMeta(mathPluginKey, { toggle } satisfies WorkMeta))
              if (restoreFocus) {
                const line = view.nodeDOM(toggle)
                if (line instanceof Element) {
                  line.querySelector<HTMLElement>("[data-np-answer]")?.focus({ preventScroll: true })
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

export { type EvaluatedSnapshot, mathPluginKey, docLines } from "./math-state"
