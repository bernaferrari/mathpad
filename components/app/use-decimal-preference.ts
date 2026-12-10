"use client"

import { useEffect, useState, type RefObject } from "react"
import { toast } from "sonner"
import type { NotebookEditorHandle } from "@/components/editor/notebook-editor"
import {
  applyDecimalPreference,
  convertSource,
  getNumberStyle,
  readDecimalPreference,
  type DecimalPreference,
} from "@/lib/notebook/locale"

/**
 * Decimal point (3.5) or decimal comma (3,5). Switching rewrites the open
 * notebook's numbers into the new style so its meaning doesn't change.
 */
export function useDecimalPreference(
  editorRef: RefObject<NotebookEditorHandle | null>,
  saveText: (text: string) => void,
) {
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
      saveText(converted)
    }
    setDecimalPref(pref)
    editorRef.current?.refresh()
    const { decimal } = getNumberStyle()
    toast(decimal === "," ? "Decimal comma: 3,5 — separate lists with ;" : "Decimal point: 3.5")
  }

  return { decimalPref, changeDecimal }
}
