"use client"

import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react"
import { EditorContent, useEditor, type Editor } from "@tiptap/react"
import Document from "@tiptap/extension-document"
import Paragraph from "@tiptap/extension-paragraph"
import Text from "@tiptap/extension-text"
import { Placeholder, UndoRedo } from "@tiptap/extensions"
import type { JSONContent } from "@tiptap/core"
import { TextSelection } from "@tiptap/pm/state"
import { DependencyExtension, focusSymbol, setHighlightedSymbol } from "./dependency-extension"
import { DiagramExtension } from "./diagram-extension"
import { GreekExtension } from "./greek-extension"
import { HintExtension } from "./hint-extension"
import { ImageExtension, insertImageFiles, prepareImageInsertion, type ImageInsertion } from "./image-extension"
import { TypesetExtension } from "./typeset-extension"
import {
  NotebookViewExtension,
  notebookView,
  setNotebookView,
  setNotebookFractions,
  type NotebookViewMode,
} from "./notebook-view-mode"
import { LatexPasteExtension } from "./latex-paste-extension"
import { FormatExtension, applyFormat, currentFormat, type FormatAction } from "./format-extension"
import type { LineFormat } from "@/lib/notebook/line-format"
import {
  MathExtension,
  evaluatedSnapshot,
  mathPluginKey,
  type EvaluatedSnapshot,
  refreshMath,
  setShowAllWork,
  type NotebookSnapshot,
} from "./math-extension"
import {
  SuggestExtension,
  acceptSuggestion,
  answerLine,
  canAnswerLine,
  handleMathParen,
  suggestPluginKey,
  wrapSquareRoot,
  type SuggestView,
} from "./suggest-extension"
import { SuggestPopup } from "./suggest-popup"
import { SelectionGraphCard, type SelectionGraphAnchor } from "./selection-graph-card"
import { selectionExpression } from "@/lib/notebook/selection-graph-types"
import type { FractionLayout } from "@/lib/notebook/mathml"
import { delocalize } from "@/lib/notebook/locale"
import { lineKind } from "@/lib/notebook/lines"
import { fencedLines } from "@/lib/notebook/diagrams"

/** What a one-line selection would graph, and where to put the card. */
function selectionAnchor(editor: Editor): SelectionGraphAnchor | null {
  const { selection } = editor.state
  if (selection.empty || !(selection instanceof TextSelection)) return null
  const { $from, $to } = selection
  if ($from.depth < 1 || $from.parent !== $to.parent) return null
  const text = $from.parent.textContent
  if (lineKind(text) !== "math") return null
  const lines = docToText(editor).split("\n")
  if (fencedLines(lines).has($from.index(0))) return null
  const picked = selectionExpression(text, $from.parentOffset, $to.parentOffset)
  if (!picked) return null
  const dom = editor.view.nodeDOM($from.before(1))
  if (!(dom instanceof HTMLElement)) return null
  const box = dom.getBoundingClientRect()
  let left = box.left
  try {
    left = Math.max(box.left, editor.view.coordsAtPos(selection.from).left - 12)
  } catch {
    /* keep the line's edge */
  }
  // Name the answer when the whole right-hand side is selected: "T as L changes".
  const whole = selectionExpression(text, 0, text.length)
  const output =
    whole?.expression === picked.expression
      ? text.match(/^\s*([A-Za-z_\u0370-\u03FF][\w\u0370-\u03FF]*)/)?.[1]
      : undefined
  return {
    request: {
      source: delocalize(docToText(editor)),
      line: $from.index(0),
      expression: delocalize(picked.expression),
      ...(picked.params ? { params: picked.params } : {}),
    },
    ...(output ? { output } : {}),
    top: box.top,
    bottom: box.bottom,
    left,
  }
}

export function textToDoc(text: string): JSONContent {
  return {
    type: "doc",
    content: text.split("\n").map((line) => ({
      type: "paragraph",
      ...(line ? { content: [{ type: "text", text: line }] } : {}),
    })),
  }
}

export function docToText(editor: Editor): string {
  const lines: string[] = []
  editor.state.doc.forEach((node) => lines.push(node.textContent))
  return lines.join("\n")
}

export interface NotebookEditorHandle {
  focus: (position?: "end") => void
  /** Insert lines after the caret's line (used by the cheatsheet). */
  insertLines: (text: string) => void
  /** Insert text at the caret (mobile math keys). */
  insertText: (text: string, caretOffset?: number) => void
  /** Unfold the work under every answer (used for printing). */
  showAllWork: (show: boolean) => boolean
  /** Re-render answers (after the number style changes). */
  refresh: () => void
  /** Replace the whole text (landing demo, other-tab edits). */
  setText: (text: string) => void
  /** Replace one range on a line without stealing focus (interactive visual controls). */
  replaceRange: (lineIndex: number, fromOffset: number, toOffset: number, text: string, scrub?: boolean) => boolean
  /** Is the student typing here right now? */
  hasFocus: () => boolean
  /** Add pictures after the caret's line. */
  insertImages: (files: File[]) => Promise<boolean>
  /** Capture the current notebook and position before opening a file picker. */
  prepareImages: () => ImageInsertion | null
  /** Switch the whole notebook between the rendered and source views.
   *  Returns the previous mode so transient overrides (printing) can restore it. */
  setViewMode: (mode: NotebookViewMode) => NotebookViewMode
  /** Highlight definition & references for a symbol (from the Values panel). */
  highlightSymbol: (name: string | null) => void
  /** Jump to where a variable or function is defined. */
  focusSymbol: (name: string, kind: "variables" | "functions") => void
  /** Focus a specific line (0-based), optionally selecting a token or unfolding its work. */
  focusLine: (
    lineIndex: number,
    opts?: { offset?: number; selectLength?: number; toggleWork?: boolean; flash?: boolean },
  ) => void
  /** Current line index and raw text under the caret (for Copy line as LaTeX). */
  currentLine: () => { index: number; text: string } | null
  getText: () => string
  /** The caret/selection, to come back to it after switching notebooks. */
  getSelection: () => { from: number; to: number } | null
  /** Put the caret back (clamped to the document); doesn't focus. */
  setSelection: (selection: { from: number; to: number }) => void
  /** ⌘/Ctrl+Enter: add ` =>` to the caret's line. */
  answerLine: () => boolean
  /** Bold, alignment, headings… written into the caret's lines as plain text. */
  format: (action: FormatAction) => boolean
  undo: () => void
  evaluated: () => Promise<EvaluatedSnapshot>
}

interface Props {
  /** Changing `docKey` swaps the whole document (new notebook). */
  docKey: string
  initialText: string
  onChange: (text: string) => void
  onEvaluate: (snapshot: NotebookSnapshot) => void
  onImportFiles?: (files: File[]) => Promise<void>
  onReady?: () => void
  /** Size to content (landing demo) instead of filling the page. */
  compact?: boolean
  /** A function's mini graph was clicked. */
  onOpenGraph?: (focus: import("@/lib/math/notebook.worker").GraphFocus) => void
  /** The caret moved to another line (0-based). */
  onCaretLine?: (index: number) => void
  onAnswerAvailable?: (available: boolean) => void
  fractionLayout?: FractionLayout
  /** View mode at editor creation; afterwards only setViewMode changes it. */
  initialViewMode?: NotebookViewMode
  /** Selecting an expression shows its graph (on by default). */
  selectionGraphs?: boolean
  /** The caret line's formatting, for a toolbar. */
  onFormatChange?: (format: LineFormat | null) => void
}

export const NotebookEditor = forwardRef<NotebookEditorHandle, Props>(function NotebookEditor(
  {
    docKey,
    initialText,
    onChange,
    onEvaluate,
    onImportFiles,
    onReady,
    compact = false,
    onOpenGraph,
    onCaretLine,
    onAnswerAvailable,
    fractionLayout = "stacked",
    initialViewMode,
    selectionGraphs = true,
    onFormatChange,
  },
  ref,
) {
  // Callbacks change every render; the editor reads them through refs.
  const onReadyRef = useRef(onReady)
  const initialTextRef = useRef(initialText)
  const onChangeRef = useRef(onChange)
  const onEvaluateRef = useRef(onEvaluate)
  const onImportFilesRef = useRef(onImportFiles)
  const onOpenGraphRef = useRef(onOpenGraph)
  const onCaretLineRef = useRef(onCaretLine)
  const onFormatChangeRef = useRef(onFormatChange)
  const caretLine = useRef(-1)
  const onAnswerAvailableRef = useRef(onAnswerAvailable)
  useLayoutEffect(() => {
    onReadyRef.current = onReady
    initialTextRef.current = initialText
    onChangeRef.current = onChange
    onEvaluateRef.current = onEvaluate
    onImportFilesRef.current = onImportFiles
    onOpenGraphRef.current = onOpenGraph
    onCaretLineRef.current = onCaretLine
    onFormatChangeRef.current = onFormatChange
    onAnswerAvailableRef.current = onAnswerAvailable
    selectionGraphsRef.current = selectionGraphs
  })
  // Read once at editor creation: the extension is configured for this
  // document's lifetime and never re-applied per keystroke.
  const initialMode = useRef<NotebookViewMode>(initialViewMode ?? "rendered")
  const initialFractions = useRef(fractionLayout)
  const [suggest, setSuggest] = useState<SuggestView | null>(null)
  const [selectionGraph, setSelectionGraph] = useState<SelectionGraphAnchor | null>(null)
  const selectionGraphsRef = useRef(selectionGraphs)
  const selectionTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pointerHeld = useRef(false)
  // Wait for the selection to settle — after the drag ends, a beat after
  // the last Shift+arrow — so the card never flickers along with it.
  const scheduleSelectionGraph = useRef((editor: Editor | null) => {
    clearTimeout(selectionTimer.current)
    if (!editor || !selectionGraphsRef.current || editor.state.selection.empty) {
      setSelectionGraph(null)
      return
    }
    selectionTimer.current = setTimeout(() => {
      if (pointerHeld.current || editor.isDestroyed) return
      setSelectionGraph(selectionAnchor(editor))
    }, 260)
  }).current
  // Timestamp of the last editor interaction, so caret-follow scrolls can be told
  // apart from deliberate scrolling. Tracked on window capture because the click or
  // keystroke that opens the popup happens before it exists.
  const interactionRef = useRef(0)
  useEffect(() => {
    const interact = () => {
      interactionRef.current = performance.now()
    }
    window.addEventListener("mousedown", interact, true)
    window.addEventListener("keydown", interact, true)
    return () => {
      window.removeEventListener("mousedown", interact, true)
      window.removeEventListener("keydown", interact, true)
    }
  }, [])

  // Built once: TipTap re-applies options when they change identity.
  const extensions = useMemo(
    () => [
      Document,
      Paragraph,
      Text,
      // A touch keyboard takes longer to replace a deleted operand. Pointer
      // placement still starts a fresh history group in the notation editor.
      window.matchMedia("(pointer: coarse)").matches ? UndoRedo.configure({ newGroupDelay: 1500 }) : UndoRedo,
      Placeholder.configure({
        placeholder: ({ editor }) => (editor.isEmpty ? "Try 6 * 7 =>" : ""),
      }),
      MathExtension.configure({
        onEvaluate: (snapshot) => onEvaluateRef.current(snapshot),
        // No graph exists behind the landing page: leave the opener undefined
        // so sparks there render as labelled pictures, not dead buttons.
        ...(onOpenGraphRef.current ? { onOpenGraph: (name) => onOpenGraphRef.current?.(name) } : {}),
      }),
      SuggestExtension.configure({ onChange: setSuggest }),
      HintExtension,
      GreekExtension,
      DiagramExtension,
      ImageExtension.configure({ onImportFiles: (files) => onImportFilesRef.current?.(files) }),
      NotebookViewExtension.configure({ mode: initialMode.current, fractions: initialFractions.current }),
      TypesetExtension,
      DependencyExtension,
      LatexPasteExtension,
      FormatExtension,
    ],
    [],
  )
  const editorProps = useMemo(
    () => ({
      attributes: {
        class: compact ? "np-paper np-compact" : "np-paper",
        spellcheck: "false",
        autocapitalize: "off",
        autocorrect: "off",
        "aria-label": "Notebook",
      },
    }),
    [compact],
  )

  // Only read when the editor is created. Must keep its identity: TipTap
  // re-applies changed options with view.updateState(), which would throw
  // away keystrokes the browser has typed but the editor hasn't read yet.
  const [initialState, setInitialState] = useState(() => ({ key: docKey, doc: textToDoc(initialText) }))
  if (initialState.key !== docKey) {
    setInitialState({ key: docKey, doc: textToDoc(initialText) })
  }
  const initialContent = initialState.doc

  const editor = useEditor(
    {
      immediatelyRender: false,
      extensions,
      content: initialContent,
      editorProps,
      onTransaction: ({ editor, transaction }) => {
        const report = onAnswerAvailableRef.current
        if (report && (transaction.docChanged || transaction.selectionSet)) report(canAnswerLine(editor.state))
        if (onFormatChangeRef.current && (transaction.docChanged || transaction.selectionSet))
          onFormatChangeRef.current(currentFormat(editor))
      },
      onUpdate: ({ editor }) => {
        onChangeRef.current(docToText(editor))
        clearTimeout(selectionTimer.current)
        setSelectionGraph(null)
      },
      onBlur: ({ event }) => {
        // Switching windows keeps the selection, so it keeps its graph too.
        if (!document.hasFocus()) return
        // Moving keyboard focus from the editor into the SelectionGraphCard
        // must keep the card mounted so keyboard users can interact with it.
        if (event.relatedTarget instanceof Element && event.relatedTarget.closest(".np-selection-graph")) return
        clearTimeout(selectionTimer.current)
        setSelectionGraph(null)
      },
      onSelectionUpdate: ({ editor, transaction }) => {
        if (!transaction.docChanged) scheduleSelectionGraph(editor)
        const line = editor.state.selection.$head.index(0)
        if (line === caretLine.current) return
        caretLine.current = line
        onCaretLineRef.current?.(line)
      },
    },
    [docKey],
  )

  useEffect(() => {
    if (editor) setNotebookFractions(editor.view, fractionLayout)
  }, [editor, fractionLayout])

  useEffect(() => {
    if (editor) {
      onReadyRef.current?.()
      const report = onAnswerAvailableRef.current
      if (report) report(canAnswerLine(editor.state))
      onFormatChangeRef.current?.(currentFormat(editor))
    }
  }, [editor, docKey])

  useImperativeHandle(
    ref,
    () => ({
      focus: (position) => editor?.commands.focus(position),
      getText: () => (editor ? docToText(editor) : initialTextRef.current),
      getSelection: () => (editor ? { from: editor.state.selection.from, to: editor.state.selection.to } : null),
      setSelection: ({ from, to }) => {
        if (!editor) return
        const max = editor.state.doc.content.size
        editor.commands.setTextSelection({ from: Math.min(from, max), to: Math.min(to, max) })
      },
      answerLine: () => (editor ? answerLine(editor.view) : false),
      format: (action) => {
        if (!editor) return false
        applyFormat(editor, action)
        editor.commands.focus()
        return true
      },
      undo: () => {
        editor?.chain().focus().undo().run()
      },
      evaluated: () =>
        editor ? evaluatedSnapshot(editor.view) : Promise.reject(new Error("The notebook is still opening")),
      showAllWork: (show: boolean) => {
        return editor ? setShowAllWork(editor.view, show) : false
      },
      refresh: () => {
        if (editor) refreshMath(editor.view)
      },
      hasFocus: () => !!editor?.view.hasFocus(),
      insertImages: (files: File[]) => (editor ? insertImageFiles(editor.view, files) : Promise.resolve(false)),
      prepareImages: () => (editor ? prepareImageInsertion(editor.view) : null),
      setViewMode: (mode: NotebookViewMode) => {
        if (!editor) return "rendered"
        const previous = notebookView(editor.state)
        setNotebookView(editor.view, mode)
        return previous
      },
      highlightSymbol: (name: string | null) => {
        if (editor) setHighlightedSymbol(editor.view, name)
      },
      focusSymbol: (name, kind) => {
        if (editor) focusSymbol(editor.view, name, kind)
      },
      focusLine: (lineIndex, opts) => {
        if (!editor) return
        let targetPos: number | null = null
        let targetText = ""
        editor.state.doc.forEach((node, pos, index) => {
          if (index === lineIndex) {
            targetPos = pos
            targetText = node.textContent
          }
        })
        if (targetPos === null) {
          editor.commands.focus()
          return
        }
        const view = editor.view
        if (opts?.toggleWork) {
          view.dispatch(view.state.tr.setMeta(mathPluginKey, { toggle: targetPos }))
          return
        }
        const lineStart = targetPos + 1
        const offset = Math.max(0, Math.min(opts?.offset ?? targetText.length, targetText.length))
        const from = lineStart + offset
        const to = from + Math.min(Math.max(0, opts?.selectLength ?? 0), targetText.length - offset)
        editor.commands.focus()
        editor.commands.setTextSelection({ from, to })
        if (opts?.flash) {
          // A brief tint says "this line" — even when it was already on screen.
          const dom = view.nodeDOM(targetPos)
          if (dom instanceof HTMLElement) {
            dom.scrollIntoView({ block: "nearest", behavior: "smooth" })
            dom.classList.remove("np-line-flash")
            void dom.offsetWidth
            dom.classList.add("np-line-flash")
            setTimeout(() => dom.classList.remove("np-line-flash"), 1200)
          }
        }
      },
      currentLine: () => {
        if (!editor) return null
        const { $from } = editor.state.selection
        if ($from.depth < 1) return null
        return { index: $from.index(0), text: $from.parent.textContent }
      },
      setText: (text: string) => {
        editor?.commands.setContent(textToDoc(text), { emitUpdate: false })
      },
      replaceRange: (lineIndex, fromOffset, toOffset, text, scrub = false) => {
        if (!editor) return false
        const doc = editor.state.doc
        if (lineIndex < 0 || lineIndex >= doc.childCount) return false
        let pos = 1
        for (let i = 0; i < lineIndex; i++) pos += doc.child(i).nodeSize
        const lineLen = doc.child(lineIndex).content.size
        const from = pos + Math.max(0, Math.min(fromOffset, lineLen))
        const to = pos + Math.max(from - pos, Math.min(toOffset, lineLen))
        if (doc.textBetween(from, to) === text) return false
        const tr = editor.state.tr.insertText(text, from, to)
        if (scrub) tr.setMeta(mathPluginKey, { scrub: true })
        editor.view.dispatch(tr)
        return true
      },
      insertText: (text: string, caretOffset = 0) => {
        if (!editor) return
        // Parentheses share the keyboard's editing: wrap, auto-close, step over.
        if (text === "(" || text === ")") {
          if (handleMathParen(editor.view, editor.state.selection.from, editor.state.selection.to, text)) {
            editor.view.focus()
            return
          }
          // A tap mid-composition must not inject a literal into it.
          if (editor.view.composing) return
        }
        // A selected range under the toolbar √ wraps as a real square root;
        // an ineligible selection keeps its text rather than vanishing into
        // an empty sqrt().
        if (text === "sqrt()" && !editor.state.selection.empty) {
          if (wrapSquareRoot(editor.view, editor.state.selection.from, editor.state.selection.to)) {
            editor.view.focus()
          }
          return
        }
        // `]` and `}` typed onto an existing closer step over it instead of
        // duplicating — the math keys insert bracketed snippets like `[1, 2]`.
        if (
          /^[\]}]$/.test(text) &&
          editor.state.selection.empty &&
          editor.state.selection.from + 1 <= editor.state.doc.content.size &&
          editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.from + 1) === text
        ) {
          editor
            .chain()
            .focus()
            .setTextSelection(editor.state.selection.from + 1)
            .run()
          return
        }
        // Raw insertText: insertContent would parse HTML and trim the spaces.
        editor
          .chain()
          .focus()
          .command(({ tr }) => {
            tr.insertText(text)
            return true
          })
          .run()
        if (caretOffset) {
          editor.commands.setTextSelection(editor.state.selection.from + caretOffset)
        }
      },
      insertLines: (text: string) => {
        if (!editor) return
        const { $from } = editor.state.selection
        const lineEnd = $from.after(1)
        const current = $from.parent.textContent
        const nodes = textToDoc(text).content ?? []
        if (current.trim() === "") {
          // Replace the empty line the caret is on.
          editor
            .chain()
            .focus()
            .insertContentAt({ from: $from.before(1), to: lineEnd }, nodes)
            .run()
        } else {
          editor.chain().focus().insertContentAt(lineEnd, nodes).run()
        }
      },
    }),
    // A completed autosave updates initialText, but does not replace this
    // editor. Keep pending photo pickers attached to the same handle.
    [editor],
  )

  // The popup is positioned in viewport space; hide it when anything scrolls —
  // except scrolling inside the popup's own list.
  useEffect(() => {
    if (!suggest) return
    // Caret-follow scrolls (the editor scrolling the caret into view right after a
    // click or keystroke) must not clear the popup: they race with the very keystrokes
    // the popup exists for. Only scrolls unrelated to a recent editor interaction hide it.
    const hide = (e?: Event) => {
      if (e?.target instanceof Element && e.target.closest("#np-suggest-list")) return
      if (
        e?.target instanceof Element &&
        editor &&
        !editor.isDestroyed &&
        e.target.contains(editor.view.dom) &&
        performance.now() - interactionRef.current < 500
      )
        return
      setSuggest(null)
      // Hide the plugin popup too, or Enter/Tab/Arrows stay hijacked by an invisible popup.
      if (editor && !editor.isDestroyed)
        editor.view.dispatch(editor.view.state.tr.setMeta(suggestPluginKey, { hide: true }))
    }
    window.addEventListener("scroll", hide, true)
    window.addEventListener("resize", hide)
    return () => {
      window.removeEventListener("scroll", hide, true)
      window.removeEventListener("resize", hide)
    }
  }, [suggest, editor])

  // Drag-selecting: show the card once the button comes up, not mid-drag.
  useEffect(() => {
    if (!editor) return
    const dom = editor.view.dom
    const down = () => {
      pointerHeld.current = true
    }
    const up = () => {
      if (!pointerHeld.current) return
      pointerHeld.current = false
      scheduleSelectionGraph(editor)
    }
    dom.addEventListener("pointerdown", down)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", up)
    return () => {
      dom.removeEventListener("pointerdown", down)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", up)
      clearTimeout(selectionTimer.current)
    }
  }, [editor, scheduleSelectionGraph])

  // The card sits in viewport space: it leaves when the page moves under it.
  // Because it is portaled to document.body, pressing Tab inside the editor
  // moves focus straight into the card instead of falling through to buttons
  // after the editor (which would blur the editor and unmount the card first).
  useEffect(() => {
    if (!selectionGraph || suggest || !editor) return
    const hide = () => setSelectionGraph(null)
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== "Tab" || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return
      const card = document.querySelector<HTMLElement>(".np-selection-graph")
      const target = card?.querySelector<HTMLElement>('button, [tabindex="0"]')
      if (!target) return
      e.preventDefault()
      target.focus()
    }
    const dom = editor.view.dom
    dom.addEventListener("keydown", onKeyDown)
    window.addEventListener("scroll", hide, true)
    window.addEventListener("resize", hide)
    return () => {
      dom.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("scroll", hide, true)
      window.removeEventListener("resize", hide)
    }
  }, [selectionGraph, suggest, editor])

  return (
    <>
      <EditorContent editor={editor} className="np-editor" />
      {editor && selectionGraph && !suggest && (
        <SelectionGraphCard
          anchor={selectionGraph}
          onClose={() => {
            const wasInside = document.activeElement?.closest(".np-selection-graph") != null
            setSelectionGraph(null)
            if (wasInside) editor.commands.focus()
          }}
          onReturnFocus={() => editor.commands.focus()}
        />
      )}
      {editor && suggest && (
        <SuggestPopup
          view={suggest}
          onPick={(i) => acceptSuggestion(editor.view, i)}
          onHover={(index) => editor.view.dispatch(editor.state.tr.setMeta(suggestPluginKey, { index }))}
        />
      )}
    </>
  )
})
