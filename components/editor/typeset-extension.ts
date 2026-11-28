import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import type { Node as PMNode } from "@tiptap/pm/model"
import { codeMask } from "@/lib/math/source"
import { fencedLines } from "@/lib/notebook/diagrams"
import { formatValue } from "@/lib/notebook/format"
import { answerArrowIndex, lineKind, findInlineMath } from "@/lib/notebook/lines"
import { getNumberStyle } from "@/lib/notebook/locale"
import { typesetLine, typesetInlineMath, type TypesetLine } from "@/lib/notebook/mathml"
import { registerSourcePosition } from "./source-position"
import { docLines, mathPluginKey } from "./math-extension"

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

const PREF_KEY = "mathpad.typeset"
let enabled = true
try { if (typeof window !== "undefined") enabled = localStorage.getItem(PREF_KEY) !== "off" }
catch { /* Notation remains available when browser storage is blocked. */ }

export function typesetEnabled() {
  return enabled
}

export const typesetPluginKey = new PluginKey("mathpad-typeset")

/** Switch between notation and plain text; re-renders the editor. */
export function setTypeset(view: EditorView, on: boolean) {
  enabled = on
  try { localStorage.setItem(PREF_KEY, on ? "on" : "off") } catch { /* Session preference. */ }
  view.dispatch(view.state.tr.setMeta(typesetPluginKey, { on }))
}

const cache = new Map<string, TypesetLine | null>()

function cachedTypeset(line: string, variables: Set<string>, functions: Set<string>): TypesetLine | null {
  const decimal = getNumberStyle().decimal
  // A variable can shadow a unit name, and functions/variables carry ink styling.
  const idents = [...new Set(line.match(/\b[a-zA-Z_]\w*\b/g) ?? [])]
  const vNames = idents.filter((n) => variables.has(n)).join(",")
  const fNames = idents.filter((n) => functions.has(n) || functions.has(n.toLowerCase())).join(",")
  const key = `${decimal}|${vNames}|${fNames}|${line}`
  if (cache.has(key)) return cache.get(key)!
  const out = typesetLine(line, { decimal, variables, functions, styleSymbols: true })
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
function clickOffsetInTypeset(
  span: HTMLElement,
  e: MouseEvent,
  t: TypesetLine,
): { from: number; to: number } {
  const hit = (e.target as Element | null)?.closest("[data-np-src], [data-np-k]")
  const hitSpan = hit ? parseSpan(hit, t) : null
  if (hit && hitSpan && !hit.querySelector("[data-np-src], [data-np-k]")) {
    if (e.detail >= 2) return { from: hitSpan[0], to: hitSpan[1] }
    const rect = hit.getBoundingClientRect()
    const ratio = rect.width > 0 ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) : 0.5
    const pos = Math.round(hitSpan[0] + ratio * (hitSpan[1] - hitSpan[0]))
    return { from: pos, to: pos }
  }

  const leaves = [...span.querySelectorAll("[data-np-src], [data-np-k]")].filter(
    (el) => !el.querySelector("[data-np-src], [data-np-k]"),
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
    const pos = Math.round(s[0] + ratio * (s[1] - s[0]))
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
  span.addEventListener("mousedown", (e) => {
    if ((e.target as Element).closest("[data-np-num]")) return // dragging is handled by the math plugin
    e.preventDefault()
    const at = getPos()
    if (at === undefined) return
    const { from, to } = clickOffsetInTypeset(span, e, t)
    const max = view.state.doc.content.size
    const selFrom = Math.min(at + from, max)
    const selTo = Math.min(at + to, max)
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, selFrom, selTo)))
    view.focus()
  })
  return span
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
function inlineMathWidget(
  view: EditorView,
  mathml: string,
  getPos: () => number | undefined,
) {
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
const MD_RE = /\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`/g

interface LineCtx {
  state: EditorState
  rawVars: Record<string, unknown>
  variables: Set<string>
  functions: Set<string>
}

/** Inline Markdown (`**bold**`, `*italic*`, `` `code` ``) within one prose range. */
function markdownDecorations(
  out: Decoration[],
  text: string,
  start: number,
  rangeFrom: number,
  rangeTo: number,
) {
  MD_RE.lastIndex = 0
  const segment = text.slice(rangeFrom, rangeTo)
  for (const m of segment.matchAll(MD_RE)) {
    const full = m[0]
    const inner = m[1] ?? m[2] ?? m[3]
    if (!inner) continue
    const cls = m[1] !== undefined ? "np-note-bold" : m[2] !== undefined ? "np-note-italic" : "np-note-code"
    const openLen = full.startsWith("**") ? 2 : 1
    const abs = start + rangeFrom + m.index!
    // Skip italic matches that are really the inside of a bold match.
    if (m[2] !== undefined && (segment[m.index! - 1] === "*" || segment[m.index! + full.length] === "*")) continue
    out.push(Decoration.inline(abs, abs + openLen, { class: "np-raw-hidden" }))
    out.push(Decoration.inline(abs + full.length - openLen, abs + full.length, { class: "np-raw-hidden" }))
    out.push(Decoration.inline(abs + openLen, abs + full.length - openLen, { class: cls }))
  }
}

/** Decorations for a single paragraph — shared by full builds and incremental refreshes. */
function decorationsForLine(
  ctx: LineCtx,
  node: PMNode,
  pos: number,
  index: number,
): Decoration[] {
  const { state, rawVars, variables, functions } = ctx
  const decorations: Decoration[] = []
  const text = node.textContent
  const kind = lineKind(text)
  const start = pos + 1
  const end = pos + node.nodeSize - 1
  const { from: selFrom, to: selTo } = state.selection
  const onCaretLine = selTo >= start && selFrom <= end

  if (kind === "note") {
    const inlineMath = findInlineMath(text)
    const interp = [...text.matchAll(INTERP_RE)].filter((m) => Object.hasOwn(rawVars, m[1]))

    // `${variable}` interpolation chips.
    for (const m of interp) {
      const name = m[1]
      const from = start + m.index!
      const to = from + m[0].length
      if (onCaretLine) {
        decorations.push(Decoration.inline(from, to, { class: "np-var" }))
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
            key: `im:${index}:${span.from}:${span.expr}`,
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
      let cursor = 0
      for (const [efrom, eto] of excluded) {
        if (efrom > cursor) markdownDecorations(decorations, text, start, cursor, efrom)
        cursor = Math.max(cursor, eto)
      }
      if (cursor < text.length) markdownDecorations(decorations, text, start, cursor, text.length)
    }
    return decorations
  }

  if (!enabled || kind !== "math") return decorations
  const t = cachedTypeset(text, variables, functions)
  if (!t) return decorations
  const hasFraction = t.mathml.includes("<mfrac")
  decorations.push(
    Decoration.node(pos, pos + node.nodeSize, {
      class: hasFraction ? "np-line-math np-line-frac" : "np-line-math",
    }),
  )
  const caret = state.selection.empty ? selFrom : -1
  const arrow = answerArrowIndex(text)
  if (arrow !== -1 && (caret < start + arrow || caret > start + arrow + 2)) {
    decorations.push(
      Decoration.inline(start + arrow, start + arrow + 2, { class: "np-glyph", "data-glyph": "⇒" }),
    )
  }
  if (onCaretLine) {
    for (const m of codeMask(text.slice(0, t.replaces)).matchAll(/(?<!\*)\*(?!\*)/g)) {
      const from = start + m.index!
      if (caret === from || caret === from + 1) continue
      decorations.push(Decoration.inline(from, from + 1, { class: "np-glyph", "data-glyph": "×" }))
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
}

function lineIndexAt(doc: PMNode, pos: number): number {
  if (doc.childCount === 0) return -1
  return doc.resolve(Math.min(Math.max(pos, 0), doc.content.size)).index(0)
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

function fullBuild(state: EditorState): TypesetState {
  const math = mathPluginKey.getState(state)
  const rawVars = math?.variables ?? {}
  const variables = new Set(Object.keys(rawVars))
  const functions = new Set(Object.keys(math?.functions ?? {}))
  const lines = docLines(state.doc)
  const fenced = fencedLines(lines)
  const fencedKey = lines.map((l, i) => (l.startsWith("```") ? `${i}` : "")).join("|")
  const ctx: LineCtx = { state, rawVars, variables, functions }
  const decorations: Decoration[] = []
  state.doc.forEach((node, pos, index) => {
    if (fenced.has(index)) return
    decorations.push(...decorationsForLine(ctx, node, pos, index))
  })
  const { from, to } = state.selection
  return {
    decorations: DecorationSet.create(state.doc, decorations),
    caretFromLine: lineIndexAt(state.doc, from),
    caretToLine: lineIndexAt(state.doc, to),
    caretPos: state.selection.empty ? from : -1,
    mathRef: mathPluginKey.getState(state),
    fenced,
    fencedKey,
  }
}

export const TypesetExtension = Extension.create({
  name: "mathpad-typeset",
  // After the math plugin (reads its variables).
  priority: 1040,

  addProseMirrorPlugins() {
    return [new Plugin({
      key: typesetPluginKey,
      state: {
        init: (_config, state) => fullBuild(state),
        apply: (tr, prev, oldState, newState): TypesetState => {
          const typesetMeta = tr.getMeta(typesetPluginKey)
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
            }
          }

          // Selection-only move: refresh just the lines entering/leaving the caret.
          if (!tr.docChanged && !mathChanged && !typesetMeta) {
            const { from, to } = newState.selection
            const newFromLine = lineIndexAt(newState.doc, from)
            const newToLine = lineIndexAt(newState.doc, to)
            const caretPos = newState.selection.empty ? from : -1
            const caretLineShift =
              newFromLine !== prev.caretFromLine || newToLine !== prev.caretToLine
            const caretMovesWithinLine =
              caretPos !== prev.caretPos && newState.selection.empty &&
              newFromLine === prev.caretFromLine && prev.caretFromLine !== -1
            if (!caretLineShift && !caretMovesWithinLine) {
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
            // Caret moves within a line only matter for math lines (× glyph + arrow).
            if (caretMovesWithinLine) indices.add(newFromLine)

            const ctx = buildCtx(newState)
            let decorations = prev.decorations
            const removal: Decoration[] = []
            const addition: { node: PMNode; pos: number; index: number }[] = []
            forEachParagraph(newState.doc, indices, (node, pos, index) => {
              removal.push(...decorations.find(pos, pos + node.nodeSize))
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
            }
          }

          if (tr.docChanged && !mathChanged && !typesetMeta) {
            const lines = docLines(newState.doc)
            const fencedKey = lines.map((l, i) => (l.startsWith("```") ? `${i}` : "")).join("|")
            if (fencedKey !== prev.fencedKey) return fullBuild(newState) // fence structure changed

            let decorations = prev.decorations.map(tr.mapping, tr.doc)
            // Paragraphs overlapping any changed step range (in new-doc coords).
            const touched: [number, number][] = []
            for (const step of tr.steps) {
              step.getMap().forEach((_os, _oe, ns, ne) => touched.push([ns, Math.max(ne, ns + 1)]))
            }
            if (!touched.length) return { ...prev, decorations }
            const indices = new Set<number>()
            newState.doc.forEach((node, pos, index) => {
              const end = pos + node.nodeSize
              for (const [ts, te] of touched) {
                if (ts <= end && te >= pos) { indices.add(index); break }
                }
            })
            // Caret line may differ post-edit (e.g. typing `=>` changes kinds).
            const { from } = newState.selection
            const caretLine = lineIndexAt(newState.doc, from)
            if (caretLine >= 0) indices.add(caretLine)
            // Lines vacated by the previous selection always re-typeset.
            const maxLine = newState.doc.childCount - 1
            if (prev.caretFromLine >= 0 && prev.caretToLine >= 0) {
              for (let i = Math.max(0, Math.min(prev.caretFromLine, prev.caretToLine)); i <= Math.min(maxLine, Math.max(prev.caretFromLine, prev.caretToLine)); i++) indices.add(i)
            }

            const ctx = buildCtx(newState)
            const removal: Decoration[] = []
            const addition: { node: PMNode; pos: number; index: number }[] = []
            forEachParagraph(newState.doc, indices, (node, pos, index) => {
              removal.push(...decorations.find(pos, pos + node.nodeSize))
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
              caretFromLine: caretLine,
              caretToLine: lineIndexAt(newState.doc, newState.selection.to),
              caretPos: newState.selection.empty ? from : -1,
              mathRef: mathPluginKey.getState(newState),
              fenced,
              fencedKey,
            }
          }

          return fullBuild(newState)
        },
      },
      props: {
        decorations(state) {
          return (typesetPluginKey.getState(state) as TypesetState | undefined)?.decorations ?? DecorationSet.empty
        },
      },
    })]
  },
})
