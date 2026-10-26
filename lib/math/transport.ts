import { DataFrame } from "../dataframe"
import { ExecutionLimitError } from "./limits"

/** Preserve sharing and bound the data cloned back into the UI. Methods remain inside the worker. */
export function transport(value: unknown): any {
  const seen = new WeakMap<object, any>()
  let entries = 0, characters = 0
  const copy = (value: any): any => {
    if (++entries > 1_000_000) throw new ExecutionLimitError("Calculation display is too large")
    if (typeof value === "string") {
      characters += value.length
      if (characters > 4_000_000) throw new ExecutionLimitError("Calculation display text is too large")
    }
    if (!value || typeof value !== "object" || value instanceof Date) return value
    if (seen.has(value)) return seen.get(value)
    if (value instanceof DataFrame) {
      const display = {__custom_type: "display", text: value.toString()}
      seen.set(value, display)
      return display
    }
    if (value instanceof Map) {
      const output = new Map()
      seen.set(value, output)
      for (const [key, item] of value) output.set(key, copy(item))
      return output
    }
    const output: any = Array.isArray(value) ? [] : Object.create(null)
    seen.set(value, output)
    for (const [key, item] of Object.entries(value)) if (typeof item !== "function") output[key] = copy(item)
    return output
  }
  return copy(value)
}
