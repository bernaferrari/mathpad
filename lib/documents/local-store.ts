/** Browser-local document library (source of truth when offline / no Turso). */

export interface LocalDocument {
  id: string
  title: string
  content: string
  /** ISO timestamp */
  lastModified: string
  engine?: "native" | "starlark"
}

const LIBRARY_KEY = "mathpad_documents_v1"
const ACTIVE_KEY = "mathpad_active_doc_id"
const LEGACY_CONTENT_KEY = "mathpad_content"

function uid() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID()
  return `doc_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
}

function readAll(): LocalDocument[] {
  if (typeof window === "undefined") return []
  try {
    const raw = localStorage.getItem(LIBRARY_KEY)
    if (!raw) return migrateLegacy()
    const parsed = JSON.parse(raw) as LocalDocument[]
    return Array.isArray(parsed) ? parsed : migrateLegacy()
  } catch {
    return migrateLegacy()
  }
}

function writeAll(docs: LocalDocument[]) {
  localStorage.setItem(LIBRARY_KEY, JSON.stringify(docs))
}

/** One-time: promote old single-buffer key into the library. */
function migrateLegacy(): LocalDocument[] {
  if (typeof window === "undefined") return []
  const legacy = localStorage.getItem(LEGACY_CONTENT_KEY)
  if (!legacy) return []
  const doc: LocalDocument = {
    id: uid(),
    title: titleFromHtml(legacy),
    content: legacy,
    lastModified: new Date().toISOString(),
    engine: "native",
  }
  writeAll([doc])
  localStorage.setItem(ACTIVE_KEY, doc.id)
  return [doc]
}

export function titleFromHtml(html: string): string {
  const text = html
    .replace(/<[^>]+>/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 0)
  if (!text) return "Untitled"
  return text.replace(/^\/\/\s*/, "").slice(0, 48) || "Untitled"
}

export function listLocalDocuments(): LocalDocument[] {
  return readAll().sort(
    (a, b) =>
      new Date(b.lastModified).getTime() - new Date(a.lastModified).getTime(),
  )
}

export function getLocalDocument(id: string): LocalDocument | undefined {
  return readAll().find((d) => d.id === id)
}

export function getActiveDocumentId(): string | null {
  if (typeof window === "undefined") return null
  return localStorage.getItem(ACTIVE_KEY)
}

export function setActiveDocumentId(id: string | null) {
  if (id) localStorage.setItem(ACTIVE_KEY, id)
  else localStorage.removeItem(ACTIVE_KEY)
}

export function saveLocalDocument(input: {
  id?: string
  title?: string
  content: string
  engine?: "native" | "starlark"
}): LocalDocument {
  const docs = readAll()
  const now = new Date().toISOString()
  const title = input.title?.trim() || titleFromHtml(input.content)
  if (input.id) {
    const idx = docs.findIndex((d) => d.id === input.id)
    if (idx >= 0) {
      const updated: LocalDocument = {
        ...docs[idx],
        title,
        content: input.content,
        lastModified: now,
        engine: input.engine ?? docs[idx].engine,
      }
      docs[idx] = updated
      writeAll(docs)
      setActiveDocumentId(updated.id)
      localStorage.setItem(LEGACY_CONTENT_KEY, input.content)
      return updated
    }
  }
  const created: LocalDocument = {
    id: input.id || uid(),
    title,
    content: input.content,
    lastModified: now,
    engine: input.engine ?? "native",
  }
  docs.unshift(created)
  writeAll(docs)
  setActiveDocumentId(created.id)
  localStorage.setItem(LEGACY_CONTENT_KEY, input.content)
  return created
}

export function deleteLocalDocument(id: string) {
  writeAll(readAll().filter((d) => d.id !== id))
  if (getActiveDocumentId() === id) setActiveDocumentId(null)
}

export function createEmptyLocalDocument(): LocalDocument {
  return saveLocalDocument({
    content: "<p></p>",
    title: "Untitled",
    engine: "native",
  })
}
