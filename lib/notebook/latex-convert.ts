// LaTeX import: converting math lines, pasted snippets and whole .tex documents.

import { Parser } from "./latex-parser"
import { UnsupportedLatex, looksLikeLatex, tokenize } from "./latex-lexer"

// --- public API -----------------------------------------------------------------

/** Strip display/inline delimiters and trailing alignment punctuation. */
function stripDelimiters(tex: string): string {
  let s = tex.trim()
  const dm = s.match(/^\$\$([\s\S]+)\$\$$/)
  if (dm) return dm[1].trim()
  const im = s.match(/^\$([^$]+)\$$/)
  if (im) return im[1].trim()
  const bm = s.match(/^\\\[([\s\S]+)\\\]$/)
  if (bm) return bm[1].trim()
  const pm = s.match(/^\\\(([\s\S]+)\\\)$/)
  if (pm) return pm[1].trim()
  return s
}

function convertMathLine(tex: string): string {
  let s = stripDelimiters(tex)
  // Strip a trailing LaTeX line break.
  s = s.replace(/\\\\\s*$/, "").trim()
  const toks = tokenize(s)
  const parser = new Parser(toks)
  const result = parser.parseComplete()
  return cleanup(result.str)
}

/** Post-process output: collapse spacing, tidy operators. */
function cleanup(s: string): string {
  return s
    .replace(/\b(\d+(?:\.\d+)?) \* (?=[a-zA-Z](?![a-zA-Z(]))/g, "$1")
    .replace(/\s+/g, " ")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .replace(/\* \(/g, "* (")
    .trim()
}

/** Preserve the source if a math line cannot be converted in full. */
export function latexToMathPad(tex: string): string {
  try {
    return convertMathLine(tex)
  } catch (error) {
    if (!(error instanceof UnsupportedLatex || error instanceof RangeError)) throw error
    return tex
  }
}

function convertInlineMathInProse(text: string, convert = convertMathLine, formatProse = false): string {
  // convert $...$ and \(...\) spans inside prose; only format text commands outside math spans.
  const prose = (s: string) => (formatProse ? convertTextFormatting(s) : s)
  let out2 = ""
  let rest = text
  for (;;) {
    const dollar = rest.match(/\$([^$\n]+)\$/)
    const paren = rest.match(/\\\((.+?)\\\)/)
    const m = dollar && paren ? ((dollar.index ?? 0) <= (paren.index ?? 0) ? dollar : paren) : (dollar ?? paren)
    if (!m) {
      out2 += prose(rest)
      break
    }
    out2 += prose(rest.slice(0, m.index))
    out2 += `$${convert(m[1])}$`
    rest = rest.slice((m.index ?? 0) + m[0].length)
  }
  return out2
}

function convertTextFormatting(text: string): string {
  return text
    .replace(/\\textbf\{([^{}]*)\}/g, "**$1**")
    .replace(/\\textit\{([^{}]*)\}/g, "*$1*")
    .replace(/\\emph\{([^{}]*)\}/g, "*$1*")
    .replace(/\\texttt\{([^{}]*)\}/g, "`$1`")
}

export function convertPastedLatex(text: string): string | null {
  if (!looksLikeLatex(text)) return null
  try {
    return convertLatexPaste(text)
  } catch (error) {
    if (!(error instanceof UnsupportedLatex || error instanceof RangeError)) throw error
    return null
  }
}

function displayRows(content: string, environment?: string): string[] {
  const aligned = environment?.startsWith("align")
  if (!aligned && !environment?.startsWith("gather")) return [content.trim()]

  const rows: string[] = []
  let row = "",
    cursor = 0,
    depth = 0
  // Keep separators inside nested environments and braced groups.
  for (const match of content.matchAll(/\\(?:begin|end)\s*\{[^{}]+\}|\\\\|\\[&{}]|[&{}]/g)) {
    row += content.slice(cursor, match.index)
    const token = match[0]
    if (depth === 0 && token === "\\\\") {
      if (row.trim()) rows.push(row.trim())
      row = ""
    } else if (!(depth === 0 && aligned && token === "&")) {
      row += token
    }
    if (token === "{" || token.startsWith("\\begin")) depth++
    if (token === "}" || token.startsWith("\\end")) depth--
    cursor = match.index + token.length
  }
  row += content.slice(cursor)
  if (row.trim()) rows.push(row.trim())
  return rows
}

function convertLatexPaste(text: string): string | null {
  const trimmed = text.replace(/\r\n?/g, "\n").trim()
  // full document?
  if (/\\documentclass|\\begin\{document\}/.test(trimmed)) return texDocumentToNotebook(trimmed).text

  const lines: string[] = []
  // split into display blocks and prose lines
  const displayRe =
    /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\begin\{(align\*?|gather\*?|equation\*?)\}([\s\S]+?)\\end\{\3\}/g
  let cursor = 0
  let m: RegExpExecArray | null
  const flushProse = (prose: string) => {
    for (const rawLine of prose.split("\n")) {
      const line = rawLine.trim()
      if (!line) continue
      const hasInlineMathWithProse =
        /(\$[^$\n]+\$|\\\(.+?\\\))/.test(line) && line.replace(/\$[^$\n]+\$|\\\(.+?\\\)/g, "").trim().length > 0
      if (
        !hasInlineMathWithProse &&
        looksLikeLatex(line) &&
        !/[\u4e00-\u9fff]/.test(line) &&
        !/[a-zA-Z]{4,}\s+[a-zA-Z]{4,}/.test(line.replace(/\\[a-zA-Z]+/g, ""))
      ) {
        // a bare math line
        lines.push(convertMathLine(line))
      } else {
        lines.push("// " + convertInlineMathInProse(line, convertMathLine, true))
      }
    }
  }
  while ((m = displayRe.exec(trimmed)) !== null) {
    flushProse(trimmed.slice(cursor, m.index))
    const inner = m[1] ?? m[2] ?? m[4] ?? ""
    // align/gather: rows separated by \\, alignment & stripped
    const rows = displayRows(inner, m[3])
    for (const row of rows) lines.push(convertMathLine(row))
    cursor = m.index + m[0].length
  }
  flushProse(trimmed.slice(cursor))
  const result = lines.join("\n")
  if (!result || result.trim() === trimmed) return null
  if (result.split("\n").every((l) => l.startsWith("//")) && lines.length <= 1 && !/\$/.test(result)) {
    // nothing but untouched prose — no real conversion happened
    if (convertInlineMathInProse(trimmed) === trimmed) return null
  }
  return result
}

function stripComments(tex: string): string {
  return tex
    .split("\n")
    .map((line) => {
      let out2 = ""
      for (let i = 0; i < line.length; i++) {
        if (line[i] === "%") {
          let backslashes = 0
          for (let j = i - 1; j >= 0 && line[j] === "\\"; j--) backslashes++
          if (backslashes % 2 === 0) break
        }
        out2 += line[i]
      }
      return out2
    })
    .join("\n")
}

export function texDocumentToNotebook(tex: string, fallbackTitle = "Imported LaTeX"): { title: string; text: string } {
  let src = stripComments(tex.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"))
  let title = fallbackTitle
  const tm = src.match(/\\title\{([^{}]+)\}/)
  if (tm) title = tm[1].trim()
  const docMatch = src.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/)
  if (docMatch) src = docMatch[1]

  const lines: string[] = []
  const envRe =
    /\\begin\{(equation\*?|align\*?|gather\*?)\}([\s\S]+?)\\end\{\1\}|\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\(section|subsection|subsubsection)\*?\{([^{}]*)\}/g
  let cursor = 0
  let m: RegExpExecArray | null

  const flushProse = (prose: string) => {
    const paragraphs = prose.split(/\n\s*\n/)
    for (const para of paragraphs) {
      const clean = para.replace(/\s+/g, " ").trim()
      if (!clean) continue
      lines.push("// " + convertInlineMathInProse(clean, latexToMathPad, true))
    }
  }

  while ((m = envRe.exec(src)) !== null) {
    flushProse(src.slice(cursor, m.index))
    if (m[5]) {
      const level = m[5] === "section" ? "#" : "##"
      lines.push(`${level} ${m[6].trim()}`)
    } else {
      const inner = (m[2] ?? m[3] ?? m[4] ?? "").trim()
      for (const row of displayRows(inner, m[1])) {
        try {
          lines.push(convertMathLine(row))
        } catch (error) {
          if (!(error instanceof UnsupportedLatex || error instanceof RangeError)) throw error
          lines.push(...row.split("\n").map((line) => "// " + line))
        }
      }
    }
    cursor = m.index + m[0].length
  }
  flushProse(src.slice(cursor))

  // collapse multiple blank-ish gaps: lines already have no blanks; join cleanly
  const text = lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
  return { title, text }
}
