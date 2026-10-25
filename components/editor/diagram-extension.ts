import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import { evaluateExpression } from "@/lib/calculator"
import { findFences, interpolate, type Fence } from "@/lib/notebook/diagrams"
import { friendlyError } from "@/lib/notebook/format"
import { delocalize } from "@/lib/notebook/locale"
import { docLines, mathPluginKey } from "./math-extension"

/*
 * Diagrams, rendered by Pele (https://pele.run): ```mermaid fences become
 * themed SVG. Like Obsidian's live preview, the diagram replaces its source
 * until the caret enters the block; then the source shows with a live preview.
 *
 * Safety: Pele escapes diagram text and filters links/styles. We never pass
 * icon or math markup, show errors as text, keep options out of authors'
 * hands, and turn images off so a shared notebook can't make the browser
 * fetch anything.
 */

type Pele = typeof import("pele/lazy")

let pele: Pele | null = null
let loading: Promise<Pele> | null = null
/** Pele is ~230 kB: only loaded once a notebook actually has a diagram. */
function loadPele() {
  loading ??= import("pele/lazy").then((m) => (pele = m))
  return loading
}

interface Rendered {
  svg?: string
  width?: number
  error?: string
}

const cache = new Map<string, Rendered>()
const CACHE_LIMIT = 120
let idCounter = 0

function remember(key: string, r: Rendered) {
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!)
  cache.set(key, r)
}

async function renderDiagram(source: string, maxWidth: number, fontFamily: string): Promise<Rendered> {
  const p = await loadPele()
  try {
    const r = await p.renderAsync(source, {
      images: false,
      linkRel: "noopener nofollow",
      maxWidth,
      fontFamily,
      idPrefix: `np-d${++idCounter}-`,
    })
    return { svg: r.svg, width: r.width }
  } catch (error) {
    if (error instanceof p.PeleError) return { error: error.message }
    return { error: "This diagram couldn’t be drawn" }
  }
}

function paint(el: HTMLElement, r: Rendered, maxWidth: number) {
  const canvas = el.querySelector<HTMLElement>(".np-diagram-canvas")!
  if (r.svg) {
    canvas.innerHTML = r.svg // Pele's output: escaped text, no scripts, images disabled
    canvas.classList.remove("np-diagram-error")
    if (pele && (r.width ?? 0) > maxWidth) pele.enableZoom(canvas)
  } else {
    canvas.textContent = r.error ?? "" // error text can quote the diagram: text only
    canvas.classList.add("np-diagram-error")
  }
  el.removeAttribute("aria-busy")
}

function diagramEl(
  view: EditorView,
  source: string,
  problems: { expr: string; message: string }[],
  editable: { line: number } | null,
) {
  const el = document.createElement("div")
  el.className = editable ? "np-diagram np-diagram-preview" : "np-diagram"
  el.contentEditable = "false"
  el.setAttribute("aria-busy", "true")
  const canvas = document.createElement("div")
  canvas.className = "np-diagram-canvas"
  canvas.textContent = "Drawing…"
  el.appendChild(canvas)

  for (const p of problems) {
    const note = document.createElement("div")
    note.className = "np-diagram-problem"
    note.textContent = `\${${p.expr}}: ${friendlyError(p.message).title}`
    el.appendChild(note)
  }

  // Click (or Enter) on a rendered diagram opens its source for editing.
  if (!editable) {
    el.tabIndex = 0
    el.setAttribute("role", "button")
    el.setAttribute("aria-label", "Diagram — press Enter to edit its source")
    const reveal = () => {
      const target = findLineStart(view, firstSourceLine(view, el))
      if (target === null) return
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, target)))
      view.focus()
    }
    el.addEventListener("mousedown", (e) => {
      if ((e.target as HTMLElement).closest("button, a")) return // zoom controls, links
      e.preventDefault()
    })
    el.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("button, a")) return
      reveal()
    })
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault()
        reveal()
      }
    })
  }

  // A missing value is the whole story — don't add Mermaid's parse error on top.
  if (problems.length > 0) {
    canvas.remove()
    el.removeAttribute("aria-busy")
    return el
  }

  const maxWidth = Math.max(240, Math.floor(view.dom.clientWidth / 40) * 40)
  const fontFamily = getComputedStyle(view.dom.ownerDocument.body).fontFamily
  const key = `${source}|${maxWidth}`
  const hit = cache.get(key)
  if (hit) paint(el, hit, maxWidth)
  else
    void renderDiagram(source, maxWidth, fontFamily).then((r) => {
      remember(key, r)
      paint(el, r, maxWidth)
    })
  return el
}

/** The diagram widget sits just before its fence; find that fence's first source line. */
function firstSourceLine(view: EditorView, el: HTMLElement): number {
  const pos = view.posAtDOM(el, 0)
  return view.state.doc.resolve(Math.min(pos, view.state.doc.content.size)).index(0) + 1
}

function findLineStart(view: EditorView, lineIndex: number): number | null {
  let found: number | null = null
  view.state.doc.forEach((node, offset, index) => {
    if (index === lineIndex) found = offset + 1
  })
  return found
}

function build(state: EditorState): DecorationSet {
  const lines = docLines(state.doc)
  const fences = findFences(lines)
  if (fences.length === 0) return DecorationSet.empty

  const starts: number[] = []
  state.doc.forEach((node, offset) => starts.push(offset))
  const lineEnd = (i: number) => starts[i] + state.doc.child(i).nodeSize

  const math = mathPluginKey.getState(state)
  const caret = state.selection.from
  const decorations: Decoration[] = []

  for (const fence of fences) {
    const from = starts[fence.start]
    const to = lineEnd(fence.end)
    const editing = caret >= from && caret <= to - 1
    const scope = (math?.cache?.varSnapshots[fence.start - 1] ?? {}) as Record<string, unknown>
    const { source, problems } = interpolate(fence.source, (expr) => {
      const r = evaluateExpression(delocalize(expr), scope as any, false, math?.functions)
      return r.type === "error" ? { error: String(r.value) } : { value: r.value }
    })

    for (let i = fence.start; i <= fence.end; i++) {
      const isFence = i === fence.start || (i === fence.end && fence.closed)
      const cls = !editing && fence.closed ? "np-fence-hidden" : isFence ? "np-fence-mark" : "np-fence-line"
      decorations.push(Decoration.node(starts[i], lineEnd(i), { class: cls }))
    }

    const widget = (v: EditorView) => diagramEl(v, source, problems, editing || !fence.closed ? { line: fence.start } : null)
    const key = `d:${editing || !fence.closed ? "edit" : "view"}:${source}:${problems.map((p) => p.expr).join(",")}`
    decorations.push(
      editing || !fence.closed
        ? // After the fence, between lines — inside the dimmed ``` line it would fade too.
          Decoration.widget(to, widget, { side: -1, key, ignoreSelection: true })
        : Decoration.widget(from, widget, { side: -1, key, ignoreSelection: true }),
    )
  }
  return DecorationSet.create(state.doc, decorations)
}

export const diagramPluginKey = new PluginKey("mathpad-diagram")

export const DiagramExtension = Extension.create({
  name: "mathpad-diagram",
  // After the math plugin: diagrams read its values for ${…}.
  priority: 1050,

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: diagramPluginKey,
        props: { decorations: build },
      }),
    ]
  },
})

export type { Fence }
