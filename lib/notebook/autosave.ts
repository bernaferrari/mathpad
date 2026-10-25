import { titleFromText, updateNotebook, type Notebook } from "./storage"

/** A failed write retains the latest draft until the same write succeeds. */
export class NotebookAutosave {
  pending: { id: string; text: string } | null = null

  queue(id: string, text: string) {
    this.pending = { id, text }
  }

  flush(): Notebook | null {
    const draft = this.pending
    if (!draft) return null
    const saved = updateNotebook(draft.id, { text: draft.text, title: titleFromText(draft.text) ?? "Untitled" })
    if (!saved) throw new Error("This notebook was deleted in another tab. Download your edits before leaving this notebook.")
    this.pending = null
    return saved
  }
}
