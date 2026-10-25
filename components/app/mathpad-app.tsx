"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { AlertCircle, BookOpen, Copy, Download, ImagePlus, Link2, Menu, PanelRight, Printer } from "lucide-react"
import { useTheme } from "next-themes"
import { toast } from "sonner"
import { buildShareUrl } from "@/lib/notebook/share"
import { readLibraryData, titleFromText } from "@/lib/notebook/storage"
import { parseImageLine } from "@/lib/notebook/lines"
import {
  applyDecimalPreference,
  getNumberStyle,
  localizeSource,
  readDecimalPreference,
  type DecimalPreference,
} from "@/lib/notebook/locale"
import { downloadText, slugify, textWithAnswers } from "@/lib/notebook/export"
import type { NotebookSnapshot } from "@/lib/notebook/lines"
import type { Template } from "@/lib/notebook/templates"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { NotebookEditor, type NotebookEditorHandle } from "@/components/editor/notebook-editor"
import { typesetEnabled } from "@/components/editor/typeset-extension"
import { CommandMenu, type CommandAction } from "./command-menu"
import { IconButton } from "./icon-button"
import { SidePanel, type PanelTab } from "./side-panel"
import { MathKeys } from "./math-keys"
import { Sidebar } from "./sidebar"
import { TemplatesDialog } from "./templates-dialog"
import { useLibrary } from "./use-library"
import { useBackup } from "./use-backup"
import { useDocumentTitle } from "./use-document-title"
import { useMediaQuery } from "./use-media-query"

const EMPTY_SNAPSHOT: NotebookSnapshot = { variables: {}, functions: {}, lines: [] }

export function MathPadApp() {
  const library = useLibrary()
  const { active } = library
  const editorRef = useRef<NotebookEditorHandle>(null)
  const [snapshot, setSnapshot] = useState<NotebookSnapshot>(EMPTY_SNAPSHOT)
  const [panelTab, setPanelTab] = useState<PanelTab>("values")
  const [panelOpen, setPanelOpen] = useState(false)
  const [navOpen, setNavOpen] = useState(false)
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [commandsOpen, setCommandsOpen] = useState(false)
  const isDesktop = useMediaQuery("(min-width: 1024px)")
  const backupApi = useBackup({ flush: library.flush, onImported: library.reload, notebooks: library.notebooks })
  const importInput = useRef<HTMLInputElement>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  // Applied during the first render, before the editor evaluates anything.
  const [decimalPref, setDecimalPref] = useState<DecimalPreference>(() => {
    const pref = readDecimalPreference()
    applyDecimalPreference(pref, false)
    return pref
  })
  const changeDecimal = (pref: DecimalPreference) => {
    applyDecimalPreference(pref)
    setDecimalPref(pref)
    editorRef.current?.refresh()
    const { decimal } = getNumberStyle()
    toast(decimal === "," ? "Decimal comma: 3,5 — separate lists with ;" : "Decimal point: 3.5")
  }
  const { resolvedTheme, setTheme } = useTheme()

  const openPanel = useCallback((tab: PanelTab) => {
    setPanelTab(tab)
    setPanelOpen(true)
  }, [])

  const currentText = () => editorRef.current?.getText() ?? active?.text ?? ""

  const share = useCallback(async () => {
    if (!active) return
    library.flush()
    const text = currentText()
    let url: string
    try { url = await buildShareUrl({ title: active.title, text }, window.location.origin) }
    catch (error) {
      toast.error("Couldn't create a share link", { description: error instanceof Error ? error.message : "Download the notebook as text instead." })
      return
    }
    const photos = text.split("\n").filter((l) => parseImageLine(l)?.kind === "local").length
    try {
      await navigator.clipboard.writeText(url)
      toast.success("Share link copied", {
        description: photos
          ? `Anyone with the link gets their own copy. Your ${photos === 1 ? "image stays" : `${photos} images stay`} on this device — links can’t carry photos.`
          : "Anyone with the link gets their own copy.",
      })
    } catch {
      window.prompt("Copy this link", url)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, library])

  const copyWithAnswers = async () => {
    await navigator.clipboard.writeText(textWithAnswers(currentText(), snapshot.lines))
    toast.success("Copied with answers")
  }

  const downloadRecovery = () => {
    try {
      if (active) downloadText(`${slugify(active.title)}.txt`, currentText())
      else downloadText("mathpad-recovery.json", readLibraryData() ?? "[]")
    } catch (error) {
      toast.error("Couldn't download saved data", { description: error instanceof Error ? error.message : "Allow storage for this site and retry." })
    }
  }

  const download = () => {
    if (!active) return
    downloadText(`${slugify(active.title)}.txt`, textWithAnswers(currentText(), snapshot.lines))
  }

  // Homework mode: print with every answer's work unfolded, then fold back.
  const print = () => {
    editorRef.current?.showAllWork(true)
    const restore = () => {
      editorRef.current?.showAllWork(false)
      window.removeEventListener("afterprint", restore)
    }
    window.addEventListener("afterprint", restore)
    // Let ProseMirror paint the unfolded work before the print snapshot.
    requestAnimationFrame(() => requestAnimationFrame(() => window.print()))
  }

  const newNotebook = () => {
    library.create({ title: "Untitled", text: "" })
    setNavOpen(false)
  }

  const fromTemplate = (t: Template) => {
    library.create({ title: titleFromText(t.text) ?? t.title, text: localizeSource(t.text) })
    setTemplatesOpen(false)
    setNavOpen(false)
  }

  const insert = (code: string) => {
    editorRef.current?.insertLines(localizeSource(code))
    if (!isDesktop) setPanelOpen(false)
  }

  const runAction = (action: CommandAction) => {
    switch (action) {
      case "new": return newNotebook()
      case "templates": return setTemplatesOpen(true)
      case "share": return void share()
      case "copy": return void copyWithAnswers()
      case "download": return download()
      case "print": return print()
      case "values":
      case "graph":
      case "cheatsheet": return openPanel(action)
      case "theme": return setTheme(resolvedTheme === "dark" ? "light" : "dark")
      case "decimal": return changeDecimal(getNumberStyle().decimal === "," ? "." : ",")
      case "notation": {
        const on = !typesetEnabled()
        editorRef.current?.setTypeset(on)
        return void toast(on ? "Math shows as notation — click a line to edit it" : "Math shows as plain text")
      }
      case "diagram": return insert("```mermaid\nflowchart LR\n  A[Start] --> B[Next]\n```")
      case "image": return imageInput.current?.click()
      case "backup": return void backupApi.backup()
      case "import": return importInput.current?.click()
    }
  }

  useDocumentTitle(active ? `${active.title} · MathPad` : "MathPad")

  // Drop files anywhere: backups and text files import; images (outside the
  // editor — the editor handles its own drops) go after the caret.
  useEffect(() => {
    let depth = 0
    const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes("Files")
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth++
      setDragging(true)
    }
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragging(false)
    }
    const onOver = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault()
    }
    const onDrop = (e: DragEvent) => {
      depth = 0
      setDragging(false)
      if (e.defaultPrevented || !hasFiles(e)) return
      e.preventDefault()
      const files = [...(e.dataTransfer?.files ?? [])]
      const images = files.filter((f) => f.type.startsWith("image/"))
      const others = files.filter((f) => !f.type.startsWith("image/"))
      if (images.length) void editorRef.current?.insertImages(images)
      if (others.length) void backupApi.importFiles(others)
    }
    window.addEventListener("dragenter", onEnter)
    window.addEventListener("dragleave", onLeave)
    window.addEventListener("dragover", onOver)
    window.addEventListener("drop", onDrop)
    return () => {
      window.removeEventListener("dragenter", onEnter)
      window.removeEventListener("dragleave", onLeave)
      window.removeEventListener("dragover", onOver)
      window.removeEventListener("drop", onDrop)
    }
  }, [backupApi])

  // The same notebook was edited in another tab: show the newer text here,
  // unless this tab is the one being typed in.
  useEffect(() => {
    const ext = library.external
    if (!ext || ext.id !== active?.id) return
    const editor = editorRef.current
    if (!editor || editor.getText() === ext.text) return
    // Typing in this visible tab right now? Then this tab's text wins.
    if (document.visibilityState === "visible" && editor.hasFocus()) return
    editor.setText(ext.text)
  }, [library.external, active?.id])

  // Offline support (production builds only — dev assets change constantly).
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js")
    }
  }, [])

  // Keyboard: ⌘K commands, ⌘P prints with the work shown.
  const printRef = useRef(print)
  printRef.current = print
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return
      const key = e.key.toLowerCase()
      if (key === "k") {
        e.preventDefault()
        setCommandsOpen((o) => !o)
      } else if (key === "p") {
        e.preventDefault()
        printRef.current()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const sidebar = (
    <Sidebar
      notebooks={library.notebooks}
      activeId={active?.id ?? null}
      onOpen={(id) => {
        library.open(id)
        setNavOpen(false)
      }}
      onNew={newNotebook}
      onDelete={library.remove}
      onTemplates={() => setTemplatesOpen(true)}
      decimalPref={decimalPref}
      onDecimalChange={changeDecimal}
      backup={{
        saveError: library.saveError,
        lastBackup: backupApi.lastBackup,
        needsBackup: backupApi.needsBackup,
        safariWarning: backupApi.safariWarning,
        onBackup: () => void backupApi.backup(),
        onImport: () => importInput.current?.click(),
      }}
    />
  )

  const panel = (
    <SidePanel
      tab={panelTab}
      onTabChange={setPanelTab}
      onClose={() => setPanelOpen(false)}
      variables={snapshot.variables}
      functions={snapshot.functions}
      onInsert={insert}
    />
  )

  return (
    <div className="flex h-dvh overflow-hidden">
      <aside className="no-print hidden w-64 shrink-0 border-r bg-card md:block">{sidebar}</aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="no-print flex h-14 shrink-0 items-center gap-1 border-b bg-background/80 px-2 backdrop-blur sm:px-4">
          <IconButton label="Notebooks" className="md:hidden" onClick={() => setNavOpen(true)}>
            <Menu className="size-5" />
          </IconButton>
          <h1 className="min-w-0 flex-1 truncate px-1 font-display text-lg font-semibold" title={active?.title}>
            {active?.title ?? ""}
          </h1>
          <Button variant="ghost" size="sm" className="press hidden gap-2 text-muted-foreground sm:flex" onClick={() => setCommandsOpen(true)}>
            Commands
            <KbdGroup>
              <Kbd>⌘</Kbd>
              <Kbd>K</Kbd>
            </KbdGroup>
          </Button>
          <IconButton label="Add an image or photo" onClick={() => imageInput.current?.click()}>
            <ImagePlus className="size-4" />
          </IconButton>
          <Button variant="ghost" size="sm" className="press gap-2" onClick={() => void share()}>
            <Link2 className="size-4" />
            <span className="hidden sm:inline">Share</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton label="Export">
                <Download className="size-4" />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem onClick={() => void copyWithAnswers()}>
                <Copy /> Copy with answers
              </DropdownMenuItem>
              <DropdownMenuItem onClick={download}>
                <Download /> Download as text
              </DropdownMenuItem>
              <DropdownMenuItem onClick={print}>
                <Printer /> Print with work shown
                <DropdownMenuShortcut>⌘P</DropdownMenuShortcut>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <IconButton
            label={panelOpen ? "Close side panel" : "Values, graph & cheatsheet"}
            variant={panelOpen ? "secondary" : "ghost"}
            aria-pressed={panelOpen}
            onClick={() => (panelOpen ? setPanelOpen(false) : openPanel(panelTab))}
          >
            <PanelRight className="size-4" />
          </IconButton>
        </header>

        {library.saveError && (
          <div role="alert" className="no-print flex flex-wrap items-start gap-3 border-b border-destructive/30 bg-card px-5 py-4 text-sm">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-medium">{active ? "Your latest edits haven't been saved" : "Your notebooks couldn't be opened"}</p>
              <p className="max-w-prose text-muted-foreground">{library.saveError}</p>
              {active && <p className="text-muted-foreground">Keep this tab open until you save or download your work.</p>}
              <div className="flex flex-wrap gap-2 pt-2">
                <Button size="sm" onClick={library.retrySave}>Retry saving</Button>
                <Button size="sm" variant="outline" onClick={downloadRecovery}>
                  {active ? "Download latest notebook" : "Download saved data"}
                </Button>
              </div>
            </div>
          </div>
        )}

        <div className="np-print-root min-h-0 flex-1 overflow-y-auto bg-background">
          <div className="mx-auto max-w-[860px] px-0 sm:px-6 sm:py-8">
            <div className="np-sheet min-h-[calc(100dvh-3.5rem)] px-5 py-8 sm:min-h-0 sm:rounded-2xl sm:border sm:px-14 sm:py-12 sm:shadow-[0_1px_0_var(--border),0_12px_40px_-24px_oklch(0.3_0.05_260/25%)]">
              {library.ready && active ? (
                <NotebookEditor
                  ref={editorRef}
                  docKey={active.id}
                  initialText={active.text}
                  onChange={library.saveText}
                  onEvaluate={setSnapshot}
                  onOpenGraph={() => openPanel("graph")}
                />
              ) : library.saveError ? (
                <p className="max-w-prose text-sm text-muted-foreground">Your saved data has been preserved. Use the recovery options above to continue.</p>
              ) : (
                <div className="h-[60vh]" aria-busy="true" />
              )}
            </div>
            <p className="no-print hidden py-6 text-center text-xs text-muted-foreground sm:block">
              End a line with <code className="font-mono">=&gt;</code> for an answer · drag underlined numbers ·{" "}
              <button className="underline underline-offset-2 hover:text-foreground" onClick={() => openPanel("cheatsheet")}>
                <BookOpen className="mr-1 inline size-3" />
                cheatsheet
              </button>
            </p>
          </div>
        </div>
        <MathKeys onKey={(text, caret) => editorRef.current?.insertText(text, caret)} />
      </main>

      {isDesktop && panelOpen && (
        <div className="no-print w-[360px] shrink-0 border-l">{panel}</div>
      )}

      <Sheet open={navOpen} onOpenChange={setNavOpen}>
        <SheetContent side="left" className="w-[85vw] max-w-xs p-0">
          <SheetTitle className="sr-only">Notebooks</SheetTitle>
          {sidebar}
        </SheetContent>
      </Sheet>

      <Sheet open={!isDesktop && panelOpen} onOpenChange={setPanelOpen}>
        <SheetContent side="bottom" className={cn("h-[80dvh] rounded-t-2xl p-0 [&>button]:hidden")}>
          <SheetTitle className="sr-only">Side panel</SheetTitle>
          {panel}
        </SheetContent>
      </Sheet>

      {/* Pickers. image/* lets phones offer the camera. */}
      <input
        ref={importInput}
        type="file"
        accept=".json,.md,.markdown,.txt,application/json,text/markdown,text/plain"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ""
          if (files.length) void backupApi.importFiles(files)
        }}
      />
      <input
        ref={imageInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ""
          if (files.length) void editorRef.current?.insertImages(files)
        }}
      />
      {dragging && (
        <div className="no-print pointer-events-none fixed inset-3 z-50 grid place-items-center rounded-2xl border-2 border-dashed border-primary/60 bg-background/70 backdrop-blur-sm">
          <p className="rounded-xl bg-card px-5 py-3 text-sm font-medium shadow">
            Drop images to add them · drop a backup or .md/.txt to import
          </p>
        </div>
      )}

      <TemplatesDialog open={templatesOpen} onOpenChange={setTemplatesOpen} onPick={fromTemplate} />
      <CommandMenu
        open={commandsOpen}
        onOpenChange={setCommandsOpen}
        notebooks={library.notebooks}
        onAction={runAction}
        onOpenNotebook={library.open}
      />
    </div>
  )
}
