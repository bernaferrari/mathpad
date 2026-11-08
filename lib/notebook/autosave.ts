import {getNumberStyle} from "./locale"
import { titleFromText, updateNotebook, type Notebook } from "./storage"

/** A failed write retains the latest draft until the same write succeeds. */
export class NotebookAutosave {
  pending: { id: string; text: string; revision?: string } | null = null

  queue(id: string, text: string, revision?: string) {
    this.pending = { id, text, revision: this.pending?.id === id ? this.pending.revision : revision }
  }

  /** Synchronous rescue snapshot: never depend on React rendering a failed flush. */
  snapshot(notebooks: Notebook[]): Notebook[] {
    const draft = this.pending
    return notebooks.map(notebook => draft?.id === notebook.id
      ? {...notebook, text: draft.text, decimal: getNumberStyle().decimal, title: titleFromText(draft.text) ?? "Untitled"}
      : notebook)
  }

  flush(): Notebook | null {
    const draft = this.pending
    if (!draft) return null
    const saved = updateNotebook(draft.id, { text: draft.text, title: titleFromText(draft.text) ?? "Untitled" }, draft.revision)
    if (!saved) throw new Error("This notebook was deleted in another tab. Download your edits before leaving this notebook.")
    this.pending = null
    return saved
  }
}
