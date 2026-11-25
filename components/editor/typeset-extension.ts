import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import { codeMask } from "@/lib/math/source"
import { fencedLines } from "@/lib/notebook/diagrams"
import { formatValue } from "@/lib/notebook/format"
import { answerArrowIndex, lineKind } from "@/lib/notebook/lines"
import { getNumberStyle } from "@/lib/notebook/locale"
import { typesetLine, type TypesetLine } from "@/lib/notebook/mathml"
import { registerSourcePosition } from "./source-position"
import { docLines, mathPluginKey } from "./math-extension"

/*
 * Live notation: lines you aren't editing read as typeset math (fractions,
 * radicals, superscripts, Greek), built from the engine's parse tree. The
 * line with the caret shows exactly what you typed. Numbers stay draggable,
 * and clicking anywhere on typeset math places the caret right at that token
 * on the first click. Note lines also interpolate `${variable}` tokens with
 * live values when the caret is elsewhere.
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
    // Leaf token hit directly (e.g. a variable, operator, unit, numerator, denominator).
    if (e.detail >= 2) return { from: hitSpan[0], to: hitSpan[1] }
    const rect = hit.getBoundingClientRect()
    const ratio = rect.width > 0 ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) : 0.5
    const pos = Math.round(hitSpan[0] + ratio * (hitSpan[1] - hitSpan[0]))
    return { from: pos, to: pos }
  }

  // Clicked container space (e.g. padding around a fraction or between tokens):
  // find the nearest leaf token in 2D space so numerators and denominators resolve accurately.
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
    // Slightly weight vertical distance so clicks on a fraction's numerator don't snap to the denominator.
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
  // Our own markup from escaped text; numbers become draggable at their source position.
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

const INTERP_RE = /\$\{([a-zA-Z_]\w*)\}/g

function build(state: EditorState): DecorationSet {
  const math = mathPluginKey.getState(state)
  const rawVars = math?.variables ?? {}
  const variables = new Set(Object.keys(rawVars))
  const functions = new Set(Object.keys(math?.functions ?? {}))
  const lines = docLines(state.doc)
  const fenced = fencedLines(lines)
  const { from: selFrom, to: selTo } = state.selection
  const decorations: Decoration[] = []

  state.doc.forEach((node, pos, index) => {
    if (fenced.has(index)) return
    const text = node.textContent
    const kind = lineKind(text)
    const start = pos + 1
    const end = pos + node.nodeSize - 1
    const onCaretLine = selTo >= start && selFrom <= end

    // Live `${variable}` interpolation in plain notes.
    if (kind === "note" && text.includes("${")) {
      for (const m of text.matchAll(INTERP_RE)) {
        const name = m[1]
        if (!Object.hasOwn(rawVars, name)) continue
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
      return
    }

    if (!enabled || kind !== "math") return
    const t = cachedTypeset(text, variables, functions)
    if (!t) return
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
      return
    }
    decorations.push(Decoration.inline(start, start + t.replaces, { class: "np-raw-hidden" }))
    decorations.push(
      Decoration.widget(start, (view, getPos) => widget(view, t, getPos), {
        side: -1,
        key: `t:${index}:${t.replaces}:${t.numbers.map((n) => n.start).join(",")}:${t.mathml}`,
        ignoreSelection: true,
      }),
    )
  })
  return DecorationSet.create(state.doc, decorations)
}

export const TypesetExtension = Extension.create({
  name: "mathpad-typeset",
  // After the math plugin (reads its variables).
  priority: 1040,

  addProseMirrorPlugins() {
    return [new Plugin({ key: typesetPluginKey, props: { decorations: build } })]
  },
})
