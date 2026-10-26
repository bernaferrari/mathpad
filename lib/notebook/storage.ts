import { MAX_NOTEBOOK_CHARACTERS } from "../math/limits"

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
  /** Immutable revision used to detect concurrent edits. */
  revision?: string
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

export function readRecoveryData(): string {
  const raw = readLibraryData()
  const revisions: Record<string, string | null> = {}
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key?.startsWith(REVISION_PREFIX)) revisions[key] = localStorage.getItem(key)
    }
  } catch (error) { throw storageFailure(error) }
  return Object.keys(revisions).length ? JSON.stringify({app: "mathpad-recovery", library: raw, revisions}) : raw ?? "[]"
}

export const REVISION_PREFIX = `${LIBRARY_KEY}.revision:`

interface Revision {
  id: string
  revision: string
  parent: string | null
  notebook: Notebook | null
}

/** Missing parents are normal after compaction; cycles and duplicate identities are not. */
function validateRevisions(records: Revision[]) {
  const byRevision = new Map<string, Revision>()
  const corrupt = () => new NotebookStorageError("Your saved notebook revisions couldn't be read. Download the saved data for recovery; it hasn't been changed.")
  for (const record of records) {
    if (!record.id.trim() || !record.revision.trim() || byRevision.has(record.revision)) throw corrupt()
    byRevision.set(record.revision, record)
  }
  const done = new Set<string>()
  for (const record of records) {
    const path = new Set<string>()
    let current: Revision | undefined = record
    while (current && !done.has(current.revision)) {
      if (path.has(current.revision)) throw corrupt()
      path.add(current.revision)
      current = current.parent ? byRevision.get(current.parent) : undefined
    }
    for (const revision of path) done.add(revision)
  }
}

/** Append-only revisions use distinct keys, so simultaneous tab writes cannot erase each other. */
function readLegacyState(): { notebooks: Notebook[]; heads: Map<string, Revision> } {
  if (typeof window === "undefined") return { notebooks: [], heads: new Map() }
  const raw = readLibraryData()
  let legacy: unknown = []
  try { legacy = raw === null ? [] : JSON.parse(raw) } catch { legacy = null }
  if (!Array.isArray(legacy) || !legacy.every(isNotebook) || new Set(legacy.map((n) => n.id)).size !== legacy.length) {
    throw new NotebookStorageError("Your saved notebooks couldn't be read. Download the saved data for recovery; it hasn't been changed.")
  }
  const revisions: Revision[] = legacy.map((notebook) => ({ id: notebook.id, revision: `legacy:${notebook.id}`, parent: null, notebook }))
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key?.startsWith(REVISION_PREFIX) || key.startsWith(V2_PREFIX)) continue
      const data = JSON.parse(localStorage.getItem(key)!)
      if (data.version !== undefined && data.version !== 1) throw new Error("Unsupported revision format")
      const records = Array.isArray(data.revisions) ? data.revisions : [data]
      for (const record of records as Revision[]) {
        if (!record || typeof record.id !== "string" || typeof record.revision !== "string" ||
            !(record.parent === null || typeof record.parent === "string") ||
            !(record.notebook === null || isNotebook(record.notebook))) throw new Error("Invalid revision")
        revisions.push(record)
      }
    }
  } catch (error) { throw new NotebookStorageError("Your saved notebook revisions couldn't be read. Download the saved data for recovery; it hasn't been changed.", {cause: error}) }
  validateRevisions(revisions)
  const superseded = new Set(revisions.map((r) => r.parent).filter(Boolean))
  const leaves = revisions.filter((r) => !superseded.has(r.revision))
  const heads = new Map<string, Revision>()
  const notebooks: Notebook[] = []
  const byRevision = new Map(revisions.map(r => [r.revision, r]))
  const children = new Map<string, string[]>()
  for (const record of revisions) {
    const key = `${record.id}:${record.parent ?? "root"}`
    const siblings = children.get(key) ?? []
    siblings.push(record.revision)
    children.set(key, siblings)
  }
  for (const siblings of children.values()) siblings.sort()
  for (const record of leaves) {
    let ancestor: Revision | undefined = record
    let branch = ""
    const seen = new Set<string>()
    while (ancestor && !seen.has(ancestor.revision)) {
      seen.add(ancestor.revision)
      const siblings = children.get(`${ancestor.id}:${ancestor.parent ?? "root"}`)!
      // The nearest divergent ancestor gives this branch a permanent identity.
      if (!branch && siblings[0] !== ancestor.revision) branch = ancestor.revision
      ancestor = ancestor.parent ? byRevision.get(ancestor.parent) : undefined
    }
    const id = branch ? `${record.id}-conflict-${branch}` : record.id
    heads.set(id, record)
    if (!record.notebook) continue
    notebooks.push({ ...record.notebook, id, revision: record.revision })
  }
  return { notebooks, heads }
}

const V2_PREFIX = `${REVISION_PREFIX}v2:`
const HEAD_PREFIX = `${LIBRARY_KEY}.head:`
interface HeadRevision extends Revision {
  /** Old journal roots remain suppressed after compacting a new head. */
  legacyRevisions: string[]
  storageKey?: string
}

function headRecords(): HeadRevision[] {
  const records: HeadRevision[] = []
  try {
    for (const key of storageKeys()) {
      if (!key.startsWith(V2_PREFIX)) continue
      const raw = localStorage.getItem(key)
      if (!raw) continue // another tab just compacted it
      const record = JSON.parse(raw)
      if (record.version !== 2 || typeof record.id !== "string" || typeof record.revision !== "string" ||
          !(record.parent === null || typeof record.parent === "string") ||
          !Array.isArray(record.legacyRevisions) || !record.legacyRevisions.every((r: unknown) => typeof r === "string") ||
          !(record.notebook === null || isNotebook(record.notebook))) throw new Error("Invalid notebook head")
      records.push({...record, storageKey: key})
    }
  } catch (error) { throw new NotebookStorageError("Your saved notebook revisions couldn't be read. Download the saved data for recovery; it hasn't been changed.", {cause: error}) }
  validateRevisions(records)
  return records
}

function storageKeys(): string[] {
  const keys: string[] = []
  for (let i=0; i<localStorage.length; i++) { const key = localStorage.key(i); if (key) keys.push(key) }
  return keys
}

/** Only live heads carry text. Concurrent sibling heads become separate notebooks. */
function readState(): {notebooks: Notebook[]; heads: Map<string, HeadRevision>} {
  if (typeof window === "undefined") return {notebooks: [], heads: new Map()}
  const legacy = readLegacyState()
  const records = headRecords()
  const covered = new Set(records.flatMap(r => r.legacyRevisions))
  for (const [id, record] of legacy.heads) {
    if (!covered.has(record.revision)) records.push({...record, id, legacyRevisions: [record.revision, `legacy:${record.id}`]})
  }
  validateRevisions(records)
  const parents = new Set(records.map(r => r.parent))
  const groups = new Map<string, HeadRevision[]>()
  for (const record of records) {
    if (parents.has(record.revision)) continue
    const group = groups.get(record.id) ?? []
    group.push(record)
    groups.set(record.id, group)
  }
  const heads = new Map<string, HeadRevision>(), notebooks: Notebook[] = []
  for (const [id, group] of groups) {
    let preferred: string | null = null
    try { preferred = localStorage.getItem(HEAD_PREFIX + id) } catch { /* Optional head hint. */ }
    group.sort((a,b) => a.revision.localeCompare(b.revision))
    const main = group.find(r => r.revision === preferred) ?? group[0]
    for (const record of group) {
      const displayId = record === main ? id : `${id}-conflict-${record.revision}`
      heads.set(displayId, record)
      if (record.notebook) notebooks.push({...record.notebook, id: displayId, revision: record.revision})
    }
  }
  return {notebooks, heads}
}

function readAll(): Notebook[] { return readState().notebooks }

/** Reclaim superseded text only after the successor is durable. Never rewrite another live head. */
function compactStorage() {
  const records = headRecords()
  const parents = new Set(records.map(r => r.parent))
  const covered = new Set(records.flatMap(r => r.legacyRevisions))
  for (const record of records) if (parents.has(record.revision) && record.storageKey) localStorage.removeItem(record.storageKey)
  // Legacy ancestry is small metadata; strip its full-text copies during migration.
  const legacy = readLegacyState()
  const legacyHeads = new Set([...legacy.heads.values()].map(r => r.revision))
  for (const key of storageKeys()) {
    if (!key.startsWith(REVISION_PREFIX) || key.startsWith(V2_PREFIX)) continue
    const raw = localStorage.getItem(key)
    if (!raw) continue
    const data = JSON.parse(raw)
    const old: Revision[] = Array.isArray(data.revisions) ? data.revisions : [data]
    let changed = false
    const revisions = old.map(record => {
      if (record.notebook && (covered.has(record.revision) || !legacyHeads.has(record.revision))) { changed = true; return {...record, notebook: null} }
      return record
    })
    if (changed) localStorage.setItem(key, JSON.stringify({version: 1, revisions}))
  }
  const raw = readLibraryData()
  if (raw) {
    const old = JSON.parse(raw) as Notebook[]
    const remaining = old.filter(n => !covered.has(`legacy:${n.id}`))
    if (remaining.length !== old.length) localStorage.setItem(LIBRARY_KEY, JSON.stringify(remaining))
  }
}

function appendHead(id: string, parent: string | null, notebook: Notebook | null, legacyRevisions: string[] = []): HeadRevision {
  if (notebook && notebook.text.length > MAX_NOTEBOOK_CHARACTERS) throw new NotebookStorageError("Notebook is too large — split it into smaller notebooks (max 1,000,000 characters).")
  if (notebook && !isNotebook(notebook)) throw new NotebookStorageError("The notebook data is invalid; nothing was saved.")
  const revision = `${Date.now().toString(36).padStart(10, "0")}-${uid()}`
  const record: HeadRevision = {id, parent, notebook, revision, legacyRevisions}
  const key = V2_PREFIX + revision
  try {
    try { localStorage.setItem(key, JSON.stringify({version: 2, ...record})) }
    catch { compactStorage(); localStorage.setItem(key, JSON.stringify({version: 2, ...record})) }
  } catch (error) { throw storageFailure(error) }
  // The immutable head is durable even if this optional selection hint fails.
  try { localStorage.setItem(HEAD_PREFIX + id, revision) } catch { /* Siblings still resolve deterministically. */ }
  try { compactStorage() } catch { /* A future save can retry cleanup; never hide a durable save. */ }
  return record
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
  readAll() // Validate existing data before writing.
  notebook.revision = appendHead(notebook.id, null, notebook).revision
  return notebook
}

export function updateNotebook(
  id: string,
  patch: Partial<Pick<Notebook, "title" | "text">>,
  expectedRevision?: string,
): Notebook | undefined {
  const state = readState()
  const here = state.notebooks.find((n) => n.id === id)
  const head = state.heads.get(id)
  if (!here || !head) return undefined
  // A stale editor gets its own notebook; compaction never needs its old full text.
  const stale = expectedRevision !== undefined && expectedRevision !== head.revision
  const targetId = stale ? `${id}-conflict-${uid()}` : id
  const next: Notebook = {
    ...here, ...patch, id: targetId,
    title: (patch.title ?? here.title).trim() || "Untitled",
    updatedAt: new Date().toISOString(),
  }
  const saved = appendHead(targetId, stale ? expectedRevision! : head.revision, next, head.legacyRevisions)
  return readState().notebooks.find(n => n.revision === saved.revision) ?? {...next, revision: saved.revision}
}

/** Add notebooks as they are (import), keeping their ids and dates. */
export function addNotebooks(notebooks: Notebook[]) {
  if (!notebooks.length) return
  const {notebooks: existing, heads} = readState()
  const ids = new Set(existing.map((n) => n.id))
  for (const notebook of notebooks) {
    if (ids.has(notebook.id)) throw new NotebookStorageError("An imported notebook id already exists; nothing was overwritten.")
    ids.add(notebook.id)
  }
  // Imported ids are prevalidated; a failed import removes only its own new records.
  const written: string[] = []
  try {
    for (const notebook of notebooks) {
      const deleted = heads.get(notebook.id)
      const saved = appendHead(notebook.id, deleted?.revision ?? null, notebook, deleted?.legacyRevisions)
      written.push(V2_PREFIX + saved.revision)
    }
  } catch (error) {
    for (const key of written) localStorage.removeItem(key)
    throw error
  }
}

export function deleteNotebook(id: string) {
  const head = readState().heads.get(id)
  if (head) appendHead(id, head.revision, null, head.legacyRevisions)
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
