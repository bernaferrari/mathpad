"use client"

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react"
import { EditorContent, useEditor, type Editor } from "@tiptap/react"
import Document from "@tiptap/extension-document"
import Paragraph from "@tiptap/extension-paragraph"
import Text from "@tiptap/extension-text"
import { Placeholder, UndoRedo } from "@tiptap/extensions"
import type { JSONContent } from "@tiptap/core"
import { DiagramExtension } from "./diagram-extension"
import { GreekExtension } from "./greek-extension"
import { ImageExtension, insertImageFiles, prepareImageInsertion, type ImageInsertion } from "./image-extension"
import { TypesetExtension, setTypeset } from "./typeset-extension"
import { MathExtension, evaluatedSnapshot, type EvaluatedSnapshot, refreshMath, setShowAllWork, toggleWorkOnLine, type NotebookSnapshot } from "./math-extension"
import { SuggestExtension, acceptSuggestion, suggestPluginKey, type SuggestView } from "./suggest-extension"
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
  /** Show math as notation (true) or exactly as typed (false). */
  setTypeset: (on: boolean) => void
  /** Unfold/fold the work under the answer on a line (landing demo). */
  toggleWork: (lineIndex: number) => void
  getText: () => string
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
}

export const NotebookEditor = forwardRef<NotebookEditorHandle, Props>(
  function NotebookEditor({ docKey, initialText, onChange, onEvaluate, onReady, compact = false, onOpenGraph }, ref) {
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
    const [suggest, setSuggest] = useState<SuggestView | null>(null)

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
          onOpenGraph: (name) => onOpenGraphRef.current?.(name),
        }),
        SuggestExtension.configure({ onChange: setSuggest }),
        GreekExtension,
        DiagramExtension,
        ImageExtension,
        TypesetExtension,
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
    }, [docKey])

    useEffect(() => {
      if (editor) onReadyRef.current?.()
    }, [editor, docKey])

    useImperativeHandle(
      ref,
      () => ({
        focus: () => editor?.commands.focus(),
        getText: () => (editor ? docToText(editor) : initialTextRef.current),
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
        setTypeset: (on: boolean) => {
          if (editor) setTypeset(editor.view, on)
        },
        setText: (text: string) => {
          editor?.commands.setContent(textToDoc(text), { emitUpdate: false })
        },
        toggleWork: (lineIndex: number) => {
          if (editor) toggleWorkOnLine(editor.view, lineIndex)
        },
        insertText: (text: string, caretOffset = 0) => {
          if (!editor) return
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

    // The popup is positioned in viewport space; hide it when anything scrolls.
    useEffect(() => {
      if (!suggest) return
      const hide = () => setSuggest(null)
      window.addEventListener("scroll", hide, true)
      window.addEventListener("resize", hide)
      return () => {
        window.removeEventListener("scroll", hide, true)
        window.removeEventListener("resize", hide)
      }
    }, [suggest])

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
