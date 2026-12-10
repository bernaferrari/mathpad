"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import {
  UNTITLED_NOTEBOOK,
  createNotebook,
  deleteNotebook,
  getActiveNotebookId,
  hydrateNotebookStorage,
  listNotebooks,
  retitleText,
  setActiveNotebookId,
  titleFromText,
  notebookTitle,
  updateNotebook,
  LIBRARY_KEY,
  type Notebook,
} from "@/lib/notebook/storage"
import { subscribeNotebookBroadcast } from "@/lib/notebook/idb-storage"
import { startImageSession } from "@/lib/notebook/image-session"
import { NotebookAutosave } from "@/lib/notebook/autosave"
import { readSharedFromHash } from "@/lib/notebook/share"
import { localizeSource } from "@/lib/notebook/locale"
import { referencedImageIds, remapNotebookImages } from "@/lib/notebook/backup"
import { templateById, WELCOME } from "@/lib/notebook/templates"

const SAVE_DELAY_MS = 400

/** Notebook library state with debounced autosave to localStorage. */
/**
 * For `#new` links: a fresh blank notebook — or the blank one already
 * waiting, so reopening the link never leaves a trail of empty rows. The
 * New notebook button always makes a new one.
 */
function blankNotebook(): { id: string } {
  const waiting = listNotebooks().find((n) => !n.text.trim() && n.title === UNTITLED_NOTEBOOK && !n.folder)
  return waiting ?? createNotebook({ title: UNTITLED_NOTEBOOK, text: "" })
}

export function useLibrary() {
  const [notebooks, setNotebooks] = useState<Notebook[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [editorRevision, setEditorRevision] = useState(0)
  const [ready, setReady] = useState(false)
  // Read inside callbacks without re-creating them on every switch.
  const activeIdRef = useRef<string | null>(null)
  const [autosave] = useState(() => new NotebookAutosave())
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [shareLinkError, setShareLinkError] = useState(false)
  const [bootRevision, setBootRevision] = useState(0)
  const reportError = useCallback((error: unknown) => {
    setSaveError(
      error instanceof Error ? error.message : "Your notebook couldn't be saved. Download your edits and retry.",
    )
  }, [])
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const notebooksRef = useRef(notebooks)
  useEffect(() => {
    activeIdRef.current = activeId
    notebooksRef.current = notebooks
  }, [activeId, notebooks])
  const getSnapshot = useCallback(() => autosave.snapshot(notebooksRef.current), [autosave])
  const refresh = useCallback(() => {
    const latest = listNotebooks()
    notebooksRef.current = latest
    setNotebooks(latest)
    return latest
  }, [])

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    try {
      const saved = autosave.flush()
      const latest = refresh()
      const durable = saved ? (latest.find((n) => n.revision === saved.revision) ?? saved) : null
      if (durable && durable.id !== activeIdRef.current) {
        activeIdRef.current = durable.id
        setActiveId(durable.id)
        setActiveNotebookId(durable.id)
        toast("Concurrent edits preserved as a separate notebook", {
          description: "Both tabs’ versions are in your notebook list.",
        })
      }
      setSaveError(null)
      setSaving(false)
      return true
    } catch (error) {
      setSaving(false)
      const draft = autosave.pending
      if (draft)
        setNotebooks((all) =>
          all.map((nb) =>
            nb.id === draft.id
              ? {
                  ...nb,
                  text: draft.text,
                  title: notebookTitle(draft.text, draft.base ?? { text: nb.text, title: nb.title }),
                }
              : nb,
          ),
        )
      reportError(error)
      return false
    }
  }, [autosave, refresh, reportError])

  const open = useCallback(
    (id: string) => {
      if (!flush()) return
      try {
        setActiveNotebookId(id)
        activeIdRef.current = id
        setActiveId(id)
        setNotebooks(listNotebooks())
      } catch (error) {
        reportError(error)
      }
    },
    [flush, reportError],
  )

  // Boot: shared link → existing active → first notebook → welcome.
  useEffect(() => {
    let cancelled = false
    let releaseImages: (() => void) | undefined
    void (async () => {
      try {
        releaseImages = await startImageSession()
        await hydrateNotebookStorage()
        if (cancelled) {
          releaseImages()
          return
        }
        // Everything the app reads from the URL lives in the #fragment:
        // #nb=… (share link), #template=projectile, #new. Changing the query
        // string would make Next remount the page; the fragment never does.
        const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""))
        const shared = await readSharedFromHash(window.location.hash)
        if (cancelled) return
        const invalidShare = hash.has("nb") && !shared
        setShareLinkError(invalidShare)
        let id: string | null = null
        if (shared) {
          const text = remapNotebookImages([shared], new Map(), referencedImageIds([shared]))[0].text
          id = createNotebook({ title: shared.title, text }).id
          toast.success(`“${shared.title}” was added to your notebooks`)
        }
        const template = templateById(hash.get("template") ?? "")
        if (!invalidShare && !id && template) {
          id = createNotebook({
            title: titleFromText(template.text) ?? template.title,
            text: localizeSource(template.text),
          }).id
        } else if (!invalidShare && !id && hash.has("new")) {
          id = blankNotebook().id
        }
        if (!invalidShare && window.location.hash)
          history.replaceState(null, "", window.location.pathname + window.location.search)
        const all = listNotebooks()
        id ??= getActiveNotebookId()
        if (!id || !all.some((n) => n.id === id)) id = all[0]?.id ?? null
        if (!id) id = createNotebook({ title: WELCOME.title, text: localizeSource(WELCOME.text) }).id
        setActiveNotebookId(id)
        setNotebooks(listNotebooks())
        setActiveId(id)
        setSaveError(null)
        setReady(true)
      } catch (error) {
        if (!cancelled) {
          reportError(error)
          setReady(true)
        }
      }
    })()
    return () => {
      cancelled = true
      // Make pending photo references durable before another tab can collect.
      flush()
      releaseImages?.()
    }
  }, [bootRevision, reportError, flush])

  // A link followed in an already-open tab only changes the #fragment:
  // share links, #template=…, #new all work without a reload.
  useEffect(() => {
    if (!ready) return
    let revision = 0
    const onHash = async (event: HashChangeEvent) => {
      const request = ++revision
      if (!flush()) return
      try {
        // Read the fragment the event carries, not window.location: Next's router
        // rewrites the URL to its canonical form when it commits a pending
        // replaceState (e.g. after Dismiss), which can erase a fragment that
        // arrived in the meantime. A newer hashchange bumps `revision` instead.
        const fragment = new URL(event.newURL).hash
        const hash = new URLSearchParams(fragment.slice(1))
        const shared = await readSharedFromHash(fragment)
        // Decompression yields to the editor; preserve any edits made while waiting.
        if (request !== revision || !flush()) return
        const invalidShare = hash.has("nb") && !shared
        setShareLinkError(invalidShare)
        if (invalidShare) return
        const template = templateById(hash.get("template") ?? "")
        let nb: { id: string } | null = null
        if (shared) {
          const text = remapNotebookImages([shared], new Map(), referencedImageIds([shared]))[0].text
          nb = createNotebook({ title: shared.title, text })
          toast.success(`“${shared.title}” was added to your notebooks`)
        } else if (template) {
          nb = createNotebook({
            title: titleFromText(template.text) ?? template.title,
            text: localizeSource(template.text),
          })
        } else if (hash.has("new")) {
          nb = blankNotebook()
        }
        if (!nb) return
        history.replaceState(null, "", window.location.pathname + window.location.search)
        setNotebooks(listNotebooks())
        setActiveNotebookId(nb.id)
        setActiveId(nb.id)
      } catch (error) {
        reportError(error)
      }
    }
    window.addEventListener("hashchange", onHash)
    return () => {
      revision++
      window.removeEventListener("hashchange", onHash)
    }
  }, [ready, flush, reportError])

  // Another tab changed the library: pick it up (the list, and the open
  // notebook's text when this tab isn't the one being typed in).
  useEffect(() => {
    const onExternalChange = () => {
      if (autosave.pending) return // our own unsaved edits win
      try {
        const all = listNotebooks()
        const previous = notebooksRef.current.find((n) => n.id === activeIdRef.current)
        const ownRevision = previous && all.find((n) => n.revision === previous.revision)
        if (ownRevision && ownRevision.id !== previous!.id) {
          // A simultaneous sibling won the original id. Follow this editor's own
          // durable revision into its conflict copy instead of swapping its text.
          open(ownRevision.id)
          toast("Concurrent edits preserved as a separate notebook")
          return
        }
        setNotebooks(all)
        const current = all.find((n) => n.id === activeIdRef.current)
        if (current && current.text !== notebooksRef.current.find((n) => n.id === current.id)?.text) {
          setEditorRevision((n) => n + 1)
        } else if (current) return
        else if (all[0]) open(all[0].id) // deleted elsewhere
        else setBootRevision((n) => n + 1)
      } catch (error) {
        reportError(error)
      }
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && !e.key.startsWith(LIBRARY_KEY)) return
      // Hydrate IndexedDB before reading state so spilled stubs, staged >64 KB
      // imports (HEAD_PREFIX events), and spill-journal cleanups (newValue === null)
      // never hit a synchronous missing-blob NotebookStorageError.
      void hydrateNotebookStorage().then(onExternalChange, onExternalChange)
    }
    window.addEventListener("storage", onStorage)
    // IndexedDB writes raise no storage event; large notebooks sync this way.
    const unsubscribe = subscribeNotebookBroadcast(() => {
      void hydrateNotebookStorage().then(onExternalChange, onExternalChange)
    })
    return () => {
      window.removeEventListener("storage", onStorage)
      unsubscribe()
    }
  }, [open, autosave, reportError])

  // Save before the tab goes away — or this view unmounts.
  useEffect(
    () => () => {
      flush()
    },
    [flush],
  )
  useEffect(() => {
    const onHide = () => flush()
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flush()
    }
    window.addEventListener("pagehide", onHide)
    document.addEventListener("visibilitychange", onVisibilityChange)
    const onUnload = (event: BeforeUnloadEvent) => {
      if (autosave.pending && !flush()) {
        event.preventDefault()
        event.returnValue = ""
      }
    }
    window.addEventListener("beforeunload", onUnload)
    return () => {
      window.removeEventListener("pagehide", onHide)
      document.removeEventListener("visibilitychange", onVisibilityChange)
      window.removeEventListener("beforeunload", onUnload)
    }
  }, [flush, autosave])

  const saveText = useCallback(
    (text: string) => {
      if (!activeId) return
      {
        const base = notebooksRef.current.find((n) => n.id === activeId)
        autosave.queue(
          activeId,
          text,
          base?.revision,
          base ? { text: base.text, title: base.title, explicitTitle: base.explicitTitle } : undefined,
        )
      }
      setSaving(true)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(flush, SAVE_DELAY_MS)
    },
    [activeId, flush, autosave],
  )

  /**
   * Rename by rewriting the notebook's heading (titles come from the text).
   * Returns the new text so the open editor can show it.
   */
  const rename = useCallback(
    (id: string, title: string): string | undefined => {
      if (id === activeIdRef.current) {
        // Rename the live draft, not a refreshed copy: a pre-flush here would
        // surface the save error and return before the rename was ever queued,
        // and refreshing over a pending draft would rename stale text. The
        // snapshot's revision keeps the usual stale-conflict semantics.
        const nb = notebooksRef.current.find((n) => n.id === id)
        if (!nb) return
        const pending = autosave.pending
        const body = pending?.id === id ? pending.text : nb.text
        const text = retitleText(body, title)
        // The same machinery as typing: a failed save keeps the renamed draft
        // pending, so retry and backup still carry it — and the editor must
        // show the pending renamed text, or subsequent edits would apply on
        // top of the pre-rename text and silently drop the new title.
        if (text !== body) {
          autosave.queue(id, text, nb.revision, { text: nb.text, title: nb.title, explicitTitle: nb.explicitTitle })
          flush()
        }
        return text
      }
      if (!flush()) return
      try {
        const notebook = listNotebooks().find((n) => n.id === id)
        if (!notebook) return
        const text = retitleText(notebook.text, title)
        if (text === notebook.text) return text
        // Inactive notebooks never enter the active autosave — enqueuing one
        // would hijack the editor's conflict identity. A failed direct write
        // returns undefined, and the sidebar keeps its rename input open.
        updateNotebook(id, { text, title })
        refresh()
        return text
      } catch (error) {
        reportError(error)
      }
    },
    [flush, refresh, reportError, autosave],
  )

  const duplicate = useCallback(
    (id: string) => {
      if (!flush()) return
      try {
        const source = listNotebooks().find((n) => n.id === id)
        if (!source) return
        const title = `${source.title} copy`
        const nb = createNotebook({ title, text: retitleText(source.text, title), folder: source.folder })
        refresh()
        open(nb.id)
        toast(`Duplicated “${source.title}”`)
      } catch (error) {
        reportError(error)
      }
    },
    [flush, refresh, open, reportError],
  )

  /** Rename a folder: every notebook in it moves together. */
  const renameFolder = useCallback(
    (from: string, to: string) => {
      const next = to.trim()
      if (!next || next === from) return true
      if (!flush()) return false
      const moved: string[] = []
      try {
        for (const notebook of listNotebooks()) {
          if (notebook.folder === from && updateNotebook(notebook.id, { folder: next }, notebook.revision))
            moved.push(notebook.title)
        }
        refresh()
        return true
      } catch (error) {
        try {
          refresh()
        } catch {
          /* Report the original write failure. */
        }
        reportError(error)
        if (moved.length)
          toast.error(`Folder rename partially completed. Moved ${moved.length} to “${next}”`, {
            description: moved.join(", "),
          })
        return false
      }
    },
    [flush, refresh, reportError],
  )

  const moveToFolder = useCallback(
    (id: string, folder: string | undefined) => {
      if (!flush()) return
      try {
        updateNotebook(id, { folder })
        refresh()
      } catch (error) {
        reportError(error)
      }
    },
    [flush, refresh, reportError],
  )

  const create = useCallback(
    (input: { title: string; text: string }) => {
      if (!flush()) return
      try {
        const nb = createNotebook(input)
        refresh()
        open(nb.id)
        return nb
      } catch (error) {
        reportError(error)
      }
    },
    [flush, refresh, open, reportError],
  )

  const remove = useCallback(
    (id: string) => {
      if (!flush()) return
      try {
        const removed = listNotebooks().find((n) => n.id === id)
        deleteNotebook(id)
        let rest = listNotebooks()
        if (rest.length === 0) {
          createNotebook({ title: UNTITLED_NOTEBOOK, text: "" })
          rest = listNotebooks()
        }
        setNotebooks(rest)
        if (id === activeId) open(rest[0].id)
        if (removed) {
          let undone = false
          toast(`Deleted “${removed.title}”`, {
            action: {
              label: "Undo",
              onClick: () => {
                if (undone) return
                undone = true
                try {
                  const restored = createNotebook({
                    title: removed.title,
                    text: removed.text,
                    folder: removed.folder,
                    decimal: removed.decimal,
                    explicitTitle: removed.explicitTitle,
                  })
                  refresh()
                  open(restored.id)
                } catch (error) {
                  undone = false
                  reportError(error)
                }
              },
            },
          })
        }
      } catch (error) {
        reportError(error)
      }
    },
    [activeId, flush, open, refresh, reportError],
  )

  const active = notebooks.find((n) => n.id === activeId) ?? null

  /** After an import: refresh the list and open the first new notebook. */
  const reload = useCallback(
    (openId: string | null) => {
      if (!flush()) return
      setNotebooks(listNotebooks())
      if (openId) open(openId)
    },
    [open, flush],
  )

  const retrySave = useCallback(() => {
    if (activeIdRef.current) flush()
    else setBootRevision((n) => n + 1)
  }, [flush])

  const dismissShareLinkError = () => {
    history.replaceState(null, "", window.location.pathname + window.location.search)
    setShareLinkError(false)
  }

  return {
    ready,
    getSnapshot,
    editorRevision,
    notebooks,
    saving,
    saveError,
    shareLinkError,
    dismissShareLinkError,
    retrySave,
    active,
    open,
    create,
    rename,
    duplicate,
    renameFolder,
    moveToFolder,
    remove,
    saveText,
    flush,
    reload,
  }
}
