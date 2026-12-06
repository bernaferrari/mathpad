/**
 * Recursive-descent LaTeX -> MathPad conversion. Pure and zero-dependency:
 * runs on the main thread for paste interception and .tex import, so it must
 * never import the calculator.
 */

const P = { cmp: 0.5, add: 1, mul: 2, pow: 3, postfix: 3.5, atom: 4 }

class UnsupportedLatex extends Error {}

interface Out {
  str: string
  prec: number
}
const out = (str: string, prec: number): Out => ({ str, prec })
const wrap = (o: Out, contextPrec: number): string => (o.prec < contextPrec ? `(${o.str})` : o.str)

const GREEK = new Set([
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
const FUNCS: Record<string, string> = {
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

interface Tok {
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

function tokenize(src: string): Tok[] {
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

const MAX_LATEX_DEPTH = 64
let activeLatexDepth = 0

class Parser {
  pos = 0
  constructor(public toks: Tok[]) {}
  peek(): Tok | undefined {
    return this.toks[this.pos]
  }
  next(): Tok | undefined {
    return this.toks[this.pos++]
  }
  parseComplete(): Out {
    if (++activeLatexDepth > MAX_LATEX_DEPTH) {
      activeLatexDepth--
      throw new UnsupportedLatex()
    }
    try {
      const result = this.parseExpr()
      if (this.peek()) throw new UnsupportedLatex()
      return result
    } finally {
      activeLatexDepth--
    }
  }

  close(kind: Tok["kind"]) {
    if (this.next()?.kind !== kind) throw new UnsupportedLatex()
  }

  /** group contents: assumes current token is lbrace; consumes through rbrace */
  group(): Tok[] {
    if (this.peek()?.kind !== "lbrace") throw new UnsupportedLatex()
    this.next()
    const start = this.pos
    let depth = 1
    while (this.pos < this.toks.length && depth > 0) {
      const k = this.toks[this.pos].kind
      if (k === "lbrace") depth++
      if (k === "rbrace") depth--
      if (depth === 0) break
      this.pos++
    }
    const inner = this.toks.slice(start, this.pos)
    this.close("rbrace")
    return inner
  }

  /** braced group, or a single bare token: \sqrt2 and \sqrt{2} both work */
  groupOrAtom(): Tok[] {
    if (this.peek()?.kind === "lbrace") return this.group()
    const t = this.next()
    if (!t) throw new UnsupportedLatex()
    return [t]
  }

  /**
   * Two braceless-or-braced arguments, for \frac and \binom. In LaTeX each
   * braceless argument is a single token, so a merged multi-digit number is
   * split digit by digit: \frac12 means \frac{1}{2}.
   */
  pairOfArgs(): [Tok[], Tok[]] {
    // a bare multi-digit number token is LaTeX digit-splitting: \frac12 = \frac{1}{2}
    const t = this.peek()
    if (t?.kind === "num" && t.text.length > 1 && !t.text.includes(".")) {
      this.next()
      const digits = t.text
      const first: Tok[] = [{ kind: "num", text: digits[0] }]
      const second: Tok[] = [{ kind: "num", text: digits[1] }]
      if (digits.length > 2) {
        const rest = digits
          .slice(2)
          .split("")
          .map((d) => ({ kind: "num", text: d }) as Tok)
        this.toks.splice(this.pos, 0, ...rest)
      }
      return [first, second]
    }
    return [this.groupOrAtom(), this.groupOrAtom()]
  }

  parseExpr(): Out {
    if (++activeLatexDepth > MAX_LATEX_DEPTH) {
      activeLatexDepth--
      throw new UnsupportedLatex()
    }
    try {
      let left = this.parseAddSub()
      for (;;) {
        const t = this.peek()
        if (!t) break
        let op: string | null = null
        if (t.kind === "sym" && t.text === "=") op = "="
        if (t.kind === "sym" && t.text === "<") {
          op = "<"
          this.next()
          if (this.peek()?.text === "=") {
            op = "<="
            this.next()
          }
          const right = this.parseAddSub()
          left = out(`${wrap(left, P.cmp)} ${op} ${wrap(right, P.cmp + 0.01)}`, P.cmp)
          continue
        }
        if (t.kind === "sym" && t.text === ">") {
          op = ">"
          this.next()
          if (this.peek()?.text === "=") {
            op = ">="
            this.next()
          }
          const right = this.parseAddSub()
          left = out(`${wrap(left, P.cmp)} ${op} ${wrap(right, P.cmp + 0.01)}`, P.cmp)
          continue
        }
        if (
          t.kind === "cmd" &&
          (t.text === "le" ||
            t.text === "leq" ||
            t.text === "ge" ||
            t.text === "geq" ||
            t.text === "ne" ||
            t.text === "neq" ||
            t.text === "approx")
        ) {
          const m: Record<string, string> = {
            le: "<=",
            leq: "<=",
            ge: ">=",
            geq: ">=",
            ne: "!=",
            neq: "!=",
            approx: "≈",
          }
          this.next()
          const right = this.parseAddSub()
          left = out(`${wrap(left, P.cmp)} ${m[t.text]} ${wrap(right, P.cmp + 0.01)}`, P.cmp)
          continue
        }
        if (op) {
          this.next()
          const right = this.parseAddSub()
          left = out(`${wrap(left, P.cmp)} ${op} ${wrap(right, P.cmp + 0.01)}`, P.cmp)
          continue
        }
        break
      }
      return left
    } finally {
      activeLatexDepth--
    }
  }

  parseAddSub(): Out {
    let left = this.parseTerm()
    for (;;) {
      const t = this.peek()
      if (!t) break
      if (t.kind === "sym" && (t.text === "+" || t.text === "-")) {
        this.next()
        const right = this.parseTerm()
        left = out(`${wrap(left, P.add)} ${t.text} ${wrap(right, P.add + (t.text === "-" ? 0.01 : 0))}`, P.add)
        continue
      }
      if (t.kind === "cmd" && (t.text === "pm" || t.text === "mp")) {
        this.next()
        const right = this.parseTerm()
        left = out(`${wrap(left, P.add)} ${t.text === "pm" ? "±" : "∓"} ${wrap(right, P.add)}`, P.add)
        continue
      }
      break
    }
    return left
  }

  pipeDepth = 0

  startsAtom(t: Tok | undefined): boolean {
    if (!t) return false
    if ((t.kind === "pipe" || t.kind === "dpipe") && this.pipeDepth > 0) return false
    if (["num", "ident", "lbrace", "lparen", "lbracket", "cmd", "pipe", "dpipe"].includes(t.kind)) {
      if (t.kind === "cmd") {
        return ![
          "cdot",
          "times",
          "div",
          "ast",
          "le",
          "leq",
          "ge",
          "geq",
          "ne",
          "neq",
          "approx",
          "pm",
          "mp",
          "to",
          "rightarrow",
          "end",
          "right",
          "rvert",
          "rVert",
          "rfloor",
          "rceil",
        ].includes(t.text)
      }
      return true
    }
    return false
  }

  parseTerm(): Out {
    let left = this.parseFactor()
    for (;;) {
      const t = this.peek()
      if (!t) break
      if (t.kind === "cmd" && (t.text === "cdot" || t.text === "times" || t.text === "ast")) {
        this.next()
        const right = this.parseFactor()
        left = out(`${wrap(left, P.mul)} * ${wrap(right, P.mul + 0.01)}`, P.mul)
        continue
      }
      if (t.kind === "cmd" && t.text === "div") {
        this.next()
        const right = this.parseFactor()
        left = out(`${wrap(left, P.mul)} / ${wrap(right, P.mul + 0.5)}`, P.mul)
        continue
      }
      if (t.kind === "sym" && t.text === "*") {
        this.next()
        const right = this.parseFactor()
        left = out(`${wrap(left, P.mul)} * ${wrap(right, P.mul + 0.01)}`, P.mul)
        continue
      }
      if (t.kind === "sym" && t.text === "/") {
        this.next()
        const right = this.parseFactor()
        left = out(`${wrap(left, P.mul)} / ${wrap(right, P.mul + 0.5)}`, P.mul)
        continue
      }
      // implicit multiplication: juxtaposed atoms
      if (this.startsAtom(t)) {
        const right = this.parseFactor()
        left = out(`${wrap(left, P.mul)} * ${wrap(right, P.mul + 0.01)}`, P.mul)
        continue
      }
      break
    }
    return left
  }

  private withDepth<T>(fn: () => T): T {
    if (++activeLatexDepth > MAX_LATEX_DEPTH) {
      activeLatexDepth--
      throw new UnsupportedLatex()
    }
    try {
      return fn()
    } finally {
      activeLatexDepth--
    }
  }

  parseFactor(): Out {
    return this.withDepth(() => {
      const t = this.peek()
      if (t?.kind === "sym" && t.text === "-") {
        this.next()
        const inner = this.parseFactor()
        return out(`-${wrap(inner, P.mul)}`, P.mul)
      }
      if (t?.kind === "sym" && t.text === "+") {
        this.next()
        return this.parseFactor()
      }
      return this.parsePower()
    })
  }

  parsePower(): Out {
    const base = this.parseAtom()
    return this.parseScripts(base)
  }

  parseScripts(base: Out): Out {
    for (;;) {
      const t = this.peek()
      if (!t) break
      if (t.kind === "sym" && (t.text === "!" || t.text === "%")) {
        this.next()
        base = out(`${wrap(base, P.atom)}${t.text}`, P.postfix)
        continue
      }
      if (t.kind === "caret") {
        this.next()
        let exp: Out
        if (this.peek()?.kind === "lbrace") {
          const inner = this.group()
          exp = new Parser(inner).parseComplete()
        } else {
          exp = this.parseAtom()
        }
        base = out(`${wrap(base, P.atom)}^${wrap(exp, P.pow + 0.01)}`, P.pow)
        continue
      }
      if (t.kind === "under") {
        this.next()
        let sub: string
        if (this.peek()?.kind === "lbrace") {
          const inner = this.group()
          sub = new Parser(inner).parseComplete().str.replace(/\s+/g, "")
        } else {
          sub = this.next()?.text ?? ""
        }
        base = out(`${base.str}_${sub}`, P.atom)
        continue
      }
      break
    }
    return base
  }

  /** Parse a bare (unparenthesized) function argument: one atom with scripts, or juxtaposed atoms. */
  parseBareArg(): Out {
    const first = this.parsePower()
    // absorb juxtaposed atoms/numbers: \cos 2x -> 2x, but stop at operators
    let acc = first
    while (this.startsAtom(this.peek()) && this.peek()?.kind !== "cmd") {
      const nxt = this.parsePower()
      acc = out(`${wrap(acc, P.mul)} * ${wrap(nxt, P.mul + 0.01)}`, P.mul)
    }
    return acc
  }

  parseAtom(): Out {
    const t = this.next()
    if (!t) throw new UnsupportedLatex()
    if (t.kind === "num") return out(t.text, P.atom)
    if (t.kind === "ident") return out(t.text, P.atom)
    if (t.kind === "lparen") {
      const inner = this.parseExpr()
      this.close("rparen")
      return out(`(${inner.str})`, P.atom)
    }
    if (t.kind === "lbracket") {
      const items: string[] = []
      while (this.peek() && this.peek()!.kind !== "rbracket") {
        items.push(this.parseExpr().str)
        if (this.peek()?.kind === "sym" && this.peek()!.text === ",") this.next()
        else break
      }
      this.close("rbracket")
      return out(`[${items.join(", ")}]`, P.atom)
    }
    if (t.kind === "lbrace") {
      this.pos-- // re-read as group
      const inner = this.group()
      return new Parser(inner).parseComplete()
    }
    if (t.kind === "pipe") {
      this.pipeDepth++
      const inner = this.parseExpr()
      this.pipeDepth--
      this.close("pipe")
      return out(`abs(${inner.str})`, P.atom)
    }
    if (t.kind === "dpipe") {
      this.pipeDepth++
      const inner = this.parseExpr()
      this.pipeDepth--
      this.close("dpipe")
      return out(`norm(${inner.str})`, P.atom)
    }
    if (t.kind === "sym" && /^\d$/.test(t.text)) return out(t.text, P.atom)
    if (t.kind === "cmd") return this.parseCommand(t.text)
    throw new UnsupportedLatex()
  }

  parseCommand(name: string): Out {
    if (name === "frac" || name === "dfrac" || name === "tfrac") return this.parseFrac()
    if (name === "sqrt") {
      if (this.peek()?.kind === "lbracket") {
        this.next()
        const orderToks: Tok[] = []
        while (this.peek() && this.peek()!.kind !== "rbracket") orderToks.push(this.next()!)
        this.close("rbracket")
        const order = new Parser(orderToks).parseComplete().str
        const argToks = this.groupOrAtom()
        const arg = new Parser(argToks).parseComplete().str
        if (order === "3") return out(`cbrt(${arg})`, P.atom)
        if (order === "2") return out(`sqrt(${arg})`, P.atom)
        return out(`nthroot(${arg}, ${order})`, P.atom)
      }
      const argToks = this.groupOrAtom()
      const arg = new Parser(argToks).parseComplete().str
      return out(`sqrt(${arg})`, P.atom)
    }
    if (name === "int") return this.parseIntegral()
    if (name === "sum" || name === "prod") return this.parseSumProd(name)
    if (name === "lim") return this.parseLimit()
    if (name === "binom") {
      const [nToks, kToks] = this.pairOfArgs()
      const n = new Parser(nToks).parseComplete().str
      const k = new Parser(kToks).parseComplete().str
      return out(`nCr(${n}, ${k})`, P.atom)
    }
    if (name === "left") return this.parseLeftRight()
    if (name === "lvert") {
      const inner = this.parseExpr()
      this.consumeCommand("rvert")
      return out(`abs(${inner.str})`, P.atom)
    }
    if (name === "lVert") {
      const inner = this.parseExpr()
      this.consumeCommand("rVert")
      return out(`norm(${inner.str})`, P.atom)
    }
    if (name === "lfloor" || name === "lceil") {
      const inner = this.parseExpr()
      const closer = name === "lfloor" ? "rfloor" : "rceil"
      this.consumeCommand(closer)
      return out(`${name === "lfloor" ? "floor" : "ceil"}(${inner.str})`, P.atom)
    }
    if (name === "abs") {
      const inner = new Parser(this.groupOrAtom()).parseComplete().str
      return out(`abs(${inner})`, P.atom)
    }
    if (name === "begin") return this.parseEnvironment()
    if (name === "infty") return out("infinity", P.atom)
    if (name === "pi") return out("pi", P.atom)
    if (name === "partial") return out("∂", P.atom)
    if (name === "nabla") return out("∇", P.atom)
    if (name === "to" || name === "rightarrow") return out("→", P.atom)
    if (GREEK.has(name)) return out(name, P.atom)
    if (
      name === "operatorname" ||
      name === "mathrm" ||
      name === "mathbf" ||
      name === "mathit" ||
      name === "text" ||
      name === "textbf" ||
      name === "textit" ||
      name === "emph" ||
      name === "texttt"
    ) {
      const inner = this.group()
      if (!inner.every((token) => token.kind === "ident" || token.kind === "num" || token.kind === "under"))
        throw new UnsupportedLatex()
      const text = inner
        .map((x) => x.text)
        .join("")
        .replace(/\s+/g, " ")
      if (Object.hasOwn(FUNCS, text)) return this.finishFunction(FUNCS[text])
      return out(text.replace(/\s/g, "") || "", P.atom)
    }
    if (Object.hasOwn(FUNCS, name)) return this.finishFunction(FUNCS[name])
    throw new UnsupportedLatex()
  }

  consumeCommand(name: string) {
    const token = this.next()
    if (token?.kind !== "cmd" || token.text !== name) throw new UnsupportedLatex()
  }

  finishFunction(fname: string): Out {
    return this.withDepth(() => {
      // \sin^2 x -> sin(x)^2 ; \sin x -> sin(x) ; \sin(x) passes through
      let power: string | null = null
      if (this.peek()?.kind === "caret") {
        this.next()
        if (this.peek()?.kind === "lbrace") {
          power = wrap(new Parser(this.group()).parseComplete(), P.pow + 0.01)
        } else power = this.parseAtom().str
      }
      // \sin^{-1}(x) is the inverse function, not a reciprocal power
      if (power && power === "(-1)" && (fname === "sin" || fname === "cos" || fname === "tan")) {
        fname = "a" + fname
        power = null
      }
      // base-subscript logarithms: \log_2(8) -> log(8, 2)
      let logBase: string | null = null
      if (fname === "log" && this.peek()?.kind === "under") {
        this.next()
        logBase = new Parser(this.groupOrAtom()).parseComplete().str
      }
      let innerStr: string
      if (this.peek()?.kind === "lparen") {
        this.next()
        const inner = this.parseExpr()
        this.close("rparen")
        innerStr = inner.str
      } else if (this.peek()?.kind === "lbrace") {
        innerStr = new Parser(this.group()).parseComplete().str
      } else {
        innerStr = this.parseBareArg().str
      }
      const core = logBase !== null ? `${fname}(${innerStr}, ${logBase})` : `${fname}(${innerStr})`
      if (power) return out(`${core}^${power}`, P.pow)
      return out(core, P.atom)
    })
  }

  parseFrac(): Out {
    return this.withDepth(() => {
      const [numToks, denToks] = this.pairOfArgs()
      const notation = (tokens: Tok[]) =>
        tokens.map((token) => (token.kind === "cmd" && token.text === "partial" ? "∂" : token.text)).join("")
      const numStr = notation(numToks)
      const denStr = notation(denToks)
      // derivative patterns: \frac{d}{dx}, \frac{d expr}{dx}, \frac{\partial}{\partial x}
      const derivMatch = denStr.match(/^d([a-zA-Z])$/) || denStr.match(/^∂([a-zA-Z])$/)
      // higher-order: \frac{d^2}{dx^2}(x^4) -> deriv(deriv(x^4, x), x)
      const numOrder = numStr.match(/^[d∂]\^(\d)$/)
      const denOrder = denStr.match(/^[d∂]([a-zA-Z])\^(\d)$/)
      if (numOrder && denOrder && numOrder[1] === denOrder[2] && Number(numOrder[1]) >= 2 && Number(numOrder[1]) <= 6) {
        const v = denOrder[1]
        const n = Number(numOrder[1])
        const rest = this.parseTerm()
        let body = rest.str
        if (/^\([\s\S]+\)$/.test(body) && balanced(body.slice(1, -1))) body = body.slice(1, -1)
        let wrapped = body
        for (let k = 0; k < n; k++) wrapped = `deriv(${wrapped}, ${v})`
        return out(wrapped, P.atom)
      }
      if ((numStr === "d" || numStr === "∂") && derivMatch) {
        const v = derivMatch[1]
        // the expression follows the fraction
        const rest = this.parseTerm()
        let body = rest.str
        if (/^\([\s\S]+\)$/.test(body) && balanced(body.slice(1, -1))) body = body.slice(1, -1)
        return out(`deriv(${body}, ${v})`, P.atom)
      }
      if ((numStr.startsWith("d") || numStr.startsWith("∂")) && numStr.length > 1 && derivMatch) {
        const v = derivMatch[1]
        const innerToks = numToks.slice(1)
        const expr = new Parser(innerToks).parseComplete().str
        return out(`deriv(${expr}, ${v})`, P.atom)
      }
      const num = new Parser(numToks).parseComplete()
      const den = new Parser(denToks).parseComplete()
      return out(`${wrap(num, P.mul)} / ${wrap(den, P.mul + 0.5)}`, P.mul)
    })
  }

  /** capture subscript and superscript bounds in any order */
  bounds(): { lo: string | null; hi: string | null } {
    let lo: string | null = null,
      hi: string | null = null
    for (let n = 0; n < 2; n++) {
      const t = this.peek()
      if (!t) break
      if (t.kind === "under") {
        this.next()
        lo = this.peek()?.kind === "lbrace" ? new Parser(this.group()).parseComplete().str : this.parseAtom().str
      } else if (t.kind === "caret") {
        this.next()
        hi = this.peek()?.kind === "lbrace" ? new Parser(this.group()).parseComplete().str : this.parseAtom().str
      } else break
    }
    return { lo, hi }
  }

  parseIntegral(): Out {
    const { lo, hi } = this.bounds()
    if ((lo === null) !== (hi === null)) throw new UnsupportedLatex()
    // Scan forward for the FIRST top-level "d<letter>" pair so that anything
    // after it (`+ 5`, `= 1`, ...) continues parsing as part of the larger expression.
    let depth = 0
    let matchPos = -1
    let varName = "x"
    let consumedLen = 2
    for (let i = this.pos; i < this.toks.length - 1; i++) {
      const k = this.toks[i].kind
      if (k === "lparen" || k === "lbracket" || k === "lbrace") depth++
      else if (k === "rparen" || k === "rbracket" || k === "rbrace") depth--
      if (depth !== 0) continue
      if (
        k === "ident" &&
        this.toks[i].text === "d" &&
        this.toks[i + 1]?.kind === "ident" &&
        /^[a-zA-Z]$/.test(this.toks[i + 1].text)
      ) {
        matchPos = i
        varName = this.toks[i + 1].text
        consumedLen = 2
        break
      }
      // \mathrm{d}<var>
      if (
        k === "cmd" &&
        this.toks[i].text === "mathrm" &&
        this.toks[i + 1]?.kind === "lbrace" &&
        this.toks[i + 2]?.kind === "ident" &&
        this.toks[i + 2].text === "d" &&
        this.toks[i + 3]?.kind === "rbrace" &&
        this.toks[i + 4]?.kind === "ident" &&
        /^[a-zA-Z]$/.test(this.toks[i + 4].text)
      ) {
        matchPos = i
        varName = this.toks[i + 4].text
        consumedLen = 5
        break
      }
    }
    if (matchPos >= 0) {
      const bodyToks = this.toks.slice(this.pos, matchPos)
      this.pos = matchPos + consumedLen // consume body + d<var>; leave the rest for outer parsing
      const body = new Parser(bodyToks).parseComplete().str
      if (lo !== null && hi !== null) return out(`integrate(${body}, ${varName}, ${lo}, ${hi})`, P.atom)
      return out(`integrate(${body}, ${varName})`, P.atom)
    }
    // no dx found: parse the body as a normal term in x
    const body = this.parseTerm()
    if (lo !== null && hi !== null) return out(`integrate(${body.str}, x, ${lo}, ${hi})`, P.atom)
    return out(`integrate(${body.str}, x)`, P.atom)
  }

  parseSumProd(name: string): Out {
    const { lo, hi } = this.bounds()
    // lo is "i = a" form
    let indexVar = "i",
      from = lo ?? "1"
    if (lo) {
      const m = lo.match(/^\s*([a-zA-Z])\s*=\s*(.+)$/)
      if (m) {
        indexVar = m[1]
        from = m[2]
      }
    }
    const body = this.parseTerm()
    const to = hi ?? "n"
    return out(`${name}(${body.str}, ${indexVar}, ${from}, ${to})`, P.atom)
  }

  parseLimit(): Out {
    // A one-sided limit uses a trailing ^+ or ^- (optionally braced).
    this.close("under")
    const sub = this.group()
    const variable = sub[0]
    const arrow = sub[1]
    if (
      variable?.kind !== "ident" ||
      !((arrow?.kind === "cmd" && ["to", "rightarrow"].includes(arrow.text)) || arrow?.text === "→")
    )
      throw new UnsupportedLatex()
    const varName = variable.text
    let pointToks = sub.slice(2)
    const bracedSign = pointToks.at(-1)?.kind === "rbrace" && pointToks.at(-3)?.kind === "lbrace"
    const suffixLength = bracedSign ? 4 : 2
    const sign = pointToks.at(bracedSign ? -2 : -1)?.text
    const dir = pointToks.at(-suffixLength)?.kind === "caret" && (sign === "+" || sign === "-") ? sign : null
    if (dir) pointToks = pointToks.slice(0, -suffixLength)
    const point = new Parser(pointToks).parseComplete().str
    const body = this.parseTerm()
    const pointOut =
      point === "infinity" ? "infinity" : point === "- infinity" || point === "-infinity" ? "-infinity" : point
    const args = [`${body.str}`, varName, pointOut]
    if (dir) args.push(`"${dir}"`)
    return out(`limit(${args.join(", ")})`, P.atom)
  }

  parseLeftRight(): Out {
    const delim = this.next() // the delimiter token (lparen/lbracket/pipe/sym/cmd)
    const open = delim?.text
    if (open === "|" || delim?.kind === "pipe") {
      const inner = this.parseExpr()
      this.consumeRight("|")
      return out(`abs(${inner.str})`, P.atom)
    }
    if (delim?.kind === "dpipe" || (delim?.kind === "cmd" && delim.text === "lVert")) {
      const inner = this.parseExpr()
      this.consumeRight(delim?.kind === "cmd" ? "rVert" : "||")
      return out(`norm(${inner.str})`, P.atom)
    }
    if (delim?.kind === "cmd" && delim.text === "lfloor") {
      const inner = this.parseExpr()
      this.consumeRight("rfloor")
      return out(`floor(${inner.str})`, P.atom)
    }
    if (delim?.kind === "cmd" && delim.text === "lceil") {
      const inner = this.parseExpr()
      this.consumeRight("rceil")
      return out(`ceil(${inner.str})`, P.atom)
    }
    if (delim?.kind === "cmd" && (delim.text === "lvert" || delim.text === "|")) {
      const inner = this.parseExpr()
      this.consumeRight("rvert")
      return out(`abs(${inner.str})`, P.atom)
    }
    if (open === "[") {
      const items: string[] = []
      while (
        this.peek() &&
        !(this.peek()!.kind === "cmd" && this.peek()!.text === "right") &&
        this.peek()!.kind !== "rbracket"
      ) {
        items.push(this.parseExpr().str)
        if (this.peek()?.kind === "sym" && this.peek()!.text === ",") this.next()
        else break
      }
      this.consumeRight("]")
      return out(`[${items.join(", ")}]`, P.atom)
    }
    if (open !== "(") throw new UnsupportedLatex()
    const inner = this.parseExpr()
    this.consumeRight(")")
    return out(`(${inner.str})`, P.atom)
  }

  consumeRight(delimiter: string) {
    this.consumeCommand("right")
    if (this.next()?.text !== delimiter) throw new UnsupportedLatex()
  }

  parseEnvironment(): Out {
    const envToks = this.group()
    const env = envToks.map((x) => x.text).join("")
    if (!["matrix", "bmatrix", "pmatrix", "Bmatrix", "vmatrix", "Vmatrix", "cases"].includes(env))
      throw new UnsupportedLatex()
    // collect tokens until \end{env}
    const content: Tok[] = []
    for (;;) {
      const token = this.next()
      if (!token) throw new UnsupportedLatex()
      if (token.kind === "cmd" && token.text === "end") break
      content.push(token)
    }
    if (
      !content.length ||
      this.group()
        .map((token) => token.text)
        .join("") !== env
    )
      throw new UnsupportedLatex()
    const rows: Tok[][] = [[]]
    for (const t of content) {
      if (t.kind === "bslash") rows.push([])
      else rows[rows.length - 1].push(t)
    }
    const cellsOf = (row: Tok[]): Tok[][] => {
      const cells: Tok[][] = [[]]
      for (const t of row) {
        if (t.kind === "amp") cells.push([])
        else cells[cells.length - 1].push(t)
      }
      return cells
    }
    const parseCell = (toks: Tok[]) => new Parser(toks).parseComplete().str

    if (env === "cases") {
      const parts: string[] = []
      for (const row of rows) {
        if (!row.length) continue
        const cells = cellsOf(row)
        const value = parseCell(cells[0] ?? [])
        if (cells.length < 2) {
          parts.push(value)
          continue
        }
        const condText = cells[1].map((x) => x.text).join("")
        if (/otherwise/i.test(condText)) {
          parts.push(value)
          continue
        }
        // drop a leading \text{if }/\mathrm{if } command group, keeping the condition after it
        let ct = cells[1]
        if (ct[0]?.kind === "cmd" && (ct[0].text === "text" || ct[0].text === "mathrm") && ct[1]?.kind === "lbrace") {
          let depth = 0,
            closeIdx = -1
          for (let i = 1; i < ct.length; i++) {
            if (ct[i].kind === "lbrace") depth++
            if (ct[i].kind === "rbrace") {
              depth--
              if (depth === 0) {
                closeIdx = i
                break
              }
            }
          }
          if (closeIdx > 0) {
            const innerText = ct
              .slice(2, closeIdx)
              .map((x) => x.text)
              .join("")
            if (/^\s*(if|for|when)\s*$/i.test(innerText)) ct = ct.slice(closeIdx + 1)
          }
        }
        const cond = parseCell(ct)
        parts.push(value, cond)
      }
      return out(`piecewise(${parts.join(", ")})`, P.atom)
    }

    const matrixRows = rows.filter((r) => r.length).map((row) => `[${cellsOf(row).map(parseCell).join(", ")}]`)
    const matrix = `[${matrixRows.join(", ")}]`
    if (env === "vmatrix") return out(`det(${matrix})`, P.atom)
    if (env === "Vmatrix") return out(`norm(${matrix}, "fro")`, P.atom)
    return out(matrix, P.atom)
  }
}

function balanced(s: string): boolean {
  let depth = 0
  for (const ch of s) {
    if (ch === "(") depth++
    if (ch === ")") {
      depth--
      if (depth < 0) return false
    }
  }
  return depth === 0
}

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
