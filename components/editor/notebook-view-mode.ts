import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"

/*
 * Notebook-wide Rendered / Source switch. Both views edit the same ProseMirror
 * document: switching is one history-free transaction, never a re-mount, so the
 * caret, undo stack, draft and evaluation all carry across. Source shows every
 * line exactly as typed — markdown markers, diagram source, image links — with
 * a compact plain answer next to each expression. The backing preference key
 * is the legacy `mathpad.typeset`: off means Source, anything else Rendered.
 */

export type NotebookViewMode = "rendered" | "source"

export const notebookViewKey = new PluginKey<NotebookViewMode>("mathpad-notebook-view")

export function notebookView(state: EditorState): NotebookViewMode {
  return notebookViewKey.getState(state) ?? "rendered"
}

const PREF_KEY = "mathpad.typeset"

export function readNotebookViewPreference(): NotebookViewMode {
  try {
    if (typeof window !== "undefined" && localStorage.getItem(PREF_KEY) === "off") return "source"
  } catch { /* Rendered when browser storage is blocked. */ }
  return "rendered"
}

export function writeNotebookViewPreference(mode: NotebookViewMode) {
  try { localStorage.setItem(PREF_KEY, mode === "source" ? "off" : "on") } catch { /* Session preference. */ }
}

export const NotebookViewExtension = Extension.create<{ initialMode: NotebookViewMode }>({
  name: "mathpadNotebookView",
  priority: 1200,
  addOptions: () => ({ initialMode: "rendered" }),
  addProseMirrorPlugins() {
    const initial = this.options.initialMode
    return [
      new Plugin<NotebookViewMode>({
        key: notebookViewKey,
        state: {
          init: () => initial,
          apply: (tr, mode) => tr.getMeta(notebookViewKey) ?? mode,
        },
        props: {
          attributes: (state) => ({ "data-notebook-view": notebookView(state) }),
        },
      }),
    ]
  },
})

/** Switch the view without touching the document — the toggle is not an undo step. */
export function setNotebookView(view: EditorView, mode: NotebookViewMode) {
  if (notebookView(view.state) !== mode)
    view.dispatch(view.state.tr.setMeta(notebookViewKey, mode).setMeta("addToHistory", false))
}
