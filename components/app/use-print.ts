"use client"

import { useCallback, useEffect, useRef, type RefObject } from "react"
import { toast } from "sonner"
import type { NotebookEditorHandle } from "@/components/editor/notebook-editor"
import { getNumberStyle } from "@/lib/notebook/locale"

/**
 * Printing shows the work: the notebook switches to typeset view with every
 * answer unfolded for the print snapshot, then goes back to how it was —
 * on afterprint, or after a fallback delay where browsers never send it.
 */
export function usePrint(editorRef: RefObject<NotebookEditorHandle | null>) {
  const printing = useRef(false)
  const printFallbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const restorePrinting = useRef<(() => void) | undefined>(undefined)

  const preparePrint = useCallback(
    (editor: NotebookEditorHandle) => {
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
    },
    [editorRef],
  )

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
  }, [editorRef, preparePrint])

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

  return print
}
