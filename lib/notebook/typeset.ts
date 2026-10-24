/**
 * Light typesetting for work steps: `x^2` → x², `sqrt(9)` → √(9).
 * Produces plain segments (no HTML strings), so user text can never inject
 * markup; renderers turn `sup` segments into <sup>.
 */

export interface Segment {
  text: string
  sup?: boolean
}

const FUNCTION_GLYPHS: [RegExp, string][] = [
  [/\bsqrt\(/g, "√("],
  [/\bcbrt\(/g, "∛("],
]

/** Length of the exponent that starts at `s[i]` (number, name, or bracketed group). */
function exponentLength(s: string, i: number): number {
  let j = i
  if (s[j] === "−" || s[j] === "-") j++
  if (s[j] === "(") {
    let depth = 0
    for (; j < s.length; j++) {
      if (s[j] === "(") depth++
      if (s[j] === ")" && --depth === 0) return j + 1 - i
    }
    return 0
  }
  const m = s.slice(j).match(/^[\p{L}_][\p{L}\p{N}_]*|^\d+(?:\.\d+)?/u)
  return m ? j - i + m[0].length : 0
}

export function typeset(step: string): Segment[] {
  let s = step
  for (const [re, glyph] of FUNCTION_GLYPHS) s = s.replace(re, glyph)

  const out: Segment[] = []
  let buf = ""
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "^") {
      const len = exponentLength(s, i + 1)
      if (len > 0) {
        let exp = s.slice(i + 1, i + 1 + len)
        // (n) as an exponent reads fine without its brackets
        if (/^\([^()]*\)$/.test(exp)) exp = exp.slice(1, -1)
        if (buf) out.push({ text: buf })
        buf = ""
        out.push({ text: exp, sup: true })
        i += len
        continue
      }
    }
    buf += s[i]
  }
  if (buf) out.push({ text: buf })
  return out
}

/** DOM rendering for editor decorations (text nodes only — safe for user text). */
export function typesetInto(el: HTMLElement, step: string) {
  for (const seg of typeset(step)) {
    if (seg.sup) {
      const sup = document.createElement("sup")
      sup.textContent = seg.text
      el.appendChild(sup)
    } else {
      el.appendChild(document.createTextNode(seg.text))
    }
  }
}
