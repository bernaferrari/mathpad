"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import {
  backupFileName,
  notebookFromFile,
  parseBackup,
  planImport,
  referencedImageIds,
  referencedMissingImageIds,
  remapNotebookImages,
} from "@/lib/notebook/backup"
import { MAX_IMPORT_BYTES } from "@/lib/math/limits"
import { importImages } from "@/lib/notebook/images"
import {backupBlob, streamBackup} from "@/lib/notebook/large-backup"
import { addNotebooks, createNotebook, listNotebooks, titleFromText, uid, type Notebook } from "@/lib/notebook/storage"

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

const isSafari = () =>
  typeof navigator !== "undefined" && /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent)
const isInstalled = () => typeof window !== "undefined" && window.matchMedia("(display-mode: standalone)").matches

/**
 * Backups, imports and keeping storage safe. `flush` saves pending edits,
 * `onImported` refreshes the library and opens the first new notebook.
 */
export function useBackup({ flush, onImported, notebooks, getSnapshot }: {
  flush: () => boolean
  onImported: (firstId: string | null) => void
  notebooks: Notebook[]
  getSnapshot: () => Notebook[]
}) {
  const [lastBackup, setLastBackup] = useState<string | null>(null)
  const busy = useRef(false)
  const requestPersistence = () => { void navigator.storage?.persist?.().catch(() => {}) }

  useEffect(() => {
    try {
      const saved = localStorage.getItem(LAST_BACKUP_KEY)
      if (saved && Number.isFinite(Date.parse(saved))) setLastBackup(saved)
    } catch { /* Optional preference. */ }
    // Ask the browser not to evict our storage. Firefox would show a prompt
    // out of nowhere, so there we only ask when the student backs up.
    const firefox = navigator.userAgent.includes("Firefox")
    if (!firefox) requestPersistence()
  }, [])

  const backup = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      // Backups remain available when a quota failure prevents the draft saving.
      const saved = flush()
      const latest = saved ? listNotebooks() : getSnapshot()
      if (!latest.length) throw new Error("No notebooks are available. Download the saved data from the recovery message.")
      const ids = referencedImageIds(latest)
      const missing = [...referencedMissingImageIds(latest)]
      const alreadyMissing = missing.length
      const file = await backupBlob(latest, ids, missing)
      download(backupFileName(), file)
      const now = new Date().toISOString()
      try { if (!missing.length) localStorage.setItem(LAST_BACKUP_KEY, now) } catch { /* The downloaded file is still a valid backup. */ }
      if (!missing.length) setLastBackup(now)
      requestPersistence()
      const n = ids.size - missing.slice(alreadyMissing).filter(id => ids.has(id)).length
      const missingCount = new Set(missing).size
      toast.success(`Backed up ${latest.length} notebook${latest.length === 1 ? "" : "s"}${n ? ` and ${n} image${n === 1 ? "" : "s"}` : ""}`, {
        description: missingCount ? `All notebook text was saved. ${missingCount} unavailable image(s) are listed in the backup; their references are preserved.` : "Keep the file somewhere safe — import it any time to restore.",
      })
    } catch (error) {
      toast.error("Couldn't back up notebooks", { description: error instanceof Error ? error.message : "Try downloading the current notebook as text." })
    } finally { busy.current = false }
  }, [flush, getSnapshot])

  const importFiles = useCallback(
    async (files: File[]) => {
      if (busy.current || !flush()) return
      busy.current = true
      let added: Notebook[] = []
      try {
        let skipped = 0
        let copies = 0
        let images = 0
        const missingImages = new Set<string>()
        const rejected: string[] = []
        for (const file of files) {
          if (file.size > MAX_IMPORT_BYTES) {
            const ids = new Map<string, string>()
            const backup = await streamBackup(file, async (id, image) => {
              const restored = await importImages({[id]: image})
              images += restored.added
              ids.set(id, restored.ids.get(id)!)
            })
            const unavailable = new Set([...backup.missingImages, ...referencedImageIds(backup.notebooks)].filter(id => !ids.has(id)))
            for (const id of referencedMissingImageIds(backup.notebooks)) missingImages.add(id)
            for (const id of unavailable) missingImages.add(id)
            const plan = planImport(listNotebooks(), remapNotebookImages(backup.notebooks, ids, unavailable), uid)
            addNotebooks(plan.add)
            added = [...added, ...plan.add]
            skipped += plan.skipped
            copies += plan.copies
            continue
          }
          const text = await file.text()
          // Decide by content, not name: chat apps and phones rename files.
          const backup = parseBackup(text)
          if (backup) {
            const restored = await importImages(backup.images)
            images += restored.added
            const unavailable = new Set([...(backup.missingImages ?? []), ...referencedImageIds(backup.notebooks)].filter(id => !restored.ids.has(id)))
            for (const id of referencedMissingImageIds(backup.notebooks)) missingImages.add(id)
            for (const id of unavailable) missingImages.add(id)
            const plan = planImport(listNotebooks(), remapNotebookImages(backup.notebooks, restored.ids, unavailable), uid)
            addNotebooks(plan.add)
            added = [...added, ...plan.add]
            skipped += plan.skipped
            copies += plan.copies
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
        if (rejected.length) toast.error(`Couldn’t import ${rejected.join(", ")}`, { description: "Use a MathPad backup (.json) or a text file (.md, .txt)." })
        if (missingImages.size) toast.warning("Some photos are missing from the backup", {description: `${missingImages.size} image reference(s) could not be restored.`})
        onImported(added[0]?.id ?? null)
      } catch (error) {
        toast.error("Couldn't finish importing", { description: error instanceof Error ? error.message : "Your existing notebooks are unchanged." })
        if (added.length) onImported(added[0].id)
      } finally { busy.current = false }
    },
    [flush, onImported],
  )

  const written = notebooks.reduce((n, nb) => n + nb.text.length, 0)
  const age = lastBackup ? Date.now() - Date.parse(lastBackup) : Infinity
  // Gentle: only once there's real work to lose.
  const needsBackup = written > 300 && age > 14 * DAY

  return {
    backup,
    importFiles,
    lastBackup,
    needsBackup,
    safariWarning: isSafari() && !isInstalled(),
  }
}
