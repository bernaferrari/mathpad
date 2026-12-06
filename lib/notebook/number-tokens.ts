/**
 * The exact spans of real numeric literals in a source line, straight from the
 * tokenizer — never a regex guess. Comments, identifiers and quoted strings
 * contribute nothing because they are never number tokens; lexically invalid
 * source yields no markers at all rather than lying about positions.
 */
import { tokenize } from "../math/parser"
import { delocalize, type DecimalMark } from "./locale"

export function sourceNumberTokens(
  input: string,
  decimal: DecimalMark,
): { start: number; end: number; text: string }[] {
  try {
    return tokenize(delocalize(input, decimal)).flatMap((t) =>
      t.numberEnd === undefined ? [] : [{ start: t.start, end: t.numberEnd, text: input.slice(t.start, t.numberEnd) }],
    )
  } catch {
    return []
  }
}
