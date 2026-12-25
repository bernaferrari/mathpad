import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import { ScopeReader } from "@/lib/math/scope-history"
import { lineHint, silentLines, type LineHint } from "@/lib/notebook/line-hint"
import { delocalize } from "@/lib/notebook/locale"
import { docLines, mathPluginKey } from "./math-state"

/*
 * A calculation without `=>` used to sit there silently. These lines get a
 * quiet button that adds the arrow; the source changes only when it's pressed.
 */

function askButton(view: EditorView, getPos: () => number | undefined, hint: Extract<LineHint, { kind: "ask" }>) {
  const button = document.createElement("button")
  button.type = "button"
  button.className = "np-ask no-print"
  button.contentEditable = "false"
  const arrow = document.createElement("span")
  arrow.className = "np-ask-arrow"
  arrow.textContent = "=>"
  arrow.setAttribute("aria-hidden", "true")
  button.append(arrow, hint.label)
  button.title = `${hint.label}: adds => to this line`
  // Keep the caret, and the phone keyboard, where they are.
  button.addEventListener("mousedown", (event) => event.preventDefault())
  button.addEventListener("click", () => {
    const pos = getPos()
    if (pos === undefined) return
    const start = view.state.doc.resolve(pos).start()
    view.dispatch(view.state.tr.insertText(" =>", start + hint.from, start + hint.to))
    view.focus()
  })
  return button
}

function noticeEl(text: string) {
  const el = document.createElement("span")
  el.className = "np-line-notice no-print"
  el.contentEditable = "false"
  el.textContent = text
  return el
}

function hints(state: EditorState): DecorationSet {
  const lines = docLines(state.doc)
  const silent = silentLines(lines)
  const math = mathPluginKey.getState(state)
  const scopes = math?.cache ? new ScopeReader(math.cache) : undefined
  const decorations: Decoration[] = []
  state.doc.forEach((node, pos, index) => {
    if (silent.has(index)) return
    const text = delocalize(node.textContent)
    // Locale conversion keeps lengths, so offsets still fit the typed line.
    const hint = lineHint(text, scopes?.at(index - 1)?.variables)
    if (!hint || text.length !== node.textContent.length) return
    decorations.push(
      Decoration.widget(
        pos + node.nodeSize - 1,
        (view, getPos) => (hint.kind === "ask" ? askButton(view, getPos, hint) : noticeEl(hint.text)),
        {
          side: 1,
          key: hint.kind === "ask" ? `h:${hint.label}:${hint.from}:${hint.to}` : `h:${hint.text}`,
          ignoreSelection: true,
        },
      ),
    )
  })
  return DecorationSet.create(state.doc, decorations)
}

const hintKey = new PluginKey<{ set: DecorationSet; scopes: unknown }>("mathpad-hints")

export const HintExtension = Extension.create({
  name: "mathpad-hints",
  // After the math plugin, whose scopes it reads.
  priority: 1030,
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: hintKey,
        state: {
          init: (_config, state) => ({ set: hints(state), scopes: mathPluginKey.getState(state)?.cache }),
          apply: (tr, prev, _old, state) => {
            const scopes = mathPluginKey.getState(state)?.cache
            if (!tr.docChanged && scopes === prev.scopes) return prev
            // While typing, wait for the calculation: a hint on every keystroke flickers.
            if (tr.docChanged && scopes === prev.scopes) return { set: prev.set.map(tr.mapping, tr.doc), scopes }
            return { set: hints(state), scopes }
          },
        },
        props: {
          decorations: (state) => {
            const set = hintKey.getState(state)?.set
            const { empty, from, to, $to } = state.selection
            if (!set || empty) return set
            // Typing over a whole selected line next to a button makes the
            // browser leave a stray space, so selected lines show no hint.
            return set.remove(set.find(from, $to.depth ? $to.end(1) : to))
          },
        },
      }),
    ]
  },
})
