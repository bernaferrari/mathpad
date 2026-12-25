import type { AstNode } from "./parser"
import type { ExecutionContext, Quantity } from "./types"
import { matrixDimensions } from "./limits"
import { assertFiniteValue, flattenValues } from "./values"
import {
  exactCos,
  exactSin,
  exactTan,
  complexPow,
  isComplex,
  complex,
  isQuantity,
  quantity,
  describe,
  toNum,
  evalBinary,
  strictNumericCompare,
  requireMatrix,
  requireSquare,
} from "./operations"
import { derivative, integral } from "./calculus"
import {
  compensatedSum,
  scaledNumbers,
  median,
  standardDeviation,
  correlation,
  linearRegression,
  mean as statisticsMean,
} from "./statistics"
import { parseExpression } from "./parse"
import { simplifyAst, expandAst, factorAst, formatSymbolicAst } from "./symbolic-algebra"
import { LinearAlgebra } from "../matrix"
import { resolveUnit, powerDims, canonicalUnitForDims, isDimensionless } from "./units"
import { DataFrame } from "../dataframe"
import * as Papa from "papaparse"

export type BuiltinFunction = (args: unknown[], context: ExecutionContext) => unknown

interface BuiltinRuntime {
  evaluateAst: (node: AstNode, context: ExecutionContext, item?: unknown) => unknown
  callableFromValue: (value: unknown, context: ExecutionContext, where: string) => (x: number) => number
  solve: (args: unknown[], context: ExecutionContext) => unknown
}

/** Owns builtin validation and execution; lazy syntax stays in the evaluator. */
export function createBuiltins(runtime: BuiltinRuntime) {
  const { evaluateAst, callableFromValue } = runtime

  /** Lazy builtins (map, filter) receive their body as an unevaluated AST. */
  function asAst(value: unknown, fname: string): AstNode {
    if (value !== null && typeof value === "object" && typeof (value as { type?: unknown }).type === "string")
      return value as AstNode
    throw new Error(`${fname} needs an expression to apply to each item`)
  }

  /** Own field of a record (never an inherited one like "constructor"). */
  function fieldOf(item: unknown, key: string): unknown {
    return item !== null && typeof item === "object" && Object.hasOwn(item, key)
      ? (item as Record<string, unknown>)[key]
      : undefined
  }
  // Helper to convert array of arrays to list of objects for DataFrame
  function makeDataFrame(data: unknown): DataFrame {
    if (!Array.isArray(data)) throw new Error("dataframe needs a list of rows")
    if (!data.length) return new DataFrame([])
    if (Array.isArray(data[0])) {
      const width = data[0].length
      if (!width || !data.every((row) => Array.isArray(row) && row.length === width))
        throw new Error("dataframe rows must have the same nonzero number of columns")
      const hasHeader = data[0].every((c: unknown) => typeof c === "string")
      if (hasHeader) {
        const headers = data[0]
        if (new Set(headers).size !== headers.length) throw new Error("dataframe column names must be unique")
        return new DataFrame(
          data.slice(1).map((row) => {
            const obj: Record<string, unknown> = Object.create(null)
            headers.forEach((h: string, i: number) => (obj[h] = (row as unknown[])[i]))
            return obj
          }),
          headers,
        )
      } else {
        return new DataFrame(
          data.map((row) => {
            const obj: Record<string, unknown> = Object.create(null)
            ;(row as unknown[]).forEach((v: unknown, i: number) => (obj[`col_${i}`] = v))
            return obj
          }),
        )
      }
    }
    return new DataFrame(data)
  }

  /** Flatten function arguments into a list: f([1,2,3]) or f(1, 2, 3). */
  function argList(a: unknown[]): unknown[] {
    const list = a.length === 1 && Array.isArray(a[0]) ? a[0] : a
    return flattenValues(list)
  }

  /** Plain numbers for statistics; errors on empty lists and non-numbers. */
  function numberList(a: unknown[], fname: string): number[] {
    if (a.length > 1 && a.some(Array.isArray))
      throw new Error(`${fname} takes one list, or plain numbers — not a list and more values together`)
    const list = argList(a)
    if (!list.length) throw new Error(`${fname} needs at least one value`)
    return list.map((v) => toNum(v, fname))
  }

  function sampleDeviation(list: number[], fname: string): number {
    if (list.length < 2) throw new Error(`${fname} needs at least two values`)
    return standardDeviation(list) * Math.sqrt(list.length / (list.length - 1))
  }

  function wholeNumber(v: unknown, fname: string): number {
    const n = toNum(v, fname)
    if (!Number.isSafeInteger(n)) throw new Error(`${fname} needs whole numbers`)
    return n
  }
  function wholeNumbers(a: unknown[], fname: string): number[] {
    return numberList(a, fname).map((n) => Math.abs(wholeNumber(n, fname)))
  }
  function greatestCommonDivisor(a: number, b: number): number {
    while (b) [a, b] = [b, a % b]
    return a
  }
  /** Trial division: at most √n steps, bounded so a huge prime can't stall the page. */
  function primeFactors(n: number): number[] {
    if (n > 1e13) throw new Error("That number is too large to factor here — try one below 10^13")
    const out: number[] = []
    for (let d = 2; d * d <= n; d += d === 2 ? 1 : 2)
      while (n % d === 0) {
        out.push(d)
        n /= d
      }
    if (n > 1) out.push(n)
    return out
  }

  /** Non-empty list for unit-aware aggregates. */
  function valueList(a: unknown[], fname: string): unknown[] {
    const list = argList(a)
    if (!list.length) throw new Error(`${fname} needs at least one value`)
    return list
  }

  function extremum(a: unknown[], fname: string, op: "<" | ">"): unknown {
    const list = valueList(a, fname)
    let best = list[0]
    if (!isQuantity(best)) toNum(best, fname)
    for (const v of list.slice(1)) {
      if (!isQuantity(v)) toNum(v, fname)
      if (strictNumericCompare(op, v, best)) best = v
    }
    return best
  }

  /** Map a numeric function over plain numbers, keeping a quantity's unit. */
  function keepUnit(v: unknown, fname: string, f: (n: number) => number): unknown {
    if (isQuantity(v)) return quantity(f(v.val), v.unit)
    if (Array.isArray(v)) return v.map((x) => keepUnit(x, fname, f))
    return f(toNum(v, fname))
  }

  function realDomain(fname: string, v: unknown, ok: (n: number) => boolean, rule: string): number {
    const n = toNum(v, fname)
    if (!ok(n)) throw new Error(`${fname} is only defined for ${rule} (got ${n})`)
    return n
  }

  function roundHalfAwayFromZero(val: number, digits: number): number {
    if (!Number.isInteger(digits)) throw new Error("round: digits must be a whole number")
    const sign = val < 0 ? -1 : 1
    const abs = Math.abs(val)
    // Shift via exponent notation to avoid 1.005 * 100 = 100.49999…
    const shift = (n: number, exponent: number) => {
      const [coefficient, existing = "0"] = String(n).split("e")
      return Number(`${coefficient}e${Number(existing) + exponent}`)
    }
    const scaled = shift(abs, digits)
    // At this precision every representable digit is already retained.
    if (!Number.isFinite(scaled)) return val
    const rounded = Math.round(scaled)
    if (rounded === 0) return 0
    return sign * shift(rounded, -digits)
  }

  function makeMatrix(args: unknown[], fill: number): number[][] {
    const rows = toNum(args[0], "Matrix rows")
    const cols = toNum(args[1] ?? args[0], "Matrix columns")
    matrixDimensions(rows, cols)
    return Array.from({ length: rows }, () => Array(cols).fill(fill))
  }

  const ARITIES: Record<string, [number, number]> = {
    isprime: [1, 1],
    primefactors: [1, 1],
    sin: [1, 1],
    cos: [1, 1],
    tan: [1, 1],
    asin: [1, 1],
    acos: [1, 1],
    atan: [1, 1],
    atan2: [2, 2],
    sinh: [1, 1],
    cosh: [1, 1],
    tanh: [1, 1],
    sqrt: [1, 1],
    cbrt: [1, 1],
    nthroot: [2, 2],
    abs: [1, 1],
    log: [1, 2],
    ln: [1, 1],
    exp: [1, 1],
    round: [1, 2],
    floor: [1, 1],
    ceil: [1, 1],
    ncr: [2, 2],
    npr: [2, 2],
    transpose: [1, 1],
    matmul: [2, 2],
    det: [1, 1],
    inv: [1, 1],
    linsolve: [2, 2],
    dot: [2, 2],
    cross: [2, 2],
    eye: [1, 1],
    trace: [1, 1],
    rref: [1, 1],
    rank: [1, 1],
    norm: [1, 2],
    eigenvalues: [1, 1],
    eig: [1, 1],
    ones: [1, 2],
    zeros: [1, 2],
    take: [2, 2],
    unique: [1, 1],
    upper: [1, 1],
    lower: [1, 1],
    trim: [1, 1],
    slice: [2, 3],
    len: [1, 1],
    lookup: [3, 3],
    pmt: [3, 3],
    pv: [3, 3],
    fv: [3, 3],
    plot: [1, 4],
    scatter: [2, 2],
    checkbox: [1, 1],
    slider: [1, 3],
    deriv: [2, 2],
    integrate: [3, 3],
    read_csv: [1, 1],
    dataframe: [1, 1],
    linreg: [2, 2],
    regress: [2, 2],
    normal: [0, 2],
    first: [1, 1],
    last: [1, 1],
    complex: [0, 2],
    solve: [1, 3],
    pow: [2, 2],
    length: [1, 1],
    sort: [1, 2],
    pluck: [2, 2],
    simplify: [1, 1],
    expand: [1, 1],
    factor: [1, 1],
    today: [0, 0],
    now: [0, 0],
    yesterday: [0, 0],
    tomorrow: [0, 0],
    corr: [2, 2],
    correl: [2, 2],
  }

  /** Root of a quantity whose dimensions divide evenly: sqrt(25 cm^2) → 5 cm. */
  function quantityRoot(qv: Quantity, degree: number, fname: string): unknown {
    const info = resolveUnit(qv.unit)
    if (!info) throw new Error(`Unknown unit: ${qv.unit}`)
    if (info.type.startsWith("temperature")) throw new Error(`${fname} of a temperature isn't meaningful`)
    // A unit written as a plain power keeps its own name: sqrt(25 cm^2) → 5 cm.
    const simple = qv.unit.match(/^([A-Za-zµμΩ][A-Za-z0-9_µμΩ]*)(?:\^(\d+))?$/)
    if (simple) {
      const power = simple[2] ? parseInt(simple[2], 10) : 1
      if (power % degree === 0) {
        const outPower = power / degree
        const baseUnit = simple[1]
        const baseInfo = resolveUnit(baseUnit)
        if (baseInfo && (degree === 3 || qv.val >= 0)) {
          const rooted = degree === 2 ? Math.sqrt(qv.val) : Math.cbrt(qv.val)
          return quantity(rooted, outPower === 1 ? baseUnit : `${baseUnit}^${outPower}`)
        }
      }
    }
    const outDims = powerDims(info.dims, 1 / degree)
    if (!outDims) throw new Error(`${fname}: the dimensions of ${qv.unit} don't divide by ${degree}`)
    if (qv.val < 0 && degree === 2) throw new Error(`${fname} needs a non-negative value`)
    const base = qv.val * info.factor
    const rooted = degree === 2 ? Math.sqrt(Math.abs(base)) * Math.sign(base || 1) : Math.cbrt(base)
    if (isDimensionless(outDims)) return rooted
    return quantity(degree === 2 && base >= 0 ? Math.sqrt(base) : Math.cbrt(base), canonicalUnitForDims(outDims))
  }

  const FUNCTIONS: Record<string, BuiltinFunction> = {
    fetch: () => {
      throw new Error("Network requests aren't supported in notebooks — paste the data instead")
    },
    unit: () => {
      throw new Error("Custom units aren't supported in notebooks — use a built-in unit, e.g. distance = 5 m")
    },
    const: () => {
      throw new Error("Define a notebook constant with name = value, e.g. gravity = 9.81")
    },
    complex: (a) => complex(toNum(a[0] ?? 0, "complex"), toNum(a[1] ?? 0, "complex")),
    sin: (a: unknown[]) =>
      isComplex(a[0])
        ? complex(Math.sin(a[0].re) * Math.cosh(a[0].im), Math.cos(a[0].re) * Math.sinh(a[0].im))
        : exactSin(toNum(a[0], "sin")),
    cos: (a: unknown[]) =>
      isComplex(a[0])
        ? complex(Math.cos(a[0].re) * Math.cosh(a[0].im), -Math.sin(a[0].re) * Math.sinh(a[0].im))
        : exactCos(toNum(a[0], "cos")),
    tan: (a: unknown[]) => exactTan(toNum(a[0], "tan")),
    asin: (a: unknown[]) => Math.asin(realDomain("asin", a[0], (n) => n >= -1 && n <= 1, "values from -1 to 1")),
    acos: (a: unknown[]) => Math.acos(realDomain("acos", a[0], (n) => n >= -1 && n <= 1, "values from -1 to 1")),
    atan: (a: unknown[]) => Math.atan(toNum(a[0], "atan")),
    atan2: (a: unknown[]) => Math.atan2(toNum(a[0], "atan2"), toNum(a[1], "atan2")),
    sinh: (a: unknown[]) => Math.sinh(toNum(a[0], "sinh")),
    cosh: (a: unknown[]) => Math.cosh(toNum(a[0], "cosh")),
    tanh: (a: unknown[]) => Math.tanh(toNum(a[0], "tanh")),
    sqrt: (a: unknown[]) => {
      const v = a[0]
      if (isComplex(v)) return complexPow(v, complex(0.5, 0))
      if (isQuantity(v)) return quantityRoot(v, 2, "sqrt")
      const n = toNum(v, "sqrt")
      if (n < 0) return complex(0, Math.sqrt(-n))
      return Math.sqrt(n)
    },
    cbrt: (a: unknown[]) => {
      if (isQuantity(a[0])) return quantityRoot(a[0], 3, "cbrt")
      return Math.cbrt(toNum(a[0], "cbrt"))
    },
    nthroot: (a: unknown[]) => {
      const x = toNum(a[0], "nthroot")
      const n = toNum(a[1], "nthroot")
      if (n === 0) throw new Error("nthroot: the root can't be 0")
      if (x < 0) {
        if (Number.isInteger(n) && Math.abs(n) % 2 === 1) return -Math.pow(-x, 1 / n)
        throw new Error(`nthroot: an even root of a negative number isn't a real number`)
      }
      return Math.pow(x, 1 / n)
    },
    abs: (a: unknown[]) => (isComplex(a[0]) ? Math.hypot(a[0].re, a[0].im) : keepUnit(a[0], "abs", Math.abs)),
    log: (a: unknown[]) => {
      const x = realDomain("log", a[0], (n) => n > 0, "positive numbers")
      if (a.length > 1) {
        const b = realDomain("log base", a[1], (n) => n > 0 && n !== 1, "positive numbers other than 1")
        return Math.log(x) / Math.log(b)
      }
      return Math.log10(x)
    },
    ln: (a: unknown[]) => Math.log(realDomain("ln", a[0], (n) => n > 0, "positive numbers")),
    ncr: (a: unknown[], ctx) => {
      const n = toNum(a[0], "nCr"),
        k = toNum(a[1], "nCr")
      if (!Number.isInteger(n) || !Number.isInteger(k) || n < 0 || k < 0)
        throw new Error("nCr needs non-negative integers")
      if (k > n) return 0
      const kk = Math.min(k, n - k)
      // Exact integer recurrence: every quotient is a binomial coefficient, so
      // dividing at each step keeps the arithmetic exact — the intermediate
      // integers stay far smaller than the naive product of all the factors.
      let acc = BigInt(1)
      const count = BigInt(n)
      for (let i = 0; i < kk; i++) {
        ctx?.budget?.check()
        acc = (acc * (count - BigInt(i))) / BigInt(i + 1)
        if (!Number.isFinite(Number(acc))) throw new Error("nCr: result is too large (overflow)")
      }
      return Number(acc)
    },
    npr: (a: unknown[], ctx) => {
      const n = toNum(a[0], "nPr"),
        k = toNum(a[1], "nPr")
      if (!Number.isInteger(n) || !Number.isInteger(k) || n < 0 || k < 0)
        throw new Error("nPr needs non-negative integers")
      if (k > n) return 0
      let acc = BigInt(1)
      const count = BigInt(n)
      for (let i = 0; i < k; i++) {
        ctx?.budget?.check()
        acc = acc * (count - BigInt(i))
        if (!Number.isFinite(Number(acc))) throw new Error("nPr: result is too large (overflow)")
      }
      return Number(acc)
    },
    exp: (a) => {
      if (isComplex(a[0])) {
        const mag = Math.exp(a[0].re)
        return complex(mag * exactCos(a[0].im), mag * exactSin(a[0].im))
      }
      const x = toNum(a[0], "exp")
      const result = Math.exp(x)
      if (result === 0 && Number.isFinite(x)) throw new Error("The exponential is too small to represent (underflow)")
      return result
    },
    transpose: (a) => {
      if (!Array.isArray(a[0])) throw new Error("transpose needs a matrix")
      if (!Array.isArray(a[0][0])) return a[0]
      const m = requireMatrix(a[0], "transpose")
      return m[0].map((_, i) => m.map((r) => r[i]))
    },
    matmul: (a) => {
      const A = requireMatrix(a[0], "matmul")
      const B = requireMatrix(a[1], "matmul")
      if (A[0].length !== B.length)
        throw new Error(`matmul: incompatible dimensions ${A.length}x${A[0].length} and ${B.length}x${B[0].length}`)
      return LinearAlgebra.multiply(A, B)
    },
    det: (a: unknown[]) => LinearAlgebra.det(requireSquare(a[0], "det")),
    trace: (a: unknown[]) => LinearAlgebra.trace(requireSquare(a[0], "trace")),
    rref: (a: unknown[]) => LinearAlgebra.rref(requireMatrix(a[0], "rref")),
    rank: (a: unknown[]) => LinearAlgebra.rank(requireMatrix(a[0], "rank")),
    norm: (a: unknown[]) => {
      let p: number | "fro" | undefined
      if (a.length === 2) {
        const given = a[1]
        if (typeof given === "string" && given.trim().toLowerCase() === "inf") p = Infinity
        else if (typeof given === "number" || given === "fro") p = given
        else throw new Error('norm needs p = 1, 2, or "inf"')
      }
      if (!Array.isArray(a[0])) throw new Error("norm needs a list or matrix of numbers")
      return LinearAlgebra.norm(a[0], p)
    },
    eigenvalues: (a: unknown[]) => LinearAlgebra.eigenvalues(requireSquare(a[0], "eigenvalues")),
    eig: (a: unknown[]) => LinearAlgebra.eigenvalues(requireSquare(a[0], "eig")),
    inv: (a: unknown[]) => LinearAlgebra.inv(requireSquare(a[0], "inv")),
    linsolve: (a: unknown[]) => {
      if (!LinearAlgebra.isVector(a[1])) throw new Error("linsolve needs a matrix and a vector: linsolve(A, b)")
      return LinearAlgebra.solve(requireSquare(a[0], "linsolve"), a[1])
    },
    dot: (a: unknown[]) => {
      if (!LinearAlgebra.isVector(a[0]) || !LinearAlgebra.isVector(a[1]))
        throw new Error("dot needs two lists of numbers")
      return LinearAlgebra.dot(a[0], a[1])
    },
    cross: (a: unknown[]) => {
      if (!LinearAlgebra.isVector(a[0]) || !LinearAlgebra.isVector(a[1]))
        throw new Error("cross needs two lists of numbers")
      return LinearAlgebra.cross(a[0], a[1])
    },
    eye: (a: unknown[]) => {
      const n = toNum(a[0], "eye")
      matrixDimensions(n, n)
      return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)))
    },
    ones: (a: unknown[]) => makeMatrix(a, 1),
    zeros: (a: unknown[]) => makeMatrix(a, 0),
    zip: (a: unknown[]) => {
      if (!a.every(Array.isArray)) throw new Error("zip needs lists")
      const len = Math.min(...a.filter(Array.isArray).map((arr) => arr.length))
      if (len === Infinity) return []
      return Array.from({ length: len }, (_, i) => a.map((arr) => arr[i]))
    },
    stack: (a: unknown[]) => a.flat(1),
    take: (a: unknown[]) => {
      if (!Array.isArray(a[0])) throw new Error("take needs a list")
      return a[0].slice(0, toNum(a[1], "take"))
    },
    unique: (a: unknown[]) => (Array.isArray(a[0]) ? [...new Set(a[0])] : a[0]),
    upper: (a: unknown[]) => String(a[0]).toUpperCase(),
    lower: (a: unknown[]) => String(a[0]).toLowerCase(),
    trim: (a: unknown[]) => String(a[0]).trim(),
    slice: (a: unknown[]) =>
      Array.isArray(a[0])
        ? a[0].slice(toNum(a[1], "slice"), a[2] !== undefined ? toNum(a[2], "slice") : undefined)
        : String(a[0]).slice(toNum(a[1], "slice"), a[2] !== undefined ? toNum(a[2], "slice") : undefined),
    len: (a: unknown[]) => {
      if (Array.isArray(a[0]) || typeof a[0] === "string") return a[0].length
      throw new Error(`len needs a list or text, not ${describe(a[0])}`)
    },
    lookup: (a) => {
      const key = a[0],
        keys = a[1],
        values = a[2]
      if (!Array.isArray(keys) || !Array.isArray(values)) throw new Error("lookup(key, keys, values) needs two lists")
      const idx = keys.indexOf(key)
      if (idx === -1 || idx >= values.length) throw new Error(`lookup: ${describe(key)} not found`)
      return values[idx]
    },
    round: (a) => {
      const digits = a[1] === undefined ? 0 : toNum(a[1], "round")
      return keepUnit(a[0], "round", (n) => roundHalfAwayFromZero(n, digits))
    },
    sum: (a: unknown[]) => {
      const list = argList(a)
      if (!list.length) return 0
      if (list.every((v) => !isQuantity(v))) {
        const numbers = list.map((v) => toNum(v, "sum"))
        return compensatedSum(numbers)
      }
      let acc = list[0]
      if (!isQuantity(acc)) acc = toNum(acc, "sum")
      for (const v of list.slice(1)) acc = evalBinary("+", acc, v)
      return acc
    },
    avg: (a: unknown[], ctx) => {
      const list = valueList(a, "avg")
      // Plain numbers: one exact division, so typed decimals average exactly.
      if (list.length && list.every((v) => typeof v === "number" && Number.isFinite(v)))
        return statisticsMean(list as number[])
      const total = FUNCTIONS.sum([list], ctx)
      if (
        typeof total === "number" &&
        !Number.isFinite(total) &&
        list.every((v) => typeof v === "number" && Number.isFinite(v))
      ) {
        const numbers = list as number[]
        const scale = numbers.reduce((max, n) => Math.max(max, Math.abs(n)), 0)
        return (compensatedSum(scaledNumbers(numbers, scale)) / numbers.length) * scale
      }
      return evalBinary("/", total, list.length)
    },
    mean: (a: unknown[], ctx) => FUNCTIONS.avg(a, ctx),
    min: (a: unknown[]) => extremum(a, "min", "<"),
    max: (a: unknown[]) => extremum(a, "max", ">"),
    pmt: (a: unknown[]) => {
      const r = toNum(a[0], "pmt"),
        n = toNum(a[1], "pmt"),
        pv = toNum(a[2], "pmt")
      if (n === 0) throw new Error("pmt: number of periods can't be 0")
      if (r === 0) return -pv / n
      if (r > -1) return -pv * (r / -Math.expm1(-n * Math.log1p(r)))
      const pvif = Math.pow(1 + r, n)
      return -(r * pv * pvif) / (pvif - 1)
    },
    pv: (a: unknown[]) => toNum(a[2], "pv") / Math.pow(1 + toNum(a[0], "pv"), toNum(a[1], "pv")),
    fv: (a: unknown[]) => toNum(a[2], "fv") * Math.pow(1 + toNum(a[0], "fv"), toNum(a[1], "fv")),
    plot: (a) => {
      const xKey = a[1] || "x"
      const xArr = Array.isArray(a[0]) ? a[0] : [a[0]]
      const yArr = Array.isArray(a[1]) && Array.isArray(a[0]) ? a[1] : null

      let data
      if (yArr) {
        data = xArr.map((v: unknown, i: number) => ({
          x: Number(v),
          y: Number(yArr[i]),
        }))
      } else {
        data = xArr.map((v: unknown, i: number) =>
          typeof v === "object" && v !== null && "x" in v ? v : { x: i, y: Number(v) },
        )
      }

      return {
        __custom_type: "plot",
        kind: a[3] === "scatter" ? "scatter" : "line",
        data,
        xKey,
        yKeys: Array.isArray(a[2]) ? a[2] : [a[2] || "y"],
        chartType: a[3] || "line",
      }
    },
    scatter: (a) => {
      if (!Array.isArray(a[0]) || !Array.isArray(a[1])) throw new Error("scatter needs two lists: scatter(xs, ys)")
      if (a[0].length !== a[1].length) throw new Error("scatter needs two lists of the same length")
      return {
        __custom_type: "plot",
        kind: "scatter",
        data: a[0].map((v: unknown, i: number) => ({
          x: toNum(v, "scatter"),
          y: toNum((a[1] as unknown[])[i], "scatter"),
        })),
        xKey: "x",
        yKeys: ["y"],
        chartType: "scatter",
      }
    },
    checkbox: (a) => !!a[0],
    slider: (a) => toNum(a[2] ?? a[0], "slider"),
    if: (a: unknown[]) => (a[0] ? a[1] : a[2]),
    map: (a: unknown[], ctx) => (Array.isArray(a[0]) ? a[0].map((it) => evaluateAst(asAst(a[1], "map"), ctx, it)) : []),
    filter: (a: unknown[], ctx) =>
      Array.isArray(a[0]) ? a[0].filter((it) => evaluateAst(asAst(a[1], "filter"), ctx, it)) : [],
    pluck: (a: unknown[]) => {
      const key = String(a[1])
      return Array.isArray(a[0]) ? a[0].map((it: unknown) => fieldOf(it, key)) : []
    },
    sort: (a: unknown[]) => {
      if (!Array.isArray(a[0])) throw new Error("sort needs a list")
      const field = a[1] === undefined ? undefined : String(a[1])
      const keyed = a[0].map((item: unknown) => ({ item, key: field === undefined ? item : fieldOf(item, field) }))
      const keys = keyed.map(({ key }) => key)
      const text = keys.every((key) => typeof key === "string")
      const numbers = keys.every((key) => typeof key === "number")
      const quantities = keys.every(isQuantity)
      if (!text && !numbers && !quantities)
        throw new Error("sort needs all numbers, all text, or quantities with compatible units")
      return keyed
        .sort((a, b) => {
          if (typeof a.key === "string" && typeof b.key === "string") return a.key < b.key ? -1 : a.key > b.key ? 1 : 0
          return strictNumericCompare("<", a.key, b.key) ? -1 : strictNumericCompare(">", a.key, b.key) ? 1 : 0
        })
        .map(({ item }) => item)
    },
    // deriv / integrate are evaluated lazily in evaluateAst (they accept
    // expressions in x); these entries serve pipes and pre-evaluated args.
    deriv: (a: unknown[], ctx) => derivative(callableFromValue(a[0], ctx, "deriv"), toNum(a[1], "deriv")),
    integrate: (a: unknown[], ctx) =>
      integral(callableFromValue(a[0], ctx, "integrate"), toNum(a[1], "integrate"), toNum(a[2], "integrate")),
    read_csv: (a: unknown[]) => {
      const source = String(a[0])
      if (!/[\r\n]/.test(source.trim()) && /^\s*(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(source))
        throw new Error("Remote CSV isn't supported — pass CSV text to read_csv instead")
      const {
        data: [headers],
      } = Papa.parse<string[]>(source, { skipEmptyLines: true, preview: 1 })
      if (!headers || headers.some((name) => !name.trim()) || new Set(headers).size !== headers.length)
        throw new Error("CSV column names must be nonempty and unique")
      const parsed = Papa.parse(source, { header: true, dynamicTyping: true, skipEmptyLines: true })
      if (parsed.errors.length) throw new Error(`Couldn't read CSV: ${parsed.errors[0].message}`)
      return new DataFrame(parsed.data, parsed.meta.fields)
    },
    dataframe: (a: unknown[]) => makeDataFrame(a[0]),
    linreg: (a: unknown[]) => {
      const x = Array.isArray(a[0]) ? a[0] : []
      const y = Array.isArray(a[1]) ? a[1] : []
      if (x.length !== y.length || x.length < 2)
        throw new Error("linreg needs two lists of the same length (at least 2 points)")
      const reg = linearRegression(
        x.map((v: unknown) => toNum(v, "linreg")),
        y.map((v: unknown) => toNum(v, "linreg")),
      )
      return {
        ...reg,
        predict: (args: unknown) => {
          if (Array.isArray(args)) {
            if (args.length !== 1) throw new Error(`predict expects 1 argument, got ${args.length}`)
            return reg.predict(toNum(args[0], "predict"))
          }
          return reg.predict(toNum(args, "predict"))
        },
      }
    },
    regress: (a: unknown[], ctx) => FUNCTIONS.linreg(a, ctx),
    median: (a: unknown[]) => median(numberList(a, "median")),
    // Population by default (÷ n); the …s forms are for a sample (÷ n − 1).
    stdev: (a: unknown[]) => standardDeviation(numberList(a, "stdev")),
    stdevp: (a: unknown[]) => standardDeviation(numberList(a, "stdevp")),
    stdevs: (a: unknown[]) => sampleDeviation(numberList(a, "stdevs"), "stdevs"),
    varp: (a: unknown[]) => standardDeviation(numberList(a, "varp")) ** 2,
    vars: (a: unknown[]) => sampleDeviation(numberList(a, "vars"), "vars") ** 2,
    gcd: (a: unknown[]) => wholeNumbers(a, "gcd").reduce(greatestCommonDivisor),
    lcm: (a: unknown[]) => {
      const out = wholeNumbers(a, "lcm").reduce((x, y) => (x && y ? (x / greatestCommonDivisor(x, y)) * y : 0))
      if (!Number.isSafeInteger(out)) throw new Error("lcm: the answer is too large to give exactly")
      return out
    },
    isprime: (a: unknown[]) => {
      const n = wholeNumber(a[0], "isprime")
      return n > 1 && primeFactors(n)[0] === n
    },
    primefactors: (a: unknown[]) => {
      const n = wholeNumber(a[0], "primefactors")
      if (n < 2) throw new Error("primefactors needs a whole number above 1")
      return primeFactors(n)
    },
    normal: (a: unknown[]) => {
      const mean = a[0] === undefined ? 0 : toNum(a[0], "normal")
      const std = a[1] === undefined ? 1 : toNum(a[1], "normal")
      if (!(std > 0)) throw new Error("normal: standard deviation must be positive")
      return {
        cdf: (a: unknown[]) => {
          const z = (toNum(a[0], "cdf") - mean) / std
          if (z === 0) return 0.5
          // The complementary form of simple-statistics' error-function
          // approximation avoids subtracting a tiny lower tail from 1.
          const x = Math.abs(z) / Math.SQRT2
          const t = 1 / (1 + 0.5 * x)
          // Normalize at zero to remove the approximation's small jump there.
          const polynomial =
            ((((((((0.17087277 * t - 0.82215223) * t + 1.48851587) * t - 1.13520398) * t + 0.27886807) * t -
              0.18628806) *
              t +
              0.09678418) *
              t +
              0.37409196) *
              t +
              1.00002368) *
              t -
            1.26551223
          const tail = (0.5 * t * Math.exp(-x * x + polynomial)) / 1.0000000300000005
          return z < 0 ? tail : 1 - tail
        },
        pdf: (a: unknown[]) =>
          (1 / (std * Math.sqrt(2 * Math.PI))) * Math.exp(-0.5 * Math.pow((toNum(a[0], "pdf") - mean) / std, 2)),
        sample: () => {
          const u = 1 - Math.random()
          const v = Math.random()
          const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v)
          return z * std + mean
        },
      }
    },
    first: (a: unknown[]) => {
      if (!Array.isArray(a[0])) return a[0]
      if (!a[0].length) throw new Error("first: the list is empty")
      return a[0][0]
    },
    last: (a: unknown[]) => {
      if (!Array.isArray(a[0])) return a[0]
      if (!a[0].length) throw new Error("last: the list is empty")
      return a[0][a[0].length - 1]
    },
    pow: (a: unknown[]) => evalBinary("^", a[0], a[1]),
    variance: (a: unknown[]) => standardDeviation(numberList(a, "variance")) ** 2,
    length: (a: unknown[], ctx) => FUNCTIONS.len(a, ctx),
    today: () => new Date(),
    now: () => new Date(),
    tomorrow: () => {
      const d = new Date()
      d.setDate(d.getDate() + 1)
      return d
    },
    yesterday: () => {
      const d = new Date()
      d.setDate(d.getDate() - 1)
      return d
    },
    floor: (a: unknown[]) => keepUnit(a[0], "floor", Math.floor),
    ceil: (a: unknown[]) => keepUnit(a[0], "ceil", Math.ceil),
    stddev: (a: unknown[], ctx) => FUNCTIONS.stdev(a, ctx),
    std: (a: unknown[], ctx) => FUNCTIONS.stdev(a, ctx),
    corr: (a: unknown[]) => {
      const x = Array.isArray(a[0]) ? a[0].map((v: unknown) => toNum(v, "corr")) : []
      const y = Array.isArray(a[1]) ? a[1].map((v: unknown) => toNum(v, "corr")) : []
      if (x.length !== y.length || x.length < 2)
        throw new Error("corr needs two lists of the same length (at least 2 values)")
      return correlation(x, y)
    },
    correl: (a: unknown[], ctx) => FUNCTIONS.corr(a, ctx),
    mode: (a: unknown[]) => {
      const counts = new Map<number, number>()
      let highest = 0
      for (const value of numberList(a, "mode")) {
        const count = (counts.get(value) ?? 0) + 1
        counts.set(value, count)
        highest = Math.max(highest, count)
      }
      const modes = [...counts]
        .filter(([, count]) => count === highest)
        .map(([value]) => value)
        .sort((x, y) => x - y)
      return modes.length === 1 ? modes[0] : modes
    },
    solve: runtime.solve,
    simplify: (a: unknown[]) => formatSymbolicAst(simplifyAst(parseExpression(String(a[0])))),
    expand: (a: unknown[]) => formatSymbolicAst(expandAst(parseExpression(String(a[0])))),
    factor: (a: unknown[]) => formatSymbolicAst(factorAst(parseExpression(String(a[0])))),
  }

  for (const [name, fn] of Object.entries(FUNCTIONS)) {
    const [min, max] = ARITIES[name] ?? [0, Infinity]
    FUNCTIONS[name] = (args, ctx) => {
      if (args.length < min || args.length > max)
        throw new Error(
          `${name} expects ${min === max ? min : `${min}–${max}`} argument(s), got ${args.length}. Use underscores for digit groups, e.g. 1_000.`,
        )
      // Validate before recursive transforms or implicit text coercion expand aliases.
      for (const arg of args) if (Array.isArray(arg)) assertFiniteValue(arg, true)
      return fn(args, ctx)
    }
  }

  const zeroArgFunctions = new Set(["today", "now", "yesterday", "tomorrow"])

  Object.setPrototypeOf(FUNCTIONS, null)
  return { functions: FUNCTIONS, zeroArgFunctions, arities: ARITIES }
}
