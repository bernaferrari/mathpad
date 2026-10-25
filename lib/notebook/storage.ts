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

const LIBRARY_KEY = "mathpad.notebooks"
const ACTIVE_KEY = "mathpad.active"

export function uid() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID()
  return `nb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`
}

function readAll(): Notebook[] {
  if (typeof window === "undefined") return []
  try {
    const parsed = JSON.parse(localStorage.getItem(LIBRARY_KEY) ?? "[]")
    return Array.isArray(parsed) ? (parsed as Notebook[]) : []
  } catch {
    return []
  }
}

function writeAll(notebooks: Notebook[]) {
  localStorage.setItem(LIBRARY_KEY, JSON.stringify(notebooks))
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
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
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
  if (notebooks.length) writeAll([...notebooks, ...readAll()])
}

export function deleteNotebook(id: string) {
  writeAll(readAll().filter((n) => n.id !== id))
  if (getActiveNotebookId() === id) setActiveNotebookId(null)
}

export function getActiveNotebookId(): string | null {
  if (typeof window === "undefined") return null
  return localStorage.getItem(ACTIVE_KEY)
}

export function setActiveNotebookId(id: string | null) {
  if (id) localStorage.setItem(ACTIVE_KEY, id)
  else localStorage.removeItem(ACTIVE_KEY)
}
