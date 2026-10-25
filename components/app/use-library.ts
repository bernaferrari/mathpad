"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import {
  createNotebook,
  deleteNotebook,
  getActiveNotebookId,
  listNotebooks,
  setActiveNotebookId,
  titleFromText,
  updateNotebook,
  type Notebook,
} from "@/lib/notebook/storage"
import { readSharedFromHash } from "@/lib/notebook/share"
import { localizeSource } from "@/lib/notebook/locale"
import { templateById, WELCOME } from "@/lib/notebook/templates"

const SAVE_DELAY_MS = 400

/** Notebook library state with debounced autosave to localStorage. */
export function useLibrary() {
  const [notebooks, setNotebooks] = useState<Notebook[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  // Read inside callbacks without re-creating them on every switch.
  const activeIdRef = useRef<string | null>(null)
  activeIdRef.current = activeId
  const pending = useRef<{ id: string; text: string } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const refresh = useCallback(() => setNotebooks(listNotebooks()), [])

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const p = pending.current
    pending.current = null
    if (p) {
      updateNotebook(p.id, { text: p.text, title: titleFromText(p.text) ?? "Untitled" })
      refresh()
    }
  }, [refresh])

  /** Leaving a notebook that was never written in removes it (like Notes). */
  const discardIfEmpty = useCallback((id: string | null) => {
    if (!id) return
    const nb = listNotebooks().find((n) => n.id === id)
    if (nb && nb.text.trim() === "" && listNotebooks().length > 1) deleteNotebook(id)
  }, [])

  const open = useCallback(
    (id: string) => {
      flush()
      if (id !== activeIdRef.current) discardIfEmpty(activeIdRef.current)
      setActiveNotebookId(id)
      setActiveId(id)
      setNotebooks(listNotebooks())
    },
    [flush, discardIfEmpty],
  )

  // Boot: shared link → existing active → first notebook → welcome.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      // Everything the app reads from the URL lives in the #fragment:
      // #nb=… (share link), #template=projectile, #new. Changing the query
      // string would make Next remount the page; the fragment never does.
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""))
      const shared = await readSharedFromHash(window.location.hash)
      if (cancelled) return
      let id: string | null = null
      if (shared) {
        id = createNotebook({ title: shared.title, text: shared.text }).id
        toast.success(`“${shared.title}” was added to your notebooks`)
      }
      const template = templateById(hash.get("template") ?? "")
      if (!id && template) {
        id = createNotebook({ title: titleFromText(template.text) ?? template.title, text: localizeSource(template.text) }).id
      } else if (!id && hash.has("new")) {
        id = createNotebook({ title: "Untitled", text: "" }).id
      }
      if (window.location.hash) history.replaceState(null, "", window.location.pathname)
      const all = listNotebooks()
      id ??= getActiveNotebookId()
      if (!id || !all.some((n) => n.id === id)) id = all[0]?.id ?? null
      if (!id) id = createNotebook({ title: WELCOME.title, text: localizeSource(WELCOME.text) }).id
      for (const n of listNotebooks()) {
        if (n.id !== id && n.text.trim() === "") deleteNotebook(n.id)
      }
      setActiveNotebookId(id)
      setNotebooks(listNotebooks())
      setActiveId(id)
      setReady(true)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // A link followed in an already-open tab only changes the #fragment:
  // share links, #template=…, #new all work without a reload.
  useEffect(() => {
    if (!ready) return
    const onHash = async () => {
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""))
      const shared = await readSharedFromHash(window.location.hash)
      const template = templateById(hash.get("template") ?? "")
      let nb: { id: string } | null = null
      if (shared) {
        nb = createNotebook({ title: shared.title, text: shared.text })
        toast.success(`“${shared.title}” was added to your notebooks`)
      } else if (template) {
        nb = createNotebook({ title: titleFromText(template.text) ?? template.title, text: localizeSource(template.text) })
      } else if (hash.has("new")) {
        nb = createNotebook({ title: "Untitled", text: "" })
      }
      if (!nb) return
      history.replaceState(null, "", window.location.pathname)
      flush()
      discardIfEmpty(activeIdRef.current)
      setNotebooks(listNotebooks())
      setActiveNotebookId(nb.id)
      setActiveId(nb.id)
    }
    window.addEventListener("hashchange", onHash)
    return () => window.removeEventListener("hashchange", onHash)
  }, [ready, flush, discardIfEmpty])

  // Another tab changed the library: pick it up (the list, and the open
  // notebook's text when this tab isn't the one being typed in).
  const [external, setExternal] = useState<{ id: string; text: string } | null>(null)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== "mathpad.notebooks") return
      if (pending.current) return // our own unsaved edits win
      const all = listNotebooks()
      setNotebooks(all)
      const current = all.find((n) => n.id === activeIdRef.current)
      if (current) setExternal({ id: current.id, text: current.text })
      else if (all[0]) open(all[0].id) // deleted elsewhere
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [open])

  // Save before the tab goes away — or this view unmounts.
  useEffect(() => () => flush(), [flush])
  useEffect(() => {
    const onHide = () => flush()
    window.addEventListener("pagehide", onHide)
    document.addEventListener("visibilitychange", onHide)
    return () => {
      window.removeEventListener("pagehide", onHide)
      document.removeEventListener("visibilitychange", onHide)
    }
  }, [flush])

  const saveText = useCallback(
    (text: string) => {
      if (!activeId) return
      pending.current = { id: activeId, text }
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(flush, SAVE_DELAY_MS)
    },
    [activeId, flush],
  )

  const rename = useCallback(
    (id: string, title: string) => {
      flush()
      updateNotebook(id, { title })
      refresh()
    },
    [flush, refresh],
  )

  const create = useCallback(
    (input: { title: string; text: string }) => {
      flush()
      const nb = createNotebook(input)
      refresh()
      open(nb.id)
      return nb
    },
    [flush, refresh, open],
  )

  const remove = useCallback(
    (id: string) => {
      flush()
      const removed = listNotebooks().find((n) => n.id === id)
      deleteNotebook(id)
      let rest = listNotebooks()
      if (rest.length === 0) {
        createNotebook({ title: "Untitled", text: "" })
        rest = listNotebooks()
      }
      setNotebooks(rest)
      if (id === activeId) open(rest[0].id)
      if (removed) {
        toast(`Deleted “${removed.title}”`, {
          action: {
            label: "Undo",
            onClick: () => {
              const restored = createNotebook({ title: removed.title, text: removed.text })
              refresh()
              open(restored.id)
            },
          },
        })
      }
    },
    [activeId, flush, open, refresh],
  )

  const active = notebooks.find((n) => n.id === activeId) ?? null

  /** After an import: refresh the list and open the first new notebook. */
  const reload = useCallback(
    (openId: string | null) => {
      setNotebooks(listNotebooks())
      if (openId) open(openId)
    },
    [open],
  )

  return { ready, notebooks, active, open, create, rename, remove, saveText, flush, external, reload }
}
