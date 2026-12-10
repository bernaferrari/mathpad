// Editor actions on answers: define a missing name above, fix a typo, and drag a number to scrub it.

import { TextSelection } from "@tiptap/pm/state"
import { type EditorView } from "@tiptap/pm/view"
import type { CustomFunctionDefinition } from "@/lib/calculator"
import { sourcePosition } from "./source-position"
import { CATALOG } from "@/lib/notebook/suggestions"
import { getNumberStyle } from "@/lib/notebook/locale"
import { scrubbedNumber } from "@/lib/notebook/scrub"
import { type InputEditEvidence, type WorkMeta, mathPluginKey } from "./math-state"

export function knownNames(
  processed: { variables: Record<string, unknown>; functions: Record<string, CustomFunctionDefinition> },
  isCall: boolean,
): string[] {
  if (isCall) {
    return [
      ...Object.values(processed.functions).map((f) => f.name),
      ...CATALOG.filter((c) => c.call).map((c) => c.label),
    ]
  }
  return [...Object.keys(processed.variables), ...CATALOG.filter((c) => !c.call).map((c) => c.label)]
}

/** Replace the first whole-word `from` with `to` on the line that holds `pos`. */
export function replaceWord(view: EditorView, pos: number | undefined, from: string, to: string) {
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
export function defineAbove(view: EditorView, pos: number | undefined, name: string, isCall: boolean) {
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

/** Drag a number horizontally to change it. Click without dragging selects the value for replacement. */
export function startScrub(view: EditorView, target: HTMLElement, event: PointerEvent) {
  const original = target.textContent ?? ""
  const initial = Number(original.replaceAll("_", "").replace(",", "."))
  if (!Number.isFinite(initial)) return false
  // Typeset numbers carry their source position; plain ones are found in the DOM.
  let from = sourcePosition(target) ?? view.posAtDOM(target, 0)
  if (from < 0) return false
  // Include an immediately preceding unary minus so scrubbing -5 rightward yields -4.
  let scrubOriginal = original
  if (!original.startsWith("-") && from > 1) {
    const resolved = view.state.doc.resolve(Math.min(from, view.state.doc.content.size))
    if (resolved.depth >= 1 && resolved.parent.isTextblock) {
      const lineStart = resolved.start()
      const offset = from - lineStart
      const lineText = resolved.parent.textContent
      if (offset >= 1 && lineText[offset - 1] === "-") {
        const beforeMinus = lineText.slice(0, offset - 1).trimEnd()
        const prevChar = beforeMinus[beforeMinus.length - 1]
        if (!prevChar || /[=:(,[;+\-*/^]/.test(prevChar)) {
          from -= 1
          scrubOriginal = "-" + original
        }
      }
    }
  }
  // The comparison baseline for the whole gesture: the settled state right
  // now, captured once — intermediate drag snapshots never become the origin.
  const gestureOrigin = (() => {
    const state = mathPluginKey.getState(view.state)
    if (!state?.snapshot || state.pendingCalculation || state.decimal !== getNumberStyle().decimal) return undefined
    const resolved = view.state.doc.resolve(Math.min(from, view.state.doc.content.size))
    if (resolved.depth < 1 || !resolved.parent.isTextblock) return undefined
    return {
      index: resolved.index(0),
      beforeLine: resolved.parent.textContent,
      beforeSnapshot: state.snapshot,
    } satisfies InputEditEvidence
  })()

  const startX = event.clientX
  const startY = event.clientY
  let length = scrubOriginal.length
  let dragging = false

  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== event.pointerId) return
    if (view.isDestroyed) {
      cleanup()
      return
    }
    const dx = e.clientX - startX
    if (!dragging && event.pointerType === "touch" && Math.abs(e.clientY - startY) > Math.abs(dx)) {
      cleanup()
      return
    }
    if (!dragging && Math.abs(dx) < (event.pointerType === "touch" ? 8 : 3)) return
    if (!dragging) document.body.classList.add("np-scrubbing")
    dragging = true
    const text = scrubbedNumber(scrubOriginal, dx, { altKey: e.altKey, shiftKey: e.shiftKey }, getNumberStyle().decimal)
    if (text === view.state.doc.textBetween(from, from + length)) return
    view.dispatch(
      view.state.tr
        .insertText(text, from, from + length)
        .setMeta(mathPluginKey, { scrub: true, origin: gestureOrigin } satisfies WorkMeta),
    )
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
