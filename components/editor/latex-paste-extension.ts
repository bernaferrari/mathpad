import { Extension } from "@tiptap/core"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Fragment, Slice, type Node as PMNode, type Schema } from "@tiptap/pm/model"
import { toast } from "sonner"
import { convertPastedLatex } from "@/lib/notebook/latex-import"
import { fencedLines } from "@/lib/notebook/diagrams"
import { docLines } from "./math-state"
import { notebookView } from "./notebook-view-mode"

export const latexPastePluginKey = new PluginKey("mathpad-latex-paste")

function paragraphs(schema: Schema, text: string): PMNode[] {
  return text.split("\n").map((line) => schema.nodes.paragraph.create(null, line ? schema.text(line) : null))
}

export const LatexPasteExtension = Extension.create({
  name: "mathpad-latex-paste",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: latexPastePluginKey,
        props: {
          handlePaste(view, event) {
            // Source mode is literal: pasted LaTeX lands exactly as copied.
            if (notebookView(view.state) === "source") return false
            const files = Array.from(event.clipboardData?.files ?? [])
            if (files.length) return false // images keep their own paste path
            const raw = event.clipboardData?.getData("text/plain")?.replace(/\r\n?/g, "\n")
            if (!raw) return false
            const lines = docLines(view.state.doc)
            const fenced = fencedLines(lines)
            const caretLine = view.state.doc.resolve(view.state.selection.from).index(0)
            if (fenced.has(caretLine)) return false
            const converted = convertPastedLatex(raw)
            if (!converted) return false
            event.preventDefault()

            const { state } = view
            const from = state.selection.from
            const tr = state.tr
            if (!converted.includes("\n")) {
              // Single-line LaTeX merges inline: pasting \frac{a+b}{2} after `y = ` stays inline.
              tr.insertText(converted, state.selection.from, state.selection.to)
            } else {
              tr.replaceSelection(new Slice(Fragment.fromArray(paragraphs(state.schema, converted)), 1, 1))
            }
            const insertedTo = tr.selection.to
            view.dispatch(tr.scrollIntoView())

            toast("Converted pasted LaTeX", {
              description: "Undo or switch back to the raw LaTeX anytime.",
              action: {
                label: "Keep raw",
                onClick: () => {
                  if (view.isDestroyed || from < 0 || insertedTo > view.state.doc.content.size) return
                  let current: string
                  try {
                    current = view.state.doc.textBetween(from, insertedTo, "\n", "\n")
                  } catch {
                    return
                  }
                  if (current !== converted) return // edited since — leave it alone
                  const rawClean = raw.replace(/\n$/, "")
                  const tr2 = view.state.tr
                  if (!rawClean.includes("\n")) {
                    tr2.insertText(rawClean, from, insertedTo)
                  } else {
                    tr2.replace(
                      from,
                      insertedTo,
                      new Slice(Fragment.fromArray(paragraphs(view.state.schema, rawClean)), 1, 1),
                    )
                  }
                  view.dispatch(tr2.scrollIntoView())
                },
              },
            })
            return true
          },
        },
      }),
    ]
  },
})
