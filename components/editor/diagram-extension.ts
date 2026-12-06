import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import { findFences, interpolate, type Fence } from "@/lib/notebook/diagrams"
import { friendlyError } from "@/lib/notebook/format"
import { docLines, mathPluginKey } from "./math-extension"
import { DiagramRenderer, type RenderedDiagram } from "@/lib/notebook/diagram-renderer"
import { notebookView } from "./notebook-view-mode"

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

const renderer = new DiagramRenderer()
const cache = new Map<string, RenderedDiagram>()
const zoomCleanups = new WeakMap<Node, () => void>()
const CACHE_LIMIT = 120
let idCounter = 0

function remember(key: string, r: RenderedDiagram) {
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!)
  cache.set(key, r)
}

function uniquifySvgIds(svg: string): string {
  const match = svg.match(/id="(np-d\d+-)/)
  if (!match) return svg
  const oldPrefix = match[1]
  const newPrefix = `np-d${++idCounter}-`
  return svg.replaceAll(oldPrefix, newPrefix)
}

function paint(el: HTMLElement, r: RenderedDiagram, maxWidth: number) {
  zoomCleanups.get(el)?.()
  zoomCleanups.delete(el)
  const canvas = el.querySelector<HTMLElement>(".np-diagram-canvas")
  if (!canvas) return
  if (r.svg) {
    canvas.innerHTML = uniquifySvgIds(r.svg) // sanitized Pele SVG: no scripts, links or remote images
    canvas.classList.remove("np-diagram-error")
    if ((r.width ?? 0) > maxWidth) {
      const handle = renderer.enableZoom(canvas)
      if (handle && typeof handle.destroy === "function") {
        zoomCleanups.set(el, () => handle.destroy())
      }
    }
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

  // Clicking the diagram or activating its separate edit button opens its source.
  // Keep the edit control separate from zoom buttons so interactive roles are never nested.
  if (!editable) {
    const reveal = () => {
      const target = findLineStart(view, firstSourceLine(view, el))
      if (target === null) return
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, target)))
      view.focus()
    }
    const edit = document.createElement("button")
    edit.type = "button"
    edit.className = "np-image-edit"
    edit.textContent = "Edit diagram source"
    edit.addEventListener("mousedown", (e) => e.preventDefault())
    edit.addEventListener("click", (e) => {
      e.stopPropagation()
      reveal()
    })
    edit.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault()
        e.stopPropagation()
        reveal()
      }
    })
    el.appendChild(edit)
    el.addEventListener("mousedown", (e) => {
      if ((e.target as HTMLElement).closest("button, a")) return // zoom controls, edit button
      e.preventDefault()
    })
    el.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("button, a")) return
      reveal()
    })
    el.addEventListener("keydown", (e) => {
      // Keep ProseMirror's contenteditable key handlers from swallowing
      // Enter/Space on nested diagram controls (such as Pele zoom buttons).
      if ((e.target as HTMLElement).closest("button, a")) e.stopPropagation()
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
    void renderer.render(source, maxWidth, fontFamily, `np-d${++idCounter}-`).then((r) => {
      if (!r.retryable) remember(key, r)
      if (!el.isConnected) return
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
  view.state.doc.forEach((_node, offset, index) => {
    if (index === lineIndex) found = offset + 1
  })
  return found
}

function build(
  state: EditorState,
  prevInterpolated?: Map<string, { source: string; problems: { expr: string; message: string }[] }>,
): {
  decorations: DecorationSet
  interpolated: Map<string, { source: string; problems: { expr: string; message: string }[] }>
} {
  const lines = docLines(state.doc)
  const fences = findFences(lines)
  const nextInterpolated = new Map<string, { source: string; problems: { expr: string; message: string }[] }>()
  if (fences.length === 0) return { decorations: DecorationSet.empty, interpolated: nextInterpolated }

  const starts: number[] = []
  state.doc.forEach((_node, offset) => starts.push(offset))
  const lineEnd = (i: number) => starts[i] + state.doc.child(i).nodeSize

  const math = mathPluginKey.getState(state)
  const caret = state.selection.from
  const decorations: Decoration[] = []

  for (const fence of fences) {
    const from = starts[fence.start]
    const to = lineEnd(fence.end)
    const editing = caret >= from && caret <= to - 1
    // Reuse the last successful interpolation while the worker is recomputing
    // during typing (including while editing inside a ${expr} fence) so
    // diagrams never flash "Calculating…" on keystrokes.
    const lineKey = `line:${fence.start}`
    const resolved =
      math?.evaluation?.diagrams?.[fence.start] ??
      prevInterpolated?.get(fence.source) ??
      prevInterpolated?.get(lineKey) ??
      interpolate(fence.source, () => ({ error: "Calculating…" }))
    nextInterpolated.set(fence.source, resolved)
    nextInterpolated.set(lineKey, resolved)
    const { source, problems } = resolved

    for (let i = fence.start; i <= fence.end; i++) {
      const isFence = i === fence.start || (i === fence.end && fence.closed)
      const cls = !editing && fence.closed ? "np-fence-hidden" : isFence ? "np-fence-mark" : "np-fence-line"
      decorations.push(Decoration.node(starts[i], lineEnd(i), { class: cls }))
    }

    const widget = (v: EditorView) =>
      diagramEl(v, source, problems, editing || !fence.closed ? { line: fence.start } : null)
    const destroy = (node: Node) => {
      zoomCleanups.get(node)?.()
      zoomCleanups.delete(node)
    }
    const key = `d:${editing || !fence.closed ? "edit" : "view"}:${source}:${problems.map((p) => `${p.expr}:${p.message}`).join(",")}`
    decorations.push(
      editing || !fence.closed
        ? // After the fence, between lines — inside the dimmed ``` line it would fade too.
          Decoration.widget(to, widget, { side: -1, key, ignoreSelection: true, destroy })
        : Decoration.widget(from, widget, { side: -1, key, ignoreSelection: true, destroy }),
    )
  }
  return { decorations: DecorationSet.create(state.doc, decorations), interpolated: nextInterpolated }
}

export const diagramPluginKey = new PluginKey<DiagramState>("mathpad-diagram")

interface DiagramState {
  decorations: DecorationSet
  fences: Fence[]
  /** Comma-joined fence start indices containing the caret — cheap change detector. */
  activeFenceStarts: string
  diagramsRef: unknown
  interpolated: Map<string, { source: string; problems: { expr: string; message: string }[] }>
  mode: "rendered" | "source"
}

function activeFenceStarts(state: EditorState, fences: Fence[], starts: number[]): string {
  const caret = state.selection.from
  const lineEnd = (i: number) => starts[i] + state.doc.child(i).nodeSize
  return fences
    .filter((f) => caret >= starts[f.start] && caret <= lineEnd(f.end) - 1)
    .map((f) => f.start)
    .join(",")
}

function buildState(
  state: EditorState,
  prevInterpolated?: Map<string, { source: string; problems: { expr: string; message: string }[] }>,
): DiagramState {
  const mode = notebookView(state)
  if (mode === "source") {
    // Source mode shows the fence and its contents as literal typed text.
    return {
      decorations: DecorationSet.empty,
      fences: [],
      activeFenceStarts: "",
      diagramsRef: null,
      interpolated: prevInterpolated ?? new Map(),
      mode,
    }
  }
  const lines = docLines(state.doc)
  const fences = findFences(lines)
  const starts: number[] = []
  state.doc.forEach((_node, offset) => starts.push(offset))
  const math = mathPluginKey.getState(state)
  const built = build(state, prevInterpolated)
  return {
    decorations: built.decorations,
    fences,
    activeFenceStarts: fences.length ? activeFenceStarts(state, fences, starts) : "",
    diagramsRef: math?.evaluation?.diagrams,
    interpolated: built.interpolated,
    mode,
  }
}

export const DiagramExtension = Extension.create({
  name: "mathpad-diagram",
  // After the math plugin: diagrams read its values for ${…}.
  priority: 1050,

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: diagramPluginKey,
        state: {
          init: (_config, state) => buildState(state),
          apply: (tr, prev, _oldState, newState): DiagramState => {
            const mode = notebookView(newState)
            if (mode === "source") {
              if (prev.mode === "source") return prev
              return { ...prev, decorations: DecorationSet.empty, mode }
            }
            if (prev.mode === "source") return buildState(newState, prev.interpolated)
            if (!tr.docChanged && !tr.selectionSet) {
              const math = mathPluginKey.getState(newState)
              if (math?.evaluation?.diagrams === prev.diagramsRef) return prev
              return buildState(newState, prev.interpolated) // interpolated values arrived
            }
            // No fences anywhere: nothing can change except a fence being typed.
            if (prev.fences.length === 0 && !tr.docChanged) return prev

            if (!tr.docChanged) {
              // Selection-only move: decorations change only when the caret enters
              // or leaves a fence (switching between source and rendered view).
              const lines = docLines(newState.doc)
              const fences = findFences(lines)
              const starts: number[] = []
              newState.doc.forEach((_node, offset) => starts.push(offset))
              const active = fences.length ? activeFenceStarts(newState, fences, starts) : ""
              const math = mathPluginKey.getState(newState)
              if (active === prev.activeFenceStarts && math?.evaluation?.diagrams === prev.diagramsRef)
                return { ...prev, activeFenceStarts: active }
              return buildState(newState, prev.interpolated)
            }

            return buildState(newState, prev.interpolated)
          },
        },
        props: {
          decorations(state) {
            if (notebookView(state) === "source") return DecorationSet.empty
            return diagramPluginKey.getState(state)?.decorations ?? DecorationSet.empty
          },
        },
      }),
    ]
  },
})

export type { Fence }
