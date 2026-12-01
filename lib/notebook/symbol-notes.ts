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
import { spellGreek } from "./greek"

const DEFINITION = /^\s*([A-Za-z_Ͱ-Ͽ]\w*)\s*(?:\([^)]*\)\s*)?(?:=(?![=>])|:)/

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
  return at < 0 ? "" : line.slice(at).replace(/^(\/\/|#)\s*/, "").trim()
}

export function symbolNotes(text: string): Record<string, string> {
  const notes: Record<string, string> = Object.create(null)
  for (const line of text.split("\n")) {
    const definition = line.match(DEFINITION)
    if (!definition) continue
    const at = commentStart(line)
    if (at < definition[0].length) continue
    const note = trailingComment(line)
    if (note) notes[spellGreek(definition[1])] = note
  }
  return notes
}
