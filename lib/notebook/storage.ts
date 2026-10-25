/**
 * Browser-local notebook library. Notebooks are plain text: one line per
 * paragraph, `# ` headings, `//` notes. Nothing leaves the device unless the
 * student shares a link.
 */

export interface Notebook {
  id: string
  title: string
  /** Plain text, `\n`-separated lines. */
  text: string
  /** ISO timestamp */
  updatedAt: string
}

export const LIBRARY_KEY = "mathpad.notebooks"
const ACTIVE_KEY = "mathpad.active"

export class NotebookStorageError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = "NotebookStorageError"
  }
}

export function isNotebook(value: unknown): value is Notebook {
  if (!value || typeof value !== "object") return false
  const n = value as Record<string, unknown>
  return typeof n.id === "string" && n.id.trim().length > 0 &&
    typeof n.title === "string" && typeof n.text === "string" &&
    typeof n.updatedAt === "string" && Number.isFinite(Date.parse(n.updatedAt))
}

export function uid() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID()
  return `nb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`
}

function storageFailure(error: unknown): NotebookStorageError {
  const name = error instanceof Error ? error.name : ""
  return new NotebookStorageError(
    name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED"
      ? "Browser storage is full. Download a backup before freeing space, then retry saving."
      : "Browser storage is unavailable. Allow storage for this site, then retry.",
    { cause: error },
  )
}

/** Return the original bytes for recovery even if the library can't be parsed. */
export function readLibraryData(): string | null {
  try { return localStorage.getItem(LIBRARY_KEY) }
  catch (error) { throw storageFailure(error) }
}

function readAll(): Notebook[] {
  if (typeof window === "undefined") return []
  const raw = readLibraryData()
  if (raw === null) return []
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { /* handled as damaged data below */ }
  if (!Array.isArray(parsed) || !parsed.every(isNotebook) || new Set(parsed.map((n) => n.id)).size !== parsed.length) {
    throw new NotebookStorageError("Your saved notebooks couldn't be read. Download the saved data for recovery; it hasn't been changed.")
  }
  return parsed
}

function writeAll(notebooks: Notebook[]) {
  if (!notebooks.every(isNotebook)) throw new NotebookStorageError("The notebook data is invalid; nothing was saved.")
  try { localStorage.setItem(LIBRARY_KEY, JSON.stringify(notebooks)) }
  catch (error) { throw storageFailure(error) }
}

/**
 * A notebook is named by its first `# ` heading, or else its first line
 * (`// ` stripped). Empty notebooks have no name.
 */
export function titleFromText(text: string): string | null {
  const first = text.split("\n").find((l) => l.trim() !== "")?.trim()
  if (!first) return null
  const name = first.replace(/^#{1,2}\s+/, "").replace(/^\/\/\s*/, "").trim()
  return name ? (name.length > 48 ? `${name.slice(0, 47)}…` : name) : null
}

export function listNotebooks(): Notebook[] {
  return readAll()
    .map((n) => ({ ...n, title: titleFromText(n.text) ?? n.title }))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
}

export function getNotebook(id: string): Notebook | undefined {
  return readAll().find((n) => n.id === id)
}

export function createNotebook(input: { title: string; text: string }): Notebook {
  const notebook: Notebook = {
    id: uid(),
    title: input.title.trim() || "Untitled",
    text: input.text,
    updatedAt: new Date().toISOString(),
  }
  writeAll([notebook, ...readAll()])
  return notebook
}

export function updateNotebook(
  id: string,
  patch: Partial<Pick<Notebook, "title" | "text">>,
): Notebook | undefined {
  const all = readAll()
  const idx = all.findIndex((n) => n.id === id)
  if (idx < 0) return undefined
  const next: Notebook = {
    ...all[idx],
    ...patch,
    title: (patch.title ?? all[idx].title).trim() || "Untitled",
    updatedAt: new Date().toISOString(),
  }
  all[idx] = next
  writeAll(all)
  return next
}

/** Add notebooks as they are (import), keeping their ids and dates. */
export function addNotebooks(notebooks: Notebook[]) {
  if (!notebooks.length) return
  const existing = readAll()
  const ids = new Set(existing.map((n) => n.id))
  for (const notebook of notebooks) {
    if (ids.has(notebook.id)) throw new NotebookStorageError("An imported notebook id already exists; nothing was overwritten.")
    ids.add(notebook.id)
  }
  writeAll([...notebooks, ...existing])
}

export function deleteNotebook(id: string) {
  writeAll(readAll().filter((n) => n.id !== id))
  if (getActiveNotebookId() === id) setActiveNotebookId(null)
}

export function getActiveNotebookId(): string | null {
  if (typeof window === "undefined") return null
  try { return localStorage.getItem(ACTIVE_KEY) } catch { return null }
}

export function setActiveNotebookId(id: string | null) {
  // This preference is optional; failure must never turn a successful save into an error.
  try {
    if (id) localStorage.setItem(ACTIVE_KEY, id)
    else localStorage.removeItem(ACTIVE_KEY)
  } catch { /* Notebook data remains durable without a remembered selection. */ }
}
