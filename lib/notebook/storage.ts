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

const LIBRARY_KEY = "mathpad.notebooks.v2"
const ACTIVE_KEY = "mathpad.active.v2"
const LEGACY_LIBRARY_KEY = "mathpad_documents_v1"

function uid() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID()
  return `nb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`
}

/** Convert legacy TipTap HTML (v1 library) to notebook text. */
export function legacyHtmlToText(html: string): string {
  return html
    .replace(/<\/p>\s*/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\n+$/, "")
}

function migrateLegacy(): Notebook[] {
  try {
    const raw = localStorage.getItem(LEGACY_LIBRARY_KEY)
    if (!raw) return []
    const docs = JSON.parse(raw) as {
      id: string
      title: string
      content: string
      lastModified: string
    }[]
    if (!Array.isArray(docs)) return []
    return docs.map((d) => ({
      id: d.id || uid(),
      title: d.title || "Untitled",
      text: legacyHtmlToText(d.content || ""),
      updatedAt: d.lastModified || new Date().toISOString(),
    }))
  } catch {
    return []
  }
}

function readAll(): Notebook[] {
  if (typeof window === "undefined") return []
  try {
    const raw = localStorage.getItem(LIBRARY_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed as Notebook[]
    }
  } catch {
    // fall through to migration
  }
  const migrated = migrateLegacy()
  if (migrated.length) writeAll(migrated)
  return migrated
}

function writeAll(notebooks: Notebook[]) {
  localStorage.setItem(LIBRARY_KEY, JSON.stringify(notebooks))
}

/** A notebook is named by its first line when that line is a `# ` heading. */
export function titleFromText(text: string): string | null {
  const first = text.split("\n").find((l) => l.trim() !== "")?.trim()
  if (!first?.startsWith("# ")) return null
  return first.slice(2).trim().slice(0, 80) || null
}

export function listNotebooks(): Notebook[] {
  return readAll().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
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
