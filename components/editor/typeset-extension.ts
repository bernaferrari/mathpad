import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import { fencedLines } from "@/lib/notebook/diagrams"
import { lineKind } from "@/lib/notebook/lines"
import { getNumberStyle } from "@/lib/notebook/locale"
import { typesetLine, type TypesetLine } from "@/lib/notebook/mathml"
import { registerSourcePosition } from "./source-position"
import { docLines, mathPluginKey } from "./math-extension"

/*
 * Live notation: lines you aren't editing read as typeset math (fractions,
 * radicals, superscripts, Greek), built from the engine's parse tree. The
 * line with the caret shows exactly what you typed. Numbers stay draggable.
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

function cachedTypeset(line: string, variables: Set<string>): TypesetLine | null {
  const decimal = getNumberStyle().decimal
  // A variable can shadow a unit name, so the names in play are part of the key.
  const names = [...new Set(line.match(/\b[a-zA-Z_]\w*\b/g) ?? [])].filter((n) => variables.has(n)).join(",")
  const key = `${decimal}|${names}|${line}`
  if (cache.has(key)) return cache.get(key)!
  const out = typesetLine(line, { decimal, variables })
  if (cache.size > 800) cache.delete(cache.keys().next().value!)
  cache.set(key, out)
  return out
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
    // Clicking the notation edits the line, caret at the end of what was typed.
    const at = getPos()
    if (at === undefined) return
    const end = at + t.replaces
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, Math.min(end, view.state.doc.content.size))))
    view.focus()
  })
  return span
}

function build(state: EditorState): DecorationSet {
  if (!enabled) return DecorationSet.empty
  const math = mathPluginKey.getState(state)
  const variables = new Set(Object.keys(math?.variables ?? {}))
  const lines = docLines(state.doc)
  const fenced = fencedLines(lines)
  const { from: selFrom, to: selTo } = state.selection
  const decorations: Decoration[] = []

  state.doc.forEach((node, pos, index) => {
    const text = node.textContent
    if (fenced.has(index) || lineKind(text) !== "math") return
    const start = pos + 1
    const end = pos + node.nodeSize - 1
    if (selTo >= start && selFrom <= end) return // the line being edited stays as typed
    const t = cachedTypeset(text, variables)
    if (!t) return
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
