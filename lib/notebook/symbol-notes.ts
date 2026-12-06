/**
 * A symbol's description is the comment written on its own definition line:
 *
 *     v = 20 m/s        // launch speed
 *     f(x) = x^2 - 3    # the trajectory
 *
 * No form to fill in, nothing to keep in sync: the note travels with the
 * definition, and the Values panel shows it beside the live value.
 */
import { mapCode } from "../math/source"
import { definitionLines, type ScopeHistory } from "../math/scope-history"

/** Offset where a line's trailing comment starts (`//` or `#` in code), or -1. */
export function commentStart(line: string): number {
  let at = -1
  let codeEnd = 0
  mapCode(line, (code, offset) => {
    if (at < 0 && offset > codeEnd && /^(\/\/|#)/.test(line.slice(codeEnd, offset))) at = codeEnd
    codeEnd = offset + code.length
    return code
  })
  if (at < 0 && codeEnd < line.length && /^(\/\/|#)/.test(line.slice(codeEnd))) at = codeEnd
  return at
}

/** The text of a line's trailing comment, without its marker. */
export function trailingComment(line: string): string {
  const at = commentStart(line)
  return at < 0
    ? ""
    : line
        .slice(at)
        .replace(/^(\/\/|#)\s*/, "")
        .trim()
}

export function symbolNotes(lines: string[], history: ScopeHistory) {
  const definitions = definitionLines(history)
  const notesFor = (indices: Map<string, number>) => {
    const out: Record<string, string> = Object.create(null)
    for (const [name, index] of indices) {
      const text = trailingComment(lines[index] ?? "")
      if (text) out[name] = text
    }
    return out
  }
  return { variables: notesFor(definitions.variables), functions: notesFor(definitions.functions) }
}
