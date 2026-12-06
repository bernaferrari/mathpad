import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import type { Node as PMNode } from "@tiptap/pm/model"
import { fencedLines } from "@/lib/notebook/diagrams"
import { findGreek } from "@/lib/notebook/greek"
import { answerArrowIndex, lineKind } from "@/lib/notebook/lines"
import { notebookView } from "./notebook-view-mode"

/**
 * Show `theta` as θ on lines you aren't editing (plain-text mode, or lines
 * the typesetter can't render). The line with the caret always shows exactly
 * what was typed, so clicking and arrowing through it never jumps.
 *
 * Decorations live in plugin state: selection-only moves only re-decorate the
 * lines entering or leaving the caret, and document edits map decorations
 * forward, re-decorating just the paragraphs that changed.
 */
export const greekPluginKey = new PluginKey<GreekState>("mathpad-greek")

interface GreekState {
  decorations: DecorationSet
  caretFromLine: number
  caretToLine: number
  fenced: Set<number>
  mode: "rendered" | "source"
}

function lineIndexAt(doc: PMNode, pos: number): number {
  if (doc.childCount === 0) return -1
  return doc.resolve(Math.min(Math.max(pos, 0), doc.content.size)).index(0)
}

function decorationsForLine(state: EditorState, node: PMNode, pos: number): Decoration[] {
  const text = node.textContent
  if (lineKind(text) !== "math") return []
  const { from: selFrom, to: selTo } = state.selection
  if (selTo >= pos + 1 && selFrom <= pos + node.nodeSize - 1) return [] // caret line
  const arrow = answerArrowIndex(text)
  const out: Decoration[] = []
  for (const [start, end, glyph] of findGreek(arrow === -1 ? text : text.slice(0, arrow))) {
    const from = pos + 1 + start
    const to = pos + 1 + end
    out.push(Decoration.inline(from, to, { class: "np-greek", "data-glyph": glyph }))
  }
  return out
}

function fullBuild(state: EditorState): GreekState {
  const mode = notebookView(state)
  if (mode === "source") {
    return { decorations: DecorationSet.empty, caretFromLine: -1, caretToLine: -1, fenced: new Set(), mode }
  }
  const lines: string[] = []
  state.doc.forEach((n) => lines.push(n.textContent))
  const fenced = fencedLines(lines)
  const decorations: Decoration[] = []
  state.doc.forEach((node, pos, index) => {
    if (fenced.has(index)) return
    decorations.push(...decorationsForLine(state, node, pos))
  })
  return {
    decorations: DecorationSet.create(state.doc, decorations),
    caretFromLine: lineIndexAt(state.doc, state.selection.from),
    caretToLine: lineIndexAt(state.doc, state.selection.to),
    fenced,
    mode,
  }
}

export const GreekExtension = Extension.create({
  name: "mathpad-greek",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: greekPluginKey,
        state: {
          init: (_config, state) => fullBuild(state),
          apply: (tr, prev, _oldState, newState): GreekState => {
            // Source mode shows exactly what was typed — no Greek glyphs.
            const mode = notebookView(newState)
            if (mode === "source") {
              if (prev.mode === "source") return prev
              return { ...prev, decorations: DecorationSet.empty, mode }
            }
            if (prev.mode === "source") return fullBuild(newState)
            if (!tr.docChanged && !tr.selectionSet) return prev

            if (!tr.docChanged) {
              // Selection-only move: refresh the lines entering/leaving the selection.
              const newFromLine = lineIndexAt(newState.doc, newState.selection.from)
              const newToLine = lineIndexAt(newState.doc, newState.selection.to)
              if (newFromLine === prev.caretFromLine && newToLine === prev.caretToLine)
                return { ...prev, caretFromLine: newFromLine, caretToLine: newToLine }
              const indices = new Set<number>()
              for (
                let i = Math.min(prev.caretFromLine, prev.caretToLine);
                i <= Math.max(prev.caretFromLine, prev.caretToLine);
                i++
              )
                if (i >= 0) indices.add(i)
              for (let i = Math.min(newFromLine, newToLine); i <= Math.max(newFromLine, newToLine); i++)
                if (i >= 0) indices.add(i)
              let decorations = prev.decorations
              const removal: Decoration[] = []
              const addition: { node: PMNode; pos: number; index: number }[] = []
              newState.doc.forEach((node, pos, index) => {
                if (!indices.has(index)) return
                removal.push(...decorations.find(pos, pos + node.nodeSize))
                addition.push({ node, pos, index })
              })
              if (removal.length) decorations = decorations.remove(removal)
              for (const { node, pos, index } of addition) {
                const fresh = prev.fenced.has(index) ? [] : decorationsForLine(newState, node, pos)
                if (fresh.length) decorations = decorations.add(newState.doc, fresh)
              }
              return { decorations, caretFromLine: newFromLine, caretToLine: newToLine, fenced: prev.fenced, mode }
            }

            // Document edit: map forward, re-decorate touched paragraphs only —
            // unless the fence structure changed, which re-shapes everything.
            const lines: string[] = []
            newState.doc.forEach((n) => lines.push(n.textContent))
            const fenced = fencedLines(lines)
            const fenceChanged = fenced.size !== prev.fenced.size || [...fenced].some((i) => !prev.fenced.has(i))
            if (fenceChanged) return fullBuild(newState)

            let decorations = prev.decorations.map(tr.mapping, tr.doc)
            const touched: [number, number][] = []
            for (const step of tr.steps) {
              step.getMap().forEach((_os, _oe, ns, ne) => touched.push([ns, Math.max(ne, ns + 1)]))
            }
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
            const caretFromLine = lineIndexAt(newState.doc, newState.selection.from)
            const caretToLine = lineIndexAt(newState.doc, newState.selection.to)
            for (let i = Math.min(caretFromLine, caretToLine); i <= Math.max(caretFromLine, caretToLine); i++)
              if (i >= 0) indices.add(i)
            if (indices.size === 0) return { decorations, caretFromLine, caretToLine, fenced, mode }

            const removal: Decoration[] = []
            const addition: { node: PMNode; pos: number; index: number }[] = []
            newState.doc.forEach((node, pos, index) => {
              if (!indices.has(index)) return
              removal.push(...decorations.find(pos, pos + node.nodeSize))
              addition.push({ node, pos, index })
            })
            if (removal.length) decorations = decorations.remove(removal)
            for (const { node, pos, index } of addition) {
              const fresh = fenced.has(index) ? [] : decorationsForLine(newState, node, pos)
              if (fresh.length) decorations = decorations.add(newState.doc, fresh)
            }
            return { decorations, caretFromLine, caretToLine, fenced, mode }
          },
        },
        props: {
          decorations(state) {
            if (notebookView(state) === "source") return DecorationSet.empty
            return greekPluginKey.getState(state)?.decorations ?? DecorationSet.empty
          },
        },
      }),
    ]
  },
})
