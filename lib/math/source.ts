/**
 * Does the quote mark at `i` open text? After a name or `)`, an apostrophe is a
 * prime (`f'(3)`) or part of a word (`it's`), never the start of a string.
 */
export function opensString(source: string, i: number): boolean {
  if (source[i] === '"') return true
  if (source[i] !== "'") return false
  let before = i - 1
  while (source[before] === "'") before--
  return !/[\p{L}\p{N}_)]/u.test(source[before] ?? "")
}

/** Rewrite code spans while preserving quoted text, escapes and line comments. */
export function mapCode(source: string, rewrite: (code: string, offset: number) => string): string {
  let out = ""
  let start = 0
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    const quoted = opensString(source, i)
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

/** Index of the single top-level `=` (not ==, !=, <=, >=, =>) or a negative value. */
export function findEquationSign(s: string): number {
  let found = -1
  const mask = codeMask(s)
  let depth = 0
  for (let k = 0; k < mask.length; k++) {
    const ch = mask[k]
    if ("([{".includes(ch)) depth++
    else if (")]}".includes(ch)) depth--
    else if (ch === "=" && depth === 0) {
      const prev = s[k - 1],
        nxt = s[k + 1]
      if (nxt === "=" || nxt === ">" || prev === "=" || prev === "!" || prev === "<" || prev === ">") continue
      if (found !== -1) return -2 // more than one
      found = k
    }
  }
  return found
}

/** Split argument source at commas outside strings, comments and nested expressions. */
export function topLevelArgs(source: string): string[] {
  const mask = codeMask(source)
  const args: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < mask.length; i++) {
    const ch = mask[i]
    if ("([{".includes(ch)) depth++
    else if (")]}".includes(ch)) depth--
    else if (ch === "," && depth === 0) {
      args.push(source.slice(start, i).trim())
      start = i + 1
    }
  }
  const last = source.slice(start).trim()
  if (last) args.push(last)
  return args
}
