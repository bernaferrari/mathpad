import type { AstNode } from "./parser"
import type { ExecutionContext } from "./types"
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

interface BuiltinRuntime {
  evaluateAst: (node: AstNode, context: ExecutionContext, item?: unknown) => any
  callableFromValue: (value: unknown, context: ExecutionContext, where: string) => (x: number) => number
  solve: (args: any[], context: ExecutionContext) => any
}

/** Owns builtin validation and execution; lazy syntax stays in the evaluator. */
export function createBuiltins(runtime: BuiltinRuntime) {
  const { evaluateAst, callableFromValue } = runtime
  // Helper to convert array of arrays to list of objects for DataFrame
  function makeDataFrame(data: any[]): DataFrame {
    if (!Array.isArray(data)) throw new Error("dataframe needs a list of rows")
    if (!data.length) return new DataFrame([])
    if (Array.isArray(data[0])) {
      const width = data[0].length
      if (!width || !data.every((row) => Array.isArray(row) && row.length === width))
        throw new Error("dataframe rows must have the same nonzero number of columns")
      const hasHeader = data[0].every((c: any) => typeof c === "string")
      if (hasHeader) {
        const headers = data[0]
        if (new Set(headers).size !== headers.length) throw new Error("dataframe column names must be unique")
        return new DataFrame(
          data.slice(1).map((row) => {
            const obj: any = Object.create(null)
            headers.forEach((h: string, i: number) => (obj[h] = row[i]))
            return obj
          }),
          headers,
        )
      } else {
        return new DataFrame(
          data.map((row) => {
            const obj: any = Object.create(null)
            row.forEach((v: any, i: number) => (obj[`col_${i}`] = v))
            return obj
          }),
        )
      }
    }
    return new DataFrame(data)
  }

  /** Flatten function arguments into a list: f([1,2,3]) or f(1, 2, 3). */
  function argList(a: any[]): any[] {
    const list = a.length === 1 && Array.isArray(a[0]) ? a[0] : a
    return flattenValues(list)
  }

  /** Plain numbers for statistics; errors on empty lists and non-numbers. */
  function numberList(a: any[], fname: string): number[] {
    const list = argList(a)
    if (!list.length) throw new Error(`${fname} needs at least one value`)
    return list.map((v) => toNum(v, fname))
  }

  /** Non-empty list for unit-aware aggregates. */
  function valueList(a: any[], fname: string): any[] {
    const list = argList(a)
    if (!list.length) throw new Error(`${fname} needs at least one value`)
    return list
  }

  function extremum(a: any[], fname: string, op: "<" | ">"): any {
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
  function keepUnit(v: any, fname: string, f: (n: number) => number): any {
    if (isQuantity(v)) return quantity(f(v.val), v.unit)
    if (Array.isArray(v)) return v.map((x) => keepUnit(x, fname, f))
    return f(toNum(v, fname))
  }

  function realDomain(fname: string, v: any, ok: (n: number) => boolean, rule: string): number {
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

  function makeMatrix(args: any[], fill: number): number[][] {
    const rows = toNum(args[0], "Matrix rows")
    const cols = toNum(args[1] ?? args[0], "Matrix columns")
    matrixDimensions(rows, cols)
    return Array.from({ length: rows }, () => Array(cols).fill(fill))
  }

  const ARITIES: Record<string, [number, number]> = {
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
  function quantityRoot(qv: any, degree: number, fname: string): any {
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

  const FUNCTIONS: Record<string, (args: any[], ctx?: any) => any> = {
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
    sin: (a: any[]) =>
      isComplex(a[0])
        ? complex(Math.sin(a[0].re) * Math.cosh(a[0].im), Math.cos(a[0].re) * Math.sinh(a[0].im))
        : exactSin(toNum(a[0], "sin")),
    cos: (a: any[]) =>
      isComplex(a[0])
        ? complex(Math.cos(a[0].re) * Math.cosh(a[0].im), -Math.sin(a[0].re) * Math.sinh(a[0].im))
        : exactCos(toNum(a[0], "cos")),
    tan: (a: any[]) => exactTan(toNum(a[0], "tan")),
    asin: (a: any[]) => Math.asin(realDomain("asin", a[0], (n) => n >= -1 && n <= 1, "values from -1 to 1")),
    acos: (a: any[]) => Math.acos(realDomain("acos", a[0], (n) => n >= -1 && n <= 1, "values from -1 to 1")),
    atan: (a: any[]) => Math.atan(toNum(a[0], "atan")),
    atan2: (a: any[]) => Math.atan2(toNum(a[0], "atan2"), toNum(a[1], "atan2")),
    sinh: (a: any[]) => Math.sinh(toNum(a[0], "sinh")),
    cosh: (a: any[]) => Math.cosh(toNum(a[0], "cosh")),
    tanh: (a: any[]) => Math.tanh(toNum(a[0], "tanh")),
    sqrt: (a: any[]) => {
      const v = a[0]
      if (isComplex(v)) return complexPow(v, complex(0.5, 0))
      if (isQuantity(v)) return quantityRoot(v, 2, "sqrt")
      const n = toNum(v, "sqrt")
      if (n < 0) return complex(0, Math.sqrt(-n))
      return Math.sqrt(n)
    },
    cbrt: (a: any[]) => {
      if (isQuantity(a[0])) return quantityRoot(a[0], 3, "cbrt")
      return Math.cbrt(toNum(a[0], "cbrt"))
    },
    nthroot: (a: any[]) => {
      const x = toNum(a[0], "nthroot")
      const n = toNum(a[1], "nthroot")
      if (n === 0) throw new Error("nthroot: the root can't be 0")
      if (x < 0) {
        if (Number.isInteger(n) && Math.abs(n) % 2 === 1) return -Math.pow(-x, 1 / n)
        throw new Error(`nthroot: an even root of a negative number isn't a real number`)
      }
      return Math.pow(x, 1 / n)
    },
    abs: (a: any[]) => (isComplex(a[0]) ? Math.hypot(a[0].re, a[0].im) : keepUnit(a[0], "abs", Math.abs)),
    log: (a: any[]) => {
      const x = realDomain("log", a[0], (n) => n > 0, "positive numbers")
      if (a.length > 1) {
        const b = realDomain("log base", a[1], (n) => n > 0 && n !== 1, "positive numbers other than 1")
        return Math.log(x) / Math.log(b)
      }
      return Math.log10(x)
    },
    ln: (a: any[]) => Math.log(realDomain("ln", a[0], (n) => n > 0, "positive numbers")),
    ncr: (a: any[], ctx?: any) => {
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
    npr: (a: any[], ctx?: any) => {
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
      return m[0].map((_: any, i: number) => m.map((r: any) => r[i]))
    },
    matmul: (a) => {
      const A = requireMatrix(a[0], "matmul")
      const B = requireMatrix(a[1], "matmul")
      if (A[0].length !== B.length)
        throw new Error(`matmul: incompatible dimensions ${A.length}x${A[0].length} and ${B.length}x${B[0].length}`)
      return LinearAlgebra.multiply(A, B)
    },
    det: (a: any[]) => LinearAlgebra.det(requireSquare(a[0], "det")),
    trace: (a: any[]) => LinearAlgebra.trace(requireSquare(a[0], "trace")),
    rref: (a: any[]) => LinearAlgebra.rref(requireMatrix(a[0], "rref")),
    rank: (a: any[]) => LinearAlgebra.rank(requireMatrix(a[0], "rank")),
    norm: (a: any[]) => {
      let p: any = undefined
      if (a.length === 2) {
        p = a[1]
        if (typeof p === "string" && p.trim().toLowerCase() === "inf") p = Infinity
        if (typeof p !== "number" && p !== "fro") throw new Error('norm needs p = 1, 2, or "inf"')
      }
      if (!Array.isArray(a[0])) throw new Error("norm needs a list or matrix of numbers")
      return LinearAlgebra.norm(a[0], p)
    },
    eigenvalues: (a: any[]) => LinearAlgebra.eigenvalues(requireSquare(a[0], "eigenvalues")),
    eig: (a: any[]) => LinearAlgebra.eigenvalues(requireSquare(a[0], "eig")),
    inv: (a: any[]) => LinearAlgebra.inv(requireSquare(a[0], "inv")),
    linsolve: (a: any[]) => {
      if (!LinearAlgebra.isVector(a[1])) throw new Error("linsolve needs a matrix and a vector: linsolve(A, b)")
      return LinearAlgebra.solve(requireSquare(a[0], "linsolve"), a[1])
    },
    dot: (a: any[]) => {
      if (!LinearAlgebra.isVector(a[0]) || !LinearAlgebra.isVector(a[1]))
        throw new Error("dot needs two lists of numbers")
      return LinearAlgebra.dot(a[0], a[1])
    },
    cross: (a: any[]) => {
      if (!LinearAlgebra.isVector(a[0]) || !LinearAlgebra.isVector(a[1]))
        throw new Error("cross needs two lists of numbers")
      return LinearAlgebra.cross(a[0], a[1])
    },
    eye: (a: any[]) => {
      const n = toNum(a[0], "eye")
      matrixDimensions(n, n)
      return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)))
    },
    ones: (a: any[]) => makeMatrix(a, 1),
    zeros: (a: any[]) => makeMatrix(a, 0),
    zip: (a: any[]) => {
      if (!a.every(Array.isArray)) throw new Error("zip needs lists")
      const len = Math.min(...a.filter(Array.isArray).map((arr) => arr.length))
      if (len === Infinity) return []
      return Array.from({ length: len }, (_, i) => a.map((arr) => arr[i]))
    },
    stack: (a: any[]) => a.flat(1),
    take: (a: any[]) => {
      if (!Array.isArray(a[0])) throw new Error("take needs a list")
      return a[0].slice(0, toNum(a[1], "take"))
    },
    unique: (a: any[]) => (Array.isArray(a[0]) ? [...new Set(a[0])] : a[0]),
    upper: (a: any[]) => String(a[0]).toUpperCase(),
    lower: (a: any[]) => String(a[0]).toLowerCase(),
    trim: (a: any[]) => String(a[0]).trim(),
    slice: (a: any[]) =>
      Array.isArray(a[0])
        ? a[0].slice(toNum(a[1], "slice"), a[2] !== undefined ? toNum(a[2], "slice") : undefined)
        : String(a[0]).slice(toNum(a[1], "slice"), a[2] !== undefined ? toNum(a[2], "slice") : undefined),
    len: (a: any[]) => {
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
    sum: (a: any[]) => {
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
    avg: (a: any[]) => {
      const list = valueList(a, "avg")
      // Plain numbers: one exact division, so typed decimals average exactly.
      if (list.length && list.every((v) => typeof v === "number" && Number.isFinite(v)))
        return statisticsMean(list as number[])
      const total = FUNCTIONS.sum([list])
      if (
        typeof total === "number" &&
        !Number.isFinite(total) &&
        list.every((v) => typeof v === "number" && Number.isFinite(v))
      ) {
        const scale = list.reduce((max, n) => Math.max(max, Math.abs(n)), 0)
        return (compensatedSum(scaledNumbers(list, scale)) / list.length) * scale
      }
      return evalBinary("/", total, list.length)
    },
    mean: (a: any[]) => FUNCTIONS.avg(a),
    min: (a: any[]) => extremum(a, "min", "<"),
    max: (a: any[]) => extremum(a, "max", ">"),
    pmt: (a: any[]) => {
      const r = toNum(a[0], "pmt"),
        n = toNum(a[1], "pmt"),
        pv = toNum(a[2], "pmt")
      if (n === 0) throw new Error("pmt: number of periods can't be 0")
      if (r === 0) return -pv / n
      if (r > -1) return -pv * (r / -Math.expm1(-n * Math.log1p(r)))
      const pvif = Math.pow(1 + r, n)
      return -(r * pv * pvif) / (pvif - 1)
    },
    pv: (a: any[]) => toNum(a[2], "pv") / Math.pow(1 + toNum(a[0], "pv"), toNum(a[1], "pv")),
    fv: (a: any[]) => toNum(a[2], "fv") * Math.pow(1 + toNum(a[0], "fv"), toNum(a[1], "fv")),
    plot: (a) => {
      const xKey = a[1] || "x"
      const xArr = Array.isArray(a[0]) ? a[0] : [a[0]]
      const yArr = Array.isArray(a[1]) && Array.isArray(a[0]) ? a[1] : null

      let data
      if (yArr) {
        data = xArr.map((v: any, i: number) => ({
          x: Number(v),
          y: Number(yArr[i]),
        }))
      } else {
        data = xArr.map((v: any, i: number) =>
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
        data: a[0].map((v: any, i: number) => ({ x: toNum(v, "scatter"), y: toNum(a[1][i], "scatter") })),
        xKey: "x",
        yKeys: ["y"],
        chartType: "scatter",
      }
    },
    checkbox: (a) => !!a[0],
    slider: (a) => toNum(a[2] ?? a[0], "slider"),
    if: (a: any[]) => (a[0] ? a[1] : a[2]),
    map: (a: any[], ctx) => (Array.isArray(a[0]) ? a[0].map((it) => evaluateAst(a[1], ctx, it)) : []),
    filter: (a: any[], ctx) => (Array.isArray(a[0]) ? a[0].filter((it) => evaluateAst(a[1], ctx, it)) : []),
    pluck: (a: any[]) =>
      Array.isArray(a[0])
        ? a[0].map((it: any) =>
            it !== null && typeof it === "object" && Object.hasOwn(it, a[1]) ? it[a[1]] : undefined,
          )
        : [],
    sort: (a: any[]) => {
      if (!Array.isArray(a[0])) throw new Error("sort needs a list")
      const keyed = a[0].map((item: unknown) => ({
        item,
        key:
          a[1] === undefined
            ? item
            : item !== null && typeof item === "object" && Object.hasOwn(item, a[1])
              ? (item as Record<string, unknown>)[a[1]]
              : undefined,
      }))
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
    deriv: (a: any[], ctx: any) => derivative(callableFromValue(a[0], ctx, "deriv"), toNum(a[1], "deriv")),
    integrate: (a: any[], ctx: any) =>
      integral(callableFromValue(a[0], ctx, "integrate"), toNum(a[1], "integrate"), toNum(a[2], "integrate")),
    read_csv: (a: any[]) => {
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
    dataframe: (a: any[]) => makeDataFrame(a[0]),
    linreg: (a: any[]) => {
      const x = Array.isArray(a[0]) ? a[0] : []
      const y = Array.isArray(a[1]) ? a[1] : []
      if (x.length !== y.length || x.length < 2)
        throw new Error("linreg needs two lists of the same length (at least 2 points)")
      const reg = linearRegression(
        x.map((v: any) => toNum(v, "linreg")),
        y.map((v: any) => toNum(v, "linreg")),
      )
      return {
        ...reg,
        predict: (args: any) => {
          if (Array.isArray(args)) {
            if (args.length !== 1) throw new Error(`predict expects 1 argument, got ${args.length}`)
            return reg.predict(toNum(args[0], "predict"))
          }
          return reg.predict(toNum(args, "predict"))
        },
      }
    },
    regress: (a: any[]) => FUNCTIONS.linreg(a),
    median: (a: any[]) => median(numberList(a, "median")),
    stdev: (a: any[]) => standardDeviation(numberList(a, "stdev")),
    normal: (a: any[]) => {
      const mean = a[0] === undefined ? 0 : toNum(a[0], "normal")
      const std = a[1] === undefined ? 1 : toNum(a[1], "normal")
      if (!(std > 0)) throw new Error("normal: standard deviation must be positive")
      return {
        cdf: (a: any[]) => {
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
        pdf: (a: any[]) =>
          (1 / (std * Math.sqrt(2 * Math.PI))) * Math.exp(-0.5 * Math.pow((toNum(a[0], "pdf") - mean) / std, 2)),
        sample: () => {
          const u = 1 - Math.random()
          const v = Math.random()
          const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v)
          return z * std + mean
        },
      }
    },
    first: (a: any[]) => {
      if (!Array.isArray(a[0])) return a[0]
      if (!a[0].length) throw new Error("first: the list is empty")
      return a[0][0]
    },
    last: (a: any[]) => {
      if (!Array.isArray(a[0])) return a[0]
      if (!a[0].length) throw new Error("last: the list is empty")
      return a[0][a[0].length - 1]
    },
    pow: (a: any[]) => evalBinary("^", a[0], a[1]),
    variance: (a: any[]) => standardDeviation(numberList(a, "variance")) ** 2,
    length: (a: any[]) => FUNCTIONS.len(a),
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
    floor: (a: any[]) => keepUnit(a[0], "floor", Math.floor),
    ceil: (a: any[]) => keepUnit(a[0], "ceil", Math.ceil),
    stddev: (a: any[]) => FUNCTIONS.stdev(a),
    std: (a: any[]) => FUNCTIONS.stdev(a),
    corr: (a: any[]) => {
      const x = Array.isArray(a[0]) ? a[0].map((v: any) => toNum(v, "corr")) : []
      const y = Array.isArray(a[1]) ? a[1].map((v: any) => toNum(v, "corr")) : []
      if (x.length !== y.length || x.length < 2)
        throw new Error("corr needs two lists of the same length (at least 2 values)")
      return correlation(x, y)
    },
    correl: (a: any[]) => FUNCTIONS.corr(a),
    mode: (a: any[]) => {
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
    simplify: (a: any[]) => formatSymbolicAst(simplifyAst(parseExpression(String(a[0])))),
    expand: (a: any[]) => formatSymbolicAst(expandAst(parseExpression(String(a[0])))),
    factor: (a: any[]) => formatSymbolicAst(factorAst(parseExpression(String(a[0])))),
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
  return { functions: FUNCTIONS, zeroArgFunctions }
}
