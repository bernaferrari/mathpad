/**
 * Display formatting for engine results, plus student-friendly error copy.
 * Pure functions — shared by the editor decorations, exports and tests.
 */
import { codeMask, topLevelArgs } from "../math/source"
import type { ExactIntegers, ExactValue } from "../math/exact-value"
import { exactEntryAt } from "../math/exact-collections"
import { localizeNumberText } from "./locale"
import { isWideInteger } from "../math/exact-scalar"
import type { EvaluationResult } from "@/lib/calculator"
import type { Complex, Quantity } from "../math/types"
import { fractionEqualsDecimal } from "../math/rational"
import { formatDecimal, getNumberStyle, listSeparator } from "./locale"

const SUPERSCRIPT: Record<string, string> = {
  "-": "⁻",
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
}

/** Round away float noise (0.1 + 0.2, sin(pi)) and normalize -0. */
export function cleanNumber(n: number): number {
  if (!Number.isFinite(n)) return n
  // Relative rounding only: tiny constants (Planck's h) must survive.
  const r = Number.isSafeInteger(n) ? n : Number(n.toPrecision(12))
  return Object.is(r, -0) ? 0 : r
}

/** 5600 → "5,600", 1.5e20 → "1.5 × 10²⁰", Infinity → "∞". */
export function formatNumber(n: number, useGrouping = true): string {
  if (Number.isNaN(n)) return "undefined"
  if (n === Infinity) return "∞"
  if (n === -Infinity) return "−∞"
  const v = cleanNumber(n)
  const abs = Math.abs(v)
  const distinguishInteger = (rounded: number) => {
    if (Number.isInteger(n) || !Number.isInteger(rounded)) return null
    for (let digits = 5; digits <= 17; digits++) {
      if (!Number.isInteger(Number(n.toPrecision(digits)))) return formatSignificant(n, digits, useGrouping)
    }
    return null
  }
  // v already agrees with n to 12 significant digits: anything finer is float
  // noise (inv([[1,2],[3,4]]) gives −1.9999999999999996), never a distinct value.
  if (Number.isSafeInteger(v)) return formatDecimal(v, 0, 0, useGrouping)
  if (abs !== 0 && (abs >= 1e15 || abs < 1e-6)) {
    const [mantissa, exp] = v.toExponential(6).split("e")
    const m = formatDecimal(Number(mantissa))
    const e = String(Number(exp)).replace(/./g, (c) => SUPERSCRIPT[c] ?? c)
    return `${m} × 10${e}`
  }
  // Students read answers, not floats: 4 decimals for everyday sizes,
  // 4 significant digits for small values (0.0001234).
  const shown = abs >= 0.01 ? Number(v.toFixed(4)) : Number(v.toPrecision(4))
  return distinguishInteger(shown) ?? formatDecimal(shown, 10, 0, useGrouping)
}

/** Extra precision is used only when ordinary formatting merges distinct list values. */
function formatSignificant(n: number, precision: number, useGrouping = true): string {
  const abs = Math.abs(n)
  const decimals = Math.max(0, precision - 1 - Math.floor(Math.log10(abs || 1)))
  if (abs !== 0 && (abs >= 1e15 || abs < 1e-6 || decimals > 20)) {
    const [mantissa, exponent] = n.toExponential(precision - 1).split("e")
    const shownExponent = String(Number(exponent)).replace(/./g, (c) => SUPERSCRIPT[c] ?? c)
    return `${formatDecimal(Number(mantissa), precision - 1)} × 10${shownExponent}`
  }
  return formatDecimal(n, decimals, 0, useGrouping)
}

function distinguishNumbers(values: unknown[], displayed: string[], tick: () => void = () => {}): void {
  const groups = new Map<string, number[]>()
  values.forEach((value, index) => {
    tick()
    if (displayed[index] === "…" || typeof value !== "number" || !Number.isFinite(value)) return
    const group = groups.get(displayed[index]) ?? []
    group.push(index)
    groups.set(displayed[index], group)
  })
  for (const group of groups.values()) {
    const originals = group.map((index) => values[index] as number)
    if (new Set(originals).size < 2) continue
    for (let precision = 5; precision <= 17; precision++) {
      // Don't display a non-integer as an exact-looking integer when this
      // extra precision is needed to distinguish it from a nearby result.
      if (originals.some((n) => !Number.isInteger(n) && Number.isInteger(Number(n.toPrecision(precision))))) continue
      const candidates = originals.map((n) => {
        tick()
        return formatSignificant(n, precision)
      })
      if (new Set(candidates).size !== new Set(originals).size) continue
      group.forEach((index, i) => {
        displayed[index] = candidates[i]
      })
      break
    }
  }
}

const UNIT_LABELS: Record<string, string> = {
  usd: "USD",
  eur: "EUR",
  gbp: "GBP",
  jpy: "JPY",
  brl: "BRL",
  deltaC: "Δ°C",
  deltaF: "Δ°F",
  deltaK: "ΔK",
  c: "°C",
  f: "°F",
  C: "°C",
  F: "°F",
  celsius: "°C",
  fahrenheit: "°F",
}

export function formatUnit(unit: string | undefined): string {
  if (!unit) return ""
  if (Object.hasOwn(UNIT_LABELS, unit)) return UNIT_LABELS[unit]
  if (Object.hasOwn(UNIT_LABELS, unit.toLowerCase())) return UNIT_LABELS[unit.toLowerCase()]
  // Compound dimensional units display ohm as Ω and unicode power suffixes.
  return unit
    .replace(/\bohm\b/g, "Ω")
    .replace(/\^(-?\d+)/g, (_m, digits) => String(digits).replace(/./g, (ch) => SUPERSCRIPTS[ch] ?? ch))
}

const SUPERSCRIPTS: Record<string, string> = {
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
  "-": "⁻",
}

export function formatAmount(value: number, unit?: string, useGrouping = true): string {
  if (unit && /^(usd|eur|gbp|brl|jpy)$/i.test(unit)) {
    const digits = unit.toLowerCase() === "jpy" ? 0 : 2
    return formatDecimal(value, digits, digits, useGrouping)
  }
  return formatNumber(value, useGrouping)
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null
}

/** Format any engine value (recursively for arrays). */
export function formatValue(value: unknown, unit?: string): string {
  return renderValue(value, unit, { items: 0, characters: 0, work: 0 }, 0)
}

export function formatValueForCopy(value: unknown, integers?: ExactIntegers): string {
  return renderValue(
    value,
    undefined,
    { items: 0, characters: 0, work: 0, deadline: performance.now() + 1000, source: true },
    0,
    integers,
  )
}

interface RenderBudget {
  items: number
  characters: number
  work: number
  deadline?: number
  source?: true
}

function tick(budget: RenderBudget) {
  budget.work++
  if (budget.deadline !== undefined && budget.work % 128 === 0 && performance.now() > budget.deadline)
    throw new Error("Export took too long. Split the notebook into smaller parts and try again.")
}

function renderValue(
  value: unknown,
  unit: string | undefined,
  budget: RenderBudget,
  depth: number,
  exact?: string | ExactIntegers,
): string {
  const complete = budget.deadline !== undefined
  tick(budget)
  if (++budget.items > (complete ? 100_000 : 128) || depth > (complete ? 100 : 8)) {
    if (complete) throw new Error("The answer is too large or deeply nested to export in full.")
    return "…"
  }
  const child = (item: unknown, entry?: string | ExactIntegers) =>
    renderValue(item, undefined, budget, depth + 1, entry)
  const digits = typeof exact === "string" ? exact : isWideInteger(value) ? value.digits : undefined
  if (digits !== undefined) return budget.source ? digits : formatDecimal(BigInt(digits), 0)
  if (typeof value === "number") {
    if (budget.source && Number.isFinite(value)) return localizeNumberText(String(value))
    const u = formatUnit(unit)
    return u ? `${formatAmount(value, unit)} ${u}` : formatNumber(value)
  }
  if (typeof value === "boolean") return value ? "true" : "false"
  if (typeof value === "string") {
    const text = budget.source && depth > 0 ? JSON.stringify(value) : value
    if (complete && (budget.characters += text.length) > 4_000_000)
      throw new Error("Export is too large. Split the notebook into smaller parts and try again.")
    return !complete && text.length > 500 ? text.slice(0, 497) + "…" : text
  }
  if (value instanceof Date) {
    return value.toLocaleDateString("en-US", {
      weekday: "short",
      year: "numeric",
      month: "short",
      day: "numeric",
    })
  }
  if (value === null || value === undefined) return "—"
  if (Array.isArray(value)) {
    const sep = listSeparator()
    const entry = (index: number) => (typeof exact === "object" ? exact[index] : undefined)
    if (budget.source) {
      return `[${value
        .map((item, i) => {
          const rational = exactEntryAt(value, i)
          if (
            rational &&
            rational.denominator !== 1n &&
            (typeof item !== "number" ||
              !fractionEqualsDecimal([String(rational.numerator), String(rational.denominator)], String(item)))
          ) {
            tick(budget)
            return `(${rational.numerator}/${rational.denominator})`
          }
          return child(item, entry(i) ?? (rational?.denominator === 1n ? String(rational.numerator) : undefined))
        })
        .join(sep)}]`
    }
    if (value.length > 0 && value.every(Array.isArray)) {
      const rows = complete ? value : value.slice(0, 8)
      // A column vector reads better as a transposed row: [1, 2, 3]ᵀ
      if (value.every((row) => row.length === 1)) {
        const column: ExactIntegers = {}
        rows.forEach((_, i) => {
          const row = entry(i)
          if (typeof row === "object" && row[0] !== undefined) column[i] = row[0]
        })
        return `${child(
          rows.map((row) => row[0]),
          column,
        )}ᵀ${rows.length < value.length ? ` (${value.length} rows)` : ""}`
      }
      return `[${rows.map((row, i) => child(row, entry(i))).join(sep)}${rows.length < value.length ? `${sep}… ${value.length} rows` : ""}]`
    }
    const entries = complete ? value : value.slice(0, 8)
    const shown = entries.map((v, i) => child(v, entry(i)))
    distinguishNumbers(
      entries.map((v, i) => (entry(i) === undefined ? v : undefined)),
      shown,
      complete ? () => tick(budget) : undefined,
    )
    return `[${shown.join(sep)}${entries.length < value.length ? `${sep}… ${value.length} items` : ""}]`
  }
  if (isObj(value)) {
    if (value.__custom_type === "display") return String(value.text)
    if (value.__custom_type === "quantity") {
      const { val, unit } = value as unknown as Quantity
      if (budget.source) return `${localizeNumberText(String(val))} ${unit}`
      return `${formatAmount(val, unit)} ${formatUnit(unit)}`.trim()
    }
    if (value.__custom_type === "complex") {
      const { re: real, im: imaginary } = value as unknown as Complex
      if (budget.source) return `(${child(real)} + (${child(imaginary)}) * i)`
      const re = cleanNumber(real)
      const im = cleanNumber(imaginary)
      if (im === 0) return formatNumber(re)
      const imPart = `${Math.abs(im) === 1 ? "" : formatNumber(Math.abs(im))}i`
      if (re === 0) return im < 0 ? `−${imPart}` : imPart
      return `${formatNumber(re)} ${im < 0 ? "−" : "+"} ${imPart}`
    }
    if (value.__custom_type === "plot") return "graph"
    if (typeof value.toString === "function" && value.toString !== Object.prototype.toString) {
      return String(value)
    }
    // Results like linreg's carry helper functions; show only the values.
    const allEntries = Object.entries(value).filter(([, v]) => typeof v !== "function")
    const entries = complete ? allEntries : allEntries.slice(0, 6)
    if (complete)
      for (const [key] of entries) {
        budget.characters += key.length
        if (budget.characters > 4_000_000)
          throw new Error("Export is too large. Split the notebook into smaller parts and try again.")
      }
    return `{ ${entries.map(([k, v]) => `${k}: ${child(v)}`).join(listSeparator())} }`
  }
  return String(value)
}

export function formatResult(result: EvaluationResult): string {
  if (result.exactInteger !== undefined) return formatDecimal(BigInt(result.exactInteger), 0)
  if (result.type === "plot") return "graph"
  // A list of records is a table; a list of lists is a matrix and shows its values.
  if (result.type === "table" && Array.isArray(result.value) && !result.value.every(Array.isArray)) {
    return `table · ${result.value.length} rows`
  }
  return renderValue(result.value, result.unit, { items: 0, characters: 0, work: 0 }, 0, result.exactIntegers)
}

/**
 * Does the expression end in a comparison (`a == b`, `x > 3`)? The engine
 * answers those with 1/0; the notebook shows true/false.
 */
export function isComparison(expr: string): boolean {
  let depth = 0
  const s = codeMask(expr).replace(/=>/g, "  ")
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if ("([{".includes(c)) depth++
    else if (")]}".includes(c)) depth--
    else if (depth === 0 && (c === "<" || c === ">")) return true
    else if (depth === 0 && (c === "=" || c === "!") && s[i + 1] === "=") return true
  }
  return false
}

/** The same answer text is used for on-screen results and exported notebooks. */
function formatAnswerValue(
  expression: string,
  result: EvaluationResult,
  options: { complete?: boolean; deadline?: number } = {},
): string {
  const asked = expression.replace(/^\s*[a-zA-Z_]\w*\s*=(?!=)/, "")
  if (isComparison(asked) && (result.value === 0 || result.value === 1 || typeof result.value === "boolean"))
    return result.value ? "true" : "false"
  if (!options.complete || result.exactInteger !== undefined) return formatResult(result)
  if (result.type === "dataframe") return `${formatResult(result)} (table contents omitted)`
  if (result.type === "plot") return "graph (visualization omitted)"
  return renderValue(
    result.value,
    result.unit,
    { items: 0, characters: 0, work: 0, deadline: options.deadline ?? performance.now() + 1000 },
    0,
    result.exactIntegers,
  )
}

/** Read the number as printed, including locale grouping and scientific exponents. */
function answerDecimal(shown: string): string {
  const ungrouped = shown.replace(/[\s\u061c\u200e\u200f]/g, "").replace("−", "-")
  const decimal = getNumberStyle().decimal === "," ? ungrouped.replace(",", ".") : ungrouped.replace(/,/g, "")
  return decimal.replace(
    /×10([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)$/,
    (_, exponent: string) =>
      "e" + exponent.replace(/./g, (digit) => (digit === "⁻" ? "-" : String("⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(digit)))),
  )
}

export function isExactDecimal(shown: string, exact: ExactValue): boolean {
  return exact.kind === "fraction" && fractionEqualsDecimal(exact.fraction, answerDecimal(shown))
}

/** Compare a displayed number, including its locale and exponent, with the underlying value. */
export function isRoundedNumber(n: number, shown: string): boolean {
  return Number.isFinite(n) && Number(answerDecimal(shown)) !== cleanNumber(n)
}

function roundedComponents(value: unknown): boolean {
  if (!isObj(value)) return false
  if (value.__custom_type === "complex")
    return [value.re, value.im].some((n) => typeof n === "number" && isRoundedNumber(n, formatNumber(n)))
  if (value.__custom_type === "quantity" && typeof value.val === "number" && typeof value.unit === "string")
    return isRoundedNumber(value.val, formatAmount(value.val, value.unit))
  return false
}

export type AnswerPrecision = "numerical-search" | "approximate" | "unqualified"

export function answerPrecision(value: string, result: EvaluationResult): AnswerPrecision {
  if (value === "true" || value === "false") return "unqualified"
  if (result.approximate || result.isolation?.exact.includes(false)) return "approximate"
  if (result.method === "numerical-search") return "numerical-search"
  if (result.exactInteger !== undefined) return "unqualified"
  if (result.exact !== undefined) return isExactDecimal(value, result.exact) ? "unqualified" : "approximate"
  if (result.precision !== undefined && result.value !== 0) return "approximate"
  if (roundedComponents(result.value)) return "approximate"
  const n = result.value
  if (typeof n === "number" && isRoundedNumber(n, result.unit ? formatAmount(n, result.unit) : value))
    return "approximate"
  return "unqualified"
}

export function formatAnswerDetails(
  expression: string,
  result: EvaluationResult,
  options: { complete?: boolean; deadline?: number } = {},
) {
  const raw = formatAnswerValue(expression, result, options)
  const rawPrecision = answerPrecision(raw, result)
  const notice = result.notice ?? (rawPrecision === "numerical-search" ? "Numerical search" : undefined)
  const solved = solvedFor(expression, raw, result)
  // A solution carries its own = or ≈ per root, so the chip adds none.
  const value = solved
    ? solved.roots.map((root) => `${solved.name} ${root.rounded ? "≈" : "="} ${root.text}`).join(listSeparator())
    : raw
  const precision: AnswerPrecision = solved ? "unqualified" : rawPrecision
  return { value, precision, notice, solved, text: notice ? `${value} · ${notice}` : value }
}

const CONSTANTS = new Set(["pi", "e", "i", "tau", "phi", "inf", "infinity"])

/**
 * `solve(x^2 - 4 = 0, x)` answers `x = −2, x = 2` — how the solution is
 * written on paper, not a bracketed list. Rounded roots read `x ≈ 1.4142`.
 * Null when the line isn't a one-variable solve or the roots aren't plain.
 */
export interface Solved {
  name: string
  roots: { text: string; rounded: boolean }[]
}

/**
 * Result kinds that can be roots: numbers, complex numbers, quantities, lists of
 * them, and symbolic solutions (`t = (v - u) / a` arrives as a string). Errors such
 * as "No real solutions" are never written as `x = …`.
 */
const ROOT_TYPES = new Set<EvaluationResult["type"]>(["number", "complex", "quantity", "array", "string"])

function isRoot(value: unknown): boolean {
  if (typeof value === "number") return Number.isFinite(value)
  if (typeof value === "string") return value.trim() !== ""
  return isObj(value) && (value.__custom_type === "complex" || value.__custom_type === "quantity")
}

function solvedFor(expression: string, shown: string, result: EvaluationResult): Solved | null {
  if (!ROOT_TYPES.has(result.type)) return null
  const call = expression
    .replace(/\s*=>\s*$/, "")
    .replace(/^\s*[a-zA-Z_]\w*\s*=(?!=)/, "")
    .trim()
    .match(/^solve\s*\(([\s\S]*)\)$/)
  if (!call && !result.equationVariable) return null
  const args = call ? topLevelArgs(call[1]) : []
  if (call && (!args[0] || args[0].startsWith("[") || /[<>≤≥]/.test(args[0]))) return null
  let name = result.equationVariable ?? result.isolation?.variable ?? args[1]?.replace(/^(["'])(.*)\1$/, "$2")
  if (name === undefined) {
    const names = new Set<string>()
    const equation = args[0].replace(/^["']|["']$/g, "")
    for (const m of equation.matchAll(/[a-zA-Z_]\w*\b(?!\s*\()/g)) {
      if (!CONSTANTS.has(m[0])) names.add(m[0])
    }
    if (names.size !== 1) return null
    name = [...names][0]
  }
  if (!/^[a-zA-Z_]\w*$/.test(name)) return null

  const roots: unknown[] = Array.isArray(result.value) ? result.value : [result.value]
  if (!roots.length || !roots.every(isRoot)) return null
  let printed: string[]
  if (Array.isArray(result.value)) {
    if (!shown.startsWith("[") || !shown.endsWith("]")) return null
    printed = shown.slice(1, -1).split(listSeparator())
  } else printed = [shown]
  if (printed.length !== roots.length || printed.some((p) => !p || p.includes("…") || p.includes("="))) return null
  return {
    name,
    roots: printed.map((text, i) => {
      const root = roots[i]
      return {
        text,
        rounded:
          result.method === "numerical-search" ||
          roundedComponents(root) ||
          (typeof root === "number" &&
            (result.isolation?.exact[i] === false ||
              Number(answerDecimal(text)) !== (result.isolation ? root : cleanNumber(root)))),
      }
    }),
  }
}

export function formatAnswer(
  expression: string,
  result: EvaluationResult,
  options: { complete?: boolean; deadline?: number } = {},
): string {
  return formatAnswerDetails(expression, result, options).text
}

export interface FriendlyError {
  title: string
  hint?: string
}

const PROSE = new Set(
  "a an and are as at be but by can did do does for from has have how is it its my not of on or our so than that the their then there these they this to was we were what when where which who why will with you your".split(
    " ",
  ),
)

/** Offering to define `is = 5` helps nobody. Single letters are always symbols. */
export function isProseWord(name: string): boolean {
  return name.length > 1 && PROSE.has(name.toLowerCase())
}

/** Turn engine error messages into something a student can act on. */
export function friendlyError(message: string): FriendlyError {
  const msg = message.replace(/^Error:\s*/i, "").trim()
  let m: RegExpMatchArray | null
  if ((m = msg.match(/^Undefined variable: (.+)$/))) {
    if (isProseWord(m[1]))
      return { title: `“${m[1]}” isn’t math MathPad knows`, hint: "For a note, start the line with //" }
    return {
      title: `“${m[1]}” isn’t defined yet`,
      hint: `Give it a value on a line above, like ${m[1]} = 5`,
    }
  }
  if ((m = msg.match(/^Unknown function: (.+)$/))) {
    return {
      title: `There’s no function called “${m[1]}”`,
      hint: "Check the spelling, or define it: f(x) = x^2",
    }
  }
  if ((m = msg.match(/^Unknown unit: (.+)$/))) {
    return {
      title: `MathPad doesn’t know the unit “${m[1]}”`,
      hint: "Try m, km, mi, ft, in, kg, g, lb, s, min, hr, day, C, F",
    }
  }
  if ((m = msg.match(/^Cannot convert (.+) to (.+)$/))) {
    return {
      title: `Can’t convert ${m[1]} to ${m[2]}`,
      hint: "Those units measure different things",
    }
  }
  if (/division by zero/i.test(msg)) {
    return { title: "Can’t divide by zero", hint: "Check the denominator" }
  }
  if (/^Unexpected token/i.test(msg)) {
    return {
      title: "MathPad couldn’t read this line",
      hint: "Look for a missing bracket or operator",
    }
  }
  if (/limit exceeded|stack overflow/i.test(msg)) {
    return {
      title: "That took too long to compute",
      hint: "Is a function calling itself forever?",
    }
  }
  // Engine messages are already specific; "problem — advice" splits into title + hint.
  const dash = msg.indexOf(" — ")
  if (dash > 0) return { title: msg.slice(0, dash), hint: capitalize(msg.slice(dash + 3)) }
  return { title: msg || "Something’s off on this line" }
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
