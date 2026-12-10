// Typeset rendering pieces: the cached typeset line, its widget, inline value and math widgets, and the source toggle.

import { closeHistory } from "@tiptap/pm/history"
import { PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state"
import { Decoration, type EditorView } from "@tiptap/pm/view"
import type { Node as PMNode } from "@tiptap/pm/model"
import { inlineSpans } from "@/lib/notebook/inline-format"
import { getNumberStyle } from "@/lib/notebook/locale"
import { typesetLine, type FractionLayout, type TypesetLine } from "@/lib/notebook/mathml"
import { registerSourcePosition } from "./source-position"
import { tokenOffset } from "@/lib/notebook/token-offset"
import { callSymbolHit, clickOffsetInProjection, isMappedLeaf, nearestRenderableOffset } from "./active-notation"
import { mathPluginKey } from "./math-state"
import { notebookFractions } from "./notebook-view-mode"

export const typesetPluginKey = new PluginKey("mathpad-typeset")

const cache = new Map<string, TypesetLine | null>()

export function cachedTypeset(
  line: string,
  variables: Set<string>,
  functions: Set<string>,
  fractionLayout: FractionLayout,
): TypesetLine | null {
  const decimal = getNumberStyle().decimal
  // A variable can shadow a unit name, and functions/variables carry ink styling.
  const idents = [...new Set(line.match(/\b[a-zA-Z_]\w*\b/g) ?? [])]
  const vNames = idents.filter((n) => variables.has(n)).join(",")
  const fNames = idents.filter((n) => functions.has(n) || functions.has(n.toLowerCase())).join(",")
  const key = `${decimal}|${fractionLayout}|${vNames}|${fNames}|${line}`
  if (cache.has(key)) return cache.get(key)!
  const out = typesetLine(line, { decimal, variables, functions, styleSymbols: true, fractionLayout })
  if (cache.size > 800) cache.delete(cache.keys().next().value!)
  cache.set(key, out)
  return out
}

function parseSpan(el: Element, t: TypesetLine): [number, number] | null {
  const raw = el.getAttribute("data-np-src")
  if (raw) {
    const [a, b] = raw.split(":").map(Number)
    if (Number.isFinite(a) && Number.isFinite(b)) return [a, b]
  }
  const k = el.getAttribute("data-np-k")
  if (k !== null) {
    const num = t.numbers[Number(k)]
    if (num) return [num.start, num.start + num.text.length]
  }
  return null
}

/** Map a pointer coordinate inside a typeset MathML widget to its source character range. */
function clickOffsetInTypeset(span: HTMLElement, e: MouseEvent, t: TypesetLine): { from: number; to: number } {
  const symbol = callSymbolHit(span, e)
  if (symbol) return symbol
  const hit = (e.target as Element | null)?.closest("[data-np-src], [data-np-k]")
  const hitSpan = hit ? parseSpan(hit, t) : null
  if (hit && hitSpan && isMappedLeaf(hit, "[data-np-src], [data-np-k]")) {
    if (e.detail >= 2) return { from: hitSpan[0], to: hitSpan[1] }
    const rect = hit.getBoundingClientRect()
    const ratio = rect.width > 0 ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) : 0.5
    const pos = tokenOffset(hit, hitSpan[0], hitSpan[1], ratio)
    return { from: pos, to: pos }
  }

  const leaves = [...span.querySelectorAll("[data-np-src], [data-np-k]")].filter((el) =>
    isMappedLeaf(el, "[data-np-src], [data-np-k]"),
  )
  let best: { el: Element; span: [number, number]; rect: DOMRect; dist: number } | null = null
  for (const el of leaves) {
    const s = parseSpan(el, t)
    if (!s) continue
    const rect = el.getBoundingClientRect()
    if (rect.width === 0 && rect.height === 0) continue
    const dx = e.clientX < rect.left ? rect.left - e.clientX : e.clientX > rect.right ? e.clientX - rect.right : 0
    const dy = e.clientY < rect.top ? rect.top - e.clientY : e.clientY > rect.bottom ? e.clientY - rect.bottom : 0
    const dist = dx * dx + dy * dy * 2.5
    if (!best || dist < best.dist) best = { el, span: s, rect, dist }
  }
  if (best) {
    if (e.detail >= 2) return { from: best.span[0], to: best.span[1] }
    const { rect, span: s } = best
    if (e.clientX <= rect.left) return { from: s[0], to: s[0] }
    if (e.clientX >= rect.right) return { from: s[1], to: s[1] }
    const ratio = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5
    const pos = tokenOffset(best.el, s[0], s[1], ratio)
    return { from: pos, to: pos }
  }

  if (hitSpan) return { from: hitSpan[1], to: hitSpan[1] }
  const outer = span.getBoundingClientRect()
  const fallback = e.clientX <= outer.left + 8 ? 0 : t.replaces
  return { from: fallback, to: fallback }
}

export function widget(view: EditorView, t: TypesetLine, getPos: () => number | undefined) {
  const span = document.createElement("span")
  span.className = "np-typeset"
  span.contentEditable = "false"
  span.innerHTML = `<math>${t.mathml.replace(/data-np-k="(\d+)"/g, (_, k) => {
    const n = t.numbers[Number(k)]
    return n ? `class="np-num" data-np-num="" data-np-k="${k}"` : ""
  })}</math>`
  for (const element of span.querySelectorAll<HTMLElement>("[data-np-k]")) {
    const number = t.numbers[Number(element.dataset.npK)]
    registerSourcePosition(element, () => {
      const at = getPos()
      return at === undefined ? undefined : at + number.start
    })
  }
  // Scrubbing owns drags that start on a number: no selection there. This must
  // register before the selection binding — same-target listeners run in order.
  // Because scrubbing runs on pointerdown (on view.dom) and selection runs on
  // mousedown, stopping mousedown here prevents drag-select from fighting scrub
  // while letting pointerdown bubble cleanly to startScrub().
  span.addEventListener("mousedown", (e) => {
    if (!(e.target as Element).closest("[data-np-num]")) return
    e.stopImmediatePropagation()
    e.preventDefault()
  })
  // The same click-and-drag binding as the active projection — after the first
  // dispatch this line projects, and the drag maps against its live successor.
  bindActiveNotation(view, getPos, span, (el, e) => clickOffsetInTypeset(el, e, t))
  return span
}

/**
 * The projection's pointer target. Clicking a typeset token places the real
 * caret at that source character (double-click selects the token) — the user
 * edits the visual structure while every input lands in the plain source.
 */
export function bindActiveNotation(
  view: EditorView,
  getPos: () => number | undefined,
  element: HTMLSpanElement,
  hit: (el: HTMLElement, e: MouseEvent) => { from: number; to: number } = clickOffsetInProjection,
) {
  let lastTouchTime = -Infinity
  const trackPointer = (e: PointerEvent) => {
    if (e.pointerType === "touch") lastTouchTime = performance.now()
    else if (e.pointerType === "mouse") lastTouchTime = -Infinity
  }
  element.addEventListener("pointerdown", trackPointer, { passive: true })
  element.addEventListener("pointerup", trackPointer, { passive: true })
  element.addEventListener("pointercancel", trackPointer, { passive: true })
  element.addEventListener("mousedown", (e) => {
    // Touch scrolling must stay free; only primary mouse pointers place carets here.
    if (e.button !== 0) return
    const isSyntheticTouch = performance.now() - lastTouchTime < 1000
    e.preventDefault()
    const at = getPos()
    if (at === undefined) return
    const max = () => view.state.doc.content.size
    const { from, to } = hit(element, e)
    // Shift extends the existing selection instead of starting a new one.
    const anchor = e.shiftKey ? view.state.selection.anchor : Math.min(at + from, max())
    const head = Math.min(at + to, max())
    // Captured BEFORE the dispatch: placing the caret redraws the projection,
    // which replaces this element in place — closest() on it afterwards is null.
    const paragraph = element.closest("p")
    const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, anchor, head))
    // The next edit starts its own undo step after an explicit pointer placement.
    view.dispatch(closeHistory(tr))
    view.focus()

    // Synthetic touch mousedown fires after pointerup (would leak listeners),
    // and double-click already selected a token (1px jitter must not collapse it).
    if (isSyntheticTouch || e.detail >= 2) return

    const downX = e.clientX
    const downY = e.clientY
    let dragging = false

    // Dragging selects a range across operands: the anchor stays where the
    // pointer went down, the head follows the mapped coordinates. When the
    // selection outgrows what the projection can draw the line falls back to
    // raw source mid-gesture — the mapping then comes from the editor itself.
    const headAt = (ev: PointerEvent): number | null => {
      // Outside this paragraph the projection's clamped token mapping is wrong:
      // the editor's own coordinate mapping is the honest one everywhere else.
      if (paragraph) {
        const rect = paragraph.getBoundingClientRect()
        if (ev.clientY < rect.top - 4 || ev.clientY > rect.bottom + 4) {
          const pos = view.posAtCoords({ left: ev.clientX, top: ev.clientY })
          return pos ? pos.pos : null
        }
      }
      // Keystrokes during the drag redraw the projection: the original widget
      // is replaced in place, so map against its live successor in the same
      // paragraph rather than the collapsed raw source.
      const current = element.isConnected
        ? element
        : (paragraph?.querySelector<HTMLElement>(".np-active-notation") ?? null)
      if (current) {
        const hit = clickOffsetInProjection(current, ev as unknown as MouseEvent)
        return Math.min(at + hit.to, max())
      }
      // The selection outgrew what the projection draws — the line is honest
      // raw source now, and the editor's own coordinate mapping is correct.
      const pos = view.posAtCoords({ left: ev.clientX, top: ev.clientY })
      return pos ? pos.pos : null
    }
    const onMove = (ev: PointerEvent) => {
      if (!(ev.buttons & 1) || view.isDestroyed) {
        cleanup()
        return
      }
      if (!dragging) {
        if (Math.hypot(ev.clientX - downX, ev.clientY - downY) < 3) return
        dragging = true
      }
      const headPos = headAt(ev)
      if (headPos === null) return
      const sel = view.state.selection
      if (sel.anchor === anchor && sel.head === headPos) return
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, anchor, headPos)))
    }
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", cleanup)
      window.removeEventListener("blur", cleanup)
    }
    const onUp = () => cleanup()
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    window.addEventListener("pointercancel", cleanup)
    window.addEventListener("blur", cleanup)
  })
  return element
}

export function inlineValueWidget(
  view: EditorView,
  name: string,
  formatted: string,
  tokenLength: number,
  getPos: () => number | undefined,
) {
  const chip = document.createElement("span")
  chip.className = "np-inline-val"
  chip.contentEditable = "false"
  chip.textContent = formatted
  chip.title = `${name} = ${formatted} · click to edit`
  chip.addEventListener("mousedown", (e) => {
    e.preventDefault()
    const at = getPos()
    if (at === undefined) return
    const target = Math.min(at + tokenLength, view.state.doc.content.size)
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, target)))
    view.focus()
  })
  return chip
}

/** Rendered `$...$` math inside prose notes — clickable to jump into the source. */
export function inlineMathWidget(view: EditorView, mathml: string, getPos: () => number | undefined) {
  const span = document.createElement("span")
  span.className = "np-inline-math"
  span.contentEditable = "false"
  span.innerHTML = `<math>${mathml}</math>`
  span.addEventListener("mousedown", (e) => {
    e.preventDefault()
    const at = getPos()
    if (at === undefined) return
    // Place the caret just inside the opening `$` so the source becomes editable.
    const target = Math.min(at + 1, view.state.doc.content.size)
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, target)))
    view.focus()
  })
  return span
}

export const INTERP_RE = /\$\{([a-zA-Z_]\w*)\}/g
export interface LineCtx {
  state: EditorState
  rawVars: Record<string, unknown>
  variables: Set<string>
  functions: Set<string>
  composing?: boolean
  sourceLine?: number | null
}

/** Quiet left-gutter button on the active math line to flip just this line between rendered math and raw text. */
export function sourceToggleWidget(
  view: EditorView,
  getPos: () => number | undefined,
  active: boolean,
): HTMLButtonElement {
  const btn = document.createElement("button")
  btn.type = "button"
  btn.className = "np-line-source-toggle"
  btn.contentEditable = "false"
  btn.tabIndex = -1
  btn.setAttribute("aria-pressed", active ? "true" : "false")
  const label = active ? "Show rendered math for this line" : "Edit this line as raw text"
  btn.setAttribute("aria-label", label)
  btn.title = active ? "Show rendered math" : "Edit raw text"
  btn.innerHTML =
    '<svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5M9 3.5l-2 9"/></svg>'
  btn.addEventListener("mousedown", (e) => {
    e.preventDefault()
    e.stopPropagation()
  })
  btn.addEventListener("click", (e) => {
    e.preventDefault()
    e.stopPropagation()
    const pos = getPos()
    if (pos === undefined) return
    const { doc, selection } = view.state
    const lineIndex = lineIndexAt(doc, pos)
    if (lineIndex < 0) return
    const tr = view.state.tr.setMeta(typesetPluginKey, { toggleSourceLine: lineIndex })
    // When switching back from raw source -> rendered, snap a caret left inside
    // hidden syntax (`cbrt|(x)`, `p|i`) to the nearest renderable boundary.
    if (active) {
      const $pos = doc.resolve(pos)
      const lineStart = $pos.start(1)
      const text = $pos.parent.textContent
      const caret = Math.max(0, Math.min(text.length, selection.from - lineStart))
      const math = mathPluginKey.getState(view.state)
      const variables = new Set(Object.keys(math?.variables ?? {}))
      const functions = new Set(Object.keys(math?.functions ?? {}))
      const fractions = notebookFractions(view.state)
      const snapped = nearestRenderableOffset(text, caret, (src) => cachedTypeset(src, variables, functions, fractions))
      if (!selection.empty || snapped !== caret) {
        tr.setSelection(TextSelection.create(doc, lineStart + snapped))
      }
    }
    view.dispatch(tr)
    view.focus()
  })
  return btn
}

const MARK_CLASS = { bold: "np-note-bold", italic: "np-note-italic", code: "np-note-code" } as const

/** Inline Markdown (`**bold**`, `*italic*`, `` `code` ``, nested) within text[rangeFrom, rangeTo). */
export function markdownDecorations(
  out: Decoration[],
  text: string,
  start: number,
  rangeFrom: number,
  rangeTo: number,
) {
  for (const span of inlineSpans(text, rangeFrom, rangeTo)) {
    out.push(Decoration.inline(start + span.open[0], start + span.open[1], { class: "np-raw-hidden" }))
    out.push(Decoration.inline(start + span.close[0], start + span.close[1], { class: "np-raw-hidden" }))
    out.push(Decoration.inline(start + span.open[1], start + span.close[0], { class: MARK_CLASS[span.mark] }))
  }
}

/** Decorations for a single paragraph — shared by full builds and incremental refreshes. */
export function lineIndexAt(doc: PMNode, pos: number): number {
  if (doc.childCount === 0) return -1
  return doc.resolve(Math.min(Math.max(pos, 0), doc.content.size)).index(0)
}
