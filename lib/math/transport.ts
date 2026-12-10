import { DataFrame } from "../dataframe"
import { ExecutionLimitError } from "./limits"

export interface DataFramePreview {
  columns: string[]
  rows: string[][]
  totalRows: number
  totalColumns: number
  truncatedText: boolean
}

/** Preserve sharing and bound the data cloned back into the UI. Methods remain inside the worker. */
export function transport(value: unknown): unknown {
  const seen = new WeakMap<object, unknown>()
  let entries = 0,
    characters = 0
  const countText = (length: number) => {
    characters += length
    if (characters > 4_000_000) throw new ExecutionLimitError("Calculation display text is too large")
  }
  const copy = (value: unknown): unknown => {
    if (++entries > 1_000_000) throw new ExecutionLimitError("Calculation display is too large")
    if (typeof value === "string") countText(value.length)
    if (!value || typeof value !== "object" || value instanceof Date) return value
    if (seen.has(value)) return seen.get(value)
    if (value instanceof DataFrame) {
      let truncatedText = false
      const short = (text: string) => {
        if (text.length <= 200) return text
        truncatedText = true
        return `${text.slice(0, 199)}…`
      }
      const columns = value.columns.slice(0, 10)
      const rows = value.data.slice(0, 10).map((row) =>
        columns.map((column) => {
          const cell = Object.hasOwn(row, column) ? row[column] : null
          if (cell == null) return "—"
          if (["string", "number", "boolean"].includes(typeof cell)) return short(String(cell))
          return "[nested value]"
        }),
      )
      const preview: DataFramePreview = {
        columns: columns.map(short),
        rows,
        totalRows: value.length,
        totalColumns: value.columns.length,
        truncatedText,
      }
      // Use the ordinary clone path so previews consume the same text and
      // entry budgets as every other worker response.
      const display = copy({ __custom_type: "display", text: value.toString(), preview })
      seen.set(value, display)
      return display
    }
    if (value instanceof Map) {
      const output = new Map()
      seen.set(value, output)
      for (const [key, item] of value) output.set(copy(key), copy(item))
      return output
    }
    if (Array.isArray(value) && value.length > 1_000_000 - entries)
      throw new ExecutionLimitError("Calculation display is too large")
    // Arrays keep their holes and length; objects lose their prototype.
    let output: Record<string, unknown>
    if (Array.isArray(value)) {
      const list: unknown[] = []
      list.length = value.length
      output = list as unknown as Record<string, unknown>
    } else output = Object.create(null)
    seen.set(value, output)
    // Avoid allocating an Object.entries array for the whole result before
    // checking its size. Property names are cloned by postMessage too.
    for (const key in value)
      if (Object.hasOwn(value, key)) {
        const item = (value as Record<string, unknown>)[key]
        if (typeof item === "function") continue
        countText(key.length)
        output[key] = copy(item)
      }
    return output
  }
  return copy(value)
}
