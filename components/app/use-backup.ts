"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import {
  backupFileName,
  notebookFromFile,
  parseBackup,
  planImport,
  referencedImageIds,
  referencedMissingImageIds,
  remapNotebookImages,
  sameNotebookContent,
  type SkippedNotebooks,
} from "@/lib/notebook/backup"
import { MAX_CSV_IMPORT_BYTES, notebookFromCsv } from "@/lib/notebook/csv-import"
import { MAX_IMPORT_BYTES } from "@/lib/math/limits"
import { holdImageSession } from "@/lib/notebook/image-session"
import { importImages } from "@/lib/notebook/images"
import { backupBlob, streamBackup } from "@/lib/notebook/large-backup"
import { addNotebooks, createNotebook, listNotebooks, titleFromText, uid, type Notebook } from "@/lib/notebook/storage"
import { texDocumentToNotebook } from "@/lib/notebook/latex-import"
import { localizeSource } from "@/lib/notebook/locale"

const LAST_BACKUP_KEY = "mathpad.lastBackup"
const DAY = 86_400_000

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement("a"), { href: url, download: name })
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Not binary: no NUL bytes and mostly printable. */
function looksLikeText(text: string) {
  if (text.includes("\u0000")) return false
  const sample = text.slice(0, 2000)
  const odd = sample.replace(/[\p{L}\p{N}\p{P}\p{S}\p{Z}\n\r\t]/gu, "").length
  return odd <= sample.length * 0.05
}

function reportSkippedNotebooks(fileName: string, skipped?: SkippedNotebooks) {
  if (!skipped) return
  const remaining = skipped.count - skipped.labels.length
  toast.warning(
    `Skipped ${skipped.count} invalid notebook ${skipped.count === 1 ? "record" : "records"} in ${fileName}`,
    {
      description: `Check ${skipped.labels.join(", ")}${remaining ? ` and ${remaining} more` : ""} in the original backup to recover the missing work.`,
      duration: Infinity,
      closeButton: true,
    },
  )
}

/** Compare backup content, regardless of library ordering or save timestamps. */
function sameNotebooks(first: Notebook[], second: Notebook[]): boolean {
  if (first.length !== second.length) return false
  const byId = new Map(second.map((notebook) => [notebook.id, notebook]))
  return first.every((notebook) => {
    const current = byId.get(notebook.id)
    return current !== undefined && sameNotebookContent(notebook, current)
  })
}

const isSafari = () =>
  typeof navigator !== "undefined" && /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent)
const isInstalled = () => typeof window !== "undefined" && window.matchMedia("(display-mode: standalone)").matches

/**
 * Backups, imports and keeping storage safe. `flush` saves pending edits,
 * `onImported` refreshes the library and opens the first new notebook.
 */
export function useBackup({
  flush,
  onImported,
  notebooks,
  getSnapshot,
}: {
  flush: () => boolean
  onImported: (firstId: string | null) => void
  notebooks: Notebook[]
  getSnapshot: () => Notebook[]
}) {
  const [lastBackup, setLastBackup] = useState<string | null>(null)
  // Backups and imports serialize through one FIFO tail: a tap during a slow
  // photo read is queued, never silently dropped, and a failed job still
  // releases the line for whatever came behind it.
  const tail = useRef(Promise.resolve())
  const count = useRef(0)
  const enqueue = useCallback((job: () => Promise<void>) => {
    count.current++
    const done = tail.current.then(job).finally(() => {
      count.current--
    })
    tail.current = done.catch(() => {})
    return done
  }, [])
  const requestPersistence = () => {
    void navigator.storage?.persist?.().catch(() => {})
  }

  useEffect(() => {
    try {
      const saved = localStorage.getItem(LAST_BACKUP_KEY)
      if (saved && Number.isFinite(Date.parse(saved))) queueMicrotask(() => setLastBackup(saved))
    } catch {
      /* Optional preference. */
    }
    // Ask the browser not to evict our storage. Firefox would show a prompt
    // out of nowhere, so there we only ask when the student backs up.
    const firefox = navigator.userAgent.includes("Firefox")
    if (!firefox) requestPersistence()
  }, [])

  const runBackup = useCallback(async () => {
    const releaseImages = await holdImageSession()
    try {
      // Backups remain available when a quota failure prevents the draft saving.
      const saved = flush()
      const latest = saved ? listNotebooks("stored") : getSnapshot()
      if (!latest.length)
        throw new Error("No notebooks are available. Download the saved data from the recovery message.")
      const ids = referencedImageIds(latest)
      const missing = [...referencedMissingImageIds(latest)]
      const unverified: string[] = []
      const alreadyMissing = missing.length
      const file = await backupBlob(latest, ids, missing, new Date(), unverified)
      // Photo reads yield to the editor. Compare against the newest draft so
      // a snapshot taken before those edits is not advertised as current.
      flush()
      const changed = !sameNotebooks(latest, getSnapshot())
      download(backupFileName(), file)
      const now = new Date().toISOString()
      try {
        if (!missing.length && !unverified.length && !changed) localStorage.setItem(LAST_BACKUP_KEY, now)
      } catch {
        /* The downloaded file is still a valid backup. */
      }
      if (!missing.length && !unverified.length && !changed) setLastBackup(now)
      requestPersistence()
      const n = ids.size - missing.slice(alreadyMissing).filter((id) => ids.has(id)).length
      const missingCount = new Set(missing).size
      toast.success(
        `Backed up ${latest.length} notebook${latest.length === 1 ? "" : "s"}${n ? ` and ${n} image${n === 1 ? "" : "s"}` : ""}`,
        {
          description: missingCount
            ? `All notebook text was saved. ${missingCount} unavailable image(s) are listed in the backup; their references are preserved.`
            : "Keep the file somewhere safe — import it any time to restore.",
        },
      )
      if (changed)
        toast.warning("Changes made during the backup were not included", {
          description: "Download another backup to include your latest edits.",
        })
      if (unverified.length)
        toast.warning("Some photos could not be verified", {
          description: `${unverified.length} photo(s) may be damaged, too large, or in an unsupported format. Their original bytes are in the backup.`,
        })
    } catch (error) {
      toast.error("Couldn't back up notebooks", {
        description: error instanceof Error ? error.message : "Try downloading the current notebook as text.",
      })
    } finally {
      releaseImages()
    }
  }, [flush, getSnapshot])

  const backup = useCallback(async () => {
    // A second backup while one runs would only download the same file twice;
    // unlike imports there is nothing to queue.
    if (count.current) {
      toast.warning("Backup or import in progress", {
        description: "Wait for it to finish, then try backing up again.",
      })
      return
    }
    await enqueue(runBackup)
  }, [enqueue, runBackup])

  const runImportRef = useRef<(files: File[]) => Promise<void>>(async () => {})
  const runImport = useCallback(
    async (files: File[]) => {
      // Flushing happens at execution time: the queue may have waited behind
      // a long backup, and the editor moved on since the files were chosen.
      if (!flush()) {
        toast.error("Couldn't start the import", {
          description: "Your latest changes aren't saved yet. Nothing was imported — save them, then retry.",
          action: { label: "Retry import", onClick: () => void enqueue(() => runImportRef.current(files)) },
        })
        return
      }
      const releaseImages = await holdImageSession()
      let added: Notebook[] = []
      let images = 0
      let imagesMayHaveBeenStored = false
      try {
        let skipped = 0
        let copies = 0
        const missingImages = new Set<string>()
        const unverifiedImages = new Set<string>()
        const rejected: string[] = []
        for (const file of files) {
          if (/\.csv$/i.test(file.name) || file.type === "text/csv") {
            if (file.size > MAX_CSV_IMPORT_BYTES)
              throw new Error("CSV is too large. Import a smaller selection (up to 80 KB).")
            added.push(createNotebook(notebookFromCsv(file.name, await file.text())))
            continue
          }
          if (file.size > MAX_IMPORT_BYTES) {
            const ids = new Map<string, string>()
            const backup = await streamBackup(
              file,
              async (id, image) => {
                imagesMayHaveBeenStored = true
                const restored = await importImages({ [id]: image }, true)
                images += restored.added
                for (const invalid of restored.unverified) unverifiedImages.add(invalid)
                ids.set(id, restored.ids.get(id)!)
              },
              MAX_IMPORT_BYTES,
              true,
            )
            reportSkippedNotebooks(file.name, backup.skippedNotebooks)
            const unavailable = new Set(
              [...backup.missingImages, ...referencedImageIds(backup.notebooks)].filter((id) => !ids.has(id)),
            )
            for (const id of referencedMissingImageIds(backup.notebooks)) missingImages.add(id)
            for (const id of unavailable) missingImages.add(id)
            const plan = planImport(
              listNotebooks("stored"),
              remapNotebookImages(backup.notebooks, ids, unavailable),
              uid,
            )
            await addNotebooks(plan.add)
            added = [...added, ...plan.add]
            skipped += plan.skipped
            copies += plan.copies
            continue
          }
          const text = await file.text()
          // Decide by content, not name: chat apps and phones rename files.
          const backup = parseBackup(text)
          if (backup) {
            reportSkippedNotebooks(file.name, backup.skippedNotebooks)
            const wanted = referencedImageIds(backup.notebooks)
            imagesMayHaveBeenStored ||= wanted.size > 0
            const restored = await importImages(
              Object.fromEntries(Object.entries(backup.images).filter(([id]) => wanted.has(id))),
              true,
            )
            images += restored.added
            for (const invalid of restored.unverified) unverifiedImages.add(invalid)
            const unavailable = new Set(
              [...(backup.missingImages ?? []), ...referencedImageIds(backup.notebooks)].filter(
                (id) => !restored.ids.has(id),
              ),
            )
            for (const id of referencedMissingImageIds(backup.notebooks)) missingImages.add(id)
            for (const id of unavailable) missingImages.add(id)
            const plan = planImport(
              listNotebooks("stored"),
              remapNotebookImages(backup.notebooks, restored.ids, unavailable),
              uid,
            )
            await addNotebooks(plan.add)
            added = [...added, ...plan.add]
            skipped += plan.skipped
            copies += plan.copies
          } else if (
            looksLikeText(text) &&
            (/\.tex$/i.test(file.name) || text.includes("\\documentclass") || text.includes("\\begin{document}"))
          ) {
            const doc = texDocumentToNotebook(text, file.name.replace(/\.tex$/i, ""))
            added.push(createNotebook({ title: doc.title, text: localizeSource(doc.text) }))
          } else if (!/\.json$/i.test(file.name) && file.type !== "application/json" && looksLikeText(text)) {
            const { title, text: body } = notebookFromFile(file.name, text)
            added.push(createNotebook({ title: titleFromText(body) ?? title, text: body }))
          } else {
            rejected.push(file.name)
          }
        }
        if (added.length || skipped) {
          const parts = [`${added.length} notebook${added.length === 1 ? "" : "s"} added`]
          if (skipped) parts.push(`${skipped} already here`)
          if (copies) parts.push(`${copies} kept as a copy`)
          if (images) parts.push(`${images} image${images === 1 ? "" : "s"}`)
          toast.success("Imported", { description: parts.join(" · ") })
        }
        if (rejected.length)
          toast.error(`Couldn’t import ${rejected.join(", ")}`, {
            description:
              "Use a MathPad backup (.json), a LaTeX file (.tex), a text file (.md, .txt), or a CSV table (.csv).",
          })
        if (missingImages.size)
          toast.warning("Some photos are missing from the backup", {
            description: `${missingImages.size} image reference(s) could not be restored.`,
          })
        if (unverifiedImages.size)
          toast.warning("Some photos could not be verified", {
            description: `${unverifiedImages.size} photo(s) may be damaged, too large, or in an unsupported format. Their original bytes were kept.`,
          })
        onImported(added[0]?.id ?? null)
      } catch (error) {
        const reason = error instanceof Error ? error.message : "Your existing notebooks are unchanged."
        toast.error("Couldn't finish importing", {
          description: imagesMayHaveBeenStored
            ? `${reason} Some photos may have been saved before the import stopped; keep the backup file and retry.`
            : reason,
        })
        if (added.length) onImported(added[0].id)
      } finally {
        releaseImages()
      }
    },
    [flush, onImported, enqueue],
  )

  const importFiles = useCallback(
    async (files: File[]) => {
      // Queue behind whatever is running instead of refusing: the File objects
      // are captured now and read when the turn comes, so nothing is lost.
      if (count.current) {
        toast.info("Import queued", {
          description: "Your selected files will import when the current operation finishes.",
        })
      }
      await enqueue(() => runImport(files))
    },
    [enqueue, runImport],
  )

  useEffect(() => {
    runImportRef.current = runImport
  }, [runImport])

  const [now] = useState(() => Date.now())
  const written = notebooks.reduce((n, nb) => n + nb.text.length, 0)
  const age = lastBackup ? now - Date.parse(lastBackup) : Infinity
  // Gentle: only once there's real work to lose.
  const needsBackup = written > 300 && age > 14 * DAY
  const safariWarning = isSafari() && !isInstalled()

  return useMemo(
    () => ({
      backup,
      importFiles,
      lastBackup,
      needsBackup,
      safariWarning,
    }),
    [backup, importFiles, lastBackup, needsBackup, safariWarning],
  )
}
