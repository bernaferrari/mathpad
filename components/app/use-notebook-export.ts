"use client"

import { useCallback, type RefObject } from "react"
import { toast } from "sonner"
import type { NotebookEditorHandle } from "@/components/editor/notebook-editor"
import { downloadText, notebookToMarkdown, slugify, textWithAnswers } from "@/lib/notebook/export"
import { lineToLatex, notebookToLatex } from "@/lib/notebook/latex"
import { lineKind, parseImageLine } from "@/lib/notebook/lines"
import { getNumberStyle } from "@/lib/notebook/locale"
import { buildShareUrl } from "@/lib/notebook/share"
import { readRecoveryData } from "@/lib/notebook/storage"
import type { useLibrary } from "./use-library"

/**
 * Everything that takes the open notebook out of the app: share links,
 * clipboard copies (with answers or as LaTeX) and downloads (text, LaTeX,
 * Markdown, and the raw recovery data when storage is failing).
 * Exports wait for the latest answers so they never show a stale result.
 */
export function useNotebookExport(
  library: ReturnType<typeof useLibrary>,
  editorRef: RefObject<NotebookEditorHandle | null>,
) {
  const { active } = library
  const currentText = useCallback(() => editorRef.current?.getText() ?? active?.text ?? "", [active?.text, editorRef])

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

  return { share, copyWithAnswers, downloadRecovery, download, copyLatex, downloadLatex, downloadMarkdown }
}
