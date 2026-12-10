// Symbolic differentiation and integration, with the step-by-step working.

import type { AstNode } from "./parser"

import {
  type Term,
  bin,
  buildTerm,
  call,
  factorize,
  formatSymbolicAst,
  ident,
  isIdent,
  isNum,
  key,
  num,
  rebuildSum,
  sameAst,
  simplifyAst,
  sumTerms,
  un,
} from "./symbolic-core"
import { polynomialDense } from "./symbolic-factor"

// --- differentiate --------------------------------------------------------------

export function differentiateAst(node: AstNode, variable: string): AstNode {
  const out = simplifyAst(deriveRaw(node, variable))
  return out
}

export const dependsOn = (n: AstNode, variable: string): boolean => {
  switch (n.type) {
    case "identifier":
      return n.name === variable
    case "binary":
    case "pipe":
      return dependsOn(n.left, variable) || dependsOn(n.right, variable)
    case "unary":
    case "postfix":
    case "convert":
      return dependsOn(n.expr, variable)
    case "call":
      return n.args.some((a) => dependsOn(a, variable))
    case "member":
      return dependsOn(n.object, variable)
    case "index":
      return dependsOn(n.object, variable) || dependsOn(n.index, variable)
    case "comparison":
      return n.operands.some((o) => dependsOn(o, variable))
    case "array":
      return n.elements.some((e) => dependsOn(e, variable))
    case "object":
      return n.properties.some((p) => dependsOn(p.value, variable))
    case "invocation":
      return dependsOn(n.callee, variable) || n.args.some((a) => dependsOn(a, variable))
    default:
      return false
  }
}

function deriveRaw(node: AstNode, v: string): AstNode {
  switch (node.type) {
    case "number":
      return num(0)
    case "identifier":
      return num(node.name === v ? 1 : 0)
    case "unary": {
      if (node.op === "-") return un("-", deriveRaw(node.expr, v))
      throw new Error(`Can't differentiate ${formatSymbolicAst(node)}`)
    }
    case "binary": {
      const { op, left: l, right: r } = node
      if (op === "+" || op === "-") return bin(op, deriveRaw(l, v), deriveRaw(r, v))
      if (op === "*") {
        if (!dependsOn(l, v)) return bin("*", l, deriveRaw(r, v))
        if (!dependsOn(r, v)) return bin("*", deriveRaw(l, v), r)
        return bin("+", bin("*", deriveRaw(l, v), r), bin("*", l, deriveRaw(r, v)))
      }
      if (op === "/") {
        if (!dependsOn(r, v)) return bin("/", deriveRaw(l, v), r)
        return bin("/", bin("-", bin("*", deriveRaw(l, v), r), bin("*", l, deriveRaw(r, v))), bin("^", r, num(2)))
      }
      if (op === "^") {
        if (isNum(r) && !dependsOn(l, v)) return num(0)
        if (isNum(r)) {
          // power rule: n * f^(n-1) * f'
          return bin("*", bin("*", r, bin("^", l, num(r.value - 1))), deriveRaw(l, v))
        }
        if (!dependsOn(r, v) && !dependsOn(l, v)) return num(0)
        if (!dependsOn(l, v) && dependsOn(r, v)) {
          // a^g -> a^g * ln(a) * g'
          return bin("*", bin("*", node, call("ln", [l])), deriveRaw(r, v))
        }
        // general f^g -> f^g * (g' ln f + g f'/f)
        return bin(
          "*",
          node,
          bin("+", bin("*", deriveRaw(r, v), call("ln", [l])), bin("/", bin("*", r, deriveRaw(l, v)), l)),
        )
      }
      throw new Error(`Can't differentiate ${formatSymbolicAst(node)}`)
    }
    case "call": {
      if (node.args.length !== 1) throw new Error(`Can't differentiate ${node.name}`)
      const u = node.args[0]
      const du = deriveRaw(u, v)
      if (!dependsOn(u, v)) return num(0)
      const name = node.name.toLowerCase()
      const chain = (inner: AstNode): AstNode => bin("*", inner, du)
      switch (name) {
        case "sin":
          return chain(call("cos", [u]))
        case "cos":
          return chain(un("-", call("sin", [u])))
        case "tan":
          return chain(bin("/", num(1), bin("^", call("cos", [u]), num(2))))
        case "asin":
          return chain(bin("/", num(1), call("sqrt", [bin("-", num(1), bin("^", u, num(2)))])))
        case "acos":
          return chain(un("-", bin("/", num(1), call("sqrt", [bin("-", num(1), bin("^", u, num(2)))]))))
        case "atan":
          return chain(bin("/", num(1), bin("+", num(1), bin("^", u, num(2)))))
        case "sinh":
          return chain(call("cosh", [u]))
        case "cosh":
          return chain(call("sinh", [u]))
        case "tanh":
          return chain(bin("/", num(1), bin("^", call("cosh", [u]), num(2))))
        case "exp":
          return chain(call("exp", [u]))
        case "ln":
          return chain(bin("/", num(1), u))
        case "log":
          return chain(bin("/", num(1), bin("*", u, call("ln", [num(10)]))))
        case "sqrt":
          return chain(bin("/", num(1), bin("*", num(2), call("sqrt", [u]))))
        case "cbrt":
          return chain(bin("/", num(1), bin("*", num(3), bin("^", call("cbrt", [u]), num(2)))))
        case "abs":
          throw new Error("abs isn't differentiable")
        default:
          throw new Error(`Can't differentiate ${node.name}(…)`)
      }
    }
    default:
      throw new Error(`Can't differentiate ${formatSymbolicAst(node)}`)
  }
}

// --- integrate ------------------------------------------------------------------

export function integrateAst(node: AstNode, variable: string): AstNode | null {
  const simplified = simplifyAst(node)
  return integrateInner(simplified, variable)
}

function integrateInner(node: AstNode, v: string): AstNode | null {
  if (!dependsOn(node, v)) return bin("*", node, ident(v))
  const x = ident(v)

  // linearity: integrate term by term
  if (node.type === "binary" && (node.op === "+" || node.op === "-")) {
    const terms = sumTerms(node)
    const integrated: { sign: 1 | -1; node: AstNode }[] = []
    for (const t of terms) {
      const i = integrateInner(t.node, v)
      if (i === null) return null
      integrated.push({ sign: t.sign, node: i })
    }
    return rebuildSum(integrated)
  }

  // constant multiple: pull numeric (or x-independent) factors out
  const t = factorize(node)
  const independent: Term = { coef: t.coef, factors: new Map() }
  const dependent: Term = { coef: 1, factors: new Map() }
  for (const [k2, f] of t.factors) {
    if (dependsOn(f.base, v)) dependent.factors.set(k2, f)
    else independent.factors.set(k2, f)
  }
  if (independent.factors.size > 0 || t.coef !== 1) {
    if (dependent.factors.size === 0) {
      const rebuilt = buildTerm({ coef: t.coef, factors: independent.factors })
      return bin("*", rebuilt ?? num(t.coef), x)
    }
    const depNode = buildTerm({ coef: 1, factors: dependent.factors })
    if (!depNode) return null
    const inner = integrateInner(depNode, v)
    if (inner === null) return null
    const coefNode = buildTerm({ coef: t.coef, factors: independent.factors })
    return coefNode ? simplifyAst(bin("*", coefNode, inner)) : inner
  }

  // single-factor cases
  if (t.factors.size === 1) {
    const [f] = t.factors.values()
    // x^n power rule
    if (sameAst(f.base, x) && Number.isInteger(f.exp)) {
      if (f.exp === -1) return call("ln", [call("abs", [x])])
      return bin("/", bin("^", x, num(f.exp + 1)), num(f.exp + 1))
    }
    if (f.exp === 1) {
      // f.base is a function of x — try the elementary patterns
      return integrateComposite(f.base, v)
    }
    // (linear)^n power rule with substitution
    if (Number.isInteger(f.exp) && f.exp !== -1) {
      const lin = linearIn(f.base, v)
      if (lin) {
        const power = bin("^", f.base, num(f.exp + 1))
        return bin("/", power, num((f.exp + 1) * lin.a))
      }
    }
    if (f.exp === -1) {
      const lin = linearIn(f.base, v)
      if (lin && !sameAst(f.base, x)) return bin("/", call("ln", [call("abs", [f.base])]), num(lin.a))
    }
    return integrateComposite(node, v) ?? uSubstitution(node, v)
  }
  return uSubstitution(node, v)
}

function integrateComposite(node: AstNode, v: string): AstNode | null {
  if (node.type !== "call" || node.args.length !== 1) return null
  const u = node.args[0]
  const name = node.name.toLowerCase()
  const lin = linearIn(u, v)
  if (!lin) {
    // special argument forms in x directly
    if (name === "ln" && isIdent(u, v)) return bin("-", bin("*", ident(v), call("ln", [ident(v)])), ident(v))
    return null
  }
  const { a } = lin
  const div = (inner: AstNode) => (a === 1 ? inner : bin("/", inner, num(a)))
  switch (name) {
    case "exp":
      return div(call("exp", [u]))
    case "sin":
      return div(un("-", call("cos", [u])))
    case "cos":
      return div(call("sin", [u]))
    case "sinh":
      return div(call("cosh", [u]))
    case "cosh":
      return div(call("sinh", [u]))
    case "ln":
      if (a === 1 && isIdent(u, v)) return bin("-", bin("*", ident(v), call("ln", [ident(v)])), ident(v))
      return null
    default:
      return null
  }
}

/** 1/(a^2 + x^2), 1/sqrt(1 - x^2), 1/cos(u)^2 patterns and u-substitution. */
function uSubstitution(node: AstNode, v: string): AstNode | null {
  const x = ident(v)
  const t = factorize(node)
  // 1/cos(ax+b)^2 -> tan(ax+b)/a
  for (const f of t.factors.values()) {
    if (f.exp === -2 && f.base.type === "call" && f.base.name.toLowerCase() === "cos" && f.base.args.length === 1) {
      const lin = linearIn(f.base.args[0], v)
      if (lin && t.factors.size === 1) {
        const tanNode = call("tan", [f.base.args[0]])
        return t.coef === 1 && lin.a === 1
          ? tanNode
          : bin("/", t.coef === 1 ? tanNode : bin("*", num(t.coef), tanNode), num(lin.a))
      }
    }
  }
  if (t.factors.size === 1) {
    const [f] = t.factors.values()
    if (f.exp === -1 && t.coef === 1) {
      // 1/(a^2 + x^2) -> atan(x/a)/a
      if (f.base.type === "binary" && f.base.op === "+") {
        const [l, r] = [f.base.left, f.base.right]
        const xsq = (n: AstNode) => n.type === "binary" && n.op === "^" && isIdent(n.left, v) && isNum(n.right, 2)
        const constTerm = xsq(l) ? r : xsq(r) ? l : null
        if (constTerm && !dependsOn(constTerm, v)) {
          try {
            const a2 = constTerm.type === "number" ? constTerm.value : null
            if (a2 && a2 > 0) {
              const root = Math.sqrt(a2)
              const aNode: AstNode =
                Number.isInteger(root) && root * root === a2 ? num(root) : call("sqrt", [constTerm])
              return bin("/", call("atan", [bin("/", x, aNode)]), aNode)
            }
          } catch {
            /* fall through */
          }
        }
      }
      // 1/sqrt(1 - x^2) -> asin(x)
      if (f.base.type === "call" && f.base.name.toLowerCase() === "sqrt" && f.base.args.length === 1) {
        const inner = f.base.args[0]
        if (
          inner.type === "binary" &&
          inner.op === "-" &&
          isNum(inner.left, 1) &&
          inner.right.type === "binary" &&
          inner.right.op === "^" &&
          isIdent(inner.right.left, v) &&
          isNum(inner.right.right, 2)
        )
          return call("asin", [x])
      }
    }
  }
  // u-substitution: g'(x) * h(g(x)) — look for a composite factor whose inner
  // derivative matches the remaining factors up to a constant.
  const entries = [...t.factors.values()]
  for (let i = 0; i < entries.length; i++) {
    const comp = entries[i]
    if (comp.exp !== 1) continue
    const innerArg = compositeInner(comp.base)
    if (!innerArg) continue
    let du: AstNode
    try {
      du = simplifyAst(deriveRaw(innerArg, v))
    } catch {
      continue
    }
    const others = entries.filter((_, j) => j !== i)
    const restNode = buildTerm({ coef: t.coef, factors: new Map(others.map((o) => [key(o.base), o])) })
    if (!restNode) continue
    // restNode should be du up to a constant factor
    const ratio = constantRatio(restNode, du)
    if (ratio === null) continue
    // Pick a fresh substitution variable that does not collide with any parameter in comp.base or innerArg.
    let subName = "__u"
    let suffix = 1
    while (dependsOn(comp.base, subName) || dependsOn(innerArg, subName) || subName === v) {
      subName = `__u${suffix++}`
    }
    const uIdent = ident(subName)
    const hu = substitute(comp.base, innerArg, uIdent)
    const integrated = integrateInner(hu, subName)
    if (integrated === null) return null
    const back = substitute(integrated, uIdent, innerArg)
    return ratio === 1 ? back : bin("*", num(ratio), back)
  }
  return null
}

function compositeInner(n: AstNode): AstNode | null {
  if (n.type === "call" && n.args.length === 1) return n.args[0]
  if (n.type === "binary" && n.op === "^") return n.left
  return null
}

function substitute(node: AstNode, from: AstNode, to: AstNode): AstNode {
  if (sameAst(node, from)) return to
  if (node.type === "binary")
    return { ...node, left: substitute(node.left, from, to), right: substitute(node.right, from, to) }
  if (node.type === "unary") return { ...node, expr: substitute(node.expr, from, to) }
  if (node.type === "call") return { ...node, args: node.args.map((a) => substitute(a, from, to)) }
  return node
}

/** Returns c when a = c*b for constant c, else null. */
function constantRatio(a: AstNode, b: AstNode): number | null {
  if (sameAst(a, b)) return 1
  const ta = factorize(a)
  const tb = factorize(b)
  if (ta.factors.size !== tb.factors.size) return null
  for (const [k2, fa] of ta.factors) {
    const fb = tb.factors.get(k2)
    if (!fb || fb.exp !== fa.exp) return null
  }
  if (tb.coef === 0) return null
  const r = ta.coef / tb.coef
  return Number.isFinite(r) ? r : null
}

/** If node is linear in v returns {a, b} for a*v + b with a != 0, else null. */
function linearIn(node: AstNode, v: string): { a: number; b: number } | null {
  const dense = polynomialDense(node, v)
  if (!dense || dense.length !== 2 || dense[1] === 0) return null
  return { a: dense[1], b: dense[0] }
}

// ============================================================================
// Step-by-step symbolic calculus, solving, Taylor series, and limits
// ============================================================================

export interface SymbolicStep {
  expr: string
  note: string
}

export const fmt = formatSymbolicAst
const dOf = (n: AstNode, v: string) => `d/d${v}(${fmt(n)})`

/** Differentiate with pedagogical steps. Result matches differentiateAst exactly. */
export function differentiateWithSteps(node: AstNode, variable: string): { result: AstNode; steps: SymbolicStep[] } {
  const steps: SymbolicStep[] = [{ expr: dOf(node, variable), note: "Differentiate" }]
  const raw = deriveAnnotated(node, variable, steps, 0)
  const result = simplifyAst(raw)
  const rawStr = fmt(raw)
  const resultStr = fmt(result)
  if (steps.length === 1 || steps[steps.length - 1].expr !== rawStr)
    steps.push({ expr: rawStr, note: ruleName(node, variable) })
  if (resultStr !== steps[steps.length - 1].expr) steps.push({ expr: resultStr, note: "Simplify" })
  // Cap: keep first, the main rule steps, and simplify
  return { result, steps: steps.slice(0, 8) }
}

function ruleName(node: AstNode, v: string): string {
  if (node.type === "binary") {
    if (node.op === "+" || node.op === "-") return "Sum/difference rule"
    if (node.op === "*") {
      if (!dependsOn(node.left, v) || !dependsOn(node.right, v)) return "Constant multiple rule"
      return "Product rule"
    }
    if (node.op === "/") return "Quotient rule"
    if (node.op === "^") {
      if (!dependsOn(node.left, v) && dependsOn(node.right, v)) return "Exponential rule"
      if (dependsOn(node.left, v) && dependsOn(node.right, v)) return "Logarithmic differentiation"
      return "Power rule"
    }
  }
  if (node.type === "call") {
    const inner = node.args[0]
    if (inner && dependsOn(inner, v) && !(inner.type === "identifier" && inner.name === v)) return "Chain rule"
    return `${node.name} rule`
  }
  if (node.type === "identifier") return "Variable rule"
  return "Constant rule"
}

function deriveAnnotated(node: AstNode, v: string, steps: SymbolicStep[], depth: number): AstNode {
  const raw = deriveRaw(node, v)
  if (depth < 2 && dependsOn(node, v)) {
    const note = ruleName(node, v)
    const exprStr = fmt(lightClean(raw))
    if (steps[steps.length - 1].expr !== exprStr) steps.push({ expr: exprStr, note })
  }
  return raw
}

/** Cosmetic cleanup for intermediate steps: drop * 1, ^ 1, + 0 without full simplification. */
function lightClean(n: AstNode): AstNode {
  if (n.type === "binary") {
    const l = lightClean(n.left),
      r = lightClean(n.right)
    if (n.op === "*") {
      if (isNum(l, 1)) return r
      if (isNum(r, 1)) return l
      if (isNum(l, 0) || isNum(r, 0)) return num(0)
    }
    if (n.op === "+") {
      if (isNum(l, 0)) return r
      if (isNum(r, 0)) return l
    }
    if (n.op === "-") {
      if (isNum(r, 0)) return l
    }
    if (n.op === "^" && isNum(r, 1)) return l
    return { ...n, left: l, right: r }
  }
  if (n.type === "unary") return { ...n, expr: lightClean(n.expr) }
  if (n.type === "call") return { ...n, args: n.args.map(lightClean) }
  return n
}

/** Integrate with pedagogical steps; null when no closed form exists. */
export function integrateWithSteps(node: AstNode, variable: string): { result: AstNode; steps: SymbolicStep[] } | null {
  const result = integrateAst(node, variable)
  if (result === null) return null
  const x = variable
  const steps: SymbolicStep[] = [{ expr: `∫ ${fmt(node)} d${x}`, note: "Integrate" }]
  const terms = sumTerms(node)
  if (terms.length > 1)
    steps.push({
      expr: terms
        .map((t, idx) => `${idx === 0 ? (t.sign < 0 ? "-" : "") : t.sign < 0 ? " - " : " + "}∫ ${fmt(t.node)} d${x}`)
        .join(""),
      note: "Linearity: integrate term by term",
    })
  else {
    const note = integralRuleName(node, x)
    if (note) steps.push({ expr: fmt(result), note })
  }
  const finalStr = `${fmt(result)} + C`
  if (steps[steps.length - 1].expr !== finalStr && steps[steps.length - 1].expr !== fmt(result))
    steps.push({
      expr: fmt(result),
      note:
        steps.length > 1 && steps[steps.length - 1].note === "Linearity: integrate term by term"
          ? (integralRuleName(node, x) ?? "Apply integration rules")
          : "Integrate",
    })
  steps.push({ expr: finalStr, note: "Add the constant of integration" })
  // dedupe consecutive identical exprs
  const out: SymbolicStep[] = []
  for (const s of steps) if (!out.length || out[out.length - 1].expr !== s.expr) out.push(s)
  return { result, steps: out.slice(0, 8) }
}

function integralRuleName(node: AstNode, v: string): string | null {
  const simplified = simplifyAst(node)
  const t = factorize(simplified)
  for (const f of t.factors.values()) {
    if (!dependsOn(f.base, v)) continue
    if (f.base.type === "identifier" && Number.isInteger(f.exp))
      return f.exp === -1 ? "1/x integrates to ln(abs(x))" : "Power rule"
    if (f.base.type === "call") {
      const name = f.base.name.toLowerCase()
      if (["sin", "cos", "tan"].includes(name)) return "Trig rule"
      if (name === "exp") return "Exponential rule"
      if (name === "ln") return "Integration by parts"
      return "u-substitution"
    }
    if (f.base.type === "binary" && f.base.op === "+") return "u-substitution"
    if (dependsOn(f.base, v)) return "u-substitution"
  }
  return null
}
