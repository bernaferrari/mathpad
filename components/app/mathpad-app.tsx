"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  AlertCircle,
  BookOpen,
  Command,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileText,
  ImagePlus,
  LineChart,
  Link2,
  MoreHorizontal,
  PanelLeft,
  PanelRight,
  Pencil,
  Printer,
  Sigma,
  Variable,
  type LucideIcon,
} from "lucide-react"
import { useTheme } from "next-themes"
import { toast } from "sonner"
import { buildShareUrl } from "@/lib/notebook/share"
import { UNTITLED_NOTEBOOK, readRecoveryData, titleFromText } from "@/lib/notebook/storage"
import { lineKind, parseImageLine, type LineOutcome } from "@/lib/notebook/lines"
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
import { WELCOME, type Template } from "@/lib/notebook/templates"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { NotebookEditor, type NotebookEditorHandle } from "@/components/editor/notebook-editor"
import type { ImageInsertion } from "@/components/editor/image-extension"
import {
  isFractionPreference,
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
import { SidePanel, type PanelTab } from "./side-panel"
import { LandscapeMathActions, MathKeys } from "./math-keys"
import { Sidebar } from "./sidebar"
import { QuickStart } from "./quick-start"
import { TemplatesDialog } from "./templates-dialog"
import { useLibrary } from "./use-library"
import { useBackup } from "./use-backup"
import { useDocumentTitle } from "./use-document-title"
import { useMediaQuery } from "./use-media-query"

const EMPTY_SNAPSHOT: NotebookSnapshot = { variables: {}, functions: {}, lines: [] }

const PANEL_TABS: { id: PanelTab; label: string; icon: LucideIcon }[] = [
  { id: "values", label: "Values", icon: Variable },
  { id: "graph", label: "Graph", icon: LineChart },
  { id: "cheatsheet", label: "Examples", icon: BookOpen },
]

/** Keep the caret in the notebook when a header button is clicked with a mouse. */
const NAV_PINNED_KEY = "mathpad:notebook-list-pinned"

const keepEditorFocus = (e: React.MouseEvent) => {
  if (document.activeElement?.closest(".ProseMirror")) e.preventDefault()
}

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
  const [navPinned, setNavPinned] = useState(false)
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
  const importInput = useRef<HTMLInputElement>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const imagePicker = useRef<{ editor: NotebookEditorHandle; insertion: ImageInsertion } | null>(null)
  const printing = useRef(false)
  const printFallbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const restorePrinting = useRef<(() => void) | undefined>(undefined)
  const [dragging, setDragging] = useState(false)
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
  const [decimalPref, setDecimalPref] = useState<DecimalPreference>(() => readDecimalPreference())
  useEffect(() => {
    applyDecimalPreference(decimalPref, false)
  }, [decimalPref])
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

  const currentText = useCallback(() => editorRef.current?.getText() ?? active?.text ?? "", [active?.text])

  const share = useCallback(async () => {
    if (!active) return
    library.flush()
    const text = currentText()
    let url: string
    try {
      url = await buildShareUrl(
        { title: active.title, text, decimal: getNumberStyle().decimal },
        window.location.origin,
      )
    } catch (error) {
      toast.error("Couldn't create a share link", {
        description: error instanceof Error ? error.message : "Download the notebook as text instead.",
      })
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
  }, [active, library, currentText])

  const copyWithAnswers = async () => {
    try {
      const evaluated = await editorRef.current?.evaluated()
      if (!evaluated) return
      await navigator.clipboard.writeText(textWithAnswers(evaluated.text, evaluated.lines))
      toast.success("Copied with answers")
    } catch (error) {
      toast.error("Couldn't copy the calculation", {
        description: error instanceof Error ? error.message : "Retry when the answers appear.",
      })
    }
  }

  const downloadRecovery = async () => {
    try {
      if (active) downloadText(`${slugify(active.title)}.txt`, currentText())
      else downloadText("mathpad-recovery.json", await readRecoveryData())
    } catch (error) {
      toast.error("Couldn't download saved data", {
        description: error instanceof Error ? error.message : "Allow storage for this site and retry.",
      })
    }
  }

  const download = async () => {
    if (!active) return
    try {
      const evaluated = await editorRef.current?.evaluated()
      if (evaluated) downloadText(`${slugify(active.title)}.txt`, textWithAnswers(evaluated.text, evaluated.lines))
    } catch (error) {
      toast.error("Couldn't export the calculation", {
        description: error instanceof Error ? error.message : "Retry when the answers appear.",
      })
    }
  }

  const copyLatex = async (scope: "line" | "notebook") => {
    if (!active) return
    try {
      const evaluated = await editorRef.current?.evaluated()
      if (!evaluated) return
      if (scope === "line") {
        const cur = editorRef.current?.currentLine()
        if (!cur || lineKind(cur.text) !== "math") {
          toast("Put the caret on a calculation to copy that line")
          return
        }
        await navigator.clipboard.writeText(lineToLatex(cur.text, evaluated.lines[cur.index]))
        toast.success("Copied line as LaTeX")
      } else {
        await navigator.clipboard.writeText(notebookToLatex(active.title, evaluated.text, evaluated.lines))
        toast.success("Copied notebook as LaTeX")
      }
    } catch (error) {
      toast.error("Couldn't copy LaTeX", {
        description: error instanceof Error ? error.message : "Check clipboard permission and try again.",
      })
    }
  }

  const downloadLatex = async () => {
    if (!active) return
    try {
      const evaluated = await editorRef.current?.evaluated()
      if (evaluated) {
        downloadText(
          `${slugify(active.title)}.tex`,
          notebookToLatex(active.title, evaluated.text, evaluated.lines),
          "application/x-tex;charset=utf-8",
        )
      }
    } catch (error) {
      toast.error("Couldn't export LaTeX", {
        description: error instanceof Error ? error.message : "Retry when the answers appear.",
      })
    }
  }

  const downloadMarkdown = async () => {
    if (!active) return
    try {
      const evaluated = await editorRef.current?.evaluated()
      if (evaluated) {
        downloadText(
          `${slugify(active.title)}.md`,
          notebookToMarkdown(evaluated.text, evaluated.lines),
          "text/markdown;charset=utf-8",
        )
      }
    } catch (error) {
      toast.error("Couldn't export Markdown", {
        description: error instanceof Error ? error.message : "Retry when the answers appear.",
      })
    }
  }

  const preparePrint = useCallback((editor: NotebookEditorHandle) => {
    if (restorePrinting.current) return
    const previousView = editor.setViewMode("rendered")
    const previousShowAll = editor.showAllWork(true)
    restorePrinting.current = () => {
      if (printFallbackTimer.current !== null) {
        clearTimeout(printFallbackTimer.current)
        printFallbackTimer.current = null
      }
      restorePrinting.current = undefined
      printing.current = false
      if (editor === editorRef.current) {
        editor.showAllWork(previousShowAll)
        editor.setViewMode(previousView)
      }
    }
  }, [])

  useEffect(() => {
    const beforePrint = () => {
      if (editorRef.current) preparePrint(editorRef.current)
    }
    const afterPrint = () => restorePrinting.current?.()
    window.addEventListener("beforeprint", beforePrint)
    window.addEventListener("afterprint", afterPrint)
    return () => {
      window.removeEventListener("beforeprint", beforePrint)
      window.removeEventListener("afterprint", afterPrint)
      if (printFallbackTimer.current !== null) {
        clearTimeout(printFallbackTimer.current)
        printFallbackTimer.current = null
      }
      afterPrint()
    }
  }, [preparePrint])

  // Homework mode waits for the latest calculation before opening the dialog.
  const print = async () => {
    const editor = editorRef.current
    if (!editor || printing.current) return
    printing.current = true
    let evaluated
    try {
      evaluated = await editor.evaluated()
    } catch (error) {
      printing.current = false
      toast.error("Couldn't print the calculation", {
        description: error instanceof Error ? error.message : "Retry when the answers appear.",
      })
      return
    }
    if (editor !== editorRef.current) {
      printing.current = false
      return
    }
    preparePrint(editor)
    const restore = () => restorePrinting.current?.()
    // Let ProseMirror paint the unfolded work before the print snapshot.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (
          editor !== editorRef.current ||
          editor.getText() !== evaluated.text ||
          getNumberStyle().decimal !== evaluated.decimal
        ) {
          restore()
          toast("The notebook changed before printing. Retry with the current calculation.")
          return
        }
        try {
          window.print()
          // Fallback for browsers (e.g. iOS Safari or canceled dialogs) that omit afterprint.
          // Guard on printing.current because synchronous afterprint may already have restored.
          if (printing.current) {
            if (printFallbackTimer.current !== null) clearTimeout(printFallbackTimer.current)
            printFallbackTimer.current = setTimeout(() => {
              printFallbackTimer.current = null
              if (printing.current) restore()
            }, 2000)
          }
        } catch {
          restore()
          toast.error("Couldn't open the print dialog. Try again.")
        }
      }),
    )
  }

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

  useEffect(() => {
    try {
      if (localStorage.getItem(NAV_PINNED_KEY) === "1") queueMicrotask(() => setNavPinned(true))
    } catch {
      /* storage blocked: stay floating */
    }
  }, [])
  const pinNav = (pinned: boolean) => {
    setNavPinned(pinned)
    if (pinned) setNavOpen(false)
    try {
      localStorage.setItem(NAV_PINNED_KEY, pinned ? "1" : "0")
    } catch {
      /* only this tab remembers */
    }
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

  const copyItems = (
    <>
      <DropdownMenuItem onClick={() => void copyWithAnswers()}>
        <Copy /> Copy with answers
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => void copyLatex("notebook")}>
        <Sigma /> Copy notebook as LaTeX
      </DropdownMenuItem>
    </>
  )
  const exportDownloadItems = (
    <>
      <DropdownMenuItem onClick={() => void download()}>
        <FileText /> Download as text
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => void downloadLatex()}>
        <FileCode2 /> Download as LaTeX (.tex)
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => void downloadMarkdown()}>
        <FileText /> Download as Markdown (.md)
      </DropdownMenuItem>
    </>
  )
  const phoneDownloadItems = (
    <>
      <DropdownMenuItem onClick={() => void download()}>
        <FileText /> Plain text (.txt)
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => void downloadLatex()}>
        <FileCode2 /> LaTeX (.tex)
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => void downloadMarkdown()}>
        <FileText /> Markdown (.md)
      </DropdownMenuItem>
    </>
  )
  const printItem = (
    <DropdownMenuItem onClick={() => void print()}>
      <Printer /> Print with work shown <DropdownMenuShortcut className="max-lg:hidden">Ctrl/⌘ P</DropdownMenuShortcut>
    </DropdownMenuItem>
  )
  const issueLines = issues && issues.notebookId === active?.id ? issues.lines.filter((l) => l.line !== caretLine) : []
  const issueCount = issueLines.length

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
      const droppedImages = images.length ? editorRef.current?.insertImages(images) : undefined
      if (others.length) void Promise.resolve(droppedImages).then(() => backupApi.importFiles(others))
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

  // Keyboard: ⌘K commands, ⌘P prints with the work shown.
  const printRef = useRef(print)
  const toggleNavRef = useRef(toggleNav)
  useEffect(() => {
    printRef.current = print
    toggleNavRef.current = toggleNav
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return
      const key = e.key.toLowerCase()
      if (key === "k") {
        e.preventDefault()
        setCommandsOpen((o) => !o)
      } else if (key === "p") {
        e.preventDefault()
        printRef.current()
      } else if (e.key === "\\") {
        e.preventDefault()
        toggleNavRef.current()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const fractionOptions = (
    <DropdownMenuRadioGroup
      aria-label="Fractions"
      value={fractionPreference}
      onValueChange={(value) => {
        if (!isFractionPreference(value)) return
        setFractionPreference(value)
        writeFractionPreference(value)
      }}
    >
      <DropdownMenuRadioItem value="auto" className="pointer-coarse:min-h-11">
        Automatic
      </DropdownMenuRadioItem>
      <DropdownMenuRadioItem value="inline" className="pointer-coarse:min-h-11">
        Inline
      </DropdownMenuRadioItem>
      <DropdownMenuRadioItem value="stacked" className="pointer-coarse:min-h-11">
        Stacked
      </DropdownMenuRadioItem>
    </DropdownMenuRadioGroup>
  )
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
          <div className="flex shrink-0 items-center justify-end gap-0.5 sm:gap-1">
            <IconButton
              label="Add an image or photo"
              className="hidden text-muted-foreground hover:text-foreground lg:inline-flex"
              onClick={openImagePicker}
            >
              <ImagePlus className="size-4" />
            </IconButton>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <IconButton
                    label="View"
                    className="hidden text-muted-foreground hover:text-foreground lg:inline-flex"
                  />
                }
              >
                <Eye className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Notebook view</DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    aria-label="Notebook view"
                    value={viewMode}
                    onValueChange={(value) => chooseView(value as NotebookViewMode)}
                  >
                    <DropdownMenuRadioItem value="rendered" className="pointer-coarse:min-h-11">
                      Rendered
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="source" className="pointer-coarse:min-h-11">
                      Source
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                  {viewMode === "rendered" && (
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger>Fractions</DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>{fractionOptions}</DropdownMenuSubContent>
                    </DropdownMenuSub>
                  )}
                  {viewMode === "rendered" && (
                    <DropdownMenuCheckboxItem checked={allWork} onCheckedChange={toggleAllWork}>
                      Show all steps
                    </DropdownMenuCheckboxItem>
                  )}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <IconButton
              label="Commands"
              className="hidden text-muted-foreground hover:text-foreground lg:inline-flex"
              shortcut="⌘/Ctrl K"
              onClick={() => setCommandsOpen(true)}
            >
              <Command className="size-4" />
            </IconButton>
            <span aria-hidden className="mx-1 hidden h-4 w-px bg-border/80 lg:block" />
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="sm"
                    className="press hidden gap-1.5 text-muted-foreground hover:text-foreground lg:flex"
                  />
                }
              >
                <Link2 className="size-4" /> Share &amp; export
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuItem onClick={() => void share()}>
                  <Link2 /> Share a copy
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {copyItems}
                <DropdownMenuSeparator />
                {exportDownloadItems}
                <DropdownMenuSeparator />
                {printItem}
              </DropdownMenuContent>
            </DropdownMenu>
            {/* Panel tabs as toggles on wide screens; one button on small ones. */}
            <div
              role="group"
              aria-label="Side panel"
              className={cn(
                "ml-1 hidden items-center gap-0.5 rounded-lg bg-muted/70 p-0.5",
                !(panelOpen && isDesktop) && "lg:flex",
              )}
            >
              {PANEL_TABS.map(({ id, label, icon: Icon }) => {
                const on = panelOpen && panelTab === id
                return (
                  <Button
                    key={id}
                    variant="ghost"
                    size="sm"
                    aria-pressed={on}
                    className={cn(
                      "press gap-1.5 rounded-md px-2",
                      on
                        ? "bg-paper text-foreground shadow-(--elevation-item)"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                    onMouseDown={keepEditorFocus}
                    onClick={() => togglePanel(id)}
                  >
                    <Icon className="size-4" aria-hidden />
                    {label}
                  </Button>
                )
              })}
            </div>
            <IconButton
              label={panelOpen ? "Close side panel" : "Values, graph & examples"}
              className={cn(
                "size-11 hidden min-[380px]:inline-flex lg:hidden",
                !panelOpen && "text-muted-foreground hover:text-foreground",
              )}
              aria-expanded={panelOpen}
              variant={panelOpen ? "secondary" : "ghost"}
              onClick={() => (panelOpen ? closePanel() : openPanel(panelTab))}
            >
              <PanelRight className="size-4" />
            </IconButton>
            <Button
              variant="ghost"
              aria-expanded={panelOpen && panelTab === "cheatsheet"}
              className="h-11 px-2 text-sm lg:hidden"
              onMouseDown={keepEditorFocus}
              onClick={() => togglePanel("cheatsheet")}
            >
              Examples
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <IconButton
                    label="More notebook actions"
                    className="size-11 text-muted-foreground hover:text-foreground lg:hidden"
                  />
                }
              >
                <MoreHorizontal className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="np-phone-menu w-56" landmarkLabel="Notebook actions">
                <DropdownMenuItem onClick={() => void share()}>
                  <Link2 /> Share a copy
                </DropdownMenuItem>
                <DropdownMenuItem onClick={openImagePicker}>
                  <ImagePlus /> Add an image or photo
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {copyItems}
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <Download /> Download
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="np-phone-menu w-44" landmarkLabel="Download formats">
                    {phoneDownloadItems}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                {printItem}
                <DropdownMenuSeparator />
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <Eye /> Notebook view
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="np-phone-menu w-44" landmarkLabel="Notebook view options">
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>Notebook view</DropdownMenuLabel>
                      <DropdownMenuRadioGroup
                        aria-label="Notebook view"
                        value={viewMode}
                        onValueChange={(value) => chooseView(value as NotebookViewMode)}
                      >
                        <DropdownMenuRadioItem value="rendered" className="pointer-coarse:min-h-11">
                          Rendered
                        </DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="source" className="pointer-coarse:min-h-11">
                          Source
                        </DropdownMenuRadioItem>
                      </DropdownMenuRadioGroup>
                      {viewMode === "rendered" && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuLabel>Fractions</DropdownMenuLabel>
                          {fractionOptions}
                          <DropdownMenuSeparator />
                        </>
                      )}
                      {viewMode === "rendered" && (
                        <DropdownMenuCheckboxItem checked={allWork} onCheckedChange={toggleAllWork}>
                          Show all steps
                        </DropdownMenuCheckboxItem>
                      )}
                    </DropdownMenuGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="min-[380px]:hidden" onClick={() => openPanel("values")}>
                  <PanelRight /> Values, graph &amp; examples
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void backupApi.backup()}>
                  <Download /> Back up all notebooks
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setCommandsOpen(true)}>
                  <Command /> All commands
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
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
