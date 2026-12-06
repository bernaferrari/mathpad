import { convertSource, getNumberStyle, type DecimalMark } from "./locale"
import { fencedLines } from "./diagrams"
import { plainText } from "./inline-format"
import { MAX_NOTEBOOK_CHARACTERS } from "../math/limits"
import {
  broadcastNotebookChange,
  idbDeleteBlobs,
  idbDeleteRevision,
  idbLoadAll,
  idbPutBlobs,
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
  /**
   * A name someone explicitly chose for a notebook whose text has no heading —
   * provenance the resolver trusts even when the name happens to match the
   * first line. Absent on legacy records, which keep the read-only heuristic.
   */
  explicitTitle?: string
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
  if ("explicitTitle" in n && typeof n.explicitTitle !== "string") return false
  return (
    typeof n.id === "string" &&
    n.id.trim().length > 0 &&
    typeof n.title === "string" &&
    typeof n.text === "string" &&
    typeof n.updatedAt === "string" &&
    Number.isFinite(Date.parse(n.updatedAt)) &&
    (n.decimal === "." || n.decimal === ",") &&
    (n.folder === undefined || typeof n.folder === "string")
  )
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
export async function readRecoveryData(): Promise<string> {
  const revisions: Record<string, string | null> = {}
  let library: string | null = null
  let localStorageError = false
  try {
    library = localStorage.getItem(LIBRARY_KEY)
    for (const key of storageKeys()) {
      if (key.startsWith(REVISION_PREFIX) || key.startsWith(SPILL_PREFIX)) revisions[key] = localStorage.getItem(key)
    }
  } catch {
    localStorageError = true
  }

  // Read the raw IDB snapshot directly. Hydration can reject the library
  // before making its valid records and their referenced bodies available.
  const snapshot = isIdbAvailable() ? await idbLoadAll().catch(() => null) : null
  if (localStorageError && !snapshot)
    throw new NotebookStorageError("Neither browser store could be read for recovery.")
  return JSON.stringify({
    app: "mathpad-recovery",
    library,
    revisions,
    ...(snapshot ? { indexedDB: { revisions: snapshot.revisions, blobs: Object.fromEntries(snapshot.blobs) } } : {}),
    ...(localStorageError || (isIdbAvailable() && !snapshot) ? { incomplete: true } : {}),
  })
}

/** Legacy notebooks remain recoverable. Do not collect any of their photos. */
export function legacyNotebooksMayExist(): boolean {
  const library = localStorage.getItem(LIBRARY_KEY)
  if (library !== null && library.trim() !== "[]") return true
  return storageKeys().some((key) => key.startsWith(REVISION_PREFIX) && !key.startsWith(V2_PREFIX))
}

export const REVISION_PREFIX = `${LIBRARY_KEY}.revision:`

/**
 * Durability journal for spilled notebook text: before a spill stub is
 * published, the full text is written here synchronously, so the bytes are
 * never held only in memory. The key is dropped once the IndexedDB mirror
 * transaction confirms — or retried into IndexedDB by the next hydration.
 */
const SPILL_PREFIX = `${LIBRARY_KEY}.spill:`

interface Revision {
  id: string
  revision: string
  parent: string | null
  notebook: Notebook | null
}

/** Missing parents are normal after compaction; cycles and duplicate identities are not. */
function validateRevisions(records: Revision[]) {
  const byRevision = new Map<string, Revision>()
  const corrupt = () =>
    new NotebookStorageError(
      "Your saved notebook revisions couldn't be read. Download the saved data for recovery; it hasn't been changed.",
    )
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
if (typeof window !== "undefined" && window.addEventListener)
  window.addEventListener("storage", (event) => {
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
// Writes this tab has sent to IndexedDB but not yet confirmed: a rehydration
// racing them must not prune them as if another tab had compacted them away.
const pendingIdbWrites = new Map<string, { record: HeadRevision; blobKey?: string; blob?: string }>()
// Revisions this tab itself retired (superseded or compacted away). They are
// immutable, so they can never become live again — hydration must not reinsert
// them, whether they come from the mirror or from this tab's own pending writes.
const retiredRevisions = new Set<string>()
let idbHydrated = false
let hydratePromise: Promise<boolean> | null = null

function idbReady() {
  return idbHydrated && isIdbAvailable()
}

/**
 * Load spilled notebook text and mirrored revisions from IndexedDB into memory,
 * migrating any localStorage-only records and unpublished spill journals across.
 * Resolves true when a complete usable snapshot was loaded; false when the
 * database is inaccessible or the read failed — in which case any prior
 * complete cache is preserved untouched and no migration is attempted.
 */
export function hydrateNotebookStorage(): Promise<boolean> {
  // Memoized only while in flight: a cross-tab broadcast rehydrates so new
  // blobs and revisions written by the other tab become visible here.
  if (!hydratePromise)
    hydratePromise = (async (): Promise<boolean> => {
      if (!isIdbAvailable()) return false
      void requestPersistentStorage()
      let snapshot: { revisions: StoredRevisionRecord[]; blobs: Map<string, string> }
      try {
        snapshot = await idbLoadAll()
      } catch {
        // Preserve the prior complete cache on a transient failure; without a
        // full snapshot, pruning would mistake missing data for deleted data.
        return false
      }
      // A malformed entry is not an empty library: the snapshot is only usable
      // when every record is a valid head, or pruning would mistake unreadable
      // data for deleted data — and green-light photo collection on top of it.
      const validHead = (stored: StoredRevisionRecord): boolean =>
        !!stored &&
        stored.version === 2 &&
        typeof stored.id === "string" &&
        typeof stored.revision === "string" &&
        (stored.parent === null || typeof stored.parent === "string") &&
        (stored.notebook === null ||
          (isNotebook(stored.notebook) &&
            ((stored.notebook as Notebook & { textRef?: string }).textRef === undefined ||
              (stored.notebook as Notebook & { textRef?: string }).textRef === stored.revision)))
      if (snapshot.revisions.some((stored) => !validHead(stored))) return false
      // Replace rather than merge: revisions another tab compacted or deleted
      // out of IndexedDB must be pruned here too, or they resurrect forever as
      // phantom conflict copies.
      idbBlobs.clear()
      idbRecords.clear()
      for (const [key, text] of snapshot.blobs) idbBlobs.set(key, text)
      for (const stored of snapshot.revisions) {
        if (retiredRevisions.has(stored.revision)) continue
        const record: HeadRevision = {
          id: stored.id,
          parent: stored.parent,
          revision: stored.revision,
          notebook: stored.notebook as Notebook | null,
        }
        idbRecords.set(record.revision, record)
      }
      // This tab's own in-flight writes survive the prune: they are durable in
      // memory and will land in IndexedDB when the write completes — except any
      // this tab has itself retired since.
      for (const [revision, pending] of pendingIdbWrites) {
        if (retiredRevisions.has(revision)) continue
        if (pending.blobKey && pending.blob !== undefined) idbBlobs.set(pending.blobKey, pending.blob)
        idbRecords.set(revision, pending.record)
      }
      idbHydrated = true
      // Migrate localStorage-only records into IndexedDB so no save exists in
      // just one of the two stores.
      let records: HeadRevision[] = []
      try {
        records = headRecords()
      } catch {
        /* Corrupt localStorage must not be touched. */
      }
      for (const record of records) {
        if (idbRecords.has(record.revision) || retiredRevisions.has(record.revision)) continue
        const notebook = record.notebook as (Notebook & { textRef?: string }) | null
        if (notebook?.textRef && !idbBlobs.has(notebook.textRef)) continue
        const stored: StoredRevisionRecord = {
          version: 2,
          id: record.id,
          parent: record.parent,
          revision: record.revision,
          notebook,
        }
        idbRecords.set(record.revision, record)
        idbPutRevision(stored).catch(() => {})
      }
      // Retry unpublished spill journals: mirror the validated stub plus the
      // journaled bytes in one transaction, and only then drop the journal.
      try {
        const byRevision = new Map(records.map((record) => [record.revision, record]))
        for (const key of storageKeys()) {
          if (!key.startsWith(SPILL_PREFIX)) continue
          const revision = key.slice(SPILL_PREFIX.length)
          if (retiredRevisions.has(revision)) {
            try {
              localStorage.removeItem(key)
            } catch {
              /* best effort */
            }
            continue
          }
          const text = localStorage.getItem(key)
          if (text == null) continue
          // Migrate only a journal that belongs to a validated head stub stored
          // under exactly its own canonical key. Cross-referenced, orphaned or
          // unreadable journals are left untouched for recovery.
          const record = byRevision.get(revision)
          const stub = record?.notebook as (Notebook & { textRef?: string }) | null | undefined
          if (!record || record.storageKey !== V2_PREFIX + revision || !stub?.textRef || stub.textRef !== revision)
            continue
          const stored: StoredRevisionRecord = {
            version: 2,
            id: record.id,
            parent: record.parent,
            revision,
            notebook: stub as StoredRevisionRecord["notebook"],
          }
          try {
            await idbPutRevision(stored, text)
            // The put outlived its context: a retirement or removal racing the
            // await must not be re-added to the cache or resurrect the mirror.
            if (retiredRevisions.has(revision)) continue
            if (localStorage.getItem(V2_PREFIX + revision) == null) continue
            idbBlobs.set(revision, text)
            idbRecords.set(revision, { id: record.id, parent: record.parent, revision, notebook: record.notebook })
            localStorage.removeItem(key)
          } catch {
            /* The journal stays for the next hydration. */
          }
        }
      } catch {
        /* Journal migration is best-effort; the journal remains durable. */
      }
      return true
    })().finally(() => {
      hydratePromise = null
    })
  return hydratePromise
}

function headRecords(): HeadRevision[] {
  const records: HeadRevision[] = []
  if (indexedStorage !== localStorage) {
    recordIndex.clear()
    indexedStorage = localStorage
  }
  const keys = storageKeys(),
    present = new Set(keys)
  for (const key of recordIndex.keys()) if (!present.has(key)) recordIndex.delete(key)
  try {
    for (const key of keys) {
      if (!key.startsWith(V2_PREFIX)) continue
      const cached = recordIndex.get(key)
      if (cached) {
        records.push(cached)
        continue
      }
      const raw = localStorage.getItem(key)
      if (!raw) continue // another tab just compacted it
      const record = JSON.parse(raw)
      if (
        record.version !== 2 ||
        typeof record.id !== "string" ||
        typeof record.revision !== "string" ||
        !(record.parent === null || typeof record.parent === "string") ||
        !(record.notebook === null || isNotebook(record.notebook))
      )
        throw new Error("Invalid notebook head")
      const indexed: HeadRevision = { ...record, storageKey: key }
      recordIndex.set(key, indexed)
      records.push(indexed)
    }
  } catch (error) {
    throw new NotebookStorageError(
      "Your saved notebook revisions couldn't be read. Download the saved data for recovery; it hasn't been changed.",
      { cause: error },
    )
  }
  if (idbHydrated) {
    const present = new Set(records.map((record) => record.revision))
    for (const [revision, record] of idbRecords) {
      if (present.has(revision) || retiredRevisions.has(revision)) continue
      // A revision only lives in IndexedDB when another tab wrote it there and
      // this tab's localStorage write is still pending or was compacted away.
      records.push(record)
    }
  }
  validateRevisions(records)
  return records
}

function storageKeys(): string[] {
  const keys: string[] = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key) keys.push(key)
    }
  } catch (error) {
    throw storageFailure(error)
  }
  return keys
}

/** Only live heads carry text. Concurrent sibling heads become separate notebooks. */
function readState(): { notebooks: Notebook[]; heads: Map<string, HeadRevision> } {
  if (typeof window === "undefined") return { notebooks: [], heads: new Map() }
  const records = headRecords()
  const parents = new Set(records.map((r) => r.parent))
  const groups = new Map<string, HeadRevision[]>()
  for (const record of records) {
    if (parents.has(record.revision)) continue
    const group = groups.get(record.id) ?? []
    group.push(record)
    groups.set(record.id, group)
  }
  const heads = new Map<string, HeadRevision>(),
    notebooks: Notebook[] = []
  for (const [id, group] of groups) {
    let preferred: string | null = null
    try {
      preferred = localStorage.getItem(HEAD_PREFIX + id)
    } catch {
      /* Optional head hint. */
    }
    group.sort((a, b) => a.revision.localeCompare(b.revision))
    const main = group.find((r) => r.revision === preferred) ?? group[0]
    for (const record of group) {
      const displayId = record === main ? id : `${id}-conflict-${record.revision}`
      heads.set(displayId, record)
      if (record.notebook) {
        const { textRef, ...cleanNotebook } = record.notebook as Notebook & { textRef?: string }
        // Resolve spilled text without mutating the cached stub. An empty string
        // is a legitimate notebook; only a missing resolution is an error.
        const text = textRef
          ? (idbBlobs.get(textRef) ?? localStorage.getItem(SPILL_PREFIX + textRef) ?? undefined)
          : cleanNotebook.text
        if (text == null)
          throw new NotebookStorageError(
            "Saved notebook text could not be loaded. Retry or download the saved data for recovery; it hasn't been changed.",
          )
        notebooks.push({ ...cleanNotebook, text, id: displayId, revision: record.revision })
      }
    }
  }
  return { notebooks, heads }
}

function readAll(): Notebook[] {
  return readState().notebooks
}

const TOMBSTONE_TTL_MS = 10 * 60 * 1000

/** Reclaim specific validated superseded revisions and expired tombstones. Never rewrite another live head. */
function compactStorage() {
  const records = headRecords()
  const parents = new Set(records.map((r) => r.parent))
  const liveIds = new Set<string>()
  const now = Date.now()
  for (const record of records) {
    if (parents.has(record.revision)) {
      retireRevision(record)
      continue
    }
    if (record.notebook) {
      liveIds.add(record.id)
      continue
    }
    // Reclaim aged tombstones that are no longer referenced as parents.
    const ts = parseInt(record.revision.split("-")[0], 36)
    if (Number.isFinite(ts) && now - ts > TOMBSTONE_TTL_MS) {
      retireRevision(record)
    } else {
      liveIds.add(record.id)
    }
  }
  // Remove orphaned HEAD_PREFIX hints for deleted notebooks.
  try {
    const staleHeads: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith(HEAD_PREFIX) && !liveIds.has(k.slice(HEAD_PREFIX.length))) {
        staleHeads.push(k)
      }
    }
    for (const k of staleHeads) localStorage.removeItem(k)
  } catch {
    /* best effort */
  }
}

/** Remove one superseded revision's durable copies everywhere, including its journal. */
function retireRevision(record: HeadRevision) {
  // Without IndexedDB there is no mirror the guard could ever be needed for —
  // don't accumulate one entry per keystroke for the life of the tab.
  if (isIdbAvailable()) retiredRevisions.add(record.revision)
  if (record.storageKey) {
    try {
      localStorage.removeItem(record.storageKey)
    } catch {
      /* best effort */
    }
    recordIndex.delete(record.storageKey)
  } else {
    try {
      localStorage.removeItem(V2_PREFIX + record.revision)
    } catch {
      /* best effort */
    }
    recordIndex.delete(V2_PREFIX + record.revision)
  }
  try {
    localStorage.removeItem(SPILL_PREFIX + record.revision)
  } catch {
    /* best effort */
  }
  if (idbReady()) {
    idbRecords.delete(record.revision)
    idbBlobs.delete(record.revision)
    pendingIdbWrites.delete(record.revision)
    idbDeleteRevision(record.revision, record.revision).then(
      () => {
        // Once the delete is durable, only a hydration already in flight could
        // still hold a snapshot containing the old revision. After it settles no
        // read can resurrect the revision, so the guard has served its purpose.
        const drop = () => {
          retiredRevisions.delete(record.revision)
        }
        const inFlight = hydratePromise
        if (inFlight) void inFlight.then(drop, drop)
        else drop()
      },
      () => {
        /* The mirror copy may still exist: keep the guard. */
      },
    )
  }
}

interface PreparedHead {
  record: HeadRevision
  storedRecord: HeadRevision
  key: string
  blobKey?: string
  journalKey?: string
  staged?: boolean
  mirror: StoredRevisionRecord
}

function newRevision() {
  return `${Date.now().toString(36).padStart(10, "0")}-${uid()}`
}

/**
 * Publish only the local revision keys for a head — no mirrors, head hints,
 * parent deletion or broadcasts yet — so a batch can validate and roll back
 * atomically. The full text becomes durable synchronously: either inline in
 * the revision record, or in the spill journal written before the stub.
 * `staged` means the blob bytes are already durable in IndexedDB (pre-staged
 * batch import), so no local journal is needed for the spill.
 */
function prepareHead(
  id: string,
  parent: string | null,
  notebook: Notebook | null,
  predeterminedRevision?: string,
  staged?: boolean,
  compactOnFailure = true,
): PreparedHead {
  if (notebook && notebook.text.length > MAX_NOTEBOOK_CHARACTERS)
    throw new NotebookStorageError(
      "Notebook is too large — split it into smaller notebooks (max 1,000,000 characters).",
    )
  if (notebook && !isNotebook(notebook))
    throw new NotebookStorageError("The notebook data is invalid; nothing was saved.")
  const revision = predeterminedRevision ?? newRevision()
  const record: HeadRevision = { id, parent, notebook, revision }
  const key = V2_PREFIX + revision
  let stubRecord: HeadRevision | undefined
  const makeStub = (): HeadRevision =>
    (stubRecord ??= { ...record, notebook: { ...notebook!, text: "", textRef: revision } as Notebook })
  const journalKey = SPILL_PREFIX + revision
  // Large texts spill first only when there is somewhere durable for the bytes
  // beyond the journal: pre-staged in IndexedDB, or a mirrorable database.
  // Otherwise the ordinary full localStorage record is the primary form, as it
  // always was — spilling remains the quota fallback for any size. The journal
  // is the synchronous durable copy — no bytes ever live only in memory — so
  // spilling is sound even before IndexedDB confirms the mirror.
  const spillFirst = !!notebook && notebook.text.length > IDB_SPILL_THRESHOLD && (staged || idbReady())
  const forms: ("spill" | "full")[] = []
  if (spillFirst) forms.push("spill")
  else {
    forms.push("full")
    if (notebook) forms.push("spill")
  }
  let blobKey: string | undefined
  let storedRecord = record
  let journalWritten = false
  let lastError: unknown
  let written = false
  outer: for (const form of forms) {
    for (let retry = 0; retry < 2; retry++) {
      try {
        if (form === "spill") {
          blobKey = revision
          storedRecord = makeStub()
          const json = JSON.stringify({ version: 2, ...storedRecord })
          if (!staged) {
            try {
              localStorage.setItem(journalKey, notebook!.text)
              journalWritten = true
            } catch (journalError) {
              // If localStorage is full (QuotaExceededError) and IndexedDB is available,
              // spill directly to IndexedDB + tiny stub in localStorage rather than failing
              // by trying to fit the full text into an already-full localStorage.
              if (!idbReady()) throw journalError
            }
          }
          try {
            localStorage.setItem(key, json)
          } catch (stubError) {
            if (journalWritten) {
              try {
                localStorage.removeItem(journalKey)
              } catch {
                /* best effort */
              }
              journalWritten = false
            }
            throw stubError
          }
        } else {
          localStorage.setItem(key, JSON.stringify({ version: 2, ...record }))
        }
        written = true
        break outer
      } catch (error) {
        lastError = error
        // Compaction reclaims superseded revisions to make room — but never
        // during batch preparation, where an unfinalized restore would make
        // its own pre-existing tombstone look superseded.
        if (retry === 0 && compactOnFailure) {
          try {
            compactStorage()
          } catch {
            /* compaction is best-effort */
          }
        }
      }
    }
  }
  // Neither durable representation fits: never remove the parent, silently
  // succeed, or lose the draft — the caller keeps it pending and the user is told.
  if (!written) {
    if (journalWritten) {
      try {
        localStorage.removeItem(journalKey)
      } catch {
        /* best effort */
      }
    }
    throw storageFailure(lastError)
  }
  const mirror: StoredRevisionRecord = {
    version: 2,
    id,
    parent,
    revision,
    notebook: storedRecord.notebook
      ? ({ ...storedRecord.notebook } as StoredRevisionRecord["notebook"] & object)
      : null,
  }
  return { record, storedRecord, key, blobKey, journalKey: journalWritten ? journalKey : undefined, staged, mirror }
}

/** Mirror, hint, broadcast and parent cleanup for a published local head. */
function finalizeHead(prepared: PreparedHead) {
  const { record, storedRecord, key, blobKey, journalKey, staged, mirror } = prepared
  const revision = record.revision
  const notebook = record.notebook
  // A revision is already synchronously durable in localStorage if it is
  // inline (!blobKey), pre-staged in IndexedDB, or has a local spill journal.
  // When localStorage was full and we spilled directly to IndexedDB without a
  // journal, the parent MUST NOT be retired until IndexedDB commits.
  const syncDurable = !blobKey || Boolean(staged) || Boolean(journalKey)
  const retireParent = () => {
    try {
      // The durable successor makes only its direct parent reclaimable. Sibling
      // heads have distinct keys and are never touched by this fast path.
      if (record.parent) {
        retireRevision({
          id: record.id,
          parent: null,
          revision: record.parent,
          notebook: null,
          storageKey: V2_PREFIX + record.parent,
        })
      }
    } catch {
      /* A future save can retry cleanup; never hide a durable save. */
    }
  }
  if (idbReady()) {
    if (blobKey && notebook) idbBlobs.set(blobKey, notebook.text)
    idbRecords.set(revision, storedRecord)
    // The blob bytes travel with the mirror only for an unstaged new spill —
    // a pre-staged batch blob is already durable in IndexedDB and must not be
    // rewritten. Broadcast only after the blob is durable either way: another
    // tab that reads the spilled stub must already find the text there.
    const mirrorBlob = !staged && blobKey ? notebook?.text : undefined
    pendingIdbWrites.set(revision, { record: storedRecord, blobKey: blobKey || undefined, blob: mirrorBlob })
    idbPutRevision(mirror, mirrorBlob)
      .then(
        () => {
          // The mirror is durable: the temporary journal has served its purpose.
          if (journalKey)
            try {
              localStorage.removeItem(journalKey)
            } catch {
              /* best effort */
            }
          if (!syncDurable) retireParent()
          broadcastNotebookChange()
        },
        () => {
          if (!syncDurable) {
            // Neither journal nor IndexedDB holds the blob: roll back the
            // orphaned stub so the previous parent remains intact and the
            // library is never bricked on reload.
            try {
              localStorage.removeItem(key)
            } catch {
              /* best effort */
            }
            idbRecords.delete(revision)
            if (blobKey) idbBlobs.delete(blobKey)
            if (record.parent) {
              try {
                localStorage.setItem(HEAD_PREFIX + record.id, record.parent)
              } catch {
                /* best effort */
              }
            }
          }
          // If syncDurable is true, keep the journal — it is the durable copy
          // — and let a future hydration migrate it. Never rewrite heads here.
          broadcastNotebookChange()
        },
      )
      .finally(() => {
        pendingIdbWrites.delete(revision)
      })
  }
  // The immutable head is durable even if this optional selection hint fails.
  try {
    localStorage.setItem(HEAD_PREFIX + record.id, revision)
  } catch {
    /* Siblings still resolve deterministically. */
  }
  if (syncDurable) retireParent()
}

function appendHead(id: string, parent: string | null, notebook: Notebook | null): HeadRevision {
  const prepared = prepareHead(id, parent, notebook)
  finalizeHead(prepared)
  return prepared.record
}

export const UNTITLED_NOTEBOOK = "Untitled notebook"

/**
 * The first real heading in a notebook — `# ` or `## ` on a nonempty line,
 * never inside a diagram fence. Index, exact marker (indent + hashes) and
 * body, or null when the notebook has none.
 */
export function firstNotebookHeading(text: string): { index: number; marker: string; body: string } | null {
  const lines = text.split("\n")
  const fenced = fencedLines(lines)
  for (let i = 0; i < lines.length; i++) {
    if (fenced.has(i)) continue
    const m = lines[i].match(/^(\s*#{1,2}\s+)(\S.*)$/)
    if (m) return { index: i, marker: m[1], body: m[2] }
  }
  return null
}

const capTitle = (name: string) => (name.length > 48 ? `${name.slice(0, 47)}…` : name)

/**
 * A notebook is named by its first heading — nothing else. A formula or a
 * comment is content, never a title.
 */
export function titleFromText(text: string): string | null {
  const heading = firstNotebookHeading(text)
  if (!heading) return null
  const name = plainText(heading.body).trim()
  return name ? capTitle(name) : null
}

/** The pre-quiet-titles algorithm, for recognizing legacy auto-generated names. */
function legacyTitleFromText(text: string): string | null {
  const first = text
    .split("\n")
    .find((l) => l.trim() !== "")
    ?.trim()
  if (!first) return null
  const name = first
    .replace(/^#{1,2}\s+/, "")
    .replace(/^\/\/\s*/, "")
    .trim()
  return name ? capTitle(name) : null
}

/**
 * Is a stored title the notebook's own, or just the echo of its first line?
 * Echoes — the old auto-generated formula titles, a title equal to the heading
 * it was drawn from, empty — are free to follow the text again; anything else
 * is a name someone chose and survives edits of the text.
 */
function independentTitle(previous?: Pick<Notebook, "text" | "title">): string | null {
  if (!previous) return null
  const title = previous.title.trim()
  if (!title || title === "Untitled" || title === UNTITLED_NOTEBOOK) return null
  // The title exactly matches what the text itself yields — never independent.
  if (titleFromText(previous.text) === title) return null
  // Legacy echo: exactly what the old first-line algorithm produced.
  if (legacyTitleFromText(previous.text) === title) return null
  return previous.title
}

/**
 * The one resolver every surface uses: the heading in the text, else a title
 * someone explicitly chose, else the untitled sentinel — never a formula.
 */
export function notebookTitle(text: string, previous?: Pick<Notebook, "text" | "title" | "explicitTitle">): string {
  return (
    titleFromText(text) ?? (previous?.explicitTitle?.trim() || null) ?? independentTitle(previous) ?? UNTITLED_NOTEBOOK
  )
}

/**
 * Rename a notebook by rewriting what names it: its first heading in place —
 * level, indent and everything around it preserved — or a new heading on top
 * when it has none (names always come from the text).
 */
export function retitleText(text: string, title: string): string {
  const name = title.trim().replace(/\s+/g, " ")
  if (!name) return text
  const lines = text.split("\n")
  const heading = firstNotebookHeading(text)
  if (heading) {
    lines[heading.index] = `${heading.marker}${name}`
    return lines.join("\n")
  }
  return text.trim() === "" ? `# ${name}\n` : `# ${name}\n${text}`
}

export function listNotebooks(source: "localized" | "stored" = "localized"): Notebook[] {
  return readAll()
    .map((n) => ({
      ...n,
      ...(source === "localized" && {
        text: convertSource(n.text, n.decimal, getNumberStyle().decimal),
        decimal: getNumberStyle().decimal,
      }),
      title: notebookTitle(n.text, n),
    }))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
}

export function getNotebook(id: string): Notebook | undefined {
  const n = readAll().find((n) => n.id === id)
  return n ? { ...n, title: notebookTitle(n.text, n) } : undefined
}

export function createNotebook(input: { title: string; text: string; folder?: string }): Notebook {
  const folder = input.folder?.trim() || undefined
  const raw = input.title.trim()
  const title = !raw || raw === "Untitled" ? UNTITLED_NOTEBOOK : raw
  // A chosen name the text itself doesn't yield is provenance: it survives
  // edits, imports and even a first line that happens to read the same.
  const chosen = title !== UNTITLED_NOTEBOOK && titleFromText(input.text) !== title ? title : undefined
  const notebook: Notebook = {
    id: uid(),
    title,
    text: input.text,
    decimal: getNumberStyle().decimal,
    updatedAt: new Date().toISOString(),
    ...(folder ? { folder } : {}),
    ...(chosen ? { explicitTitle: chosen } : {}),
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
  const nextFolder = "folder" in patch ? patch.folder?.trim() || undefined : here.folder
  const next: Notebook = {
    ...here,
    ...patch,
    id: targetId,
    ...(patch.text !== undefined ? { decimal: getNumberStyle().decimal } : {}),
    title: (patch.title ?? here.title).trim() || UNTITLED_NOTEBOOK,
    updatedAt: new Date().toISOString(),
  }
  if (nextFolder) next.folder = nextFolder
  else delete next.folder
  const saved = appendHead(targetId, stale ? expectedRevision! : head.revision, next)
  return { ...next, revision: saved.revision }
}

/**
 * Add notebooks as they are (import), keeping their ids and dates. Large texts
 * are staged into IndexedDB before anything is published, so importing a batch
 * never needs its full size as temporary localStorage. On any failure the batch
 * rolls back only its own new keys, journals and pre-staged blobs; existing
 * tombstones, parents and head hints are untouched.
 */
export async function addNotebooks(notebooks: Notebook[]): Promise<void> {
  if (!notebooks.length) return
  // Prevalidate the full batch before any write.
  for (const notebook of notebooks) {
    if (!isNotebook(notebook)) throw new NotebookStorageError("The notebook data is invalid; nothing was saved.")
    if (notebook.text.length > MAX_NOTEBOOK_CHARACTERS)
      throw new NotebookStorageError(
        "Notebook is too large — split it into smaller notebooks (max 1,000,000 characters).",
      )
  }
  // One readState serves both the collision scan and the parent lookup.
  const checkCollisions = () => {
    const state = readState()
    const ids = new Set(state.notebooks.map((n) => n.id))
    for (const notebook of notebooks) {
      if (ids.has(notebook.id))
        throw new NotebookStorageError("An imported notebook id already exists; nothing was overwritten.")
      ids.add(notebook.id)
    }
    return state.heads
  }
  checkCollisions()
  // Predetermined immutable revision ids, so blob staging can target them.
  const plans = notebooks.map((notebook) => ({ notebook, revision: newRevision() }))
  // Stage large members' bytes into IndexedDB in one transaction.
  let stagedKeys: string[] = []
  if (idbReady()) {
    const large = plans.filter((p) => p.notebook.text.length > IDB_SPILL_THRESHOLD)
    if (large.length) {
      try {
        await idbPutBlobs(large.map((p) => [p.revision, p.notebook.text] as [string, string]))
        stagedKeys = large.map((p) => p.revision)
      } catch {
        /* localStorage-only is acceptable when it fits; nothing was staged. */
      }
    }
  }
  const prepared: PreparedHead[] = []
  try {
    // The heads may have changed while staging was awaited — a competing tab
    // can have imported the same id — so every post-await validation happens
    // inside the cleanup scope, or the staged blobs would leak.
    const heads = checkCollisions()
    // Reclaim room once, before anything is prepared — never mid-batch, where
    // an unfinalized restore would make its own tombstone look superseded.
    try {
      compactStorage()
    } catch {
      /* compaction is best-effort */
    }
    for (const plan of plans) {
      const deleted = heads.get(plan.notebook.id)
      prepared.push(
        prepareHead(
          plan.notebook.id,
          deleted?.revision ?? null,
          plan.notebook,
          plan.revision,
          stagedKeys.includes(plan.revision),
          false,
        ),
      )
    }
  } catch (error) {
    // Roll back only this batch's new keys, journals and cache entries.
    for (const p of prepared) {
      try {
        localStorage.removeItem(p.key)
      } catch {
        /* best effort */
      }
      recordIndex.delete(p.key)
      if (p.journalKey)
        try {
          localStorage.removeItem(p.journalKey)
        } catch {
          /* best effort */
        }
    }
    if (stagedKeys.length) await idbDeleteBlobs(stagedKeys).catch(() => {})
    throw error
  }
  for (const p of prepared) finalizeHead(p)
}

export function deleteNotebook(id: string) {
  const head = readState().heads.get(id)
  if (head) appendHead(id, head.revision, null)
  if (getActiveNotebookId() === id) setActiveNotebookId(null)
}

export function getActiveNotebookId(): string | null {
  if (typeof window === "undefined") return null
  try {
    return localStorage.getItem(ACTIVE_KEY)
  } catch {
    return null
  }
}

export function setActiveNotebookId(id: string | null) {
  // This preference is optional; failure must never turn a successful save into an error.
  try {
    if (id) localStorage.setItem(ACTIVE_KEY, id)
    else localStorage.removeItem(ACTIVE_KEY)
  } catch {
    /* Notebook data remains durable without a remembered selection. */
  }
}
