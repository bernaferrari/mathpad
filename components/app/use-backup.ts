"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import {
  backupFileName,
  buildBackup,
  notebookFromFile,
  parseBackup,
  planImport,
  referencedImageIds,
} from "@/lib/notebook/backup"
import { exportImages, importImages } from "@/lib/notebook/images"
import { addNotebooks, createNotebook, listNotebooks, titleFromText, uid, type Notebook } from "@/lib/notebook/storage"

const LAST_BACKUP_KEY = "mathpad.lastBackup"
const DAY = 86_400_000

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }))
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
export function useBackup({ flush, onImported }: { flush: () => void; onImported: (firstId: string | null) => void }) {
  const [lastBackup, setLastBackup] = useState<string | null>(null)

  useEffect(() => {
    setLastBackup(localStorage.getItem(LAST_BACKUP_KEY))
    // Ask the browser not to evict our storage. Firefox would show a prompt
    // out of nowhere, so there we only ask when the student backs up.
    const firefox = navigator.userAgent.includes("Firefox")
    if (!firefox) void navigator.storage?.persist?.()
  }, [])

  const backup = useCallback(async () => {
    flush()
    const notebooks = listNotebooks()
    const images = await exportImages(referencedImageIds(notebooks))
    download(backupFileName(), JSON.stringify(buildBackup(notebooks, images)))
    const now = new Date().toISOString()
    localStorage.setItem(LAST_BACKUP_KEY, now)
    setLastBackup(now)
    void navigator.storage?.persist?.()
    const n = Object.keys(images).length
    toast.success(`Backed up ${notebooks.length} notebook${notebooks.length === 1 ? "" : "s"}${n ? ` and ${n} image${n === 1 ? "" : "s"}` : ""}`, {
      description: "Keep the file somewhere safe — import it any time to restore.",
    })
  }, [flush])

  const importFiles = useCallback(
    async (files: File[]) => {
      flush()
      let added: Notebook[] = []
      let skipped = 0
      let copies = 0
      let images = 0
      const rejected: string[] = []
      for (const file of files) {
        const text = await file.text()
        // Decide by content, not name: chat apps and phones rename files.
        const backup = parseBackup(text)
        if (backup) {
          images += await importImages(backup.images)
          const plan = planImport(listNotebooks(), backup.notebooks, uid)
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
      onImported(added[0]?.id ?? null)
    },
    [flush, onImported],
  )

  const notebooks = typeof window === "undefined" ? [] : listNotebooks()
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
