import { Extension } from "@tiptap/core"
import { hueStyle } from "@/lib/notebook/symbol-hue"
import { closeHistory } from "@tiptap/pm/history"
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import type { Node as PMNode } from "@tiptap/pm/model"
import { codeMask } from "@/lib/math/source"
import { fencedLines } from "@/lib/notebook/diagrams"
import { formatValue } from "@/lib/notebook/format"
import { answerArrowIndex, lineKind, findInlineMath } from "@/lib/notebook/lines"
import { inlineSpans } from "@/lib/notebook/inline-format"
import { textBody } from "@/lib/notebook/line-format"
import { getNumberStyle } from "@/lib/notebook/locale"
import { lineClass, typesetLine, typesetInlineMath, type FractionLayout, type TypesetLine } from "@/lib/notebook/mathml"
import { registerSourcePosition } from "./source-position"
import { tokenOffset } from "@/lib/notebook/token-offset"
import {
  activeNotation,
  callStructureDeleteTarget,
  callSymbolHit,
  clickOffsetInProjection,
  horizontalSlotTarget,
  isMappedLeaf,
  nearestRenderableOffset,
  positionActiveInk,
  verticalSlotTarget,
} from "./active-notation"
import { docLines, mathPluginKey } from "./math-extension"
import { notebookFractions, notebookView } from "./notebook-view-mode"

/*
 * Live notation: lines you aren't editing read as typeset math (fractions,
 * radicals, superscripts, Greek), built from the engine's parse tree. The
 * line with the caret shows exactly what you typed. Numbers stay draggable,
 * and clicking anywhere on typeset math places the caret right at that token
 * on the first click. Note lines also interpolate `${variable}` tokens with
 * live values when the caret is elsewhere, render `$...$` inline math, and
 * show inline Markdown (bold, italic, code) when inactive.
 *
 * Decorations live in plugin state so selection-only moves only re-decorate
 * the one or two lines that changed caret status, instead of the whole document.
 */

export const typesetPluginKey = new PluginKey("mathpad-typeset")

const cache = new Map<string, TypesetLine | null>()

function cachedTypeset(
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

function widget(view: EditorView, t: TypesetLine, getPos: () => number | undefined) {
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
function bindActiveNotation(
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

function inlineValueWidget(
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
function inlineMathWidget(view: EditorView, mathml: string, getPos: () => number | undefined) {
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

const INTERP_RE = /\$\{([a-zA-Z_]\w*)\}/g
interface LineCtx {
  state: EditorState
  rawVars: Record<string, unknown>
  variables: Set<string>
  functions: Set<string>
  composing?: boolean
  sourceLine?: number | null
}

/** Quiet left-gutter button on the active math line to flip just this line between rendered math and raw text. */
function sourceToggleWidget(view: EditorView, getPos: () => number | undefined, active: boolean): HTMLButtonElement {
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
function markdownDecorations(out: Decoration[], text: string, start: number, rangeFrom: number, rangeTo: number) {
  for (const span of inlineSpans(text, rangeFrom, rangeTo)) {
    out.push(Decoration.inline(start + span.open[0], start + span.open[1], { class: "np-raw-hidden" }))
    out.push(Decoration.inline(start + span.close[0], start + span.close[1], { class: "np-raw-hidden" }))
    out.push(Decoration.inline(start + span.open[1], start + span.close[0], { class: MARK_CLASS[span.mark] }))
  }
}

/** Decorations for a single paragraph — shared by full builds and incremental refreshes. */
function decorationsForLine(ctx: LineCtx, node: PMNode, pos: number, index: number): Decoration[] {
  const { state, rawVars, variables, functions } = ctx
  const decorations: Decoration[] = []
  const text = node.textContent
  const kind = lineKind(text)
  const start = pos + 1
  const end = pos + node.nodeSize - 1
  const { from: selFrom, to: selTo } = state.selection
  const onCaretLine = selTo >= start && selFrom <= end

  // `-> centered <-` / `-> right ->`: the arrows show only while editing.
  const body = kind === "note" || kind === "heading" || kind === "subheading" ? textBody(text) : null
  if (body && body.align !== "left") {
    decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: `np-align-${body.align}` }))
    for (const [a, b] of body.markers) {
      decorations.push(Decoration.inline(start + a, start + b, { class: onCaretLine ? "np-marker" : "np-raw-hidden" }))
    }
  }
  if (body && kind !== "note" && !onCaretLine)
    markdownDecorations(decorations, text, start, body.inner[0], body.inner[1])

  if (kind === "note") {
    const inlineMath = findInlineMath(text)
    const interp = [...text.matchAll(INTERP_RE)].filter((m) => Object.hasOwn(rawVars, m[1]))

    // `${variable}` interpolation chips.
    for (const m of interp) {
      const name = m[1]
      const from = start + m.index!
      const to = from + m[0].length
      if (onCaretLine) {
        decorations.push(Decoration.inline(from, to, { class: "np-var", style: hueStyle(name) }))
      } else {
        const formatted = formatValue(rawVars[name])
        decorations.push(Decoration.inline(from, to, { class: "np-raw-hidden" }))
        decorations.push(
          Decoration.widget(from, (view, getPos) => inlineValueWidget(view, name, formatted, m[0].length, getPos), {
            side: -1,
            key: `iv:${index}:${m.index}:${name}:${formatted}`,
            ignoreSelection: true,
          }),
        )
      }
    }

    // `$...$` inline math.
    const decimal = getNumberStyle().decimal
    for (const span of inlineMath) {
      const from = start + span.from
      const to = start + span.to
      if (onCaretLine) {
        decorations.push(Decoration.inline(from, to, { class: "np-inline-math-src" }))
      } else {
        const mathml = typesetInlineMath(span.expr, { decimal, variables, functions })
        if (!mathml) {
          decorations.push(Decoration.inline(from, to, { class: "np-inline-math-src" }))
          continue
        }
        decorations.push(Decoration.inline(from, to, { class: "np-raw-hidden" }))
        decorations.push(
          Decoration.widget(from, (view, getPos) => inlineMathWidget(view, mathml, getPos), {
            side: -1,
            key: `im:${index}:${span.from}:${decimal}:${mathml}`,
            ignoreSelection: true,
          }),
        )
      }
    }

    // Inline Markdown on inactive note lines, outside math/interpolation ranges.
    if (!onCaretLine) {
      const excluded: [number, number][] = [
        ...inlineMath.map((s): [number, number] => [s.from, s.to]),
        ...interp.map((m): [number, number] => [m.index!, m.index! + m[0].length]),
      ].sort((a, b) => a[0] - b[0])
      const [innerFrom, innerTo] = body?.inner ?? [0, text.length]
      let cursor = innerFrom
      for (const [efrom, eto] of excluded) {
        if (efrom > cursor) markdownDecorations(decorations, text, start, cursor, Math.min(efrom, innerTo))
        cursor = Math.max(cursor, eto)
      }
      if (cursor < innerTo) markdownDecorations(decorations, text, start, cursor, innerTo)
    }
    return decorations
  }

  if (kind !== "math") return decorations
  const fractions = notebookFractions(state)
  const t = cachedTypeset(text, variables, functions, fractions)

  // The line being edited projects structured math even when the source does
  // not parse yet — a missing operand is exactly when the empty slot matters.
  const relFrom0 = selFrom - start
  const relTo0 = selTo - start
  const forcedSource = onCaretLine && ctx.sourceLine === index
  if (forcedSource) {
    decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: "np-line-source-edit" }))
    decorations.push(
      Decoration.widget(start, (view, getPos) => sourceToggleWidget(view, getPos, true), {
        side: -2,
        ignoreSelection: true,
        stopEvent: () => true,
        key: `src-toggle:${index}:on`,
      }),
    )
    return decorations
  }
  if (onCaretLine && !ctx.composing) {
    // Any selection inside the replaced source may project — length is not
    // the constraint, faithful paint is (activeNotation falls back honestly).
    // A selection wholly after the formula (selecting the answer marker)
    // leaves the formula drawn: the row never reflows to source for it.
    const simpleSelection =
      state.selection.empty ||
      (t !== null && relFrom0 >= 0 && relTo0 <= t.replaces) ||
      (t !== null && relFrom0 >= t.replaces && relTo0 <= text.length)
    if (simpleSelection) {
      const live = activeNotation(text, relFrom0, relTo0, (src) => cachedTypeset(src, variables, functions, fractions))
      if (live) {
        decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: lineClass(live.mathml) }))
        pushArrowDecorations(decorations, text, start)
        decorations.push(Decoration.inline(start, start + live.replaces, { class: "np-notation-source" }))
        decorations.push(
          Decoration.widget(start, (view, getPos) => sourceToggleWidget(view, getPos, false), {
            side: -2,
            ignoreSelection: true,
            stopEvent: () => true,
            key: `src-toggle:${index}:off`,
          }),
        )
        decorations.push(
          Decoration.widget(start, (view, getPos) => bindActiveNotation(view, getPos, live.element), {
            side: -1,
            ignoreSelection: true,
            key: `active:${index}:${text}:${relFrom0}:${relTo0}:${live.mathml}`,
          }),
        )
        return decorations
      }
    }
  }

  if (!t) return decorations
  decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: lineClass(t.mathml) }))
  pushArrowDecorations(decorations, text, start)
  if (onCaretLine) {
    // Drawn as their notation glyphs so the line keeps its width: `*` is ×,
    // and a minus (not `->`, not the `e-` of 1e-5) is the wider −.
    const masked = codeMask(text.slice(0, t.replaces))
    for (const m of masked.matchAll(/(?<!\*)\*(?!\*)|(?<![\d.][eE])-(?![>=])/g)) {
      const from = start + m.index!
      decorations.push(Decoration.inline(from, from + 1, { class: "np-glyph", "data-glyph": m[0] === "*" ? "×" : "−" }))
    }
    return decorations
  }
  decorations.push(Decoration.inline(start, start + t.replaces, { class: "np-raw-hidden" }))
  decorations.push(
    Decoration.widget(start, (view, getPos) => widget(view, t, getPos), {
      side: -1,
      key: `t:${index}:${t.replaces}:${t.numbers.map((n) => n.start).join(",")}:${t.mathml}`,
      ignoreSelection: true,
    }),
  )
  return decorations
}

interface TypesetState {
  decorations: DecorationSet
  caretFromLine: number
  caretToLine: number
  caretPos: number // -1 if non-empty selection
  mathRef: unknown
  fenced: Set<number>
  fencedKey: string
  composing: boolean
  sourceLine: number | null
  mode: "rendered" | "source"
}

function lineIndexAt(doc: PMNode, pos: number): number {
  if (doc.childCount === 0) return -1
  return doc.resolve(Math.min(Math.max(pos, 0), doc.content.size)).index(0)
}

/**
 * This paragraph's decorations only. `find(pos, end)` also returns decorations
 * that merely touch the range — the previous line's node decoration ends at
 * `pos` and the next one's starts at `end` — and dropping those made the
 * neighbouring lines lose their notation styling and jump on every keystroke.
 */
function ownDecorations(set: DecorationSet, pos: number, node: PMNode): Decoration[] {
  const end = pos + node.nodeSize
  // Its node decoration spans exactly [pos, end]; everything else sits inside.
  return set.find(pos, end).filter((d) => (d.from === pos && d.to === end) || (d.from > pos && d.to < end))
}

function forEachParagraph(
  doc: PMNode,
  indices: Set<number>,
  visit: (node: PMNode, pos: number, index: number) => void,
) {
  doc.forEach((node, pos, index) => {
    if (indices.has(index)) visit(node, pos, index)
  })
}

function fullBuild(state: EditorState, composing = false, sourceLine: number | null = null): TypesetState {
  const mode = notebookView(state)
  if (mode === "source") {
    return {
      decorations: DecorationSet.empty,
      caretFromLine: -1,
      caretToLine: -1,
      caretPos: -1,
      mathRef: null,
      fenced: new Set(),
      fencedKey: "",
      composing,
      sourceLine: null,
      mode,
    }
  }
  const math = mathPluginKey.getState(state)
  const rawVars = math?.variables ?? {}
  const variables = new Set(Object.keys(rawVars))
  const functions = new Set(Object.keys(math?.functions ?? {}))
  const lines = docLines(state.doc)
  const fenced = fencedLines(lines)
  const fencedKey = lines.map((l, i) => (/^\s*```/.test(l) ? `${i}:${l.trim()}` : "")).join("|")
  const { from, to } = state.selection
  const caretFromLine = lineIndexAt(state.doc, from)
  const caretToLine = lineIndexAt(state.doc, to)
  const activeSourceLine =
    sourceLine !== null && sourceLine === caretFromLine && sourceLine === caretToLine ? sourceLine : null
  const ctx: LineCtx = { state, rawVars, variables, functions, composing, sourceLine: activeSourceLine }
  const decorations: Decoration[] = []
  state.doc.forEach((node, pos, index) => {
    if (fenced.has(index)) return
    decorations.push(...decorationsForLine(ctx, node, pos, index))
  })
  return {
    decorations: DecorationSet.create(state.doc, decorations),
    caretFromLine,
    caretToLine,
    caretPos: state.selection.empty ? from : -1,
    mathRef: mathPluginKey.getState(state),
    fenced,
    fencedKey,
    composing,
    sourceLine: activeSourceLine,
    mode,
  }
}

export const TypesetExtension = Extension.create({
  name: "mathpad-typeset",
  // After the math plugin (reads its variables).
  priority: 1040,

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: typesetPluginKey,
        state: {
          init: (_config, state) => fullBuild(state),
          apply: (tr, prev, oldState, newState): TypesetState => {
            const typesetMeta = tr.getMeta(typesetPluginKey)
            const composing = typesetMeta?.composing ?? prev.composing
            // Source mode draws nothing: skip every build cheaply, and rebuild
            // the current state from scratch when the notebook switches back —
            // no stale mapped decorations survive the round trip.
            const mode = notebookView(newState)
            if (mode === "source") {
              // Composition boundaries still apply in Source: a composition begun
              // in Rendered and ended here must not wedge `composing` on, or the
              // live projection stays suppressed after switching back.
              if (prev.mode === "source") return prev.composing === composing ? prev : { ...prev, composing }
              return { ...prev, decorations: DecorationSet.empty, mode, composing, sourceLine: null }
            }
            if (prev.mode === "source" || notebookFractions(oldState) !== notebookFractions(newState))
              return fullBuild(newState, composing)

            const { from: selFrom, to: selTo } = newState.selection
            const newFromLine = lineIndexAt(newState.doc, selFrom)
            const newToLine = lineIndexAt(newState.doc, selTo)
            let nextSourceLine: number | null = prev.sourceLine
            if (typesetMeta?.toggleSourceLine !== undefined) {
              const target = typesetMeta.toggleSourceLine as number
              nextSourceLine = prev.sourceLine === target ? null : target
            } else if (tr.docChanged && newState.doc.childCount !== oldState.doc.childCount) {
              nextSourceLine = null
            }
            if (nextSourceLine !== null && (newFromLine !== nextSourceLine || newToLine !== nextSourceLine)) {
              nextSourceLine = null
            }

            // What matters here is the variable/function scope, not the math plugin's
            // container object (a fresh one is spread on every keystroke).
            const mathBefore = mathPluginKey.getState(oldState)
            const mathAfter = mathPluginKey.getState(newState)
            const mathChanged =
              mathBefore?.variables !== mathAfter?.variables || mathBefore?.functions !== mathAfter?.functions

            if (!tr.docChanged && !mathChanged && !typesetMeta && !tr.selectionSet) return prev

            const buildCtx = (state: EditorState): LineCtx => {
              const math = mathPluginKey.getState(state)
              const rawVars = math?.variables ?? {}
              return {
                state,
                rawVars,
                variables: new Set(Object.keys(rawVars)),
                functions: new Set(Object.keys(math?.functions ?? {})),
                composing,
                sourceLine: nextSourceLine,
              }
            }

            // Selection-only move or per-line source toggle: refresh only affected lines.
            if (!tr.docChanged && !mathChanged && (!typesetMeta || typesetMeta.toggleSourceLine !== undefined)) {
              const caretPos = newState.selection.empty ? selFrom : -1
              const sourceToggled = nextSourceLine !== prev.sourceLine
              const caretLineShift = newFromLine !== prev.caretFromLine || newToLine !== prev.caretToLine
              const caretMovesWithinLine =
                !oldState.selection.eq(newState.selection) &&
                newFromLine === prev.caretFromLine &&
                newToLine === prev.caretToLine &&
                prev.caretFromLine !== -1
              if (!sourceToggled && !caretLineShift && !caretMovesWithinLine) {
                return { ...prev, caretPos }
              }
              const indices = new Set<number>()
              const maxLine = newState.doc.childCount - 1
              const addRange = (a: number, b: number) => {
                if (a < 0 || b < 0) return
                for (let i = Math.max(0, Math.min(a, b)); i <= Math.min(maxLine, Math.max(a, b)); i++) indices.add(i)
              }
              if (!caretMovesWithinLine) addRange(prev.caretFromLine, prev.caretToLine)
              addRange(newFromLine, newToLine)
              if (caretMovesWithinLine || sourceToggled) indices.add(newFromLine)
              if (prev.sourceLine !== null && prev.sourceLine <= maxLine) indices.add(prev.sourceLine)
              if (nextSourceLine !== null && nextSourceLine <= maxLine) indices.add(nextSourceLine)

              const ctx = buildCtx(newState)
              let decorations = prev.decorations
              const removal: Decoration[] = []
              const addition: { node: PMNode; pos: number; index: number }[] = []
              forEachParagraph(newState.doc, indices, (node, pos, index) => {
                removal.push(...ownDecorations(decorations, pos, node))
                addition.push({ node, pos, index })
              })
              if (removal.length) decorations = decorations.remove(removal)
              for (const { node, pos, index } of addition) {
                const fresh = prev.fenced.has(index) ? [] : decorationsForLine(ctx, node, pos, index)
                if (fresh.length) decorations = decorations.add(newState.doc, fresh)
              }
              return {
                ...prev,
                decorations,
                caretFromLine: newFromLine,
                caretToLine: newToLine,
                caretPos,
                composing,
                sourceLine: nextSourceLine,
              }
            }

            if (!tr.docChanged && !mathChanged && typesetMeta?.composing !== undefined) {
              // Only rebuild the caret line on IME compositionstart/compositionend
              // rather than rebuilding the entire document synchronously mid-composition.
              const indices = new Set<number>()
              if (newFromLine >= 0) indices.add(newFromLine)
              if (prev.caretFromLine >= 0) indices.add(prev.caretFromLine)
              let decorations = prev.decorations
              const ctx = buildCtx(newState)
              const removal: Decoration[] = []
              const addition: { node: PMNode; pos: number; index: number }[] = []
              forEachParagraph(newState.doc, indices, (node, pos, index) => {
                removal.push(...ownDecorations(decorations, pos, node))
                addition.push({ node, pos, index })
              })
              if (removal.length) decorations = decorations.remove(removal)
              for (const { node, pos, index } of addition) {
                const fresh = prev.fenced.has(index) ? [] : decorationsForLine(ctx, node, pos, index)
                if (fresh.length) decorations = decorations.add(newState.doc, fresh)
              }
              return {
                ...prev,
                decorations,
                caretFromLine: newFromLine,
                caretToLine: newToLine,
                caretPos: newState.selection.empty ? selFrom : -1,
                composing,
                sourceLine: nextSourceLine,
              }
            }

            if (tr.docChanged && !mathChanged && !typesetMeta) {
              const lines = docLines(newState.doc)
              const fencedKey = lines.map((l, i) => (/^\s*```/.test(l) ? `${i}:${l.trim()}` : "")).join("|")
              if (fencedKey !== prev.fencedKey) return fullBuild(newState, composing, nextSourceLine) // fence structure changed

              let decorations = prev.decorations.map(tr.mapping, tr.doc)
              // Paragraphs overlapping any changed step range (in new-doc coords).
              const touched: [number, number][] = []
              for (const step of tr.steps) {
                step.getMap().forEach((_os, _oe, ns, ne) => touched.push([ns, Math.max(ne, ns + 1)]))
              }
              if (!touched.length) return { ...prev, decorations, sourceLine: nextSourceLine }
              const indices = new Set<number>()
              newState.doc.forEach((node, pos, index) => {
                const end = pos + node.nodeSize
                for (const [ts, te] of touched) {
                  if (ts <= end && te >= pos) {
                    indices.add(index)
                    break
                  }
                }
              })
              // Caret line may differ post-edit (e.g. typing `=>` changes kinds).
              if (newFromLine >= 0) indices.add(newFromLine)
              // Lines vacated by the previous selection always re-typeset.
              const maxLine = newState.doc.childCount - 1
              if (prev.caretFromLine >= 0 && prev.caretToLine >= 0) {
                for (
                  let i = Math.max(0, Math.min(prev.caretFromLine, prev.caretToLine));
                  i <= Math.min(maxLine, Math.max(prev.caretFromLine, prev.caretToLine));
                  i++
                )
                  indices.add(i)
              }
              if (prev.sourceLine !== null && prev.sourceLine <= maxLine) indices.add(prev.sourceLine)

              const ctx = buildCtx(newState)
              const removal: Decoration[] = []
              const addition: { node: PMNode; pos: number; index: number }[] = []
              forEachParagraph(newState.doc, indices, (node, pos, index) => {
                removal.push(...ownDecorations(decorations, pos, node))
                addition.push({ node, pos, index })
              })
              if (removal.length) decorations = decorations.remove(removal)
              const fenced = fencedLines(lines)
              for (const { node, pos, index } of addition) {
                const fresh = fenced.has(index) ? [] : decorationsForLine(ctx, node, pos, index)
                if (fresh.length) decorations = decorations.add(newState.doc, fresh)
              }
              return {
                decorations,
                caretFromLine: newFromLine,
                caretToLine: newToLine,
                caretPos: newState.selection.empty ? selFrom : -1,
                mathRef: mathPluginKey.getState(newState),
                fenced,
                fencedKey,
                composing,
                sourceLine: nextSourceLine,
                mode,
              }
            }

            return fullBuild(newState, composing, nextSourceLine)
          },
        },
        view(editorView) {
          // The overlay caret/selection is pure paint over real token geometry:
          // measure and position it only after the editor DOM has settled, never
          // in the decoration build. At most one projected line exists per editor.
          // Inert transactions — evaluation results, menu state, blur — change
          // neither the widget nor the selection, and cost no layout reads at all.
          let observed: Element | null = null
          let widget: HTMLElement | null = null
          let anchor = -1
          let head = -1
          let force = true
          const observer = new ResizeObserver(() => {
            force = true
            repaint()
          })
          const repaint = () => {
            if (editorView.isDestroyed) return
            // The widget survives inert transactions: only scan the editor DOM
            // once it is actually gone.
            if (!widget?.isConnected) {
              widget = editorView.dom.querySelector<HTMLElement>(".np-active-notation")
              const math = widget?.querySelector("math") ?? null
              if (math !== observed) {
                observed = math
                observer.disconnect()
                if (math) observer.observe(math)
              }
              force = true
            }
            const sel = editorView.state.selection
            if (widget && (force || sel.anchor !== anchor || sel.head !== head)) {
              positionActiveInk(widget)
            }
            anchor = sel.anchor
            head = sel.head
            force = false
          }
          const raf = requestAnimationFrame(repaint)
          document.fonts?.ready
            .then(() => {
              force = true
              repaint()
            })
            .catch(() => {})
          return {
            update() {
              repaint()
            },
            destroy() {
              cancelAnimationFrame(raf)
              observer.disconnect()
            },
          }
        },
        props: {
          decorations(state) {
            if (notebookView(state) === "source") return DecorationSet.empty
            return (typesetPluginKey.getState(state) as TypesetState | undefined)?.decorations ?? DecorationSet.empty
          },
          handleDOMEvents: {
            // A click in the empty space beside a typeset line: its source text
            // is hidden, so the browser would put the caret at the very start.
            // Past the end of what's drawn means the end of the line.
            mousedown(view, event) {
              if (event.button !== 0 || event.shiftKey || event.detail > 1) return false
              const line = event.target as HTMLElement
              if (line.parentElement !== view.dom || !line.classList.contains("np-line-math")) return false
              const drawn = [...line.children].filter((el) => {
                if (
                  el.classList.contains("np-raw-hidden") ||
                  el.classList.contains("np-notation-source") ||
                  el.classList.contains("np-line-source-toggle") ||
                  el.matches("br, img")
                )
                  return false
                const r = el.getBoundingClientRect()
                return r.width > 0 && r.height > 0
              })
              if (!drawn.length) return false
              const right = Math.max(...drawn.map((el) => el.getBoundingClientRect().right))
              const left = Math.min(...drawn.map((el) => el.getBoundingClientRect().left))
              const at = view.posAtDOM(line, 0)
              const node = view.state.doc.resolve(at).parent
              let target: number
              if (event.clientX >= right) target = at + node.content.size
              else if (event.clientX <= left) target = at
              else return false
              event.preventDefault()
              view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, target)))
              view.focus()
              return true
            },
            // While an IME composition is in flight the projection would lie
            // about text that doesn't exist yet — the line edits as raw source
            // until the composition commits. No keys are ever intercepted.
            compositionstart: (view) => {
              view.dispatch(view.state.tr.setMeta(typesetPluginKey, { composing: true }))
              return false
            },
            compositionend: (view) => {
              view.dispatch(view.state.tr.setMeta(typesetPluginKey, { composing: false }))
              return false
            },
          },
          handleKeyDown(view, event) {
            const vertical = event.key === "ArrowUp" || event.key === "ArrowDown"
            const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight"
            const deleting = event.key === "Backspace" || event.key === "Delete"
            if (!vertical && !horizontal && !deleting) return false
            if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false
            // Never steal the suggestion popup's vertical keys: it lives in a
            // portal, but this editor owns it while aria-controls points at the
            // list. Horizontal arrows are not the popup's.
            if (vertical && view.dom.getAttribute("aria-controls")) return false
            if (event.isComposing || view.composing) return false
            const { selection, doc } = view.state
            const $pos = selection.$from
            if ($pos.depth < 1 || !$pos.sameParent(selection.$to)) return false
            // The projection of the selection's own paragraph — never another line's.
            const node = view.nodeDOM($pos.before(1))
            const projection = node instanceof Element ? node.querySelector<HTMLElement>(".np-active-notation") : null
            if (!projection) return false
            const lineStart = $pos.start(1)
            if (deleting) {
              if (!selection.empty) return false
              const action = callStructureDeleteTarget(
                projection,
                $pos.parent.textContent,
                selection.from - lineStart,
                event.key === "Backspace" ? -1 : 1,
              )
              if (!action) return false
              if (action.kind === "select") {
                view.dispatch(
                  view.state.tr
                    .setSelection(TextSelection.create(doc, lineStart + action.from, lineStart + action.to))
                    .scrollIntoView(),
                )
              } else {
                const tr = view.state.tr.insertText(action.text, lineStart + action.from, lineStart + action.to)
                tr.setSelection(TextSelection.create(tr.doc, lineStart + action.caret)).scrollIntoView()
                view.dispatch(tr)
              }
              return true
            }
            if (vertical) {
              if (!selection.empty) return false
              const caret = selection.from - lineStart
              const target = verticalSlotTarget(projection, caret, event.key === "ArrowUp" ? "up" : "down")
              if (target === null) return false
              const at = Math.min(lineStart + target, doc.content.size)
              view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, at)).scrollIntoView())
              return true
            }
            const target = horizontalSlotTarget(
              projection,
              $pos.parent.textContent,
              selection.from - lineStart,
              selection.to - lineStart,
              event.key === "ArrowLeft" ? -1 : 1,
            )
            if (!target) return false
            view.dispatch(
              view.state.tr
                .setSelection(TextSelection.create(doc, lineStart + target.from, lineStart + target.to))
                .scrollIntoView(),
            )
            return true
          },
        },
      }),
    ]
  },
})

/**
 * The `=>` and the whitespace typed before it. However many spaces the source
 * has (none, one, three), the gap drawn before the arrow is one fixed width —
 * the same width as the gaps after it — so every answer line reads alike.
 */
function pushArrowDecorations(decorations: Decoration[], text: string, start: number) {
  const arrow = answerArrowIndex(text)
  if (arrow === -1) return
  let gap = arrow
  while (gap > 0 && (text[gap - 1] === " " || text[gap - 1] === "\t")) gap--
  if (gap < arrow) decorations.push(Decoration.inline(start + gap, start + arrow, { class: "np-arrow-gap" }))
  decorations.push(Decoration.inline(start + arrow, start + arrow + 2, { class: "np-result-arrow" }))
}
