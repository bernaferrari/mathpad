import {convertSource, getNumberStyle, type DecimalMark} from "./locale"
import { MAX_NOTEBOOK_CHARACTERS } from "../math/limits"
import {
  broadcastNotebookChange,
  idbClearUnusedBlobs,
  idbDeleteRevision,
  idbLoadAll,
  idbPutRevision,
  isIdbAvailable,
  requestPersistentStorage,
  type StoredRevisionRecord,
} from "./idb-storage"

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
  /** Grammar of the stored text. */
  decimal: DecimalMark
  /** Optional subject / folder group for sidebar organization. */
  folder?: string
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
    typeof n.updatedAt === "string" && Number.isFinite(Date.parse(n.updatedAt)) &&
    (n.decimal === "." || n.decimal === ",") &&
    (n.folder === undefined || typeof n.folder === "string")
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

/** Preserve unreadable current records verbatim for recovery. */
export function readRecoveryData(): string {
  const revisions: Record<string, string | null> = {}
  try {
    for (const key of storageKeys()) if (key.startsWith(V2_PREFIX)) revisions[key] = localStorage.getItem(key)
  } catch (error) { throw storageFailure(error) }
  return JSON.stringify({app: "mathpad-recovery", revisions})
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

const V2_PREFIX = `${REVISION_PREFIX}v2:`
const HEAD_PREFIX = `${LIBRARY_KEY}.head:`
interface HeadRevision extends Revision {
  storageKey?: string
}

// Revision keys are immutable. Reuse parsed records while still discovering new
// keys synchronously, including another tab's write before its storage event.
const recordIndex = new Map<string, HeadRevision>()
let indexedStorage: Storage | undefined
if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("storage", event => {
  if (event.key === null) recordIndex.clear()
  else recordIndex.delete(event.key)
})

/**
 * Above this many characters a notebook's text spills into IndexedDB, leaving
 * only a ~200-byte stub in localStorage — the library can hold tens of MB of
 * notebooks without hitting the ~5 MB localStorage quota.
 */
export const IDB_SPILL_THRESHOLD = 65_536

const idbBlobs = new Map<string, string>()
const idbRecords = new Map<string, HeadRevision>()
let idbHydrated = false
let hydratePromise: Promise<void> | null = null

function idbReady() {
  return idbHydrated && isIdbAvailable()
}

function resolveTextRef(record: HeadRevision) {
  const notebook = record.notebook as (Notebook & {textRef?: string}) | null
  if (notebook?.textRef) {
    const text = idbBlobs.get(notebook.textRef)
    // Pre-hydration the blob may simply not be loaded yet; resolveTextRef re-runs
    // on every headRecords() read, so the stub self-heals once hydration lands.
    if (text !== undefined) notebook.text = text
  }
}

/**
 * Load spilled notebook text and mirrored revisions from IndexedDB into memory
 * once at boot, migrating any localStorage-only records across in the
 * background. Reads stay synchronous afterwards.
 */
export function hydrateNotebookStorage(): Promise<void> {
  // Memoized only while in flight: a cross-tab broadcast rehydrates so new
  // blobs and revisions written by the other tab become visible here.
  if (!hydratePromise) hydratePromise = (async () => {
    if (!isIdbAvailable()) return
    void requestPersistentStorage()
    let records: HeadRevision[] = []
    try {
      const {revisions, blobs} = await idbLoadAll()
      for (const [key, text] of blobs) idbBlobs.set(key, text)
      for (const stored of revisions) {
        if (!stored || typeof stored.revision !== "string") continue
        const record: HeadRevision = {id: stored.id, parent: stored.parent, revision: stored.revision, notebook: stored.notebook as Notebook | null}
        resolveTextRef(record)
        idbRecords.set(record.revision, record)
      }
    } catch { /* IndexedDB is an overflow mirror; localStorage alone still works. */ }
    idbHydrated = true
    // Migrate localStorage-only records into IndexedDB so no save exists in
    // just one of the two stores.
    try { records = headRecords() } catch { /* Corrupt localStorage must not be touched. */ }
    for (const record of records) {
      if (idbRecords.has(record.revision)) continue
      const notebook = record.notebook as (Notebook & {textRef?: string}) | null
      if (notebook?.textRef && !idbBlobs.has(notebook.textRef)) continue
      const stored: StoredRevisionRecord = {version: 2, id: record.id, parent: record.parent, revision: record.revision, notebook}
      idbRecords.set(record.revision, record)
      idbPutRevision(stored).catch(() => {})
    }
  })().catch(() => { idbHydrated = isIdbAvailable() }).finally(() => { hydratePromise = null })
  return hydratePromise
}

function headRecords(): HeadRevision[] {
  const records: HeadRevision[] = []
  if (indexedStorage !== localStorage) { recordIndex.clear(); indexedStorage = localStorage }
  const keys = storageKeys(), present = new Set(keys)
  for (const key of recordIndex.keys()) if (!present.has(key)) recordIndex.delete(key)
  try {
    for (const key of keys) {
      if (!key.startsWith(V2_PREFIX)) continue
      const cached = recordIndex.get(key)
      if (cached) { records.push(cached); continue }
      const raw = localStorage.getItem(key)
      if (!raw) continue // another tab just compacted it
      const record = JSON.parse(raw)
      if (record.version !== 2 || typeof record.id !== "string" || typeof record.revision !== "string" ||
          !(record.parent === null || typeof record.parent === "string") ||
          !(record.notebook === null || isNotebook(record.notebook))) throw new Error("Invalid notebook head")
      const indexed: HeadRevision = {...record, storageKey: key}
      recordIndex.set(key, indexed)
      records.push(indexed)
    }
  } catch (error) { throw new NotebookStorageError("Your saved notebook revisions couldn't be read. Download the saved data for recovery; it hasn't been changed.", {cause: error}) }
  for (const record of records) resolveTextRef(record)
  if (idbHydrated) {
    const present = new Set(records.map((record) => record.revision))
    for (const [revision, record] of idbRecords) {
      if (present.has(revision)) continue
      // A revision only lives in IndexedDB when another tab wrote it there and
      // this tab's localStorage write is still pending or was compacted away.
      resolveTextRef(record)
      records.push(record)
    }
  }
  validateRevisions(records)
  return records
}

function storageKeys(): string[] {
  const keys: string[] = []
  try {
    for (let i=0; i<localStorage.length; i++) { const key = localStorage.key(i); if (key) keys.push(key) }
  } catch (error) { throw storageFailure(error) }
  return keys
}

/** Only live heads carry text. Concurrent sibling heads become separate notebooks. */
function readState(): {notebooks: Notebook[]; heads: Map<string, HeadRevision>} {
  if (typeof window === "undefined") return {notebooks: [], heads: new Map()}
  const records = headRecords()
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
      if (record.notebook) {
        const {textRef: _ref, ...cleanNotebook} = record.notebook as Notebook & {textRef?: string}
        notebooks.push({...cleanNotebook, id: displayId, revision: record.revision})
      }
    }
  }
  return {notebooks, heads}
}

function readAll(): Notebook[] { return readState().notebooks }

/** Reclaim superseded text only after the successor is durable. Never rewrite another live head. */
function compactStorage() {
  const records = headRecords()
  const parents = new Set(records.map(r => r.parent))
  for (const record of records) if (parents.has(record.revision) && record.storageKey) localStorage.removeItem(record.storageKey)
  if (idbReady()) {
    for (const record of records) {
      if (!parents.has(record.revision)) continue
      idbRecords.delete(record.revision)
      idbDeleteRevision(record.revision, record.revision).catch(() => {})
    }
    const live = new Set<string>()
    for (const record of records) {
      if (parents.has(record.revision)) continue
      const notebook = record.notebook as (Notebook & {textRef?: string}) | null
      if (notebook?.textRef) live.add(notebook.textRef)
    }
    idbClearUnusedBlobs(live).catch(() => {})
  }
}

function appendHead(id: string, parent: string | null, notebook: Notebook | null): HeadRevision {
  if (notebook && notebook.text.length > MAX_NOTEBOOK_CHARACTERS) throw new NotebookStorageError("Notebook is too large — split it into smaller notebooks (max 1,000,000 characters).")
  if (notebook && !isNotebook(notebook)) throw new NotebookStorageError("The notebook data is invalid; nothing was saved.")
  const revision = `${Date.now().toString(36).padStart(10, "0")}-${uid()}`
  const record: HeadRevision = {id, parent, notebook, revision}
  const key = V2_PREFIX + revision
  // Large notebook texts spill into IndexedDB; localStorage keeps only a stub.
  // The same spill is the fallback when a full write breaks the quota but
  // IndexedDB has room.
  let blobKey: string | undefined
  let storedRecord = record
  const canSpill = !!notebook && idbReady()
  if (notebook && notebook.text.length > IDB_SPILL_THRESHOLD && canSpill) {
    blobKey = revision
    storedRecord = {...record, notebook: {...notebook, text: "", textRef: blobKey} as Notebook}
  }
  let json = JSON.stringify({version: 2, ...storedRecord})
  try {
    try { localStorage.setItem(key, json) }
    catch {
      compactStorage()
      try { localStorage.setItem(key, json) }
      catch (secondError) {
        if (!blobKey && canSpill && notebook) {
          blobKey = revision
          storedRecord = {...record, notebook: {...notebook, text: "", textRef: blobKey} as Notebook}
          json = JSON.stringify({version: 2, ...storedRecord})
          localStorage.setItem(key, json)
        } else throw secondError
      }
    }
  } catch (error) { throw storageFailure(error) }
  if (idbReady()) {
    if (blobKey && notebook) idbBlobs.set(blobKey, notebook.text)
    const mirror: StoredRevisionRecord = {
      version: 2, id, parent, revision,
      notebook: storedRecord.notebook ? {...storedRecord.notebook} as StoredRevisionRecord["notebook"] & object : null,
    }
    idbRecords.set(revision, {...storedRecord, notebook: storedRecord.notebook})
    if (blobKey && notebook) resolveTextRef(idbRecords.get(revision)!)
    // Broadcast only after the blob is durable in IndexedDB: another tab that
    // reads the spilled stub must already find the text there.
    idbPutRevision(mirror, blobKey ? notebook?.text : undefined).then(
      () => broadcastNotebookChange(),
      () => {
        // The IndexedDB write failed: never strand the text as an empty stub —
        // fall back to a full localStorage record when it fits.
        if (blobKey && notebook && notebook.text.length <= MAX_NOTEBOOK_CHARACTERS) {
          try {
            const full = JSON.stringify({version: 2, ...record})
            localStorage.setItem(key, full)
            recordIndex.delete(key)
          } catch { /* Quota really is full; the in-memory copy still serves this tab. */ }
        }
        broadcastNotebookChange()
      },
    )
  }
  // The immutable head is durable even if this optional selection hint fails.
  try { localStorage.setItem(HEAD_PREFIX + id, revision) } catch { /* Siblings still resolve deterministically. */ }
  try {
    // The durable successor makes only its direct parent reclaimable. Sibling
    // heads have distinct keys and are never touched by this fast path.
    if (parent) {
      localStorage.removeItem(V2_PREFIX + parent)
      recordIndex.delete(V2_PREFIX + parent)
      if (idbReady()) {
        idbRecords.delete(parent)
        idbBlobs.delete(parent)
        idbDeleteRevision(parent, parent).catch(() => {})
      }
    }
  } catch { /* A future save can retry cleanup; never hide a durable save. */ }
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

/**
 * Rename a notebook by rewriting what names it: its first `# ` heading, or a
 * new heading on top when it has none (names always come from the text).
 */
export function retitleText(text: string, title: string): string {
  const name = title.trim().replace(/\s+/g, " ")
  if (!name) return text
  const lines = text.split("\n")
  const first = lines.findIndex((l) => l.trim() !== "")
  if (first !== -1) {
    const heading = lines[first].match(/^(\s*#{1,2}\s+)/)
    if (heading) {
      lines[first] = `${heading[1]}${name}`
      return lines.join("\n")
    }
  }
  return text.trim() === "" ? `# ${name}\n` : `# ${name}\n${text}`
}

export function listNotebooks(): Notebook[] {
  return readAll()
    .map((n) => ({ ...n, text: convertSource(n.text, n.decimal, getNumberStyle().decimal), decimal: getNumberStyle().decimal, title: titleFromText(n.text) ?? n.title }))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
}

export function getNotebook(id: string): Notebook | undefined {
  return readAll().find((n) => n.id === id)
}

export function createNotebook(input: { title: string; text: string; folder?: string }): Notebook {
  const folder = input.folder?.trim() || undefined
  const notebook: Notebook = {
    id: uid(),
    title: input.title.trim() || "Untitled",
    text: input.text,
    decimal: getNumberStyle().decimal,
    updatedAt: new Date().toISOString(),
    ...(folder ? { folder } : {}),
  }
  readAll() // Validate existing data before writing.
  notebook.revision = appendHead(notebook.id, null, notebook).revision
  return notebook
}

export function updateNotebook(
  id: string,
  patch: Partial<Pick<Notebook, "title" | "text" | "folder">>,
  expectedRevision?: string,
): Notebook | undefined {
  const state = readState()
  const here = state.notebooks.find((n) => n.id === id)
  const head = state.heads.get(id)
  if (!here || !head) return undefined
  // A stale editor gets its own notebook; compaction never needs its old full text.
  const stale = expectedRevision !== undefined && expectedRevision !== head.revision
  const targetId = stale ? `${id}-conflict-${uid()}` : id
  const nextFolder = "folder" in patch ? (patch.folder?.trim() || undefined) : here.folder
  const next: Notebook = {
    ...here, ...patch, id: targetId,
    ...(patch.text !== undefined ? {decimal: getNumberStyle().decimal} : {}),
    title: (patch.title ?? here.title).trim() || "Untitled",
    updatedAt: new Date().toISOString(),
  }
  if (nextFolder) next.folder = nextFolder
  else delete next.folder
  const saved = appendHead(targetId, stale ? expectedRevision! : head.revision, next)
  return {...next, revision: saved.revision}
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
      const saved = appendHead(notebook.id, deleted?.revision ?? null, notebook)
      written.push(V2_PREFIX + saved.revision)
    }
  } catch (error) {
    for (const key of written) localStorage.removeItem(key)
    throw error
  }
}

export function deleteNotebook(id: string) {
  const head = readState().heads.get(id)
  if (head) appendHead(id, head.revision, null)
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
