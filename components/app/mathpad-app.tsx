"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { AlertCircle, PanelLeft, Pencil } from "lucide-react"
import { useTheme } from "next-themes"
import { toast } from "sonner"
import { UNTITLED_NOTEBOOK, titleFromText } from "@/lib/notebook/storage"
import { type LineOutcome } from "@/lib/notebook/lines"
import { delocalize, getNumberStyle, localizeSource } from "@/lib/notebook/locale"
import type { NotebookSnapshot } from "@/lib/notebook/lines"
import { WELCOME, type Template } from "@/lib/notebook/templates"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { NotebookEditor, type NotebookEditorHandle } from "@/components/editor/notebook-editor"
import type { ImageInsertion } from "@/components/editor/image-extension"
import {
  readFractionPreference,
  readNotebookViewPreference,
  writeFractionPreference,
  writeNotebookViewPreference,
  type NotebookViewMode,
} from "@/components/editor/notebook-view-mode"
import { CommandMenu, type CommandAction } from "./command-menu"
import { FormatToolbar } from "./format-toolbar"
import type { LineFormat } from "@/lib/notebook/line-format"
import { IconButton } from "./icon-button"
import { NotebookToolbar, keepEditorFocus } from "./notebook-toolbar"
import { SidePanel, type PanelTab } from "./side-panel"
import { LandscapeMathActions, MathKeys } from "./math-keys"
import { Sidebar } from "./sidebar"
import { QuickStart } from "./quick-start"
import { TemplatesDialog } from "./templates-dialog"
import { useLibrary } from "./use-library"
import { useBackup } from "./use-backup"
import { useDocumentTitle } from "./use-document-title"
import { useMediaQuery } from "./use-media-query"
import { useAppShortcuts } from "./use-app-shortcuts"
import { useDecimalPreference } from "./use-decimal-preference"
import { useFileDrop } from "./use-file-drop"
import { useNotebookExport } from "./use-notebook-export"
import { usePinnedNav } from "./use-pinned-nav"
import { usePrint } from "./use-print"

const EMPTY_SNAPSHOT: NotebookSnapshot = { variables: {}, functions: {}, lines: [] }

export function MathPadApp() {
  const library = useLibrary()
  const { active } = library
  const editorRef = useRef<NotebookEditorHandle>(null)
  const [editorReadyId, setEditorReadyId] = useState<string | null>(null)
  const [evaluation, setEvaluation] = useState<{ notebookId: string; revision: number; snapshot: NotebookSnapshot }>()
  const snapshot =
    evaluation?.notebookId === active?.id && evaluation?.revision === library.editorRevision
      ? evaluation.snapshot
      : EMPTY_SNAPSHOT
  const hasCalculation = snapshot.lines.some((line) => line.result && !line.error && line.result.type !== "error")
  const [panelTab, setPanelTab] = useState<PanelTab>("values")
  const [panelOpen, setPanelOpen] = useState(false)
  const dockedPanel = useRef<HTMLElement>(null)
  const panelOpener = useRef<HTMLElement | null>(null)
  const [graphFocus, setGraphFocus] = useState<
    import("@/lib/math/notebook.worker").GraphFocus & { notebookId: string }
  >()
  const [navOpen, setNavOpen] = useState(false)
  // The notebook list floats over the page until someone pins it beside it.
  const [navPinned, setNavPinned] = usePinnedNav()
  const isWide = useMediaQuery("(min-width: 768px)")
  const navDocked = navPinned && isWide
  const [lineFormat, setLineFormat] = useState<LineFormat | null>(null)
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [commandsOpen, setCommandsOpen] = useState(false)
  const isDesktop = useMediaQuery("(min-width: 1280px)")
  const backupApi = useBackup({
    flush: library.flush,
    onImported: library.reload,
    notebooks: library.notebooks,
    getSnapshot: library.getSnapshot,
  })
  const { decimalPref, changeDecimal } = useDecimalPreference(editorRef, library.saveText)
  const { share, copyWithAnswers, downloadRecovery, download, copyLatex, downloadLatex, downloadMarkdown } =
    useNotebookExport(library, editorRef)
  const print = usePrint(editorRef)
  const dragging = useFileDrop(editorRef, backupApi.importFiles)
  const importInput = useRef<HTMLInputElement>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const imagePicker = useRef<{ editor: NotebookEditorHandle; insertion: ImageInsertion } | null>(null)
  // Lines with errors; the one being typed is mid-thought and doesn't count.
  const [issues, setIssues] = useState<{ notebookId: string; lines: LineOutcome[] }>()
  const [caretLine, setCaretLine] = useState(-1)
  const [answerReadyNotebook, setAnswerReadyNotebook] = useState<string | null>(null)
  const [allWork, setAllWork] = useState(false)
  const [viewMode, setViewMode] = useState<NotebookViewMode>(() => readNotebookViewPreference())
  const [fractionPreference, setFractionPreference] = useState(readFractionPreference)
  const narrowPaper = useMediaQuery(
    "(max-width: 639px), (orientation: landscape) and (pointer: coarse) and (max-height: 430px)",
  )
  const fractionLayout = fractionPreference === "auto" ? (narrowPaper ? "compact" : "stacked") : fractionPreference
  const [renaming, setRenaming] = useState(false)
  const cancelRename = useRef(false)
  const scroller = useRef<HTMLDivElement>(null)
  // Where you were in each notebook, so switching back lands in the same place.
  const places = useRef(new Map<string, { scroll: number; selection: { from: number; to: number } | null }>())
  const activeIdRef = useRef<string | null>(library.active?.id ?? null)
  useEffect(() => {
    activeIdRef.current = library.active?.id ?? null
  }, [library.active?.id])
  const { resolvedTheme, setTheme } = useTheme()

  const openPanel = useCallback(
    (tab: PanelTab) => {
      if (!panelOpen && document.activeElement instanceof HTMLElement) {
        panelOpener.current = document.activeElement
      }
      setPanelTab(tab)
      setPanelOpen(true)
    },
    [panelOpen],
  )

  /** Header toggles: the open tab closes the panel; another tab switches to it. */
  const togglePanel = (tab: PanelTab) => {
    if (panelOpen && panelTab === tab) closePanel()
    else openPanel(tab)
  }

  const closePanel = () => {
    if (dockedPanel.current?.contains(document.activeElement)) {
      const opener = panelOpener.current
      requestAnimationFrame(() => opener?.focus())
    }
    setPanelOpen(false)
  }

  // Keyboard users land in the panel; someone typing in the notebook keeps typing.
  useEffect(() => {
    if (isDesktop && panelOpen && !document.activeElement?.closest(".ProseMirror")) {
      dockedPanel.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus()
    }
  }, [isDesktop, panelOpen])

  const openImagePicker = () => {
    imagePicker.current?.insertion.cancel()
    const editor = editorRef.current
    const insertion = editor?.prepareImages()
    if (!editor || !insertion || !imageInput.current) return
    imagePicker.current = { editor, insertion }
    imageInput.current.click()
  }
  useEffect(() => {
    const input = imageInput.current
    const cancel = () => {
      imagePicker.current?.insertion.cancel()
      imagePicker.current = null
    }
    input?.addEventListener("cancel", cancel)
    return () => {
      input?.removeEventListener("cancel", cancel)
      cancel()
    }
  }, [])

  const showCurrentAnswer = () => {
    const editor = editorRef.current
    if (!editor?.answerLine()) return false
    editor.focus()
    return true
  }

  const pinNav = (pinned: boolean) => {
    setNavPinned(pinned)
    if (pinned) setNavOpen(false)
  }
  /** ⌘\: hide a pinned list, otherwise open or close the floating one. */
  const toggleNav = () => (navDocked ? pinNav(false) : setNavOpen((open) => !open))

  const newNotebook = () => {
    library.create({ title: UNTITLED_NOTEBOOK, text: "" })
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

  const chooseView = (mode: NotebookViewMode) => {
    // React state is definitive even when storage is blocked: it initializes
    // every later editor mount, while the live editor obeys the dispatch.
    editorRef.current?.setViewMode(mode)
    setViewMode(mode)
    writeNotebookViewPreference(mode)
  }

  const toggleAllWork = () => {
    const next = !allWork
    editorRef.current?.showAllWork(next)
    setAllWork(next)
  }

  const openNotebook = (id: string) => {
    if (active && editorRef.current) {
      places.current.set(active.id, {
        scroll: scroller.current?.scrollTop ?? 0,
        selection: editorRef.current.getSelection(),
      })
    }
    library.open(id)
  }

  const renameActive = (title: string) => {
    setRenaming(false)
    if (!active || !title.trim() || title.trim() === active.title) return
    const text = library.rename(active.id, title)
    if (text !== undefined) editorRef.current?.setText(text)
  }

  const renameNotebook = (id: string, title: string): boolean => {
    if (id === active?.id) {
      renameActive(title)
      return true
    }
    // The active notebook's rename rides the autosave even when the save fails;
    // an inactive one has no such draft — report failure so the input stays open.
    return library.rename(id, title) !== undefined
  }

  const nextIssue = () => {
    const lines = issueLines
    if (!lines.length) return
    const here = editorRef.current?.currentLine()?.index ?? -1
    const target = lines.find((l) => l.line > here) ?? lines[0]
    editorRef.current?.focusLine(target.line, { flash: true })
  }

  const runAction = (action: CommandAction) => {
    switch (action) {
      case "new":
        return newNotebook()
      case "templates":
        return setTemplatesOpen(true)
      case "share":
        return void share()
      case "copy":
        return void copyWithAnswers()
      case "copy-latex":
        return void copyLatex("notebook")
      case "copy-line-latex":
        return void copyLatex("line")
      case "all-work":
        return toggleAllWork()
      case "rename":
        return setRenaming(true)
      case "duplicate":
        return active ? library.duplicate(active.id) : undefined
      case "download":
        return download()
      case "download-latex":
        return void downloadLatex()
      case "download-markdown":
        return void downloadMarkdown()
      case "print":
        return print()
      case "values":
      case "graph":
      case "cheatsheet":
        return openPanel(action)
      case "theme":
        return setTheme(resolvedTheme === "dark" ? "light" : "dark")
      case "decimal":
        return changeDecimal(getNumberStyle().decimal === "," ? "." : ",")
      case "notation":
        return chooseView(viewMode === "source" ? "rendered" : "source")
      case "diagram":
        return insert("```mermaid\nflowchart LR\n  A[Start] --> B[Next]\n```")
      case "image":
        return openImagePicker()
      case "backup":
        return void backupApi.backup()
      case "import":
        return importInput.current?.click()
      case "notebooks":
        return toggleNav()
      case "pin-notebooks":
        return pinNav(!navPinned)
    }
  }

  useDocumentTitle(active ? `${active.title} · MathPad` : "MathPad")

  const issueLines = issues && issues.notebookId === active?.id ? issues.lines.filter((l) => l.line !== caretLine) : []
  const issueCount = issueLines.length

  useAppShortcuts({ onCommands: () => setCommandsOpen((open) => !open), onPrint: print, onToggleNav: toggleNav })

  const sidebar = (
    <Sidebar
      notebooks={library.notebooks}
      activeId={active?.id ?? null}
      onOpen={(id) => {
        openNotebook(id)
        setNavOpen(false)
      }}
      onNew={newNotebook}
      onClose={navOpen ? () => setNavOpen(false) : undefined}
      pinned={navDocked}
      onPinChange={isWide ? pinNav : undefined}
      onDelete={library.remove}
      onRename={renameNotebook}
      onDuplicate={library.duplicate}
      onMoveToFolder={library.moveToFolder}
      onRenameFolder={library.renameFolder}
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

  const welcomeNotebook = active && library.notebooks.length === 1 && active.title === titleFromText(WELCOME.text)

  const handleHighlightSymbol = useCallback((name: string | null) => {
    editorRef.current?.highlightSymbol(name)
  }, [])

  const plots = useMemo(
    () =>
      snapshot.lines.flatMap((line) =>
        line.result?.type === "plot" &&
        line.result.value &&
        typeof line.result.value === "object" &&
        (line.result.value as Record<string, unknown>).__custom_type === "plot"
          ? [line.result.value as never]
          : [],
      ),
    [snapshot.lines],
  )

  const panel = panelOpen ? (
    <SidePanel
      tab={panelTab}
      onTabChange={setPanelTab}
      onClose={closePanel}
      variables={snapshot.variables}
      functions={snapshot.functions}
      notes={snapshot.notes}
      notebookSource={panelTab === "graph" ? delocalize(snapshot.text ?? active?.text ?? "") : undefined}
      plots={plots}
      graphFocus={graphFocus?.notebookId === active?.id ? graphFocus : undefined}
      onInsert={insert}
      onInsertText={(text, caret) => editorRef.current?.insertText(text, caret)}
      onHighlightSymbol={handleHighlightSymbol}
      onFocusSymbol={(name, kind) => {
        editorRef.current?.focusSymbol(name, kind)
        if (!isDesktop) setPanelOpen(false)
      }}
      onBackup={() => void backupApi.backup()}
    />
  ) : null

  return (
    <div className="np-app-shell flex h-dvh overflow-hidden bg-background">
      {navDocked && (
        <aside className="no-print w-56 shrink-0 border-r border-border/70 bg-card lg:w-60">{sidebar}</aside>
      )}

      <main className="relative flex min-w-0 flex-1 flex-col">
        <header className="no-print np-notebook-toolbar flex h-14 shrink-0 items-center gap-0 border-b border-border/70 bg-background/90 px-1 backdrop-blur-sm sm:gap-1 sm:px-4">
          {!navDocked && (
            <IconButton
              label="Notebooks"
              shortcut={isWide ? "⌘/Ctrl \\" : undefined}
              aria-expanded={navOpen}
              className="size-11 text-muted-foreground hover:text-foreground md:size-9"
              onClick={() => setNavOpen(true)}
            >
              <PanelLeft className="size-5 md:size-[18px]" />
            </IconButton>
          )}
          <div className="flex min-w-0 flex-1 items-center gap-2 px-1 sm:px-1.5">
            {renaming && active ? (
              <form
                className="min-w-0 flex-1"
                onSubmit={(e) => {
                  e.preventDefault()
                  renameActive(new FormData(e.currentTarget).get("title")?.toString() ?? "")
                }}
              >
                <input
                  name="title"
                  aria-label="Notebook name"
                  autoFocus
                  defaultValue={active.title === UNTITLED_NOTEBOOK ? "" : active.title}
                  placeholder="Name this notebook"
                  onFocus={(e) => {
                    // A fresh focus means a new editing gesture — a stale cancel
                    // flag from an earlier Escape must not swallow this commit.
                    cancelRename.current = false
                    e.currentTarget.select()
                  }}
                  onBlur={(e) => {
                    // Escape cancels: focusing the editor blurs this input first,
                    // and a blur commit would save exactly what was cancelled.
                    if (cancelRename.current) {
                      cancelRename.current = false
                      return
                    }
                    renameActive(e.currentTarget.value)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault()
                      cancelRename.current = true
                      setRenaming(false)
                      editorRef.current?.focus()
                    }
                  }}
                  className="-ml-1.5 h-8 w-full max-w-md rounded-md bg-paper px-1.5 text-base font-semibold tracking-[-0.01em] text-foreground shadow-(--elevation-subtle) outline-none placeholder:font-normal placeholder:text-muted-foreground sm:text-[15px]"
                />
              </form>
            ) : (
              <div className={cn("min-w-0 flex-1", welcomeNotebook && "md:flex md:items-center md:gap-3")}>
                <h1 className="min-w-0 truncate text-sm font-semibold tracking-[-0.01em] sm:text-[15px]">
                  <button
                    type="button"
                    onClick={() => active && setRenaming(true)}
                    title="Rename notebook"
                    className={cn(
                      "-ml-1.5 inline-flex min-h-11 min-w-11 max-w-full items-center truncate rounded-md px-1.5 py-1 text-left font-semibold tracking-[-0.01em] transition-colors hover:bg-accent/70 sm:min-h-0 sm:min-w-0",
                      active?.title === UNTITLED_NOTEBOOK ? "text-muted-foreground" : "text-foreground",
                    )}
                  >
                    <span data-notebook-title className={cn("truncate", welcomeNotebook && "md:sr-only")}>
                      {active?.title ?? "MathPad"}
                    </span>
                    <Pencil
                      className={cn(
                        "hidden size-3 shrink-0 text-muted-foreground md:block",
                        !welcomeNotebook && "ml-1.5",
                      )}
                      aria-hidden
                    />
                    {welcomeNotebook && (
                      <span aria-hidden className="ml-1.5 hidden text-xs font-medium text-muted-foreground md:inline">
                        Rename
                      </span>
                    )}
                  </button>
                </h1>
                {active && !renaming && (
                  <p
                    className={cn(
                      "truncate text-[11px] leading-tight",
                      !library.saveError && "hidden sm:block",
                      library.saveError ? "text-destructive" : "text-muted-foreground",
                    )}
                  >
                    {library.saveError ? "Changes not saved" : library.saving ? "Saving…" : "Saved in this browser"}
                  </p>
                )}
              </div>
            )}
            {issueCount > 0 && !renaming && (
              <button
                type="button"
                onMouseDown={keepEditorFocus}
                onClick={nextIssue}
                title="Jump to the line with a problem"
                aria-label={`${issueCount === 1 ? "1 problem" : `${issueCount} problems`} — ${issueCount === 1 ? "show it" : "go to the next"}`}
                className="press inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium text-muted-foreground ring-1 ring-border transition-colors hover:bg-accent hover:text-foreground"
              >
                <span aria-hidden className="size-1.5 rounded-full bg-[color:var(--error-ink)]" />
                {/* On a phone the count alone keeps the notebook's title readable. */}
                <span aria-hidden>
                  {issueCount}
                  <span className="hidden sm:inline">{issueCount === 1 ? " problem" : " problems"}</span>
                </span>
                <span aria-hidden className="hidden text-muted-foreground/70 sm:inline">
                  · {issueCount === 1 ? "Show" : "Next"}
                </span>
              </button>
            )}
          </div>
          <NotebookToolbar
            onAddImage={openImagePicker}
            viewMode={viewMode}
            onChooseView={chooseView}
            fractionPreference={fractionPreference}
            onFractionPreference={(value) => {
              setFractionPreference(value)
              writeFractionPreference(value)
            }}
            allWork={allWork}
            onToggleAllWork={toggleAllWork}
            onOpenCommands={() => setCommandsOpen(true)}
            exports={{ share, copyWithAnswers, copyLatex, download, downloadLatex, downloadMarkdown, print }}
            panel={{
              open: panelOpen,
              tab: panelTab,
              docked: isDesktop,
              toggle: togglePanel,
              show: openPanel,
              close: closePanel,
            }}
            onBackup={() => void backupApi.backup()}
          />
        </header>

        {library.shareLinkError && (
          <div className="no-print flex items-center gap-3 border-b border-destructive/30 bg-card px-5 py-3 text-sm">
            <AlertCircle className="size-4 shrink-0 text-destructive" aria-hidden />
            <p role="alert" className="flex-1">
              <strong>Couldn’t open this share link.</strong> Ask the sender for a fresh link or a notebook file.
            </p>
            <Button variant="ghost" className="min-h-11" onClick={library.dismissShareLinkError}>
              Dismiss
            </Button>
          </div>
        )}

        {library.saveError && (
          <div
            role="alert"
            className="no-print flex flex-wrap items-start gap-3 border-b border-destructive/30 bg-card px-5 py-4 text-sm"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-medium">
                {active ? "Your latest edits haven't been saved" : "Your notebooks couldn't be opened"}
              </p>
              <p className="max-w-prose text-muted-foreground">{library.saveError}</p>
              {active && (
                <p className="text-muted-foreground">Keep this tab open until you save or download your work.</p>
              )}
              <div className="flex flex-wrap gap-2 pt-2">
                <Button size="sm" onClick={library.retrySave}>
                  Retry saving
                </Button>
                <Button size="sm" variant="outline" onClick={downloadRecovery}>
                  {active ? "Download latest notebook" : "Download saved data"}
                </Button>
              </div>
            </div>
          </div>
        )}

        <div ref={scroller} className="np-print-root min-h-0 flex-1 overflow-y-auto bg-background">
          <div className="mx-auto max-w-[820px] sm:px-6 sm:py-7">
            {library.ready && active && (
              <div className="no-print pointer-events-none sticky top-3 z-20 -mt-3 mb-4 hidden justify-center md:flex">
                <FormatToolbar
                  className="pointer-events-auto"
                  format={lineFormat}
                  onFormat={(action) => editorRef.current?.format(action)}
                />
              </div>
            )}
            <div
              data-welcome={welcomeNotebook || undefined}
              className="np-sheet np-writing-sheet relative flex min-h-[calc(100dvh-7.4rem)] flex-col px-5 py-6 sm:min-h-[calc(100dvh-9rem)] sm:rounded-xl sm:px-10 sm:py-9 sm:shadow-(--elevation-paper) lg:px-12"
              onMouseDown={(event) => {
                // Android sends a compatibility mousedown after the touch has focused the editor.
                if (event.target === event.currentTarget && event.button === 0) event.preventDefault()
              }}
              onPointerUp={(event) => {
                if (event.isPrimary && event.button === 0 && event.target === event.currentTarget)
                  editorRef.current?.focus("end")
              }}
            >
              {library.ready && active ? (
                <>
                  {editorReadyId === active.id && (
                    <QuickStart
                      key={active.id}
                      initiallyOffered={!active.text.trim()}
                      hasCalculation={hasCalculation}
                      hasAnswer={
                        /\b6\s*\*\s*7\s*=>/.test(active.text) &&
                        snapshot.lines.some((line) => line.result?.value === 42)
                      }
                      hasEditedAnswer={
                        /\b6\s*\*\s*8\s*=>/.test(active.text) &&
                        snapshot.lines.some((line) => line.result?.value === 48)
                      }
                      canAnswer={answerReadyNotebook === active.id}
                      onAnswer={showCurrentAnswer}
                      onInsert={() => {
                        const source = "6 * 7 =>"
                        insert(source)
                        // The first edit should be one keystroke: land the 7 selected.
                        const line = editorRef.current?.currentLine()
                        if (line?.text === source)
                          editorRef.current?.focusLine(line.index, { offset: source.indexOf("7"), selectLength: 1 })
                      }}
                      onWrite={() => editorRef.current?.focus()}
                      onExamples={() => openPanel("cheatsheet")}
                    />
                  )}
                  <NotebookEditor
                    key={`${active.id}:${library.editorRevision}`}
                    ref={editorRef}
                    docKey={active.id}
                    initialText={active.text}
                    initialViewMode={viewMode}
                    fractionLayout={fractionLayout}
                    onChange={library.saveText}
                    onImportFiles={backupApi.importFiles}
                    onEvaluate={(snapshot) => {
                      setEvaluation({ notebookId: active.id, revision: library.editorRevision, snapshot })
                      setIssues({ notebookId: active.id, lines: snapshot.lines.filter((l) => l.error) })
                    }}
                    onCaretLine={setCaretLine}
                    onFormatChange={setLineFormat}
                    onAnswerAvailable={
                      !hasCalculation ? (available) => setAnswerReadyNotebook(available ? active.id : null) : undefined
                    }
                    onReady={() => {
                      setEditorReadyId(active.id)
                      const id = active.id
                      requestAnimationFrame(() => {
                        const editor = editorRef.current
                        if (!editor || id !== activeIdRef.current) return
                        if (allWork) editor.showAllWork(true)
                        const place = places.current.get(id)
                        if (place?.selection) editor.setSelection(place.selection)
                        if (place && scroller.current) scroller.current.scrollTop = place.scroll
                      })
                    }}
                    onOpenGraph={(focus) => {
                      setGraphFocus({ notebookId: active.id, ...focus })
                      openPanel("graph")
                    }}
                  />
                </>
              ) : library.saveError ? (
                <p className="max-w-prose text-sm text-muted-foreground">
                  Your saved data has been preserved. Use the recovery options above to continue.
                </p>
              ) : (
                <p role="status" className="text-sm text-muted-foreground">
                  Opening your notebooks…
                </p>
              )}
            </div>
            <div aria-hidden className="h-10" />
          </div>
        </div>
        {active && <LandscapeMathActions onAnswer={showCurrentAnswer} onUndo={() => editorRef.current?.undo()} />}
        <MathKeys
          onAnswer={showCurrentAnswer}
          onKey={(text, caret) => editorRef.current?.insertText(text, caret)}
          onUndo={() => editorRef.current?.undo()}
        />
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

      <Sheet open={navOpen && !navDocked} onOpenChange={setNavOpen}>
        <SheetContent
          side="left"
          className="w-[85vw] max-w-xs p-0 md:data-[side=left]:inset-y-2 md:data-[side=left]:left-2 md:data-[side=left]:h-auto md:data-[side=left]:w-[17.5rem] md:data-[side=left]:overflow-hidden md:data-[side=left]:rounded-xl md:data-[side=left]:border md:data-[side=left]:border-border/70 md:data-[side=left]:shadow-(--elevation-popover)"
          overlayClassName="md:bg-black/5 md:supports-backdrop-filter:backdrop-blur-none"
          // Wide screens: straight into search, so ⌘\ → type → Enter switches notebooks.
          // Phones keep the default so the keyboard doesn't cover the list.
          initialFocus={() => (isWide && document.querySelector<HTMLElement>("[data-notebook-search]")) || true}
          showCloseButton={false}
        >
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
            finalFocus={() => (panelOpener.current?.getClientRects().length ? panelOpener.current : undefined)}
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
        accept=".json,.md,.markdown,.txt,.csv,.tex,application/json,application/x-tex,text/markdown,text/plain,text/csv"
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
          if (!files.length) {
            picker.insertion.cancel()
            return
          }
          if (picker.editor !== editorRef.current) {
            picker.insertion.cancel()
            toast.error("Couldn't add the image", {
              description: "The notebook changed while choosing the image. Choose it again.",
            })
            return
          }
          void picker.insertion.insert(files)
        }}
      />
      {dragging && (
        <div className="no-print pointer-events-none fixed inset-3 z-50 grid place-items-center rounded-2xl border-2 border-dashed border-primary/60 bg-background/70 backdrop-blur-sm">
          <p className="rounded-xl bg-card px-5 py-3 text-sm font-medium shadow">
            Drop images to add them · drop a backup, .tex, .md/.txt, or .csv to import
          </p>
        </div>
      )}

      <TemplatesDialog open={templatesOpen} onOpenChange={setTemplatesOpen} onPick={fromTemplate} />
      <CommandMenu
        open={commandsOpen}
        onOpenChange={setCommandsOpen}
        notebooks={library.notebooks}
        onAction={runAction}
        onOpenNotebook={openNotebook}
        viewMode={viewMode}
      />
    </div>
  )
}
