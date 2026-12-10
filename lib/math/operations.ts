import type { Complex, Quantity } from "./types"
import { ExecutionLimitError } from "./limits"
import { assertFiniteValue as checkFinite } from "./values"
import {
  resolveUnit,
  unitKey,
  convertTemperature,
  convertValue,
  TIME_CALENDAR_UNITS,
  multiplyDims,
  divideDims,
  powerDims,
  dimSignature,
  isDimensionless,
  canonicalUnitForDims,
  formatUnitPower,
  type UnitInfo,
} from "./units"
import { LinearAlgebra } from "../matrix"

// Helpers
/** A tagged engine object such as a complex number, quantity or plot. */
export function customType(v: unknown): string | undefined {
  if (!v || typeof v !== "object" || !("__custom_type" in v)) return
  return typeof v.__custom_type === "string" ? v.__custom_type : undefined
}

export function isComplex(v: unknown): v is Complex {
  return customType(v) === "complex"
}
export function complex(re: number, im: number = 0): Complex {
  return { re, im, __custom_type: "complex" }
}
export function isQuantity(v: unknown): v is Quantity {
  return customType(v) === "quantity"
}
export function quantity(val: number, unit: string): Quantity {
  return { val, unit, __custom_type: "quantity" }
}

/** Short human description of a value for error messages. */
export function describe(v: unknown): string {
  if (typeof v === "string") return `text "${v.length > 20 ? v.slice(0, 20) + "…" : v}"`
  if (isQuantity(v)) return `${v.val} ${v.unit}`
  if (v instanceof Date) return "a date"
  if (Array.isArray(v)) return "a list"
  if (v === null || v === undefined) return "nothing"
  if (typeof v === "function") return "a function"
  if (typeof v === "object") return "an object"
  return String(v)
}

/** Coerce to a plain real number or throw a clear error. */
export function toNum(v: unknown, where: string): number {
  if (typeof v === "number") return v
  if (typeof v === "boolean") return v ? 1 : 0
  if (isQuantity(v)) {
    const info = resolveUnit(v.unit)
    if (info?.type === "angle") return v.val * info.factor // → radians
    throw new Error(`${where} needs a plain number, not ${describe(v)}`)
  }
  if (isComplex(v)) {
    if (v.im === 0) return v.re
    throw new Error(`${where} doesn't support complex numbers`)
  }
  throw new Error(`${where} needs a number, not ${describe(v)}`)
}

const OPERATOR_WORDS: Record<string, string> = {
  "+": "add",
  "-": "subtract",
  "*": "multiply",
  "/": "divide",
}

function ensureSameDimension(op: string, l: Quantity, r: Quantity, li: UnitInfo, ri: UnitInfo) {
  if (li.type !== ri.type) {
    const verb = OPERATOR_WORDS[op] ?? "compare"
    throw new Error(`Can't ${verb} ${l.unit} and ${r.unit} — they measure different things`)
  }
}

const COMPARISON_OPS = new Set([">", "<", ">=", "<=", "==", "!="])

/**
 * Compare numerical results to about 12 significant digits. Wholly rational
 * scalar expressions compare exactly before reaching this fallback.
 */
export function nearlyEqual(l: number, r: number): boolean {
  if (l === r) return true
  if (!Number.isFinite(l) || !Number.isFinite(r)) return false
  return Math.abs(l - r) <= 1e-12 * Math.max(Math.abs(l), Math.abs(r))
}

function compareNumbers(op: string, l: number, r: number, approximate = true): number {
  const equal = approximate ? nearlyEqual(l, r) : l === r
  switch (op) {
    case ">":
      return l > r && !equal ? 1 : 0
    case "<":
      return l < r && !equal ? 1 : 0
    case ">=":
      return l >= r || equal ? 1 : 0
    case "<=":
      return l <= r || equal ? 1 : 0
    case "==":
      return equal ? 1 : 0
    case "!=":
      return equal ? 0 : 1
  }
  return 0
}

/** Numerator/denominator unit names of a compound unit (km/hr, mph). */
function compoundParts(unit: string): [string, string] | null {
  const key = unitKey(unit) ?? unit
  if (key === "mph") return ["mi", "hr"]
  if (key === "knot") return ["nmi", "hr"]
  if (key.includes("/")) {
    const pieces = key.split("/")
    if (pieces.length !== 2) return null
    return [pieces[0].trim(), pieces[1].trim()]
  }
  return null
}

/** Single-symbol named SI derived units — those win over written compound forms. */
const DERIVED_SYMBOLS = new Set(["N", "J", "W", "Pa", "Hz", "ohm", "V", "coulomb", "farad", "tesla"])
function isDerivedSymbol(unit: string): boolean {
  return DERIVED_SYMBOLS.has(unit)
}

/** Aggregates select the actual extremum even within expression equality's tolerance. */
export function strictNumericCompare(op: "<" | ">", left: unknown, right: unknown): boolean {
  if (isQuantity(left) || isQuantity(right)) return Boolean(quantityBinary(op, left, right, false))
  return Boolean(compareNumbers(op, toNum(left, op), toNum(right, op), false))
}

function quantityBinary(op: string, left: unknown, right: unknown, approximate = true): unknown {
  // Quantity with a plain number
  if (!isQuantity(left) || !isQuantity(right)) {
    const qv = (isQuantity(left) ? left : right) as Quantity
    const other = isQuantity(left) ? right : left
    const n = toNum(other, `${describe(qv)} ${op}`)
    const qLeft = isQuantity(left)
    switch (op) {
      case "+":
      case "-":
        // Soulver semantics: a bare number adopts the unit (5 km + 3 = 8 km)
        return quantity(evalReal(op, qLeft ? qv.val : n, qLeft ? n : qv.val), qv.unit)
      case "*":
        return quantity(qv.val * n, qv.unit)
      case "/": {
        if (qLeft) {
          if (n === 0) throw new Error("Division by zero")
          return quantity(qv.val / n, qv.unit)
        }
        // number / quantity: the reciprocal dimension (1 / 0.5 s → 2 Hz)
        const qi = resolveUnit(qv.unit)
        if (!qi) throw new Error(`Unknown unit: ${qv.unit}`)
        if (qi.type === "temperature" && qi.base !== "K") throw new Error(`Can't divide a number by a temperature`)
        if (qv.val === 0) throw new Error("Division by zero")
        const dims = powerDims(qi.dims, -1)
        if (!dims) throw new Error(`Can't divide a number by ${qv.unit}`)
        return quantity(n / (qv.val * qi.factor), canonicalUnitForDims(dims) || qv.unit)
      }
      case "^": {
        if (!qLeft) throw new Error(`Can't use "${op}" with ${describe(qv)}`)
        if (n === 0) return 1
        if (n === 1) return qv
        if (!Number.isFinite(n)) throw new Error(`The power must be a finite number`)
        const qi = resolveUnit(qv.unit)
        if (!qi) throw new Error(`Unknown unit: ${qv.unit}`)
        if (qi.type === "temperature" && qi.base !== "K") throw new Error(`Powers of temperatures aren't meaningful`)
        const outDims = powerDims(qi.dims, n)
        if (!outDims)
          throw new Error(
            `${qv.unit}^${n} isn't a whole-unit power — only powers giving whole-number dimensions are supported`,
          )
        if (isDimensionless(outDims)) return (qv.val * qi.factor) ** n
        // A simple unit keeps its own name: (5 m)^2 → 25 m^2, (10 cm)^2 → 100 cm^2
        if (!/[/^*·]/.test(qv.unit) && Number.isInteger(n)) return quantity(qv.val ** n, formatUnitPower(qv.unit, n))
        return quantity((qv.val * qi.factor) ** n, canonicalUnitForDims(outDims))
      }
      case "%":
      case "mod":
        if (!qLeft) break
        return quantity(evalReal(op, qv.val, n), qv.unit)
      default:
        if (op === "==") return 0
        if (op === "!=") return 1
        if (COMPARISON_OPS.has(op)) throw new Error(`Cannot compare ${qv.unit} with a plain number`)
    }
    throw new Error(`Can't use "${op}" with ${describe(qv)}`)
  }

  const l = left as Quantity
  const r = right as Quantity
  const li = resolveUnit(l.unit)
  const ri = resolveUnit(r.unit)
  if (!li) throw new Error(`Unknown unit: ${l.unit}`)
  if (!ri) throw new Error(`Unknown unit: ${r.unit}`)

  if (op === "+" || op === "-") {
    if (li.type === "temperature" && ri.type === "temperature difference") {
      const difference = convertValue(r.val, r.unit, `delta${li.base}`)
      return quantity(op === "+" ? l.val + difference : l.val - difference, l.unit)
    }
    if (op === "+" && li.type === "temperature difference" && ri.type === "temperature")
      return quantityBinary(op, r, l, approximate)
  }

  if (op === "+" || op === "-" || COMPARISON_OPS.has(op)) {
    ensureSameDimension(op, l, r, li, ri)
    let rVal: number
    if (li.type === "temperature") {
      if (li.base !== ri.base && op === "+")
        throw new Error(
          `Adding temperatures in different scales (${l.unit}, ${r.unit}) is ambiguous — convert first, e.g. (${r.val} ${r.unit} in ${l.unit})`,
        )
      rVal = convertTemperature(r.val, ri.base, li.base)
    } else {
      rVal = r.val * (ri.factor / li.factor)
    }
    if (op === "+") return quantity(l.val + rVal, l.unit)
    if (op === "-") return quantity(l.val - rVal, li.type === "temperature" ? `delta${li.base}` : l.unit)
    return compareNumbers(op, l.val, rVal, approximate)
  }

  const dimsEqual = dimSignature(li.dims) === dimSignature(ri.dims)
  const isAffineTemp = (info: typeof li) => info.type === "temperature" && info.base !== "K"
  const affine = isAffineTemp(li) || isAffineTemp(ri)

  if (op === "/") {
    if (affine) throw new Error("Dividing temperatures isn't meaningful")
    if (r.val === 0) throw new Error("Division by zero")
    if (dimsEqual) {
      const ratio = l.val / r.val,
        factor = li.factor / ri.factor
      // Subnormal quotients lose significant bits before a later unit scale
      // could restore their magnitude; apply the scale first in that case.
      return Number.isFinite(ratio) && Math.abs(ratio) >= 2 ** -1022 ? ratio * factor : (l.val * factor) / r.val
    }
    const outDims = divideDims(li.dims, ri.dims)
    if (isDimensionless(outDims)) return (l.val * li.factor) / (r.val * ri.factor)
    const canonical = canonicalUnitForDims(outDims)
    // A single derived symbol (N, J, W, Pa, Hz, ohm…) beats the written form;
    // everyday compounds keep how they were written (100 km / 2 hr → km/hr).
    const simpleWritten = !/[/^*·]/.test(l.unit) && !/[/^*·]/.test(r.unit)
    if (!simpleWritten || isDerivedSymbol(canonical)) {
      return quantity((l.val * li.factor) / (r.val * ri.factor), canonical)
    }
    return quantity(l.val / r.val, `${l.unit}/${r.unit}`)
  }

  if (op === "*") {
    if (affine) throw new Error(`Multiplying temperatures isn't meaningful`)
    // speed × time → distance (and other written a/b × b cancellations)
    const tryCancel = (a: Quantity, ai: UnitInfo, b: Quantity, bi: UnitInfo) => {
      const parts = compoundParts(a.unit)
      if (!parts) return null
      const denInfo = resolveUnit(parts[1])
      if (!denInfo || dimSignature(denInfo.dims) !== dimSignature(bi.dims)) return null
      const numInfo = resolveUnit(parts[0])
      const baseVal = a.val * ai.factor * b.val * bi.factor
      const outDims = multiplyDims(ai.dims, bi.dims)
      if (isDimensionless(outDims)) return baseVal
      if (numInfo) return quantity(baseVal / numInfo.factor, parts[0])
      return quantity(baseVal, canonicalUnitForDims(outDims))
    }
    const res = tryCancel(l, li, r, ri) ?? tryCancel(r, ri, l, li)
    if (res !== null && res !== undefined) return res
    const outDims = multiplyDims(li.dims, ri.dims)
    if (isDimensionless(outDims)) return l.val * li.factor * r.val * ri.factor
    // Same written unit stays written: 10 cm * 5 cm → 50 cm^2
    if (l.unit === r.unit && !/[/^*·]/.test(l.unit)) return quantity(l.val * r.val, formatUnitPower(l.unit, 2))
    const canonical = canonicalUnitForDims(outDims)
    return quantity(l.val * li.factor * r.val * ri.factor, canonical)
  }

  throw new Error(`Can't use "${op}" between ${l.unit} and ${r.unit}`)
}

function addToDate(d: Date, q: Quantity, sign: number): Date {
  const info = resolveUnit(q.unit)
  if (!info || info.type !== "time") throw new Error(`Can't add ${q.unit} to a date — use a time unit like days`)
  const key = unitKey(q.unit) ?? ""
  const out = new Date(d.getTime())
  const cal = TIME_CALENDAR_UNITS[key]
  if (cal && Number.isInteger(q.val)) {
    if (cal === "day") out.setDate(out.getDate() + sign * q.val)
    else if (cal === "week") out.setDate(out.getDate() + sign * 7 * q.val)
    else if (cal === "month") out.setMonth(out.getMonth() + sign * q.val)
    else out.setFullYear(out.getFullYear() + sign * q.val)
    return out
  }
  return new Date(d.getTime() + sign * q.val * info.factor * 1000)
}

function dateBinary(op: string, left: unknown, right: unknown): unknown {
  const ld = left instanceof Date,
    rd = right instanceof Date
  if (ld && rd) {
    if (op === "-") return quantity((left.getTime() - right.getTime()) / 86400000, "days")
    if (COMPARISON_OPS.has(op)) return compareNumbers(op, left.getTime(), right.getTime(), false)
    throw new Error(`Can't use "${op}" between two dates`)
  }
  const d = (ld ? left : right) as Date
  const other = ld ? right : left
  if (isQuantity(other)) {
    if (op === "+") return addToDate(d, other, 1)
    if (op === "-" && ld) return addToDate(d, other, -1)
  }
  if (typeof other === "number" && (op === "+" || op === "-"))
    throw new Error("Add a unit to the number, e.g. today + 3 days")
  throw new Error(`Can't use "${op}" with a date and ${describe(other)}`)
}

/**
 * Exact trig at multiples of π/2 (sin(pi) = 0, not 1.2e-16; tan(pi/2) is
 * undefined, not 1.6e16). Returns the quarter-turn index or null.
 */
function quarterTurn(x: number): number | null {
  if (!Number.isFinite(x) || Math.abs(x) > 1e9) return null
  const quarter = Math.PI / 2
  const r = Math.round(x / quarter)
  // An angle one representable step away can have a small nonzero sine or
  // cosine, or a large but finite tangent. Keep those results numerical.
  if (x !== r * quarter) return null
  return ((r % 4) + 4) % 4
}
export function exactSin(x: number): number {
  const q = quarterTurn(x)
  return q === null ? Math.sin(x) : [0, 1, 0, -1][q]
}
export function exactCos(x: number): number {
  const q = quarterTurn(x)
  return q === null ? Math.cos(x) : [1, 0, -1, 0][q]
}
export function exactTan(x: number): number {
  const q = quarterTurn(x)
  if (q === null) return Math.tan(x)
  if (q % 2 === 1) throw new Error("tan is undefined at π/2 (90°) and its odd multiples")
  return 0
}

/**
 * A real exponent written as p/q with a small odd q, like 1/3 or 2/5.
 * Negative bases take the real root for those, as on paper and in a
 * calculator's real mode: (-8)^(1/3) = -2 and (-8)^(2/3) = 4. Even roots of
 * negatives, like (-4)^(1/2), keep the principal complex value 2i.
 */
export function oddRootPower(exponent: number): { numerator: number; denominator: number } | undefined {
  if (!Number.isFinite(exponent)) return
  for (let denominator = 3; denominator <= 99; denominator += 2) {
    const numerator = Math.round(exponent * denominator)
    if (Math.abs(numerator - exponent * denominator) > 1e-9 * Math.max(1, Math.abs(numerator))) continue
    let a = Math.abs(numerator),
      b = denominator
    while (b) [a, b] = [b, a % b]
    // Lowest terms: 2/6 is 1/3 (odd root), but 3/6 is 1/2 (even root).
    if ((denominator / a) % 2 === 1) return { numerator: numerator / a, denominator: denominator / a }
  }
}

export function complexPow(l: Complex, r: Complex): Complex {
  if (l.re === 0 && l.im === 0) {
    if (r.re > 0) return complex(0, 0)
    throw new Error("0 can't be raised to that power")
  }
  // l^r = exp(r * ln(l))
  const lnMag = Math.log(Math.hypot(l.re, l.im))
  const arg = Math.atan2(l.im, l.re)
  const re = r.re * lnMag - r.im * arg
  const im = r.re * arg + r.im * lnMag
  const mag = Math.exp(re)
  return complex(mag * exactCos(im), mag * exactSin(im))
}

function complexBinary(op: string, left: unknown, right: unknown): Complex | number {
  const l = isComplex(left) ? left : complex(toNum(left, "Complex math"), 0)
  const r = isComplex(right) ? right : complex(toNum(right, "Complex math"), 0)
  switch (op) {
    case "+":
      return complex(l.re + r.re, l.im + r.im)
    case "-":
      return complex(l.re - r.re, l.im - r.im)
    case "*":
      return complex(l.re * r.re - l.im * r.im, l.re * r.im + l.im * r.re)
    case "/": {
      // Normalize both operands before products: squaring an ordinary finite
      // component can overflow, or underflow into a false zero denominator.
      const denominatorScale = Math.max(Math.abs(r.re), Math.abs(r.im))
      if (denominatorScale === 0) throw new Error("Division by zero")
      const numeratorScale = Math.max(Math.abs(l.re), Math.abs(l.im))
      if (numeratorScale === 0) return complex(0, 0)
      const a = l.re / numeratorScale,
        b = l.im / numeratorScale
      const c = r.re / denominatorScale,
        d = r.im / denominatorScale
      const norm = c * c + d * d
      const ratio = numeratorScale / denominatorScale
      const rescale = (component: number) =>
        component === 0
          ? 0
          : Number.isFinite(ratio) && ratio !== 0
            ? component * ratio
            : (component * numeratorScale) / denominatorScale
      return complex(rescale((a * c + b * d) / norm), rescale((b * c - a * d) / norm))
    }
    case "^":
      // Exact integer powers by repeated multiplication (i^2 = -1 exactly)
      if (r.im === 0 && Number.isInteger(r.re) && Math.abs(r.re) <= 64) {
        let acc = complex(1, 0)
        for (let k = 0; k < Math.abs(r.re); k++) acc = complexBinary("*", acc, l) as Complex
        return r.re < 0 ? complexBinary("/", 1, acc) : acc
      }
      return complexPow(l, r)
    case "==":
      return nearlyEqual(l.re, r.re) && nearlyEqual(l.im, r.im) ? 1 : 0
    case "!=":
      return nearlyEqual(l.re, r.re) && nearlyEqual(l.im, r.im) ? 0 : 1
  }
  throw new Error(`Complex numbers can't be used with "${op}"`)
}

/** Arithmetic that stays real (+, -, mod): quantities carry a real amount. */
function evalReal(op: string, l: number, r: number): number {
  const value = evalNumber(op, l, r)
  if (typeof value !== "number") throw new Error(`"${op}" gave a complex amount, which a unit can't carry`)
  return value
}

function evalNumber(op: string, l: number, r: number): number | Complex {
  switch (op) {
    case "+":
      return l + r
    case "-":
      return l - r
    case "*":
      return l * r
    case "/":
      if (r === 0) throw new Error("Division by zero")
      return l / r
    case "^": {
      if (l < 0 && !Number.isInteger(r)) {
        const odd = oddRootPower(r)
        return odd ? (odd.numerator % 2 === 0 ? 1 : -1) * Math.pow(-l, r) : complexPow(complex(l, 0), complex(r, 0))
      }
      if (l === 0 && r < 0) throw new Error("Division by zero (0 to a negative power)")
      const power = Math.pow(l, r)
      if (power === 0 && l !== 0 && Number.isFinite(l) && Number.isFinite(r))
        throw new Error("The power is too small to represent (underflow)")
      return power
    }
    case "%":
    case "mod": {
      if (r === 0) throw new Error("Modulo by zero")
      // Floored modulo (sign follows the divisor): -7 mod 3 = 2
      // Native remainder avoids loss of all low bits in a huge quotient.
      const remainder = l % r
      if (remainder === 0) return 0
      return remainder < 0 !== r < 0 ? remainder + r : remainder
    }
    case "&&":
      return l && r ? 1 : 0
    case "||":
      return l || r ? 1 : 0
    case "xor":
      return (l && !r) || (!l && r) ? 1 : 0
    case "=>":
      return r
    case "=":
      throw new Error(
        `"=" can't be used inside an expression — use == to compare, or put the equation on its own line to solve it`,
      )
  }
  if (COMPARISON_OPS.has(op)) return compareNumbers(op, l, r)
  throw new Error(`Unknown operator "${op}"`)
}

export function evalBinary(op: string, left: unknown, right: unknown): unknown {
  if (op === "..") {
    const start = Math.floor(toNum(left, "Range")),
      end = Math.floor(toNum(right, "Range"))
    const len = Math.abs(end - start) + 1
    if (len > 2000) throw new ExecutionLimitError("Range too large (max 2000)")
    const step = end >= start ? 1 : -1
    return Array.from({ length: len }, (_, i) => start + i * step)
  }
  if (op === "=>") return right
  if (Array.isArray(left)) checkFinite(left)
  if (Array.isArray(right)) checkFinite(right)

  if (op === "^" && LinearAlgebra.isMatrix(left)) {
    const matrix = requireSquare(left, "Matrix power")
    if (typeof right !== "number" || !Number.isSafeInteger(right) || Math.abs(right) > 1024)
      throw new Error("Matrix powers need a whole-number exponent between -1024 and 1024")
    let factor = right < 0 ? LinearAlgebra.inv(matrix) : matrix
    let result: number[][] = matrix.map((row, i) => row.map((_, j) => (i === j ? 1 : 0)))
    let n = Math.abs(right)
    while (n > 0) {
      if (n % 2) result = LinearAlgebra.multiply(result, factor)
      n = Math.floor(n / 2)
      if (n) factor = LinearAlgebra.multiply(factor, factor)
    }
    return result
  }
  // Matrix products (true linear-algebra multiplication)
  if (op === "*" && LinearAlgebra.isMatrix(left) && (LinearAlgebra.isMatrix(right) || LinearAlgebra.isVector(right)))
    return LinearAlgebra.multiply(left, right)

  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length)
      throw new Error(`Lists have different lengths (${left.length} vs ${right.length})`)
    return left.map((v, i) => evalBinary(op, v, right[i]))
  }
  if (Array.isArray(left)) return left.map((v) => evalBinary(op, v, right))
  if (Array.isArray(right)) return right.map((v) => evalBinary(op, left, v))

  if (left instanceof Date || right instanceof Date) return dateBinary(op, left, right)

  if (typeof left === "string" || typeof right === "string") {
    if (typeof left === "string" && typeof right === "string") {
      if (op === "+") return left + right
      if (op === "==") return left === right ? 1 : 0
      if (op === "!=") return left !== right ? 1 : 0
    }
    const s = typeof left === "string" ? left : right
    throw new Error(`Can't do math with ${describe(s)}`)
  }

  if (isQuantity(left) || isQuantity(right)) {
    if (isComplex(left) || isComplex(right)) throw new Error("Units with complex numbers aren't supported")
    return quantityBinary(op, left, right)
  }

  if (isComplex(left) || isComplex(right)) return complexBinary(op, left, right)

  return evalNumber(op, toNum(left, `"${op}"`), toNum(right, `"${op}"`))
}

export function factorial(v: unknown): number {
  const n = toNum(v, "Factorial")
  if (!Number.isInteger(n) || n < 0) throw new Error(`Factorial needs a whole number ≥ 0 (got ${n})`)
  if (n > 170) throw new Error(`${n}! is too large to represent (overflow)`)
  let r = 1
  for (let k = 2; k <= n; k++) r *= k
  return r
}

export function negate(v: unknown): unknown {
  if (Array.isArray(v)) checkFinite(v)
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit)
    if (isQuantity(value)) return quantity(-value.val, value.unit)
    if (isComplex(value)) return complex(-value.re, -value.im)
    return -toNum(value, "Negation")
  }
  return visit(v)
}

export function requireMatrix(M: unknown, fname: string): number[][] {
  if (!LinearAlgebra.isMatrix(M)) throw new Error(`${fname} needs a matrix like [[1, 2], [3, 4]]`)
  const cols = M[0].length
  if (!M.every((row: unknown[]) => row.length === cols))
    throw new Error(`${fname}: all matrix rows must have the same length`)
  return M
}

export function requireSquare(M: unknown, fname: string): number[][] {
  const m = requireMatrix(M, fname)
  if (m.length !== m[0].length) throw new Error(`${fname} needs a square matrix (got ${m.length}x${m[0].length})`)
  return m
}
