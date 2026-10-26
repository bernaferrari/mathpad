/**
 * Display formatting for engine results, plus student-friendly error copy.
 * Pure functions — shared by the editor decorations, exports and tests.
 */
import { codeMask } from "../math/source"
import type { EvaluationResult } from "@/lib/calculator"
import { formatDecimal, listSeparator } from "./locale"

const SUPERSCRIPT: Record<string, string> = {
  "-": "⁻", "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴",
  "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
}

/** Round away float noise (0.1 + 0.2, sin(pi)) and normalize -0. */
export function cleanNumber(n: number): number {
  if (!Number.isFinite(n)) return n
  // Relative rounding only: tiny constants (Planck's h) must survive.
  const r = Number.isSafeInteger(n) ? n : Number(n.toPrecision(12))
  return Object.is(r, -0) ? 0 : r
}

/** 5600 → "5,600", 1.5e20 → "1.5 × 10²⁰", Infinity → "∞". */
export function formatNumber(n: number): string {
  if (Number.isNaN(n)) return "undefined"
  if (n === Infinity) return "∞"
  if (n === -Infinity) return "−∞"
  const v = cleanNumber(n)
  const abs = Math.abs(v)
  if (Number.isSafeInteger(v)) return formatDecimal(v, 0)
  if (abs !== 0 && (abs >= 1e15 || abs < 1e-6)) {
    const [mantissa, exp] = v.toExponential(6).split("e")
    const m = formatDecimal(Number(mantissa))
    const e = String(Number(exp)).replace(/./g, (c) => SUPERSCRIPT[c] ?? c)
    return `${m} × 10${e}`
  }
  // Students read answers, not floats: 4 decimals for everyday sizes,
  // 4 significant digits for small values (0.0001234).
  const shown = abs >= 0.01 ? Number(v.toFixed(4)) : Number(v.toPrecision(4))
  return formatDecimal(shown)
}

const UNIT_LABELS: Record<string, string> = {
  usd: "USD", eur: "EUR", gbp: "GBP", jpy: "JPY", brl: "BRL",
  c: "°C", f: "°F", C: "°C", F: "°F", celsius: "°C", fahrenheit: "°F",
}

export function formatUnit(unit: string | undefined): string {
  if (!unit) return ""
  return Object.hasOwn(UNIT_LABELS, unit) ? UNIT_LABELS[unit] : Object.hasOwn(UNIT_LABELS, unit.toLowerCase()) ? UNIT_LABELS[unit.toLowerCase()] : unit
}

function formatAmount(value: number, unit?: string): string {
  if (unit && /^(usd|eur|gbp|brl|jpy)$/i.test(unit)) {
    const digits = unit.toLowerCase() === "jpy" ? 0 : 2
    return formatDecimal(value, digits, digits)
  }
  return formatNumber(value)
}

function isObj(v: unknown): v is Record<string, any> {
  return typeof v === "object" && v !== null
}

/** Format any engine value (recursively for arrays). */
export function formatValue(value: unknown, unit?: string): string {
  return renderValue(value, unit, {items: 0}, 0)
}

function renderValue(value: unknown, unit: string | undefined, budget: {items: number}, depth: number): string {
  if (++budget.items > 128 || depth > 8) return "…"
  const child = (item: unknown) => renderValue(item, undefined, budget, depth+1)
  if (typeof value === "number") {
    const u = formatUnit(unit)
    return u ? `${formatAmount(value, unit)} ${u}` : formatNumber(value)
  }
  if (typeof value === "boolean") return value ? "true" : "false"
  if (typeof value === "string") return value.length > 500 ? value.slice(0,497) + "…" : value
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
    if (value.length > 0 && value.every(Array.isArray)) {
      // A column vector reads better as a transposed row: [1, 2, 3]ᵀ
      if (value.every((row) => row.length === 1)) return `${child(value.map((row) => row[0]))}ᵀ`
      return `[${value.map((row) => child(row)).join(sep)}]`
    }
    const shown = value.slice(0, 8).map((v) => child(v))
    return `[${shown.join(sep)}${value.length > 8 ? `${sep}… ${value.length} items` : ""}]`
  }
  if (isObj(value)) {
    if (value.__custom_type === "display") return String(value.text)
    if (value.__custom_type === "quantity") {
      return `${formatAmount(value.val, value.unit)} ${formatUnit(value.unit)}`.trim()
    }
    if (value.__custom_type === "complex") {
      const re = cleanNumber(value.re)
      const im = cleanNumber(value.im)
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
    const entries = Object.entries(value)
      .filter(([, v]) => typeof v !== "function")
      .slice(0, 6)
    return `{ ${entries.map(([k, v]) => `${k}: ${child(v)}`).join(listSeparator())} }`
  }
  return String(value)
}

export function formatResult(result: EvaluationResult): string {
  if (result.type === "plot") return "graph"
  // A list of records is a table; a list of lists is a matrix and shows its values.
  if (result.type === "table" && Array.isArray(result.value) && !result.value.every(Array.isArray)) {
    return `table · ${result.value.length} rows`
  }
  return formatValue(result.value, result.unit)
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

export interface FriendlyError {
  title: string
  hint?: string
}

/** Turn engine error messages into something a student can act on. */
export function friendlyError(message: string): FriendlyError {
  const msg = message.replace(/^Error:\s*/i, "").trim()
  let m: RegExpMatchArray | null
  if ((m = msg.match(/^Undefined variable: (.+)$/))) {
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
