/** Rewrite code spans while preserving quoted text, escapes and line comments. */
export function mapCode(source: string, rewrite: (code: string, offset: number) => string): string {
  let out = ""
  let start = 0
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    const quoted = ch === '"' || ch === "'"
    const comment = ch === "#" || (ch === "/" && source[i + 1] === "/")
    if (!quoted && !comment) continue
    out += rewrite(source.slice(start, i), start)
    const protectedStart = i
    if (quoted) {
      for (i++; i < source.length; i++) {
        if (source[i] === "\\") i++
        else if (source[i] === ch) {
          i++
          break
        }
      }
    } else {
      while (i < source.length && source[i] !== "\n") i++
    }
    out += source.slice(protectedStart, i)
    i = Math.min(i, source.length)
    start = i
    i--
  }
  return out + rewrite(source.slice(start), start)
}

/** Equal-length code-only view for scanners that return source offsets. */
export function codeMask(source: string): string {
  let masked = ""
  let end = 0
  mapCode(source, (code, offset) => {
    masked += " ".repeat(offset - end) + code
    end = offset + code.length
    return code
  })
  return masked + " ".repeat(Math.max(0, source.length - end))
}
