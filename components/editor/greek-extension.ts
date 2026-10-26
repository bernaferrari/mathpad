import { Extension } from "@tiptap/core"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { fencedLines } from "@/lib/notebook/diagrams"
import { findGreek } from "@/lib/notebook/greek"
import { answerArrowIndex, lineKind } from "@/lib/notebook/lines"

/**
 * Show `theta` as θ. The text underneath stays plain; the name the caret is
 * touching shows as typed so it can be edited.
 */
export const GreekExtension = Extension.create({
  name: "mathpad-greek",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("mathpad-greek"),
        props: {
          decorations(state) {
            const caret = state.selection.empty ? state.selection.from : -1
            const decorations: Decoration[] = []
            const lines: string[] = []
            state.doc.forEach((n) => lines.push(n.textContent))
            const fenced = fencedLines(lines)
            state.doc.forEach((node, pos, index) => {
              const text = node.textContent
              if (lineKind(text) !== "math" || fenced.has(index)) return
              const arrow = answerArrowIndex(text)
              for (const [start, end, glyph] of findGreek(arrow === -1 ? text : text.slice(0, arrow))) {
                const from = pos + 1 + start
                const to = pos + 1 + end
                if (caret >= from && caret <= to) continue
                decorations.push(
                  Decoration.inline(from, to, { class: "np-greek", "data-glyph": glyph }),
                )
              }
            })
            return DecorationSet.create(state.doc, decorations)
          },
        },
      }),
    ]
  },
})
