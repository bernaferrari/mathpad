import { ExecutionLimitError } from "./limits"
import { opensString } from "./source"

export type TokenType =
  | "number"
  | "string"
  | "identifier"
  | "operator"
  | "lparen"
  | "rparen"
  | "lbracket"
  | "rbracket"
  | "lbrace"
  | "rbrace"
  | "comma"
  | "semicolon"
  | "colon"
  | "pipe"
  | "dot"
  | "prime"
  | "eof"
export interface Token {
  start: number
  type: TokenType
  value?: string
  num?: number
  /** End of a real source number's spelling, exponent included — never set on synthesized tokens. */
  numberEnd?: number
  /** A line break before the token cannot imply multiplication. */
  newline?: boolean
  /** whitespace immediately before this token */
  spaced?: boolean
}

/** Typed or pasted Greek letters name the same value as their spelled form: `θ` is `theta`. */
const GREEK_NAMES: Record<string, string> = {
  α: "alpha",
  β: "beta",
  γ: "gamma",
  δ: "delta",
  ε: "epsilon",
  ζ: "zeta",
  η: "eta",
  θ: "theta",
  ι: "iota",
  κ: "kappa",
  λ: "lambda",
  μ: "mu",
  ν: "nu",
  ξ: "xi",
  ρ: "rho",
  σ: "sigma",
  τ: "tau",
  υ: "upsilon",
  φ: "phi",
  ϕ: "phi",
  χ: "chi",
  ψ: "psi",
  ω: "omega",
  ϑ: "theta",
  Γ: "Gamma",
  Δ: "Delta",
  Θ: "Theta",
  Λ: "Lambda",
  Ξ: "Xi",
  Σ: "Sigma",
  Φ: "Phi",
  Ψ: "Psi",
  Ω: "Omega",
}

const OPERATOR_ALIASES: Record<string, string> = {
  "·": "*",
  "×": "*",
  "÷": "/",
  "−": "-",
  "≥": ">=",
  "≤": "<=",
  "≠": "!=",
}

export function tokenize(input: string): Token[] {
  if (input.length > 100_000) throw new ExecutionLimitError("Expression is too long (max 100,000 characters)")
  const tokens: Token[] = []
  let i = 0
  const last = () => tokens[tokens.length - 1]
  let pendingSpace = false
  let nesting = 0
  let pendingNewline = false
  let tokenStart = 0
  const push = (token: Omit<Token, "start">) => {
    const t: Token = { ...token, start: tokenStart }
    if (tokens.length >= 10_000) throw new ExecutionLimitError("Expression has too many tokens (max 10,000)")
    if (["lparen", "lbracket", "lbrace"].includes(t.type)) nesting++
    else if (["rparen", "rbracket", "rbrace"].includes(t.type)) nesting--
    if (nesting > 128) throw new ExecutionLimitError("Expression is too deeply nested (max 128)")
    if (pendingSpace) t.spaced = true
    if (pendingNewline) t.newline = true
    pendingNewline = false
    pendingSpace = false
    tokens.push(t)
  }
  while (i < input.length) {
    tokenStart = i
    const ch = input[i]
    if (/\s/.test(ch)) {
      pendingSpace = true
      if (ch === "\n") pendingNewline = true
      i++
      continue
    }
    const two = input.substr(i, 2)
    // Trailing comments
    if (two === "//" || ch === "#") {
      while (i < input.length && input[i] !== "\n") i++
      continue
    }
    if (two === "..") {
      push({ type: "operator", value: ".." })
      i += 2
      continue
    }
    if (two === "**") {
      push({ type: "operator", value: "^" })
      i += 2
      continue
    }
    if (["==", "!=", ">=", "<=", "=>", "&&", "||"].includes(two)) {
      push({ type: "operator", value: two })
      i += 2
      continue
    }
    const startsNumber =
      /[0-9]/.test(ch) ||
      (ch === "." &&
        /[0-9]/.test(input[i + 1] ?? "") &&
        !(last() && ["identifier", "rparen", "rbracket"].includes(last().type)))
    if (startsNumber) {
      let v = ""
      let dots = 0
      while (i < input.length && /[0-9._]/.test(input[i])) {
        if (input[i] === ".") {
          if (input[i + 1] === ".") break // range operator
          dots++
        }
        if (input[i] !== "_") v += input[i]
        i++
      }
      if (dots > 1) throw new Error(`Invalid number "${v}"`)
      // Scientific notation: 1e3, 2.5e-3, 1E+5
      const exp = input.slice(i).match(/^[eE][+-]?[0-9]+/)
      if (exp) {
        v += exp[0]
        i += exp[0].length
      }
      const num = parseFloat(v)
      if (!Number.isFinite(num)) throw new Error(`The number ${v} is too large (overflow)`)
      push({ type: "number", num, value: v, numberEnd: i })
      continue
    }
    if (ch === ".") {
      push({ type: "dot", value: "." })
      i++
      continue
    }
    if ("()[]{}|:,;".includes(ch)) {
      const types: Record<string, TokenType> = {
        "(": "lparen",
        ")": "rparen",
        "[": "lbracket",
        "]": "rbracket",
        "{": "lbrace",
        "}": "rbrace",
        "|": "pipe",
        ":": "colon",
        ",": "comma",
        ";": "semicolon",
      }
      push({ type: types[ch], value: ch })
      i++
      continue
    }
    if ("$€£".includes(ch)) {
      push({ type: "identifier", value: ch })
      i++
      continue
    }
    if (ch === "°") {
      // °C / °F / °K, or a bare degree sign (angle)
      const m = input.slice(i + 1).match(/^([CFK])(?![A-Za-z0-9_])/)
      if (m) {
        push({ type: "identifier", value: m[1] })
        i += 2
      } else {
        push({ type: "identifier", value: "deg" })
        i++
      }
      continue
    }
    if (ch === "√") {
      push({ type: "operator", value: "√" })
      i++
      continue
    }
    if (ch === "²" || ch === "³") {
      // x² / m³ write like paper: a power of two or three.
      push({ type: "operator", value: "^" })
      push({ type: "number", num: ch === "²" ? 2 : 3, value: ch === "²" ? "2" : "3" })
      i++
      continue
    }
    if (OPERATOR_ALIASES[ch]) {
      push({ type: "operator", value: OPERATOR_ALIASES[ch] })
      i++
      continue
    }
    if ("+-*/^%><=!".includes(ch)) {
      push({ type: "operator", value: ch })
      i++
      continue
    }
    if ((ch === "'" || ch === "′" || ch === "’") && !opensString(input, i)) {
      let count = 0
      while (["'", "′", "’"].includes(input[i])) {
        count++
        i++
      }
      if (last()?.type !== "identifier" || pendingSpace || input[i] !== "(")
        throw new Error("A ' after a name means its derivative — write it like f'(3)")
      push({ type: "prime", value: "'", num: count })
      continue
    }
    if (ch === '"' || ch === "'") {
      let v = ""
      i++
      while (i < input.length && input[i] !== ch) {
        if (input[i] === "\\" && i + 1 < input.length) {
          const escaped = input[i + 1]
          const escapes: Record<string, string> = { n: "\n", r: "\r", t: "\t", "\\": "\\", '"': '"', "'": "'" }
          // Preserve unknown escapes, e.g. LaTeX commands and file paths.
          v += Object.hasOwn(escapes, escaped) ? escapes[escaped] : "\\" + escaped
          i += 2
        } else v += input[i++]
      }
      if (i >= input.length) throw new Error("Missing closing quote")
      i++
      push({ type: "string", value: v })
      continue
    }
    if (ch === "π" || ch === "∞") {
      push({ type: "identifier", value: ch })
      i++
      continue
    }
    const inConversionTarget = (): boolean => {
      for (let j = tokens.length - 1; j >= 0; j--) {
        const t = tokens[j]
        if (t.type === "identifier" && /^(in|to|as)$/i.test(t.value ?? "")) return true
        if (
          t.type === "number" ||
          t.type === "identifier" ||
          t.type === "lparen" ||
          t.type === "rparen" ||
          (t.type === "operator" && ["*", "/", "^", "-"].includes(t.value ?? ""))
        )
          continue
        return false
      }
      return false
    }
    if (
      ch === "Ω" &&
      (last()?.type === "number" || (last()?.type === "rparen" && pendingSpace) || inConversionTarget())
    ) {
      push({ type: "identifier", value: "Ω" }) // 5 Ω, (2 + 3) Ω, or "in 1/Ω" — the ohm
      i++
      continue
    }
    if (Object.hasOwn(GREEK_NAMES, ch)) {
      // `θ`, `θ2`, `θ_0`: the glyph spells its name, any suffix stays.
      let v = GREEK_NAMES[ch]
      i++
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) v += input[i++]
      push({ type: "identifier", value: v })
      continue
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let v = ""
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) v += input[i++]
      const lv = v.toLowerCase()
      if (lv === "and") push({ type: "operator", value: "&&" })
      else if (lv === "or") push({ type: "operator", value: "||" })
      else if (lv === "xor") push({ type: "operator", value: "xor" })
      else if (lv === "not") push({ type: "operator", value: "not" })
      else if (lv === "mod") push({ type: "operator", value: "mod" })
      else push({ type: "identifier", value: v })
      continue
    }
    throw new Error(`Unexpected character "${ch}"`)
  }
  push({ type: "eof" })
  return tokens
}
