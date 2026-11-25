"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { AlertCircle, BookOpen, Command, Copy, Download, FileCode2, FileText, ImagePlus, Link2, Menu, MoreHorizontal, PanelRight, Printer, Sigma } from "lucide-react"
import { useTheme } from "next-themes"
import { toast } from "sonner"
import { buildShareUrl } from "@/lib/notebook/share"
import { readRecoveryData, titleFromText } from "@/lib/notebook/storage"
import { lineKind, parseImageLine } from "@/lib/notebook/lines"
import {
  applyDecimalPreference,
  convertSource,
  delocalize,
  getNumberStyle,
  localizeSource,
  readDecimalPreference,
  type DecimalPreference,
} from "@/lib/notebook/locale"
import { downloadText, notebookToMarkdown, slugify, textWithAnswers } from "@/lib/notebook/export"
import { lineToLatex, notebookToLatex } from "@/lib/notebook/latex"
import type { NotebookSnapshot } from "@/lib/notebook/lines"
import type { Template } from "@/lib/notebook/templates"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { NotebookEditor, type NotebookEditorHandle } from "@/components/editor/notebook-editor"
import type { ImageInsertion } from "@/components/editor/image-extension"
import { typesetEnabled } from "@/components/editor/typeset-extension"
import { CommandMenu, type CommandAction } from "./command-menu"
import { IconButton } from "./icon-button"
import { SidePanel, type PanelTab } from "./side-panel"
import { MathKeys } from "./math-keys"
import { Sidebar } from "./sidebar"
import { QuickStart } from "./quick-start"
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
  const [editorReadyId, setEditorReadyId] = useState<string | null>(null)
  const [evaluation, setEvaluation] = useState<{ notebookId: string; revision: number; snapshot: NotebookSnapshot }>()
  const snapshot = evaluation?.notebookId === active?.id && evaluation?.revision === library.editorRevision
    ? evaluation.snapshot
    : EMPTY_SNAPSHOT
  const [panelTab, setPanelTab] = useState<PanelTab>("values")
  const [panelOpen, setPanelOpen] = useState(false)
  const dockedPanel = useRef<HTMLElement>(null)
  const panelOpener = useRef<HTMLElement | null>(null)
  const [graphFocus, setGraphFocus] = useState<{notebookId: string; name: string}>()
  const [navOpen, setNavOpen] = useState(false)
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [commandsOpen, setCommandsOpen] = useState(false)
  const isDesktop = useMediaQuery("(min-width: 1280px)")
  const backupApi = useBackup({ flush: library.flush, onImported: library.reload, notebooks: library.notebooks, getSnapshot: library.getSnapshot })
  const importInput = useRef<HTMLInputElement>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const imagePicker = useRef<{editor: NotebookEditorHandle; insertion: ImageInsertion} | null>(null)
  const printing = useRef(false)
  const [dragging, setDragging] = useState(false)
  // Applied during the first render, before the editor evaluates anything.
  const [decimalPref, setDecimalPref] = useState<DecimalPreference>(() => {
    const pref = readDecimalPreference()
    applyDecimalPreference(pref, false)
    return pref
  })
  const changeDecimal = (pref: DecimalPreference) => {
    const oldDecimal = getNumberStyle().decimal
    const text = editorRef.current?.getText()
    applyDecimalPreference(pref)
    if (text !== undefined) {
      const converted = convertSource(text, oldDecimal, getNumberStyle().decimal)
      editorRef.current?.setText(converted)
      library.saveText(converted)
    }
    setDecimalPref(pref)
    editorRef.current?.refresh()
    const { decimal } = getNumberStyle()
    toast(decimal === "," ? "Decimal comma: 3,5 — separate lists with ;" : "Decimal point: 3.5")
  }
  const { theme, setTheme } = useTheme()

  const openPanel = useCallback((tab: PanelTab) => {
    if (!panelOpen && document.activeElement instanceof HTMLElement) {
      panelOpener.current = document.activeElement
    }
    setPanelTab(tab)
    setPanelOpen(true)
  }, [panelOpen])

  const closePanel = () => {
    if (dockedPanel.current?.contains(document.activeElement)) panelOpener.current?.focus()
    setPanelOpen(false)
  }

  useEffect(() => {
    if (isDesktop && panelOpen) {
      dockedPanel.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus()
    }
  }, [isDesktop, panelOpen])

  const currentText = () => editorRef.current?.getText() ?? active?.text ?? ""

  const share = useCallback(async () => {
    if (!active) return
    library.flush()
    const text = currentText()
    let url: string
    try { url = await buildShareUrl({ title: active.title, text, decimal: getNumberStyle().decimal }, window.location.origin) }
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
    try {
      const evaluated = await editorRef.current?.evaluated()
      if (!evaluated) return
      await navigator.clipboard.writeText(textWithAnswers(evaluated.text, evaluated.lines))
      toast.success("Copied with answers")
    } catch (error) { toast.error("Couldn't copy the calculation", {description: error instanceof Error ? error.message : "Retry when the answers appear."}) }
  }

  const downloadRecovery = () => {
    try {
      if (active) downloadText(`${slugify(active.title)}.txt`, currentText())
      else downloadText("mathpad-recovery.json", readRecoveryData())
    } catch (error) {
      toast.error("Couldn't download saved data", { description: error instanceof Error ? error.message : "Allow storage for this site and retry." })
    }
  }

  const download = async () => {
    if (!active) return
    try {
      const evaluated = await editorRef.current?.evaluated()
      if (evaluated) downloadText(`${slugify(active.title)}.txt`, textWithAnswers(evaluated.text, evaluated.lines))
    } catch (error) { toast.error("Couldn't export the calculation", {description: error instanceof Error ? error.message : "Retry when the answers appear."}) }
  }

  const copyLatex = async () => {
    if (!active) return
    try {
      const evaluated = await editorRef.current?.evaluated()
      if (!evaluated) return
      const cur = editorRef.current?.currentLine()
      if (cur && lineKind(cur.text) === "math") {
        await navigator.clipboard.writeText(lineToLatex(cur.text, evaluated.lines[cur.index]))
        toast.success("Copied line as LaTeX")
      } else {
        await navigator.clipboard.writeText(notebookToLatex(active.title, evaluated.text, evaluated.lines))
        toast.success("Copied notebook as LaTeX")
      }
    } catch (error) {
      toast.error("Couldn't copy LaTeX", { description: error instanceof Error ? error.message : "Check clipboard permission and try again." })
    }
  }

  const downloadLatex = async () => {
    if (!active) return
    try {
      const evaluated = await editorRef.current?.evaluated()
      if (evaluated) {
        downloadText(`${slugify(active.title)}.tex`, notebookToLatex(active.title, evaluated.text, evaluated.lines), "application/x-tex;charset=utf-8")
      }
    } catch (error) { toast.error("Couldn't export LaTeX", { description: error instanceof Error ? error.message : "Retry when the answers appear." }) }
  }

  const downloadMarkdown = async () => {
    if (!active) return
    try {
      const evaluated = await editorRef.current?.evaluated()
      if (evaluated) {
        downloadText(`${slugify(active.title)}.md`, notebookToMarkdown(evaluated.text, evaluated.lines), "text/markdown;charset=utf-8")
      }
    } catch (error) { toast.error("Couldn't export Markdown", { description: error instanceof Error ? error.message : "Retry when the answers appear." }) }
  }

  // Homework mode: print with every answer's work unfolded, then fold back.
  const print = async () => {
    const editor = editorRef.current
    if (!editor || printing.current) return
    printing.current = true
    let evaluated
    try { evaluated = await editor.evaluated() } catch (error) {
      printing.current = false
      toast.error("Couldn't print the calculation", {description: error instanceof Error ? error.message : "Retry when the answers appear."})
      return
    }
    if (editor !== editorRef.current) { printing.current = false; return }
    const previousShowAll = editor.showAllWork(true)
    let restored = false
    const restore = () => {
      if (restored) return
      restored = true
      printing.current = false
      if (editor === editorRef.current) editor.showAllWork(previousShowAll)
      window.removeEventListener("afterprint", restore)
    }
    window.addEventListener("afterprint", restore)
    // Let ProseMirror paint the unfolded work before the print snapshot.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (editor !== editorRef.current || editor.getText() !== evaluated.text || getNumberStyle().decimal !== evaluated.decimal) {
        restore()
        toast("The notebook changed before printing. Retry with the current calculation.")
        return
      }
      try { window.print() }
      catch { restore(); toast.error("Couldn't open the print dialog. Try again.") }
    }))
  }

  const openImagePicker = () => {
    imagePicker.current?.insertion.cancel()
    const editor = editorRef.current
    const insertion = editor?.prepareImages()
    if (!editor || !insertion || !imageInput.current) return
    imagePicker.current = {editor, insertion}
    imageInput.current.click()
  }
  useEffect(() => {
    const input = imageInput.current
    const cancel = () => { imagePicker.current?.insertion.cancel(); imagePicker.current = null }
    input?.addEventListener("cancel", cancel)
    return () => { input?.removeEventListener("cancel", cancel); cancel() }
  }, [])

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
      case "copy-latex": return void copyLatex()
      case "download": return download()
      case "download-latex": return void downloadLatex()
      case "download-markdown": return void downloadMarkdown()
      case "print": return print()
      case "values":
      case "graph":
      case "cheatsheet": return openPanel(action)
      case "theme": return setTheme(theme === "system" ? "light" : theme === "light" ? "dark" : "system")
      case "decimal": return changeDecimal(getNumberStyle().decimal === "," ? "." : ",")
      case "notation": {
        const on = !typesetEnabled()
        editorRef.current?.setTypeset(on)
        return void toast(on ? "Math shows as notation — click a line to edit it" : "Math shows as plain text")
      }
      case "diagram": return insert("```mermaid\nflowchart LR\n  A[Start] --> B[Next]\n```")
      case "image": return openImagePicker()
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
      onClose={navOpen ? () => setNavOpen(false) : undefined}
      onDelete={library.remove}
      onMoveToFolder={library.moveToFolder}
      onTemplates={() => setTemplatesOpen(true)}
      decimalPref={decimalPref}
      onDecimalChange={changeDecimal}
      backup={{
        saveError: library.saveError,
        saving: library.saving,
        lastBackup: backupApi.lastBackup,
        needsBackup: backupApi.needsBackup,
        safariWarning: backupApi.safariWarning,
        onBackup: () => void backupApi.backup(),
        onImport: () => importInput.current?.click(),
      }}
    />
  )

  const handleHighlightSymbol = useCallback((name: string | null) => {
    editorRef.current?.highlightSymbol(name)
  }, [])

  const panel = (
    <SidePanel
      tab={panelTab}
      onTabChange={setPanelTab}
      onClose={closePanel}
      variables={snapshot.variables}
      functions={snapshot.functions}
      notebookSource={panelTab === "graph" ? delocalize(currentText()) : undefined}
      graphFocus={graphFocus?.notebookId === active?.id ? graphFocus : undefined}
      onInsert={insert}
      onInsertText={(text, caret) => editorRef.current?.insertText(text, caret)}
      onHighlightSymbol={handleHighlightSymbol}
      onFocusSymbol={(name) => {
        editorRef.current?.focusSymbol(name)
        if (!isDesktop) setPanelOpen(false)
      }}
      onBackup={() => void backupApi.backup()}
    />
  )

  return (
    <div className="np-app-shell flex h-dvh overflow-hidden bg-background">
      <aside className="no-print hidden w-56 shrink-0 border-r border-border/70 bg-card md:block lg:w-60">{sidebar}</aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="no-print flex h-14 shrink-0 items-center gap-1 border-b border-border/70 bg-background/90 px-2 backdrop-blur-sm sm:px-4">
          <IconButton label="Notebooks" className="text-muted-foreground hover:text-foreground md:hidden" onClick={() => setNavOpen(true)}>
            <Menu className="size-5" />
          </IconButton>
          <div className="min-w-0 flex-1 px-1.5">
            <h1 className="truncate text-sm font-semibold tracking-[-0.01em] text-foreground sm:text-[15px]" title={active?.title}>{active?.title ?? "MathPad"}</h1>
            {active && <p className={cn("truncate text-[11px] leading-tight", library.saveError ? "text-destructive" : "text-muted-foreground")}>
              {library.saveError ? "Changes not saved" : library.saving ? "Saving…" : "Saved in this browser"}
            </p>}
          </div>
          <div className="flex shrink-0 items-center justify-end gap-0.5 sm:gap-1">
            <Button variant="ghost" size="sm" className="press min-h-11 min-w-11 shrink-0 gap-1.5 text-muted-foreground hover:text-foreground lg:min-h-8 lg:min-w-0" aria-label="Examples" onClick={() => openPanel("cheatsheet")}>
              <BookOpen className="size-4" aria-hidden /><span className="hidden lg:inline">Examples</span>
            </Button>
            <IconButton label="Add an image or photo" className="hidden text-muted-foreground hover:text-foreground lg:inline-flex" onClick={openImagePicker}>
              <ImagePlus className="size-4" />
            </IconButton>
            <IconButton label="Commands" className="hidden text-muted-foreground hover:text-foreground lg:inline-flex" shortcut="⌘/Ctrl K" onClick={() => setCommandsOpen(true)}>
              <Command className="size-4" />
            </IconButton>
            <span aria-hidden className="mx-1 hidden h-4 w-px bg-border/80 lg:block" />
            <Button variant="ghost" size="sm" className="press hidden gap-1.5 text-muted-foreground hover:text-foreground lg:flex" onClick={() => void share()}>
              <Link2 className="size-4" />
              <span>Share</span>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<IconButton label="Export" className="hidden text-muted-foreground hover:text-foreground lg:inline-flex" />}
              >
                <Download className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuItem onClick={() => void copyWithAnswers()}>
                  <Copy /> Copy with answers
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void copyLatex()}>
                  <Sigma /> Copy as LaTeX
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={download}>
                  <Download /> Download as text
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void downloadLatex()}>
                  <FileCode2 /> Download as LaTeX (.tex)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void downloadMarkdown()}>
                  <FileText /> Download as Markdown (.md)
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={print}>
                  <Printer /> Print with work shown
                  <DropdownMenuShortcut>Ctrl/⌘ P</DropdownMenuShortcut>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<IconButton label="More notebook actions" className="text-muted-foreground hover:text-foreground lg:hidden" />}
              >
                <MoreHorizontal className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => void share()}><Link2 /> Share a copy</DropdownMenuItem>
                <DropdownMenuItem onClick={openImagePicker}><ImagePlus /> Add an image or photo</DropdownMenuItem>
                <DropdownMenuItem onClick={() => void copyWithAnswers()}><Copy /> Copy with answers</DropdownMenuItem>
                <DropdownMenuItem onClick={() => void copyLatex()}><Sigma /> Copy as LaTeX</DropdownMenuItem>
                <DropdownMenuItem onClick={download}><Download /> Download as text</DropdownMenuItem>
                <DropdownMenuItem onClick={() => void downloadLatex()}><FileCode2 /> Download as LaTeX (.tex)</DropdownMenuItem>
                <DropdownMenuItem onClick={() => void downloadMarkdown()}><FileText /> Download as Markdown (.md)</DropdownMenuItem>
                <DropdownMenuItem onClick={print}><Printer /> Print with work shown</DropdownMenuItem>
                <DropdownMenuItem className="min-[360px]:hidden" onClick={() => openPanel("values")}><PanelRight /> Values, graph &amp; examples</DropdownMenuItem>
                <DropdownMenuItem onClick={() => void backupApi.backup()}><Download /> Back up all notebooks</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setCommandsOpen(true)}><BookOpen /> All commands</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <IconButton
              label={panelOpen ? "Close side panel" : "Values, graph & examples"}
              className={cn("hidden min-[360px]:inline-flex", !panelOpen && "text-muted-foreground hover:text-foreground")}
              aria-expanded={panelOpen}
              variant={panelOpen ? "secondary" : "ghost"}
              onClick={() => (panelOpen ? closePanel() : openPanel(panelTab))}
            >
              <PanelRight className="size-4" />
            </IconButton>
          </div>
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
          <div className="mx-auto max-w-[820px] sm:px-6 sm:py-7">
            <div className="np-sheet min-h-[calc(100dvh-7.4rem)] px-5 py-6 sm:min-h-[calc(100dvh-9rem)] sm:rounded-xl sm:px-10 sm:py-9 sm:shadow-(--elevation-paper) lg:px-12">
              {library.ready && active ? (
                <>
                  {editorReadyId === active.id && <QuickStart key={active.id}
                    initiallyOffered={!active.text.trim()}
                    hasAnswer={/\b6\s*\*\s*7\s*=>/.test(active.text) && snapshot.lines.some((line) => line.result?.value === 42)}
                    hasEditedAnswer={/\b6\s*\*\s*8\s*=>/.test(active.text) && snapshot.lines.some((line) => line.result?.value === 48)}
                    onInsert={() => insert("6 * 7 =>")}
                    onWrite={() => editorRef.current?.focus()}
                    onExamples={() => openPanel("cheatsheet")}
                  />}
                  <NotebookEditor
                    key={`${active.id}:${library.editorRevision}`}
                    ref={editorRef}
                    docKey={active.id}
                    initialText={active.text}
                    onChange={library.saveText}
                    onEvaluate={(snapshot) => setEvaluation({ notebookId: active.id, revision: library.editorRevision, snapshot })}
                    onReady={() => setEditorReadyId(active.id)}
                    onOpenGraph={name => {
                      setGraphFocus({notebookId: active.id, name})
                      openPanel("graph")
                    }}
                  />
                </>
              ) : library.saveError ? (
                <p className="max-w-prose text-sm text-muted-foreground">Your saved data has been preserved. Use the recovery options above to continue.</p>
              ) : (
                <p role="status" className="text-sm text-muted-foreground">Opening your notebooks…</p>
              )}
            </div>
            <p className="no-print hidden py-5 text-center text-xs text-muted-foreground sm:block">
              End a line with <code className="rounded bg-secondary px-1 py-0.5 font-mono text-[11px] text-foreground">=&gt;</code> for an answer · drag underlined numbers ·{" "}
              <button className="underline decoration-border underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground" onClick={() => openPanel("cheatsheet")}>
                examples and syntax help
              </button>
            </p>
          </div>
        </div>
        <MathKeys onKey={(text, caret) => editorRef.current?.insertText(text, caret)} />
      </main>

      {isDesktop && panelOpen && (
        <aside
          ref={dockedPanel}
          aria-label="Notebook tools"
          className="no-print w-[332px] shrink-0 border-l border-border/70 2xl:w-[360px]"
          onKeyDown={(event) => {
            if (event.key === "Escape" && !event.defaultPrevented) closePanel()
          }}
        >
          {panel}
        </aside>
      )}

      <Sheet open={navOpen} onOpenChange={setNavOpen}>
        <SheetContent side="left" className="w-[85vw] max-w-xs p-0" showCloseButton={false}>
          <SheetTitle className="sr-only">Notebooks</SheetTitle>
          {sidebar}
        </SheetContent>
      </Sheet>

      {!isDesktop && (
        <Sheet open={panelOpen} onOpenChange={setPanelOpen}>
          <SheetContent
            side="bottom"
            className="rounded-t-2xl p-0 pb-[env(safe-area-inset-bottom)] data-[side=bottom]:h-[80dvh]"
            showCloseButton={false}
            finalFocus={() => panelOpener.current?.getClientRects().length ? panelOpener.current : undefined}
          >
            <SheetTitle className="sr-only">Notebook tools</SheetTitle>
            {panel}
          </SheetContent>
        </Sheet>
      )}

      {/* Pickers. image/* lets phones offer the camera. */}
      <input
        ref={importInput}
        type="file"
        accept=".json,.md,.markdown,.txt,.csv,application/json,text/markdown,text/plain,text/csv"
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
          const picker = imagePicker.current
          imagePicker.current = null
          // Resetting a file input can dispatch cancel on WebKit; capture the
          // completed selection before clearing it for a future selection.
          e.target.value = ""
          if (!picker) return
          if (!files.length) { picker.insertion.cancel(); return }
          if (picker.editor !== editorRef.current) {
            picker.insertion.cancel()
            toast.error("Couldn't add the image", {description: "The notebook changed while choosing the image. Choose it again."})
            return
          }
          void picker.insertion.insert(files)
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
