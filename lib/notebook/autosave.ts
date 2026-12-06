import { getNumberStyle } from "./locale"
import { getNotebook, notebookTitle, updateNotebook, type Notebook } from "./storage"

/** A failed write retains the latest draft until the same write succeeds. */
export class NotebookAutosave {
  pending: {
    id: string
    text: string
    revision?: string
    base?: Pick<Notebook, "text" | "title" | "explicitTitle">
  } | null = null

  /** Capture the notebook the edit started from — its independent name rides along. */
  queue(id: string, text: string, revision?: string, base?: Pick<Notebook, "text" | "title" | "explicitTitle">) {
    // Without an explicit base, the stored notebook at queue time is the honest
    // origin — but only when the caller's revision agrees with it; a stale or
    // conflicting editor gets no provenance it cannot vouch for.
    const captured =
      base ??
      (() => {
        if (this.pending?.id === id && this.pending.base) return this.pending.base
        const stored = getNotebook(id)
        if (!stored) return undefined
        const rev = this.pending?.id === id ? this.pending.revision : revision
        if (rev !== undefined && stored.revision !== undefined && rev !== stored.revision) return undefined
        return {
          text: stored.text,
          title: stored.title,
          ...(stored.explicitTitle ? { explicitTitle: stored.explicitTitle } : {}),
        }
      })()
    this.pending = {
      id,
      text,
      revision: this.pending?.id === id ? this.pending.revision : revision,
      base: captured,
    }
  }

  /** Synchronous rescue snapshot: never depend on React rendering a failed flush. */
  snapshot(notebooks: Notebook[]): Notebook[] {
    const draft = this.pending
    return notebooks.map((notebook) =>
      draft?.id === notebook.id
        ? {
            ...notebook,
            text: draft.text,
            decimal: getNumberStyle().decimal,
            title: notebookTitle(draft.text, draft.base ?? { text: notebook.text, title: notebook.title }),
          }
        : notebook,
    )
  }

  flush(): Notebook | null {
    const draft = this.pending
    if (!draft) return null
    const saved = updateNotebook(
      draft.id,
      { text: draft.text, title: notebookTitle(draft.text, draft.base) },
      draft.revision,
    )
    if (!saved)
      throw new Error("This notebook was deleted in another tab. Download your edits before leaving this notebook.")
    this.pending = null
    return saved
  }
}
