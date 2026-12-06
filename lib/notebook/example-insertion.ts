import { codeMask, mapCode } from "../math/source"
import { fencedLines } from "./diagrams"
import { isPictureLine } from "./lines"

// Preserve numeric literals (especially exponents), while recognizing 2x as 2 × x.
const SOURCE_TOKENS = /\d[\d_]*(?:\.\d*)?(?:[eE][+-]?\d+)?|[a-zA-Z_]\w*/g

export interface PreparedExample {
  code: string
  renamed: { from: string; to: string }[]
}

/** Give an example its own names, preserving the notebook's existing definitions. */
export function prepareExample(code: string, existingNames: Iterable<string>): PreparedExample {
  const lines = code.split("\n")
  const fenced = fencedLines(lines)
  const reserved = new Set(Array.from(existingNames, (name) => name.toLowerCase()))
  const used = new Set([...reserved, ...Array.from(codeMask(code).matchAll(SOURCE_TOKENS), (m) => m[0].toLowerCase())])
  const replacements = new Map<string, string>()
  const functionNames = new Set<string>()
  for (const [index, line] of lines.entries()) {
    if (fenced.has(index) || isPictureLine(line)) continue
    const match = codeMask(line).match(/^\s*([a-zA-Z_]\w*)\s*(?:(\([^)]*\))\s*=(?![=>])|[=:](?![=>]))/)
    if (!match) continue
    const name = match[1]
    if (match[2]) functionNames.add(name.toLowerCase())
    if (!reserved.has(name.toLowerCase()) || replacements.has(name)) continue
    let suffix = 2
    while (used.has(`${name}_${suffix}`.toLowerCase())) suffix++
    const next = `${name}_${suffix}`
    used.add(next.toLowerCase())
    replacements.set(name, next)
  }
  if (!replacements.size) return { code, renamed: [] }
  const functionReplacements = new Map(
    Array.from(replacements)
      .filter(([name]) => functionNames.has(name.toLowerCase()))
      .map(([name, next]) => [name.toLowerCase(), next]),
  )
  const rewrite = (source: string) =>
    mapCode(source, (part) =>
      part.replace(SOURCE_TOKENS, (name, offset: number) => {
        if (/^\d/.test(name)) return name
        const before = part.slice(0, offset)
        const after = part.slice(offset + name.length)
        // Methods and record keys are labels, not references to notebook values.
        if (/\.\s*$/.test(before) || (/^\s*:/.test(after) && /[{,]\s*$/.test(before))) return name
        return replacements.get(name) ?? functionReplacements.get(name.toLowerCase()) ?? name
      }),
    )
  return {
    code: lines
      .map((line, index) => {
        if (isPictureLine(line)) return line
        // Only interpolations in diagram source refer to notebook math.
        if (fenced.has(index)) return line.replace(/\$\{([^}]+)\}/g, (_, expr: string) => `\${${rewrite(expr)}}`)
        return rewrite(line)
      })
      .join("\n"),
    renamed: Array.from(replacements, ([from, to]) => ({ from, to })),
  }
}
