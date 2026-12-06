import { Extension, type Editor } from "@tiptap/core"
import { closeHistory } from "@tiptap/pm/history"
import { TextSelection, type Transaction } from "@tiptap/pm/state"
import {
  describeLine,
  setAlign,
  setBlock,
  toggleMark,
  type Align,
  type BlockType,
  type InlineMark,
  type LineEdit,
  type LineFormat,
} from "@/lib/notebook/line-format"

export type FormatAction =
  | { type: "mark"; mark: InlineMark }
  | { type: "align"; align: Align }
  | { type: "block"; block: BlockType }

/** Rewrite only the part of a line that changed, so answers and steps on it survive. */
function replaceLine(tr: Transaction, lineStart: number, before: string, after: string) {
  let head = 0
  while (head < before.length && head < after.length && before[head] === after[head]) head++
  let tail = 0
  while (
    tail < before.length - head &&
    tail < after.length - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  )
    tail++
  const from = lineStart + head
  const to = lineStart + before.length - tail
  const insert = after.slice(head, after.length - tail)
  if (insert) tr.insertText(insert, from, to)
  else tr.delete(from, to)
}

function linePositions(doc: Editor["state"]["doc"]): number[] {
  const positions: number[] = []
  doc.forEach((_node, pos) => positions.push(pos))
  return positions
}

/** Apply a toolbar action to every line the selection touches, as one undo step. */
export function applyFormat(editor: Editor, action: FormatAction): boolean {
  const { state } = editor
  const { from, to } = state.selection
  const doc = state.doc
  if (doc.childCount === 0) return false
  const first = doc.resolve(from).index(0)
  const last = Math.min(doc.resolve(to).index(0), doc.childCount - 1)
  const starts = linePositions(doc)
  const tr = state.tr
  let selFrom = { line: first, offset: from - starts[first] - 1 }
  let selTo = { line: last, offset: to - starts[last] - 1 }

  // Bottom-up, so earlier lines keep their positions while later ones change.
  for (let i = last; i >= first; i--) {
    const text = doc.child(i).textContent
    const a = i === first ? selFrom.offset : 0
    const b = i === last ? selTo.offset : text.length
    let edit: LineEdit
    if (action.type === "mark") edit = toggleMark(text, action.mark, a, b)
    else if (action.type === "align") edit = setAlign(text, action.align, a, b)
    else edit = setBlock(text, action.block, a, b)
    if (edit.text === text) continue
    replaceLine(tr, starts[i] + 1, text, edit.text)
    if (i === first) selFrom = { line: i, offset: edit.from }
    // A later line keeps the caret's distance from its end.
    if (i === last)
      selTo = { line: i, offset: i === first ? edit.to : Math.max(0, edit.text.length - (text.length - selTo.offset)) }
  }
  if (!tr.docChanged) return true
  const after = linePositions(tr.doc)
  const at = (p: { line: number; offset: number }) =>
    Math.min(after[p.line] + 1 + Math.max(0, p.offset), after[p.line] + tr.doc.child(p.line).nodeSize - 1)
  tr.setSelection(TextSelection.create(tr.doc, at(selFrom), at(selTo)))
  // Each formatting action is its own undo step, like in a word processor.
  closeHistory(tr)
  editor.view.dispatch(tr.scrollIntoView())
  return true
}

/** The toolbar's state for the caret's line (the first line of a selection). */
export function currentFormat(editor: Editor): LineFormat | null {
  const { state } = editor
  if (state.doc.childCount === 0) return null
  const { from, to } = state.selection
  const $from = state.doc.resolve(from)
  if ($from.depth < 1) return null
  const line = $from.index(0)
  const node = state.doc.child(line)
  const start = $from.start(1)
  const sameLine = state.doc.resolve(to).index(0) === line
  return describeLine(node.textContent, from - start, sameLine ? to - start : node.textContent.length)
}

/** Google Docs shortcuts, writing Markdown into the line. */
export const FormatExtension = Extension.create({
  name: "lineFormat",
  addKeyboardShortcuts() {
    const run = (action: FormatAction) => () => applyFormat(this.editor, action)
    return {
      "Mod-b": run({ type: "mark", mark: "bold" }),
      "Mod-i": run({ type: "mark", mark: "italic" }),
      "Mod-e": run({ type: "mark", mark: "code" }),
      "Mod-Shift-l": run({ type: "align", align: "left" }),
      "Mod-Shift-e": run({ type: "align", align: "center" }),
      "Mod-Shift-r": run({ type: "align", align: "right" }),
      "Mod-Alt-0": run({ type: "block", block: "text" }),
      "Mod-Alt-1": run({ type: "block", block: "title" }),
      "Mod-Alt-2": run({ type: "block", block: "heading" }),
      "Mod-Shift-8": run({ type: "block", block: "bullet" }),
      "Mod-/": run({ type: "block", block: "note" }),
    }
  },
})
