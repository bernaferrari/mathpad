"use client"

import { useEffect, useState, type RefObject } from "react"
import type { NotebookEditorHandle } from "@/components/editor/notebook-editor"

/**
 * Drop files anywhere: backups and text files import; images (outside the
 * editor — the editor handles its own drops) go after the caret.
 * Returns whether files are being dragged over the window.
 */
export function useFileDrop(
  editorRef: RefObject<NotebookEditorHandle | null>,
  importFiles: (files: File[]) => unknown,
) {
  const [dragging, setDragging] = useState(false)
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
      if (others.length) void Promise.resolve(droppedImages).then(() => importFiles(others))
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
  }, [editorRef, importFiles])
  return dragging
}
