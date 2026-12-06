import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state"
import type { FractionLayout } from "@/lib/notebook/mathml"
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

export type FractionPreference = "auto" | "stacked" | "inline"

interface ViewOptions {
  mode: NotebookViewMode
  fractions: FractionLayout
}

export const notebookViewKey = new PluginKey<ViewOptions>("mathpad-notebook-view")

export function notebookView(state: EditorState): NotebookViewMode {
  return notebookViewKey.getState(state)?.mode ?? "rendered"
}

export function notebookFractions(state: EditorState): FractionLayout {
  return notebookViewKey.getState(state)?.fractions ?? "stacked"
}

const FRACTIONS_KEY = "mathpad.fractions"

export function isFractionPreference(value: unknown): value is FractionPreference {
  return value === "auto" || value === "inline" || value === "stacked"
}

export function readFractionPreference(): FractionPreference {
  try {
    const value = localStorage.getItem(FRACTIONS_KEY)
    if (isFractionPreference(value)) return value
  } catch {
    /* Default on the server and when storage is blocked. */
  }
  return "auto"
}

export function writeFractionPreference(value: FractionPreference) {
  try {
    localStorage.setItem(FRACTIONS_KEY, value)
  } catch {
    /* Session preference. */
  }
}

const PREF_KEY = "mathpad.typeset"

export function readNotebookViewPreference(): NotebookViewMode {
  try {
    if (typeof window !== "undefined" && localStorage.getItem(PREF_KEY) === "off") return "source"
  } catch {
    /* Rendered when browser storage is blocked. */
  }
  return "rendered"
}

export function writeNotebookViewPreference(mode: NotebookViewMode) {
  try {
    localStorage.setItem(PREF_KEY, mode === "source" ? "off" : "on")
  } catch {
    /* Session preference. */
  }
}

export const NotebookViewExtension = Extension.create<ViewOptions>({
  name: "mathpadNotebookView",
  priority: 1200,
  addOptions: () => ({ mode: "rendered", fractions: "stacked" }),
  addProseMirrorPlugins() {
    const initial = this.options
    return [
      new Plugin<ViewOptions>({
        key: notebookViewKey,
        state: {
          init: () => initial,
          apply: (tr, options) => {
            const update: Partial<ViewOptions> | undefined = tr.getMeta(notebookViewKey)
            return update ? { ...options, ...update } : options
          },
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
    view.dispatch(view.state.tr.setMeta(notebookViewKey, { mode }).setMeta("addToHistory", false))
}

export function setNotebookFractions(view: EditorView, fractions: FractionLayout) {
  if (notebookFractions(view.state) !== fractions)
    view.dispatch(view.state.tr.setMeta(notebookViewKey, { fractions }).setMeta("addToHistory", false))
}
