import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import type { Node as PMNode } from "@tiptap/pm/model"
import { fencedLines } from "@/lib/notebook/diagrams"
import { findGreek } from "@/lib/notebook/greek"
import { answerArrowIndex, lineKind } from "@/lib/notebook/lines"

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
  caretLine: number
  fenced: Set<number>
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
    caretLine: lineIndexAt(state.doc, state.selection.from),
    fenced,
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
            if (!tr.docChanged && !tr.selectionSet) return prev

            if (!tr.docChanged) {
              // Selection-only move: refresh just the lines entering/leaving the caret.
              const newCaretLine = lineIndexAt(newState.doc, newState.selection.from)
              if (newCaretLine === prev.caretLine) return { ...prev, caretLine: newCaretLine }
              const indices = new Set<number>()
              if (prev.caretLine >= 0) indices.add(prev.caretLine)
              if (newCaretLine >= 0) indices.add(newCaretLine)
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
              return { decorations, caretLine: newCaretLine, fenced: prev.fenced }
            }

            // Document edit: map forward, re-decorate touched paragraphs only —
            // unless the fence structure changed, which re-shapes everything.
            const lines: string[] = []
            newState.doc.forEach((n) => lines.push(n.textContent))
            const fenced = fencedLines(lines)
            const fenceChanged =
              fenced.size !== prev.fenced.size || [...fenced].some((i) => !prev.fenced.has(i))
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
                if (ts <= end && te >= pos) { indices.add(index); break }
              }
            })
            const caretLine = lineIndexAt(newState.doc, newState.selection.from)
            if (caretLine >= 0) indices.add(caretLine)
            if (indices.size === 0) return { decorations, caretLine, fenced }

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
            return { decorations, caretLine, fenced }
          },
        },
        props: {
          decorations(state) {
            return greekPluginKey.getState(state)?.decorations ?? DecorationSet.empty
          },
        },
      }),
    ]
  },
})
