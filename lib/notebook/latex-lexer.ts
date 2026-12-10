// LaTeX import: shared tables (Greek letters, functions, precedences) and the tokenizer.

export const P = { cmp: 0.5, add: 1, mul: 2, pow: 3, postfix: 3.5, atom: 4 }

export class UnsupportedLatex extends Error {}

export interface Out {
  str: string
  prec: number
}
export const out = (str: string, prec: number): Out => ({ str, prec })
export const wrap = (o: Out, contextPrec: number): string => (o.prec < contextPrec ? `(${o.str})` : o.str)

export const GREEK = new Set([
  "alpha",
  "beta",
  "gamma",
  "delta",
  "epsilon",
  "varepsilon",
  "zeta",
  "eta",
  "theta",
  "vartheta",
  "iota",
  "kappa",
  "lambda",
  "mu",
  "nu",
  "xi",
  "rho",
  "sigma",
  "tau",
  "upsilon",
  "phi",
  "varphi",
  "chi",
  "psi",
  "omega",
  "Gamma",
  "Delta",
  "Theta",
  "Lambda",
  "Xi",
  "Sigma",
  "Phi",
  "Psi",
  "Omega",
])
export const FUNCS: Record<string, string> = {
  sin: "sin",
  cos: "cos",
  tan: "tan",
  sec: "sec",
  csc: "csc",
  cot: "cot",
  arcsin: "asin",
  arccos: "acos",
  arctan: "atan",
  sinh: "sinh",
  cosh: "cosh",
  tanh: "tanh",
  ln: "ln",
  log: "log",
  exp: "exp",
  det: "det",
  min: "min",
  max: "max",
  gcd: "gcd",
  deg: "deg",
}
const IGNORED = new Set([
  "displaystyle",
  "textstyle",
  "limits",
  "nolimits",
  "quad",
  "qquad",
  ",",
  ";",
  ":",
  "!",
  " ",
  "thinspace",
  "medspace",
  "thickspace",
])

export function looksLikeLatex(text: string): boolean {
  if (/^\s*\d+(?:\.\d+)?\\%\s*$/.test(text)) return true
  if (/\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)/.test(text)) return true
  if (
    /\\begin\{(equation|align|align\*|gather|gather\*|bmatrix|pmatrix|vmatrix|Bmatrix|matrix|cases|document)\}/.test(
      text,
    )
  )
    return true
  if (
    /\\(frac|dfrac|tfrac|sqrt|int|sum|prod|lim|cdot|times|div|pm|sin|cos|tan|ln|log|exp|pi|infty|alpha|beta|gamma|delta|epsilon|theta|lambda|mu|rho|sigma|tau|phi|omega|Gamma|Delta|Theta|Lambda|Sigma|Phi|Omega|left|right|binom|partial|nabla|vec|hat|bar|le|leq|ge|geq|ne|neq|approx|to|rightarrow|lfloor|lceil|section|documentclass|operatorname|mathrm|mathit|textbf|textit|emph|texttt|lvert|rvert)(?![a-zA-Z])/.test(
      text,
    )
  )
    return true
  return false
}

// --- tokenizer + parser -------------------------------------------------------

export interface Tok {
  kind:
    | "cmd"
    | "num"
    | "ident"
    | "sym"
    | "lbrace"
    | "rbrace"
    | "lbracket"
    | "rbracket"
    | "lparen"
    | "rparen"
    | "caret"
    | "under"
    | "amp"
    | "bslash"
    | "pipe"
    | "dpipe"
    | "end"
  text: string
}

export function tokenize(src: string): Tok[] {
  const toks: Tok[] = []
  let i = 0
  while (i < src.length) {
    const ch = src[i]
    if (/\s/.test(ch)) {
      i++
      continue
    }
    if (ch === "%") {
      while (i < src.length && src[i] !== "\n") i++
      continue
    }
    if (ch === "\\") {
      if (src.startsWith("\\\\", i)) {
        toks.push({ kind: "bslash", text: "\\\\" })
        i += 2
        continue
      }
      const rest = src.slice(i + 1)
      const m = rest.match(/^[a-zA-Z]+/)
      if (m) {
        if (IGNORED.has(m[0])) {
          i += 1 + m[0].length
          continue
        }
        toks.push({ kind: "cmd", text: m[0] })
        i += 1 + m[0].length
      } else {
        // spacing commands like \, \; \! \  — ignore; keep \{ \} as braces
        const c = src[i + 1]
        if (c === "%") {
          toks.push({ kind: "sym", text: "%" })
          i += 2
        } else if (c === "{") {
          toks.push({ kind: "ident", text: "{" })
          i += 2
        } else if (c === "}") {
          toks.push({ kind: "ident", text: "}" })
          i += 2
        } else if (c === "|") {
          toks.push({ kind: "dpipe", text: "||" })
          i += 2
        } else if (c && IGNORED.has(c)) i += 2
        else throw new UnsupportedLatex()
      }
      continue
    }
    if (/[0-9]/.test(ch)) {
      const m = src.slice(i).match(/^\d+(?:\.\d+)?/)
      toks.push({ kind: "num", text: m![0] })
      i += m![0].length
      continue
    }
    if (/[a-zA-Z]/.test(ch)) {
      toks.push({ kind: "ident", text: ch })
      i++
      continue
    }
    const map: Record<string, Tok["kind"]> = {
      "{": "lbrace",
      "}": "rbrace",
      "[": "lbracket",
      "]": "rbracket",
      "(": "lparen",
      ")": "rparen",
      "^": "caret",
      _: "under",
      "&": "amp",
      "|": "pipe",
    }
    if (map[ch]) {
      toks.push({ kind: map[ch], text: ch })
      i++
      continue
    }
    toks.push({ kind: "sym", text: ch })
    i++
  }
  return toks
}
