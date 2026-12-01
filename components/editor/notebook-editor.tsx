"use client"

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react"
import { EditorContent, useEditor, type Editor } from "@tiptap/react"
import Document from "@tiptap/extension-document"
import Paragraph from "@tiptap/extension-paragraph"
import Text from "@tiptap/extension-text"
import { Placeholder, UndoRedo } from "@tiptap/extensions"
import type { JSONContent } from "@tiptap/core"
import { DependencyExtension, focusSymbol, setHighlightedSymbol } from "./dependency-extension"
import { DiagramExtension } from "./diagram-extension"
import { GreekExtension } from "./greek-extension"
import { ImageExtension, insertImageFiles, prepareImageInsertion, type ImageInsertion } from "./image-extension"
import { TypesetExtension } from "./typeset-extension"
import { NotebookViewExtension, notebookView, setNotebookView, type NotebookViewMode } from "./notebook-view-mode"
import { LatexPasteExtension } from "./latex-paste-extension"
import { MathExtension, evaluatedSnapshot, mathPluginKey, type EvaluatedSnapshot, refreshMath, setShowAllWork, type NotebookSnapshot } from "./math-extension"
import { SuggestExtension, acceptSuggestion, answerLine, handleMathParen, suggestPluginKey, wrapSquareRoot, type SuggestView } from "./suggest-extension"
import { SuggestPopup } from "./suggest-popup"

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
  focus: () => void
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
  focusSymbol: (name: string) => void
  /** Focus a specific line (0-based), optionally selecting a token or unfolding its work. */
  focusLine: (lineIndex: number, opts?: { offset?: number; selectLength?: number; toggleWork?: boolean }) => void
  /** Current line index and raw text under the caret (for Copy line as LaTeX). */
  currentLine: () => { index: number; text: string } | null
  getText: () => string
  /** The caret/selection, to come back to it after switching notebooks. */
  getSelection: () => { from: number; to: number } | null
  /** Put the caret back (clamped to the document); doesn't focus. */
  setSelection: (selection: { from: number; to: number }) => void
  /** ⌘/Ctrl+Enter: add ` =>` to the caret's line. */
  answerLine: () => boolean
  evaluated: () => Promise<EvaluatedSnapshot>
}

interface Props {
  /** Changing `docKey` swaps the whole document (new notebook). */
  docKey: string
  initialText: string
  onChange: (text: string) => void
  onEvaluate: (snapshot: NotebookSnapshot) => void
  onReady?: () => void
  /** Size to content (landing demo) instead of filling the page. */
  compact?: boolean
  /** A function's mini graph was clicked. */
  onOpenGraph?: (name: string) => void
  /** The caret moved to another line (0-based). */
  onCaretLine?: (index: number) => void
  /** View mode at editor creation; afterwards only setViewMode changes it. */
  initialViewMode?: NotebookViewMode
}

export const NotebookEditor = forwardRef<NotebookEditorHandle, Props>(
  function NotebookEditor({ docKey, initialText, onChange, onEvaluate, onReady, compact = false, onOpenGraph, onCaretLine, initialViewMode }, ref) {
    // Callbacks change every render; the editor reads them through refs.
    const onReadyRef = useRef(onReady)
    onReadyRef.current = onReady
    const initialTextRef = useRef(initialText)
    initialTextRef.current = initialText
    const onChangeRef = useRef(onChange)
    const onEvaluateRef = useRef(onEvaluate)
    onChangeRef.current = onChange
    onEvaluateRef.current = onEvaluate
    const onOpenGraphRef = useRef(onOpenGraph)
    onOpenGraphRef.current = onOpenGraph
    const onCaretLineRef = useRef(onCaretLine)
    onCaretLineRef.current = onCaretLine
    const caretLine = useRef(-1)
    // Read once at editor creation: the extension is configured for this
    // document's lifetime and never re-applied per keystroke.
    const initialMode = useRef<NotebookViewMode>(initialViewMode ?? "rendered")
    const [suggest, setSuggest] = useState<SuggestView | null>(null)
    // Timestamp of the last editor interaction, so caret-follow scrolls can be told
    // apart from deliberate scrolling. Tracked on window capture because the click or
    // keystroke that opens the popup happens before it exists.
    const interactionRef = useRef(0)
    useEffect(() => {
      const interact = () => { interactionRef.current = performance.now() }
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
        UndoRedo,
        Placeholder.configure({
          placeholder: ({ editor }) =>
            editor.isEmpty ? "Try 6 * 7 =>" : "",
        }),
        MathExtension.configure({
          onEvaluate: (snapshot) => onEvaluateRef.current(snapshot),
          // No graph exists behind the landing page: leave the opener undefined
          // so sparks there render as labelled pictures, not dead buttons.
          ...(onOpenGraphRef.current ? { onOpenGraph: (name) => onOpenGraphRef.current?.(name) } : {}),
        }),
        SuggestExtension.configure({ onChange: setSuggest }),
        GreekExtension,
        DiagramExtension,
        ImageExtension,
        NotebookViewExtension.configure({ initialMode: initialMode.current }),
        TypesetExtension,
        DependencyExtension,
        LatexPasteExtension,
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const initialContent = useMemo(() => textToDoc(initialText), [docKey])

    const editor = useEditor({
      immediatelyRender: false,
      extensions,
      content: initialContent,
      editorProps,
      onUpdate: ({ editor }) => onChangeRef.current(docToText(editor)),
      onSelectionUpdate: ({ editor }) => {
        const line = editor.state.selection.$head.index(0)
        if (line === caretLine.current) return
        caretLine.current = line
        onCaretLineRef.current?.(line)
      },
    }, [docKey])

    useEffect(() => {
      if (editor) onReadyRef.current?.()
    }, [editor, docKey])

    useImperativeHandle(
      ref,
      () => ({
        focus: () => editor?.commands.focus(),
        getText: () => (editor ? docToText(editor) : initialTextRef.current),
        getSelection: () => (editor ? { from: editor.state.selection.from, to: editor.state.selection.to } : null),
        setSelection: ({ from, to }) => {
          if (!editor) return
          const max = editor.state.doc.content.size
          editor.commands.setTextSelection({ from: Math.min(from, max), to: Math.min(to, max) })
        },
        answerLine: () => (editor ? answerLine(editor.view) : false),
        evaluated: () => editor ? evaluatedSnapshot(editor.view) : Promise.reject(new Error("The notebook is still opening")),
        showAllWork: (show: boolean) => {
          return editor ? setShowAllWork(editor.view, show) : false
        },
        refresh: () => {
          if (editor) refreshMath(editor.view)
        },
        hasFocus: () => !!editor?.view.hasFocus(),
        insertImages: (files: File[]) => (editor ? insertImageFiles(editor.view, files) : Promise.resolve(false)),
        prepareImages: () => editor ? prepareImageInsertion(editor.view) : null,
        setViewMode: (mode: NotebookViewMode) => {
          if (!editor) return "rendered"
          const previous = notebookView(editor.state)
          setNotebookView(editor.view, mode)
          return previous
        },
        highlightSymbol: (name: string | null) => {
          if (editor) setHighlightedSymbol(editor.view, name)
        },
        focusSymbol: (name: string) => {
          if (editor) focusSymbol(editor.view, name)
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
          if (/^[\]}]$/.test(text) && editor.state.selection.empty &&
              editor.state.selection.from + 1 <= editor.state.doc.content.size &&
              editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.from + 1) === text) {
            editor.chain().focus().setTextSelection(editor.state.selection.from + 1).run()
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

    return (
      <>
        <EditorContent editor={editor} className="np-editor" />
        {editor && suggest && (
          <SuggestPopup
            view={suggest}
            onPick={(i) => acceptSuggestion(editor.view, i)}
            onHover={(index) => editor.view.dispatch(editor.state.tr.setMeta(suggestPluginKey, { index }))}
          />
        )}
      </>
    )
  },
)
