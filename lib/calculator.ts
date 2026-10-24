// =============================================================================
// FROZEN SURFACE (see lib/CALCULATOR_OWNED.md)
// Canonical Native Calca engine. Prefer UI/templates/math-engine changes.
// Product imports: @/lib/calculator or @/lib/math (re-exports).
// =============================================================================
// Ultimate math expression evaluator with units, arrays, objects, dates, natural language, and step-by-step

import { DataFrame } from "./dataframe";
import * as Papa from "papaparse";
import * as ss from "simple-statistics";
import { Algebra, Step } from "./algebra";
import { LinearAlgebra } from "./matrix";

// Simple LRU Cache implementation
class LRUCache<K, V> {
  private cache = new Map<K, V>();
  private maxSize: number;

  constructor(maxSize: number = 50) {
    this.maxSize = maxSize;
  }

  get(key: K): V | undefined {
    const value = this.cache.get(key);
    if (value !== undefined) {
      // Move to end (most recently used)
      this.cache.delete(key);
      this.cache.set(key, value);
    }
    return value;
  }

  set(key: K, value: V): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxSize) {
      // Remove oldest (first) entry
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) {
        this.cache.delete(firstKey);
      }
    }
    this.cache.set(key, value);
  }

  has(key: K): boolean {
    return this.cache.has(key);
  }

  delete(key: K): boolean {
    return this.cache.delete(key);
  }

  clear(): void {
    this.cache.clear();
  }

  get size(): number {
    return this.cache.size;
  }
}

export interface EvaluationResult {
  value: any;
  steps?: Step[];
  unit?: string;
  type:
    | "number"
    | "string"
    | "boolean"
    | "error"
    | "plot"
    | "table"
    | "dataframe"
    | "date"
    | "array"
    | "object"
    | "complex"
    | "quantity";
}

export interface CustomFunctionDefinition {
  name: string;
  params: string[];
  body: string;
}

export interface Complex {
  re: number;
  im: number;
  __custom_type: "complex";
}
export interface Quantity {
  val: number;
  unit: string;
  __custom_type: "quantity";
}

// Registries for expansibility (with size limits)
const MAX_DYNAMIC_ENTRIES = 100;
let DYNAMIC_UNITS: Record<
  string,
  { factor: number; type: string; base: string }
> = {};
let DYNAMIC_CONSTANTS: Record<string, number> = {};

// Cleanup function to prevent memory bloat
function cleanupDynamicRegistries() {
  const unitKeys = Object.keys(DYNAMIC_UNITS);
  const constKeys = Object.keys(DYNAMIC_CONSTANTS);

  if (unitKeys.length > MAX_DYNAMIC_ENTRIES) {
    // Keep only the most recent entries
    const toKeep = unitKeys.slice(-MAX_DYNAMIC_ENTRIES / 2);
    DYNAMIC_UNITS = Object.fromEntries(
      toKeep.map((k) => [k, DYNAMIC_UNITS[k]])
    );
  }

  if (constKeys.length > MAX_DYNAMIC_ENTRIES) {
    const toKeep = constKeys.slice(-MAX_DYNAMIC_ENTRIES / 2);
    DYNAMIC_CONSTANTS = Object.fromEntries(
      toKeep.map((k) => [k, DYNAMIC_CONSTANTS[k]])
    );
  }
}

export function clearCaches() {
  DYNAMIC_UNITS = {};
  DYNAMIC_CONSTANTS = {};
  FETCH_CACHE.clear();
}

export function registerUnit(
  name: string,
  factor: number,
  type: string,
  base: string = "",
) {
  DYNAMIC_UNITS[name.toLowerCase()] = { factor, type, base: base || name };
}

export function registerConstant(name: string, value: number) {
  DYNAMIC_CONSTANTS[name] = value;
}

// Math constants library
export const MATH_CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  PI: Math.PI,
  e: Math.E,
  E: Math.E,
  tau: 2 * Math.PI,
  TAU: 2 * Math.PI,
  phi: (1 + Math.sqrt(5)) / 2,
  PHI: (1 + Math.sqrt(5)) / 2,
  true: 1,
  false: 0,
  c: 299792458, // Speed of light
  G: 6.6743e-11, // Gravitational constant
  h: 6.62607015e-34, // Planck constant
  kB: 1.380649e-23, // Boltzmann constant
  NA: 6.02214076e23, // Avogadro constant
};

export const UNIT_CONVERSIONS: Record<
  string,
  { factor: number; type: string; base: string }
> = {
  m: { factor: 1, type: "length", base: "m" },
  km: { factor: 1000, type: "length", base: "m" },
  cm: { factor: 0.01, type: "length", base: "m" },
  mm: { factor: 0.001, type: "length", base: "m" },
  mi: { factor: 1609.344, type: "length", base: "m" },
  ft: { factor: 0.3048, type: "length", base: "m" },
  in: { factor: 0.0254, type: "length", base: "m" },
  kg: { factor: 1, type: "weight", base: "kg" },
  g: { factor: 0.001, type: "weight", base: "kg" },
  lb: { factor: 0.453592, type: "weight", base: "kg" },
  s: { factor: 1, type: "time", base: "s" },
  min: { factor: 60, type: "time", base: "s" },
  hr: { factor: 3600, type: "time", base: "s" },
  day: { factor: 86400, type: "time", base: "s" },
  C: { factor: 1, type: "temperature", base: "C" },
  F: { factor: 1, type: "temperature", base: "F" },
};

const EXCHANGE_RATES: Record<string, number> = {
  usd: 1,
  eur: 0.92,
  gbp: 0.78,
  jpy: 150,
  brl: 5.0,
};

// Spelled-out / plural names → canonical UNIT_CONVERSIONS key.
const UNIT_ALIASES: Record<string, string> = {
  meter: "m", meters: "m", metre: "m", metres: "m",
  kilometer: "km", kilometers: "km", kilometre: "km", kilometres: "km",
  centimeter: "cm", centimeters: "cm", centimetre: "cm", centimetres: "cm",
  millimeter: "mm", millimeters: "mm", millimetre: "mm", millimetres: "mm",
  mile: "mi", miles: "mi",
  foot: "ft", feet: "ft",
  inch: "in", inches: "in",
  kilogram: "kg", kilograms: "kg", kgs: "kg",
  gram: "g", grams: "g",
  pound: "lb", pounds: "lb", lbs: "lb",
  sec: "s", secs: "s", second: "s", seconds: "s",
  mins: "min", minute: "min", minutes: "min",
  h: "hr", hrs: "hr", hour: "hr", hours: "hr",
  days: "day",
  c: "C", celsius: "C",
  f: "F", fahrenheit: "F",
};

type UnitInfo = { factor: number; type: string; base: string };

/** Resolve a unit name (case-insensitive, plural/spelled-out OK) or null. */
function resolveUnit(name: string): UnitInfo | null {
  const nl = name.toLowerCase();
  const key = UNIT_ALIASES[nl] ?? nl;
  const info =
    UNIT_CONVERSIONS[key] ??
    UNIT_CONVERSIONS[key.toUpperCase()] ??
    DYNAMIC_UNITS[nl];
  if (info) return info;
  if (EXCHANGE_RATES[nl])
    return { factor: 1 / EXCHANGE_RATES[nl], type: "currency", base: "usd" };
  return null;
}

export const logs: string[] = [];
export function log(message: string) {
  logs.push(`${new Date().toLocaleTimeString()}: ${message}`);
}

export function getLogs(): string[] {
  return [...logs];
}

export function clearLogs(): void {
  logs.length = 0;
}

// Execution Safety
class ExecutionLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExecutionLimitError";
  }
}

export interface ExecutionContext {
  variables: any;
  customFunctions?: any;
  evaluateAst: (node: AstNode, ctx: ExecutionContext, item?: any) => any;
  opsCount: number;
  startTime: number;
  depth: number;
}

const MAX_OPS = 50000;
const MAX_TIME_MS = 1000;
const MAX_DEPTH = 1000;

function checkLimits(ctx: ExecutionContext) {
  ctx.opsCount++;
  if (ctx.opsCount > MAX_OPS)
    throw new ExecutionLimitError("Operation limit exceeded");
  if (Date.now() - ctx.startTime > MAX_TIME_MS)
    throw new ExecutionLimitError("Time limit exceeded");
}

// Helpers
function isComplex(v: any): v is Complex {
  return v && typeof v === "object" && v.__custom_type === "complex";
}
function complex(re: number, im: number = 0): Complex {
  return { re, im, __custom_type: "complex" };
}
function isQuantity(v: any): v is Quantity {
  return v && typeof v === "object" && v.__custom_type === "quantity";
}
function quantity(val: number, unit: string): Quantity {
  return { val, unit, __custom_type: "quantity" };
}

function evalBinary(op: string, left: any, right: any): any {
  if (op === "..") {
    const start = Math.floor(Number(left)),
      end = Math.floor(Number(right));
    if (isNaN(start) || isNaN(end)) return [];
    const len = Math.abs(end - start) + 1;
    if (len > 2000) throw new ExecutionLimitError("Range too large (max 2000)");
    const step = end >= start ? 1 : -1;
    return Array.from({ length: len }, (_, i) => start + i * step);
  }

  // Matrix Operations (Check first)
  if (
    LinearAlgebra.isMatrix(left) ||
    LinearAlgebra.isMatrix(right) ||
    LinearAlgebra.isVector(left) ||
    LinearAlgebra.isVector(right)
  ) {
    try {
      if (op === "+") return LinearAlgebra.add(left, right);
      if (op === "-") return LinearAlgebra.sub(left, right);
      if (op === "*") return LinearAlgebra.multiply(left, right);
    } catch (e) {
      // Fallthrough or return error? strictly speaking we should fail here if types match matrix logic
      // But maybe we want array-wise operations if LinearAlgebra fails?
      // For now, let's trust LinearAlgebra or propagate error
    }
  }

  if (Array.isArray(left) && Array.isArray(right)) {
    const len = Math.max(left.length, right.length);
    return Array.from({ length: len }, (_, i) =>
      evalBinary(op, left[i] ?? 0, right[i] ?? 0),
    );
  }
  if (Array.isArray(left)) return left.map((v) => evalBinary(op, v, right));
  if (Array.isArray(right)) return right.map((v) => evalBinary(op, left, v));

  if (isQuantity(left) || isQuantity(right)) {
    const l = isQuantity(left) ? left : quantity(Number(left), "");
    const r = isQuantity(right) ? right : quantity(Number(right), "");
    const lUnit = l.unit.toLowerCase(),
      rUnit = r.unit.toLowerCase();
    if (lUnit === rUnit || !rUnit)
      return quantity(evalBinary(op, l.val, r.val), l.unit);
    if (!lUnit) return quantity(evalBinary(op, l.val, r.val), r.unit);
    const lInfo = resolveUnit(lUnit);
    const rInfo = resolveUnit(rUnit);
    if (lInfo && rInfo && lInfo.type === rInfo.type) {
      const lBaseVal = l.val * lInfo.factor;
      const rBaseVal = r.val * rInfo.factor;
      const resVal = evalBinary(op, lBaseVal, rBaseVal);
      return quantity(resVal / lInfo.factor, l.unit); // Return in left unit by default
    }
    if (EXCHANGE_RATES[lUnit] && EXCHANGE_RATES[rUnit]) {
      const lUsd = l.val / EXCHANGE_RATES[lUnit];
      const rUsd = r.val / EXCHANGE_RATES[rUnit];
      const resVal = evalBinary(op, lUsd, rUsd);
      return quantity(resVal * EXCHANGE_RATES[lUnit], l.unit);
    }
    return NaN;
  }

  if (isComplex(left) || isComplex(right)) {
    const l = isComplex(left) ? left : complex(Number(left), 0),
      r = isComplex(right) ? right : complex(Number(right), 0);
    switch (op) {
      case "+":
        return complex(l.re + r.re, l.im + r.im);
      case "-":
        return complex(l.re - r.re, l.im - r.im);
      case "*":
        return complex(l.re * r.re - l.im * r.im, l.re * r.im + l.im * r.re);
      case "/": {
        const d = r.re * r.re + r.im * r.im;
        return d === 0
          ? NaN
          : complex(
              (l.re * r.re + l.im * r.im) / d,
              (l.im * r.re - l.re * r.im) / d,
            );
      }
      case "^": {
        if (r.im === 0) {
          const mag = Math.pow(l.re * l.re + l.im * l.im, r.re / 2);
          const arg = Math.atan2(l.im, l.re) * r.re;
          return complex(mag * Math.cos(arg), mag * Math.sin(arg));
        }
        return NaN;
      }
      case "==":
        return l.re === r.re && l.im === r.im ? 1 : 0;
      default:
        return NaN;
    }
  }

  const l = Number(left),
    r = Number(right);
  switch (op) {
    case "+":
      return l + r;
    case "-":
      return l - r;
    case "*":
      return l * r;
    case "/":
      if (r === 0) throw new Error("Division by zero");
      return l / r;
    case "^":
      return Math.pow(l, r);
    case "%":
      return l % r;
    case "mod":
      return l % r;
    case ">":
      return l > r ? 1 : 0;
    case "<":
      return l < r ? 1 : 0;
    case ">=":
      return l >= r ? 1 : 0;
    case "<=":
      return l <= r ? 1 : 0;
    case "==":
      return l === r ? 1 : 0;
    case "!=":
      return l !== r ? 1 : 0;
    case "&&":
      return l && r ? 1 : 0;
    case "||":
      return l || r ? 1 : 0;
    case "xor":
      return (l && !r) || (!l && r) ? 1 : 0;
    case "=>":
      return r;
    default:
      return 0;
  }
}

// LRU cache for fetch/read_csv results (max 20 entries, ~5MB assuming 250KB per entry)
const FETCH_CACHE = new LRUCache<string, any>(20);

// Helper to convert array of arrays to list of objects for DataFrame
function toDataFrameData(data: any[]): any[] {
  if (!data.length) return [];
  if (Array.isArray(data[0])) {
    // Assume first row is header if strings, otherwise col_0, col_1
    const hasHeader = data[0].every((c: any) => typeof c === "string");
    if (hasHeader) {
      const headers = data[0];
      return data.slice(1).map((row) => {
        const obj: any = {};
        headers.forEach((h: string, i: number) => (obj[h] = row[i]));
        return obj;
      });
    } else {
      return data.map((row) => {
        const obj: any = {};
        row.forEach((v: any, i: number) => (obj[`col_${i}`] = v));
        return obj;
      });
    }
  }
  return data;
}

// URL safety check - blocks private networks and localhost to prevent SSRF
function isUrlAllowed(urlString: string): boolean {
  try {
    const url = new URL(urlString);

    // Only allow http and https
    if (!["http:", "https:"].includes(url.protocol)) {
      return false;
    }

    const hostname = url.hostname.toLowerCase();

    // Block localhost and variations
    if (["localhost", "127.0.0.1", "0.0.0.0", "::1"].includes(hostname)) {
      return false;
    }

    // Block private IP ranges
    const privateIpPatterns = [
      /^10\./,                    // 10.0.0.0/8
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./, // 172.16.0.0/12
      /^192\.168\./,              // 192.168.0.0/16
      /^169\.254\./,              // Link-local
      /^fc00:/i,                  // IPv6 private
      /^fe80:/i,                  // IPv6 link-local
      /\.local$/i,                // mDNS
      /\.internal$/i,             // Internal domains
    ];

    if (privateIpPatterns.some(pattern => pattern.test(hostname))) {
      return false;
    }

    // Block metadata endpoints (cloud providers)
    if (hostname === "169.254.169.254") {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

const FUNCTIONS: Record<string, (args: any[], ctx?: any) => any> = {
  fetch: (a) => {
    const url = String(a[0]);

    // Security check
    if (!isUrlAllowed(url)) {
      return `Error: URL not allowed (private networks blocked)`;
    }

    const cached = FETCH_CACHE.get(url);
    if (cached !== undefined) return cached;
    FETCH_CACHE.set(url, "Loading...");
    fetch(url)
      .then((r) => r.json())
      .then((data) => {
        FETCH_CACHE.set(url, data);
      })
      .catch((e) => {
        FETCH_CACHE.set(url, `Error: ${e.message}`);
      });
    return FETCH_CACHE.get(url);
  },
  unit: (a) => {
    registerUnit(String(a[0]), Number(a[1]), String(a[2] || "custom"));
    cleanupDynamicRegistries();
    return `Unit ${a[0]} ok`;
  },
  const: (a) => {
    registerConstant(String(a[0]), Number(a[1]));
    cleanupDynamicRegistries();
    return `Const ${a[0]} ok`;
  },
  sin: (a: any[]) =>
    isComplex(a[0])
      ? complex(
          Math.sin(a[0].re) * Math.cosh(a[0].im),
          Math.cos(a[0].re) * Math.sinh(a[0].im),
        )
      : Math.sin(Number(a[0])),
  cos: (a: any[]) =>
    isComplex(a[0])
      ? complex(
          Math.cos(a[0].re) * Math.cosh(a[0].im),
          -Math.sin(a[0].re) * Math.sinh(a[0].im),
        )
      : Math.cos(Number(a[0])),
  tan: (a: any[]) => Math.tan(Number(a[0])),
  asin: (a: any[]) => Math.asin(Number(a[0])),
  acos: (a: any[]) => Math.acos(Number(a[0])),
  atan: (a: any[]) => Math.atan(Number(a[0])),
  atan2: (a: any[]) => Math.atan2(Number(a[0]), Number(a[1])),
  sinh: (a: any[]) => Math.sinh(Number(a[0])),
  cosh: (a: any[]) => Math.cosh(Number(a[0])),
  tanh: (a: any[]) => Math.tanh(Number(a[0])),
  sqrt: (a: any[]) => Math.sqrt(Number(a[0])),
  abs: (a: any[]) => Math.abs(Number(a[0])),
  log: (a: any[]) =>
    a.length > 1
      ? Math.log(Number(a[0])) / Math.log(Number(a[1]))
      : Math.log10(Number(a[0])),
  ln: (a: any[]) => Math.log(Number(a[0])),
  exp: (a) => {
    if (isComplex(a[0])) {
      const mag = Math.exp(a[0].re);
      return complex(mag * Math.cos(a[0].im), mag * Math.sin(a[0].im));
    }
    return Math.exp(Number(a[0]));
  },
  // dot: implemented below via LinearAlgebra
  transpose: (a) =>
    Array.isArray(a[0])
      ? a[0][0].map((_: any, i: number) => a[0].map((r: any) => r[i]))
      : a[0],
  matmul: (a) => {
    const A = a[0],
      B = a[1];
    if (
      !Array.isArray(A) ||
      !Array.isArray(B) ||
      !Array.isArray(A[0]) ||
      !Array.isArray(B[0])
    )
      return 0;
    const r1 = A.length,
      c1 = A[0].length,
      r2 = B.length,
      c2 = B[0].length;
    if (c1 !== r2) return "Dim Error";
    const res = Array.from({ length: r1 }, () =>
      Array.from({ length: c2 }, () => 0),
    );
    for (let i = 0; i < r1; i++)
      for (let j = 0; j < c2; j++)
        for (let k = 0; k < c1; k++) res[i][j] += A[i][k] * B[k][j];
    return res;
  },
  det: (a: any[]) => {
    const M = a[0];
    if (!Array.isArray(M) || M.length !== M[0]?.length) return 0;
    const n = M.length;
    if (n === 1) return M[0][0];
    if (n === 2) return M[0][0] * M[1][1] - M[0][1] * M[1][0];
    if (n === 3) {
      return (
        M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) -
        M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) +
        M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0])
      );
    }
    return 0;
  },
  inv: (a: any[]) => {
    const M = a[0];
    if (!Array.isArray(M) || M.length !== M[0]?.length || M.length > 2)
      return M;
    const d = M[0][0] * M[1][1] - M[0][1] * M[1][0];
    if (d === 0) return M;
    return [
      [M[1][1] / d, -M[0][1] / d],
      [-M[1][0] / d, M[0][0] / d],
    ];
  },
  eye: (a: any[]) =>
    Array.from({ length: Number(a[0]) }, (_, i) =>
      Array.from({ length: Number(a[0]) }, (_, j) => (i === j ? 1 : 0)),
    ),
  ones: (a: any[]) =>
    Array.from({ length: Number(a[0]) }, () =>
      Array.from({ length: Number(a[1] || a[0]) }, () => 1),
    ),
  zeros: (a: any[]) =>
    Array.from({ length: Number(a[0]) }, () =>
      Array.from({ length: Number(a[1] || a[0]) }, () => 0),
    ),
  zip: (a: any[]) => {
    const len = Math.min(...a.filter(Array.isArray).map((arr) => arr.length));
    if (len === Infinity) return [];
    return Array.from({ length: len }, (_, i) => a.map((arr) => arr[i]));
  },
  stack: (a: any[]) => a.flat(1),
  take: (a: any[]) => (Array.isArray(a[0]) ? a[0].slice(0, Number(a[1])) : []),
  unique: (a: any[]) => (Array.isArray(a[0]) ? [...new Set(a[0])] : a[0]),
  upper: (a: any[]) => String(a[0]).toUpperCase(),
  lower: (a: any[]) => String(a[0]).toLowerCase(),
  trim: (a: any[]) => String(a[0]).trim(),
  slice: (a: any[]) =>
    String(a[0]).slice(Number(a[1]), a[2] ? Number(a[2]) : undefined),
  len: (a: any[]) =>
    Array.isArray(a[0]) || typeof a[0] === "string" ? a[0].length : 0,
  lookup: (a) => {
    const key = a[0],
      keys = a[1],
      values = a[2];
    if (!Array.isArray(keys) || !Array.isArray(values)) return null;
    const idx = keys.indexOf(key);
    return idx !== -1 ? values[idx] : null;
  },
  round: (a) => {
    const val = Number(a[0]),
      digits = Number(a[1] || 0);
    const p = Math.pow(10, digits);
    return Math.round(val * p) / p;
  },
  sum: (a: any[]) => {
    const list = Array.isArray(a[0]) ? a[0].flat(Infinity) : a;
    return list.reduce((s: number, v: any) => {
      const n = Number(isQuantity(v) ? v.val : isComplex(v) ? v.re : v);
      return s + (isNaN(n) ? 0 : n);
    }, 0);
  },
  avg: (a: any[]) => {
    const list = Array.isArray(a[0]) ? a[0].flat(Infinity) : [a[0]];
    const nums = list
      .map((v: any) => {
        if (isQuantity(v)) return v.val;
        if (isComplex(v)) return v.re;
        return Number(v);
      })
      .filter((n: any) => !isNaN(n));
    return nums.length
      ? nums.reduce((s: number, v: number) => s + v, 0) / nums.length
      : 0;
  },
  min: (a: any[]) =>
    Math.min(
      ...(Array.isArray(a[0]) ? a[0].flat(Infinity) : a)
        .map((v: any) => Number(isQuantity(v) ? v.val : v))
        .filter((n: number) => !isNaN(n)),
    ),
  max: (a: any[]) =>
    Math.max(
      ...(Array.isArray(a[0]) ? a[0].flat(Infinity) : a)
        .map((v: any) => Number(isQuantity(v) ? v.val : v))
        .filter((n: number) => !isNaN(n)),
    ),
  pmt: (a: any[]) => {
    const r = Number(a[0]),
      n = Number(a[1]),
      pv = Number(a[2]);
    if (r === 0) return -pv / n;
    const pvif = Math.pow(1 + r, n);
    return -(r * pv * pvif) / (pvif - 1);
  },
  pv: (a: any[]) => Number(a[2]) / Math.pow(1 + Number(a[0]), Number(a[1])),
  fv: (a: any[]) => Number(a[2]) * Math.pow(1 + Number(a[0]), Number(a[1])),
  plot: (a) => {
    const xKey = a[1] || "x";
    const xArr = Array.isArray(a[0]) ? a[0] : [a[0]];
    const yArr = Array.isArray(a[1]) && Array.isArray(a[0]) ? a[1] : null;

    let data;
    if (yArr) {
      // plot(xArr, yArr)
      data = xArr.map((v: any, i: number) => ({
        x: Number(v),
        y: Number(yArr[i]),
      }));
    } else {
      // plot(dataArr) or plot(objs)
      data = xArr.map((v: any, i: number) =>
        typeof v === "object" && v !== null && "x" in v
          ? v
          : { x: i, y: Number(v) },
      );
    }

    return {
      __custom_type: "plot",
      data,
      xKey,
      yKeys: Array.isArray(a[2]) ? a[2] : [a[2] || "y"],
      chartType: a[3] || "line",
    };
  },
  checkbox: (a) => !!a[0],
  slider: (a) => Number(a[2] ?? a[0]),
  if: (a: any[]) => (a[0] ? a[1] : a[2]),
  map: (a: any[], ctx) =>
    Array.isArray(a[0]) ? a[0].map((it) => evaluateAst(a[1], ctx, it)) : [],
  filter: (a: any[], ctx) =>
    Array.isArray(a[0]) ? a[0].filter((it) => evaluateAst(a[1], ctx, it)) : [],
  pluck: (a: any[]) =>
    Array.isArray(a[0]) ? a[0].map((it: any) => it[a[1]]) : [],
  sort: (a: any[]) =>
    [...(Array.isArray(a[0]) ? a[0] : [])].sort((x: any, y: any) =>
      (a[1] ? x[a[1]] : x) > (a[1] ? y[a[1]] : y) ? 1 : -1,
    ),
  deriv: (a: any[], ctx: any) => {
    // Handle custom function reference object
    const fName = a[0]?.__customFn || String(a[0]).toLowerCase();
    const f = ctx.customFunctions?.[fName] || FUNCTIONS[fName];
    if (!f) return 0;
    const wrapper = (args: any[]) =>
      typeof f === "function"
        ? f(args, ctx)
        : evaluateAst(parseExpression(f.body), {
            ...ctx,
            variables: { ...ctx.variables, [f.params[0]]: args[0] },
          });
    const x = Number(a[1]);
    return (wrapper([x + 1e-5]) - wrapper([x - 1e-5])) / 2e-5;
  },
  integrate: (a: any[], ctx: any) => {
    // integrate(f, min, max)
    // Uses Simpson's Rule
    // Handle custom function reference object
    const fName = a[0]?.__customFn || String(a[0]).toLowerCase();
    const min = Number(a[1]);
    const max = Number(a[2]);
    const steps = 1000; // Precision trade-off
    const h = (max - min) / steps;

    const f = ctx.customFunctions?.[fName] || FUNCTIONS[fName];
    if (!f) return 0; // Or throw error?

    const wrapper = (val: number) =>
      typeof f === "function"
        ? Number(f([val], ctx)) // Built-in functions usually expect array args
        : Number(
            evaluateAst(parseExpression(f.body), {
              ...ctx,
              variables: { ...ctx.variables, [f.params[0]]: val },
            }),
          );

    let sum = wrapper(min) + wrapper(max);

    for (let i = 1; i < steps; i += 2) {
      sum += 4 * wrapper(min + i * h);
    }
    for (let i = 2; i < steps - 1; i += 2) {
      sum += 2 * wrapper(min + i * h);
    }

    return (h / 3) * sum;
  },
  // Enterprise Features
  read_csv: (a: any[]) => {
    const url = String(a[0]);
    const cached = FETCH_CACHE.get(url);
    if (cached instanceof DataFrame) return cached;
    if (cached !== undefined) return cached;

    // If url starts with http, apply security check
    if (url.startsWith("http://") || url.startsWith("https://")) {
      if (!isUrlAllowed(url)) {
        return `Error: URL not allowed (private networks blocked)`;
      }
    }

    FETCH_CACHE.set(url, "Loading...");

    // If url starts with http, fetch it. If it is a raw string CSV, parse it.
    if (url.startsWith("http://") || url.startsWith("https://")) {
      Papa.parse(url, {
        download: true,
        header: true,
        dynamicTyping: true,
        complete: (results) => {
          FETCH_CACHE.set(url, new DataFrame(results.data));
        },
        error: (err) => {
          FETCH_CACHE.set(url, `Error: ${err.message}`);
        },
      });
    } else {
      const parsed = Papa.parse(url, { header: true, dynamicTyping: true });
      FETCH_CACHE.set(url, new DataFrame(parsed.data));
      return FETCH_CACHE.get(url);
    }
    return FETCH_CACHE.get(url);
  },

  // Matrix Algebra
  // Matrix Algebra definitions moved to line 384

  dataframe: (a: any[]) => new DataFrame(toDataFrameData(a[0])),
  linreg: (a: any[]) => {
    const x = Array.isArray(a[0]) ? a[0] : [];
    const y = Array.isArray(a[1]) ? a[1] : [];
    if (x.length !== y.length || x.length === 0) return NaN;
    const points = x.map((v: any, i: number) => [Number(v), Number(y[i])]);
    const lr = ss.linearRegression(points);
    const line = ss.linearRegressionLine(lr);
    return {
      slope: lr.m,
      intercept: lr.b,
      r2: ss.rSquared(points, line),
      predict: (val: number) => line(val),
    };
  },
  regress: (a: any[]) => FUNCTIONS.linreg(a),

  mean: (a: any[]) =>
    ss.mean(
      Array.isArray(a[0]) ? a[0].map((v: any) => Number(v)) : [Number(a[0])],
    ),
  median: (a: any[]) =>
    ss.median(
      Array.isArray(a[0]) ? a[0].map((v: any) => Number(v)) : [Number(a[0])],
    ),
  stdev: (a: any[]) =>
    ss.standardDeviation(
      Array.isArray(a[0]) ? a[0].map((v: any) => Number(v)) : [Number(a[0])],
    ),
  normal: (a: any[]) => {
    const mean = Number(a[0] || 0);
    const std = Number(a[1] || 1);
    // Return a "distribution" object that can be called? Or just properties
    return {
      cdf: (a: any[]) =>
        ss.cumulativeStdNormalProbability((Number(a[0]) - mean) / std),
      pdf: (a: any[]) =>
        (1 / (std * Math.sqrt(2 * Math.PI))) *
        Math.exp(-0.5 * Math.pow((Number(a[0]) - mean) / std, 2)),
      sample: () => {
        const u = 1 - Math.random();
        const v = Math.random();
        const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
        return z * std + mean;
      },
    };
  },
  first: (a: any[]) => (Array.isArray(a[0]) ? a[0][0] : a[0]),
  last: (a: any[]) => (Array.isArray(a[0]) ? a[0][a[0].length - 1] : a[0]),
  pow: (a: any[]) => Math.pow(Number(a[0]), Number(a[1])),
  variance: (a: any[]) => {
    const list = Array.isArray(a[0]) ? a[0].map(Number) : a.map(Number);
    return ss.variance(list);
  },
  length: (a: any[]) => FUNCTIONS.len(a),
  today: () => new Date(),
  now: () => new Date(),
  tomorrow: () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d;
  },
  yesterday: () => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d;
  },
  floor: (a: any[]) => Math.floor(Number(a[0])),
  ceil: (a: any[]) => Math.ceil(Number(a[0])),
  stddev: (a: any[]) => FUNCTIONS.stdev(a),
  std: (a: any[]) => FUNCTIONS.stdev(a),
  corr: (a: any[]) =>
    ss.sampleCorrelation(
      Array.isArray(a[0]) ? a[0].map(Number) : [],
      Array.isArray(a[1]) ? a[1].map(Number) : [],
    ),
  correl: (a: any[]) => FUNCTIONS.corr(a),
  mode: (a: any[]) =>
    ss.mode(Array.isArray(a[0]) ? a[0].map(Number) : a.map(Number)),
  solve: (a: any[], ctx: any) => {
    // solve(equation, variable?, guess?) - numerical solver with guess, returns number
    // solve(equation) - symbolic solver, returns number for single solution, string otherwise
    const eq = String(a[0]);
    const targetVar = a[1] ? String(a[1]) : undefined;
    const guess = a[2] !== undefined ? Number(a[2]) : undefined;

    // If guess is provided, use numerical solver and return number
    if (guess !== undefined) {
      const result = solveEquation(eq, ctx.variables || {}, targetVar, guess);
      if (result) return result.value;
    }

    // Use symbolic solver
    const symbolicResult = Algebra.solve(eq).result;

    // For single solution like "x = 5", extract and return the number
    const singleMatch = symbolicResult.match(/=\s*(-?[\d.]+)$/);
    if (singleMatch) return parseFloat(singleMatch[1]);

    // For multiple solutions or complex format, return the string
    return symbolicResult;
  },
  simplify: (a: any[]) => Algebra.simplify(String(a[0])).result,
  // Helper to get full object if needed
  _solveFull: (a: any[]) => Algebra.solve(String(a[0])),
  _simplifyFull: (a: any[]) => Algebra.simplify(String(a[0])),
};

// Parser
type TokenType =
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
  | "colon"
  | "pipe"
  | "dot"
  | "eof";
interface Token {
  type: TokenType;
  value?: string;
  num?: number;
}
export type AstNode =
  | { type: "number"; value: number }
  | { type: "string"; value: string }
  | { type: "identifier"; name: string }
  | { type: "binary"; op: string; left: AstNode; right: AstNode }
  | { type: "unary"; op: string; expr: AstNode }
  | { type: "call"; name: string; args: AstNode[] }
  | { type: "array"; elements: AstNode[] }
  | { type: "object"; properties: { key: string; value: AstNode }[] }
  | { type: "pipe"; left: AstNode; right: AstNode }
  | { type: "member"; object: AstNode; property: string }
  | { type: "index"; object: AstNode; index: AstNode }
  | { type: "invocation"; callee: AstNode; args: AstNode[] };

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (input.substr(i, 2) === "..") {
      tokens.push({ type: "operator", value: ".." });
      i += 2;
      continue;
    }
    if (input.substr(i, 2) === "&&") {
      tokens.push({ type: "operator", value: "&&" });
      i += 2;
      continue;
    }
    if (input.substr(i, 2) === "||") {
      tokens.push({ type: "operator", value: "||" });
      i += 2;
      continue;
    }
    if (input.substr(i, 3) === "xor") {
      tokens.push({ type: "operator", value: "xor" });
      i += 3;
      continue;
    }
    if (ch === ".") {
      tokens.push({ type: "dot", value: "." });
      i++;
      continue;
    }
    if ("(),[]{}|:,$€£!".includes(ch)) {
      let t: TokenType = "comma";
      if (ch === "|") t = "pipe";
      else if (ch === ":") t = "colon";
      else if (ch === "(") t = "lparen";
      else if (ch === ")") t = "rparen";
      else if (ch === "[") t = "lbracket";
      else if (ch === "]") t = "rbracket";
      else if (ch === "{") t = "lbrace";
      else if (ch === "}") t = "rbrace";
      else if ("$€£".includes(ch)) t = "identifier";
      else if (ch === "!") t = "operator";
      tokens.push({ type: t, value: ch });
      i++;
      continue;
    }
    if (["==", "!=", ">=", "<=", "=>"].includes(input.substr(i, 2))) {
      tokens.push({ type: "operator", value: input.substr(i, 2) });
      i += 2;
      continue;
    }
    if ("+-*/^%><=·×≥≤".includes(ch)) {
      tokens.push({ type: "operator", value: ch });
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      let v = "";
      i++;
      while (i < input.length && input[i] !== ch) v += input[i++];
      i++;
      tokens.push({ type: "string", value: v });
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let v = "";
      while (i < input.length && /[0-9._]/.test(input[i])) {
        if (input[i] !== "_") v += input[i];
        i++;
      }
      tokens.push({ type: "number", num: parseFloat(v) });
      if (
        i < input.length &&
        (/[a-zA-Z_π∞∑√$€£]/.test(input[i]) || input[i] === "(")
      )
        tokens.push({ type: "operator", value: "*" });
      continue;
    }
    if (/[a-zA-Z_π∞∑√]/.test(ch)) {
      let v = "";
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) v += input[i++];
      if (v === "" && "π∞∑√".includes(ch)) {
        v = ch;
        i++;
      }
      const lv = v.toLowerCase();
      if (lv === "and") tokens.push({ type: "operator", value: "&&" });
      else if (lv === "or") tokens.push({ type: "operator", value: "||" });
      else if (lv === "xor") tokens.push({ type: "operator", value: "xor" });
      else if (lv === "not") tokens.push({ type: "operator", value: "!" });
      else tokens.push({ type: "identifier", value: v });
      continue;
    }
    i++;
  }
  tokens.push({ type: "eof" });
  return tokens;
}

export function parseExpression(input: string): AstNode {
  const tokens = tokenize(input);
  let idx = 0;
  const curr = () => tokens[idx] || { type: "eof" },
    next = () => tokens[idx++],
    match = (t: string) => curr().type === t || curr().value === t,
    consume = (t: string) => (match(t) ? next() : null);
  const prim = (): AstNode => {
    const t = curr();
    let node: AstNode;
    if (t.type === "number") {
      next();
      node = { type: "number", value: t.num! };
    } else if (t.type === "string") {
      next();
      node = { type: "string", value: t.value! };
    } else if (t.type === "identifier") {
      const name = next().value!;
      if (consume("lparen")) {
        const args = [];
        if (!match("rparen"))
          do args.push(pipe());
          while (consume("comma"));
        consume("rparen");
        node = { type: "call", name, args };
      } else node = { type: "identifier", name };
    } else if (consume("lparen")) {
      node = pipe();
      consume("rparen");
    } else if (consume("lbracket")) {
      const elements = [];
      if (!match("rbracket"))
        do elements.push(pipe());
        while (consume("comma"));
      consume("rbracket");
      node = { type: "array", elements };
    } else if (consume("lbrace")) {
      const props = [];
      if (!match("rbrace"))
        do {
          let k = next().value!;
          consume("colon");
          props.push({ key: k, value: pipe() });
        } while (consume("comma"));
      consume("rbrace");
      node = { type: "object", properties: props };
    } else {
      throw new Error(`Unexpected token: ${curr().value} at ${curr().type}`);
    }
    while (true) {
      if (match("dot")) {
        consume("dot");
        const m = next().value!;
        node = { type: "member", object: node, property: m };
      } else if (consume("lbracket")) {
        const index = pipe();
        consume("rbracket");
        node = { type: "index", object: node, index };
      } else if (consume("lparen")) {
        const args = [];
        if (!match("rparen"))
          do args.push(pipe());
          while (consume("comma"));
        consume("rparen");
        node = { type: "invocation", callee: node, args } as any;
      } else break;
    }
    return node;
  };
  // Unary +/- bind looser than ^ so that -2^2 = -(2^2) = -4.
  const unary = (): AstNode => {
    if (match("operator") && "+-!".includes(curr().value!)) {
      const op = next().value!;
      const operand = unary();
      return {
        type: "unary",
        op,
        expr: op === "!" ? operand : binary(prec("^"), operand),
      };
    }
    return prim();
  };
  const prec = (op: string) => {
    if (op === "||") return 0.1;
    if (op === "&&") return 0.2;
    if (op === "xor") return 0.15;
    if (
      op === "==" ||
      op === "!=" ||
      op === ">" ||
      op === "<" ||
      op === ">=" ||
      op === "<="
    )
      return 0.5;
    return op === ".."
      ? 0.6
      : op === "^"
        ? 4
        : "*/%·×".includes(op)
          ? 3
          : "+-".includes(op)
            ? 2
            : 1;
  };
  const binary = (lev: number, left: AstNode): AstNode => {
    while (match("operator")) {
      const op = curr().value!,
        p = prec(op);
      if (p < lev) break;
      next();
      let right = unary();
      // ^ is right-associative: 2^3^2 = 2^(3^2)
      while (
        match("operator") &&
        (prec(curr().value!) > p ||
          (curr().value === "^" && prec(curr().value!) === p))
      )
        right = binary(curr().value === "^" ? p : p + 1, right);
      left = { type: "binary", op, left, right };
    }
    return left;
  };
  const pipe = (): AstNode => {
    let left = binary(0, unary());
    while (match("pipe")) {
      next();
      const right = binary(0, unary());
      left = { type: "pipe", left, right };
    }
    return left;
  };
  return pipe();
}

// ... (AstNode definition remains same, but evaluateAst signature changes slightly conceptually, though mostly compatible)

export function evaluateAst(
  node: AstNode,
  ctx: ExecutionContext,
  item?: any,
): any {
  checkLimits(ctx);
  if (ctx.depth > MAX_DEPTH) throw new ExecutionLimitError("Stack overflow");

  switch (node.type) {
    case "number":
      return node.value;
    case "string":
      return node.value;
    case "index": {
      const obj = evaluateAst(node.object, ctx, item);
      const idxNode = evaluateAst(node.index, ctx, item);
      if (Array.isArray(obj)) {
        if (Array.isArray(idxNode)) return idxNode.map((i) => obj[i]);
        return obj[idxNode];
      }
      if (typeof idxNode === "string") {
        return (obj as any)[idxNode];
      }
      return obj?.[idxNode];
    }
    case "object": {
      const res: any = {};
      for (const p of node.properties) {
        res[p.key] = evaluateAst(p.value, ctx, item);
      }
      return res;
    }
    case "identifier":
      const n = node.name,
        nl = n.toLowerCase();
      if (item && typeof item === "object" && n in item) return item[n];
      if (n === "it") return item;
      if (n === "i") return complex(0, 1);
      if (nl === "pi" || n === "π") return Math.PI;
      if (nl === "e") return Math.E;
      if (nl === "infinity" || n === "∞") return Infinity;
      if (DYNAMIC_CONSTANTS[n] !== undefined) return DYNAMIC_CONSTANTS[n];
      // User variables and named constants shadow unit names (g, m, s, G…)
      if (ctx.variables && ctx.variables[n] !== undefined)
        return ctx.variables[n];
      if (MATH_CONSTANTS[n] !== undefined) return MATH_CONSTANTS[n];
      if (UNIT_CONVERSIONS[nl] || DYNAMIC_UNITS[nl]) return quantity(1, nl);
      if (EXCHANGE_RATES[nl]) return quantity(1, nl);
      if (n === "$") return quantity(1, "usd");
      if (n === "€") return quantity(1, "eur");
      if (n === "£") return quantity(1, "gbp");

      const func = FUNCTIONS[nl];
      if (func && typeof func === "function") {
        // If it's a 0-arg function like 'today', 'now', 'random', call it.
        // Note: Some functions like 'pi' might be defined as functions? No, pi is handled above.
        // We can just call it with empty args.
        // But be careful not to call 'sin'. 'sin' takes args.
        // We can check func.length or just allow specific ones.
        // For safety, let's allow 'today', 'now', 'yesterday', 'tomorrow'.
        if (["today", "now", "yesterday", "tomorrow"].includes(nl)) {
          return func([], ctx); // Call with empty args
        }
      }

      // Check custom functions before returning 0
      if (ctx.customFunctions?.[nl]) {
        return { __customFn: nl };
      }

      throw new Error(`Undefined variable: ${n}`);

    case "array":
      return node.elements.map((e) => evaluateAst(e, ctx, item));
    case "member": {
      const obj = evaluateAst(node.object, ctx, item);
      const prop = node.property;
      return obj?.[prop];
    }
    case "unary": {
      const v = evaluateAst(node.expr, ctx, item);
      if (node.op === "!") return v ? 0 : 1;
      return node.op === "-"
        ? Array.isArray(v)
          ? v.map((x: any) => -x)
          : -v
        : v;
    }
    case "binary":
      return evalBinary(
        node.op,
        evaluateAst(node.left, ctx, item),
        evaluateAst(node.right, ctx, item),
      );
    case "call": {
      const name = node.name.toLowerCase();

      // Lazy evaluation for 'if'
      if (name === "if") {
        const cond = evaluateAst(node.args[0], ctx, item);
        if (cond) return evaluateAst(node.args[1], ctx, item);
        return evaluateAst(node.args[2], ctx, item);
      }

      if (["map", "filter"].includes(name)) {
        const list = evaluateAst(node.args[0], ctx, item);
        return Array.isArray(list)
          ? (list as any)[name as "map" | "filter"]((it: any) =>
              evaluateAst(node.args[1], ctx, it),
            )
          : [];
      }
      const args = node.args.map((a) => evaluateAst(a, ctx, item));
      const f =
        ctx.customFunctions?.[node.name.toLowerCase()] ||
        FUNCTIONS[node.name.toLowerCase()];
      if (!f) throw new Error(`Unknown function: ${node.name}`);
      if (typeof f === "function") return f(args, ctx);

      const scope = { ...ctx.variables };
      f.params.forEach((p: string, i: number) => (scope[p] = args[i]));

      // Increase depth for function call
      return evaluateAst(parseExpression(f.body), {
        ...ctx,
        variables: scope,
        depth: ctx.depth + 1,
      });
    }
    case "pipe": {
      const left = evaluateAst(node.left, ctx, item);
      if (node.right.type === "number")
        return evalBinary("%", left, evaluateAst(node.right, ctx, item));
      if (node.right.type === "call") {
        const right = node.right; // Narrowing helper
        const name = right.name.toLowerCase();
        if (["map", "filter"].includes(name))
          return Array.isArray(left)
            ? (left as any)[name as "map" | "filter"]((it: any) =>
                evaluateAst(right.args[0], ctx, it),
              )
            : [];
        return FUNCTIONS[name]
          ? FUNCTIONS[name](
              [left, ...right.args.map((a) => evaluateAst(a, ctx, item))],
              ctx,
            )
          : left;
      }
      if (node.right.type === "identifier")
        return FUNCTIONS[node.right.name.toLowerCase()]
          ? FUNCTIONS[node.right.name.toLowerCase()]([left], ctx)
          : left;
      return left;
    }
    case "invocation": {
      if (node.callee.type === "member") {
        const obj = evaluateAst(node.callee.object, ctx, item);
        const func = obj?.[node.callee.property];
        const args = node.args.map((a) => evaluateAst(a, ctx, item));
        if (typeof func === "function") return func.apply(obj, [args, ctx]);
        return undefined;
      }
      const callee = evaluateAst(node.callee, ctx, item); // Should be a function
      const args = node.args.map((a) => evaluateAst(a, ctx, item));
      if (typeof callee === "function") return callee(args, ctx);
    }
  }
}

function parseUnitConversion(text: string) {
  const m = text.match(/^([\d.]+)\s*([a-zA-Z]+)\s*(?:to|in)\s*([a-zA-Z]+)$/i);
  if (!m) return null;
  return { value: Number(m[1]), fromUnit: m[2], toUnit: m[3] };
}

export function solveEquation(
  eq: string,
  vars: any,
  explicitTarget?: string,
  explicitGuess?: number,
) {
  const parts = eq.split("=");
  if (parts.length !== 2) return null;

  const getVars = (s: string) => {
    const set = new Set<string>();
    const tokens = tokenize(s);
    tokens.forEach((t) => {
      if (
        t.type === "identifier" &&
        !MATH_CONSTANTS[t.value!] &&
        t.value !== "i"
      )
        set.add(t.value!);
    });
    return set;
  };
  const lhsVars = getVars(parts[0]);
  const rhsVars = getVars(parts[1]);
  const allVars = new Set([...lhsVars, ...rhsVars]);
  for (const k of Object.keys(vars)) allVars.delete(k);

  let target = explicitTarget;
  if (!target) {
    if (allVars.size !== 1) return null;
    target = Array.from(allVars)[0];
  }

  const f = (val: number) => {
    const v = { ...vars, [target!]: val };
    const l = evaluateExpression(parts[0], v).value;
    const r = evaluateExpression(parts[1], v).value;
    return Number(l) - Number(r);
  };

  // Secant method
  let x0 = explicitGuess ?? 0,
    x1 = (explicitGuess ?? 0) + 1;
  const maxIter = 50;
  let iter = 0;
  while (iter < maxIter) {
    const y0 = f(x0);
    const y1 = f(x1);
    // console.log(`Solve iter ${iter}: x0=${x0} y0=${y0} x1=${x1} y1=${y1} target=${target}`);
    if (Math.abs(y1) < 1e-7) return { value: x1, name: target! };
    if (Math.abs(y1 - y0) < 1e-9) break;
    const x2 = x1 - (y1 * (x1 - x0)) / (y1 - y0);
    x0 = x1;
    x1 = x2;
    iter++;
  }
  return { value: x1, name: target! };
}

export function evaluateExpression(
  expr: string,
  variables: any = {},
  showSteps = false,
  customFunctions?: any,
): EvaluationResult {
  // Support passing context object as second argument: { variables, customFunctions }
  let vars = variables;
  let funcs = customFunctions;
  if (variables && typeof variables === "object" && "customFunctions" in variables) {
    vars = variables.variables || {};
    funcs = variables.customFunctions;
  }

  let p = expr.trim();
  if (!p) throw new Error("Empty");

  try {
    // Check for "=>" chain with assignment: var = expr => result
    const chainMatch = p.match(/^([a-zA-Z_]\w*)\s*=\s*(.+?)\s*=>\s*(.+)$/);
    if (chainMatch) {
      const varName = chainMatch[1];
      const lhsExpr = chainMatch[2];
      const rhsExpr = chainMatch[3];
      const lhsRes = evaluateExpression(
        lhsExpr,
        vars,
        showSteps,
        funcs,
      );
      const newVars = { ...vars, [varName]: lhsRes.value };
      return evaluateExpression(rhsExpr, newVars, showSteps, funcs);
    }

    // Check for Equation Solving first

    // Check for Equation Solving first
    // Exclude if it looks like a function call e.g. solve(...) or f(...)
    const isCall = p.match(/^[a-zA-Z_]\w*\s*\(/);
    if (
      p.includes("=") &&
      !p.includes("=>") &&
      !p.match(/^[a-zA-Z_]\w*\s*=/) &&
      !isCall
    ) {
      const solved = solveEquation(p, vars);
      if (solved)
        return {
          value: solved.value,
          type: "number",
          steps: [
            {
              latex: `${solved.name} = ${solved.value}`,
              description: `Solved for ${solved.name}`,
            },
          ],
        };
    }

    // NLP Pre-processing
    // 50% of 200 -> 0.5 * 200
    p = p.replace(/(\d+(?:\.\d+)?)%\s*of\s*/gi, "($1/100) * ");
    // 50% -> 0.5 (if ambiguous, but usually 50% is 0.5)
    // Be careful not to break "50 % 2" (mod).
    // If % is followed by space and then non-operator, or end of string?
    // Let's just handle "x% of y" specifically as requested.

    // "what is 5% of 100" -> remove "what is"
    p = p.replace(/^what\s+is\s+/i, "");

    // "20% tip on 50" -> 0.20 * 50 ?? No, tip on 50 usually means calculating the tip amount.
    p = p.replace(/(\d+(?:\.\d+)?)%\s*tip\s*on\s*/gi, "($1/100) * ");

    // Generic percent: 10% -> (10/100)

    // Date NLP: "X days from now", "X days ago"
    // "5 days from now"
    const dateMatch = p.match(/^(\d+)\s+days?\s+(from\s+now|ago)$/i);
    if (dateMatch) {
      const days = Number(dateMatch[1]);
      const isAgo = dateMatch[2].toLowerCase() === "ago";
      const d = new Date();
      d.setDate(d.getDate() + (isAgo ? -days : days));
      return { value: d, type: "date", steps: [] };
    }

    // "days until YYYY-MM-DD"
    const untilMatch = p.match(/^days\s+until\s+(.+)$/i);
    if (untilMatch) {
      const tStr = untilMatch[1];
      const tDate = new Date(tStr);
      if (!isNaN(tDate.getTime())) {
        const diff = tDate.getTime() - Date.now();
        const days = Math.ceil(diff / (1000 * 60 * 60 * 24));
        return { value: days, type: "number", steps: [] };
      }
    }
    // Avoid double replace if "of" handled? Matches specific case first.
    // If not "of", handle generic.
    p = p.replace(/(\d+(?:\.\d+)?)%(?![\w%])/g, "($1/100)");

    // Geometry NLP
    p = p.replace(
      /area\s+(?:of\s+)?rectangle\s+([\d.]+)\s+by\s+([\d.]+)/gi,
      "$1 * $2",
    );
    p = p.replace(/area\s+(?:of\s+)?circle\s+radius\s+([\d.]+)/gi, "pi * $1^2");
    p = p.replace(/area\s+(?:of\s+)?square\s+side\s+([\d.]+)/gi, "$1^2");
    p = p.replace(/volume\s+(?:of\s+)?cube\s+side\s+([\d.]+)/gi, "$1^3");
    p = p.replace(
      /volume\s+(?:of\s+)?cylinder\s+radius\s+([\d.]+)\s+height\s+([\d.]+)/gi,
      "pi * $1^2 * $2",
    );

    const u = parseUnitConversion(p);
    if (u) {
      const fromInfo = resolveUnit(u.fromUnit);
      const toInfo = resolveUnit(u.toUnit);
      if (!fromInfo) throw new Error(`Unknown unit: ${u.fromUnit}`);
      if (!toInfo) throw new Error(`Unknown unit: ${u.toUnit}`);
      if (fromInfo.type !== toInfo.type)
        throw new Error(`Cannot convert ${u.fromUnit} to ${u.toUnit}`);

      let val = u.value;
      if (fromInfo.type === "temperature") {
        // Convert to C (base), then from C to target
        if (fromInfo.base === "F") val = ((val - 32) * 5) / 9;
        if (toInfo.base === "F") val = (val * 9) / 5 + 32;
      } else {
        val = (val * fromInfo.factor) / toInfo.factor;
      }
      return {
        value: val,
        type: "number",
        steps: [],
        unit: u.toUnit,
      };
    }
    const ast = parseExpression(p);

    const ctx: ExecutionContext = {
      variables: vars,
      customFunctions: funcs,
      evaluateAst,
      opsCount: 0,
      startTime: Date.now(),
      depth: 0,
    };

    const res = evaluateAst(ast, ctx);
    let type: any = typeof res;
    if (res instanceof Date) type = "date";
    if (Array.isArray(res))
      type =
        res.length > 0 && typeof res[0] === "object" && res[0] !== null
          ? "table"
          : "array";
    if (res && res.__custom_type === "plot") type = "plot";
    if (isComplex(res)) type = "complex";
    if (isQuantity(res)) type = "quantity";
    if (res instanceof DataFrame) type = "dataframe";
    return { value: res, steps: [], type };
  } catch (e: any) {
    return { value: e.message || "Error", type: "error", steps: [] } as any;
  }
}

/**
 * Parse `name = expr` (or +=, -=, *=, /=, :) and evaluate `expr` against the
 * given scope. `result` carries the full evaluation so callers can surface
 * errors instead of storing the error message as the variable's value.
 */
export function parseVariableAssignment(
  text: string,
  vars: any = {},
  funcs?: any,
) {
  const m = text.match(/^([a-zA-Z_]\w*)\s*([=:]|\+=|-=|\*=|\/=)\s*(.+)$/);
  if (!m) return null;
  try {
    const result = evaluateExpression(m[3], vars, false, funcs);
    return {
      name: m[1],
      value: result.value,
      operator: m[2],
      result,
    };
  } catch {
    return null;
  }
}

export function parseExpressionAssignment(text: string, vars: any, funcs: any) {
  return parseVariableAssignment(text, vars, funcs);
}

export function formatResult(r: any) {
  if (!r.value && r.value !== 0) return "";
  if (r.type === "plot") return "[Plot]";
  if (r.type === "table") return `[Table ${r.value.length}]`;
  if (r.type === "dataframe") return (r.value as DataFrame).toString();
  if (isQuantity(r.value))
    return `${r.value.val.toLocaleString()} ${r.value.unit}`;
  if (isComplex(r.value)) {
    const { re, im } = r.value;
    return im === 0
      ? String(re)
      : re === 0
        ? `${im}i`
        : `${re} ${im > 0 ? "+" : "-"} ${Math.abs(im)}i`;
  }
  if (Array.isArray(r.value)) {
    if (r.value.length > 10)
      return `[${r.value.slice(0, 5).join(", ")}, ... (${r.value.length})]`;
    return `[${r.value.join(", ")}]`;
  }
  if (typeof r.value === "object") return JSON.stringify(r.value);
  return String(r.value);
}

export function parseDocument(doc: string) {
  const lines = doc.split("\n");
  const variables: any = {};
  const functions: any = {};

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("//")) continue;

    // Check function def start: f(...) = ...
    const funcMatch = line.match(/^([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=\s*(.*)$/);
    if (funcMatch) {
      const name = funcMatch[1];
      const params = parseParamList(funcMatch[2]);
      let funcBody = funcMatch[3].trim();

      let j = i + 1;
      while (j < lines.length) {
        const nextL = lines[j].trim();
        // Stop if we see a new definition or assignment or 'end'
        if (
          nextL &&
          !nextL.startsWith("//") &&
          (nextL.match(/^([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=\s*/) ||
            nextL.match(/^([a-zA-Z_]\w*)\s*=\s*/) ||
            nextL === "end")
        ) {
          break;
        }

        // Append line if it's not a comment
        if (nextL && !/^\s*\/\//.test(nextL)) {
          if (funcBody.length > 0) funcBody += "\n";
          funcBody += nextL;
        }
        j++;
      }

      functions[name] = { name, params, body: funcBody };
      i = j - 1;
      continue;
    }

    // Check variable assignment
    const assignMatch = line.match(/^([a-zA-Z_]\w*)\s*=\s*(.+)$/);
    if (assignMatch) {
      const [_, name, expr] = assignMatch;
      try {
        // We might need to look ahead for multiline expressions too?
        // For now assume vars are single line or expression parser handles newlines if passed?
        // Evaluating line-by-line is risky for multiline expressions.
        // But let's stick to single line vars for now given tests.
        const res = evaluateExpression(expr, variables, false, functions);
        if (res.type !== "error") variables[name] = res.value;
      } catch (e) {}
      continue;
    }

    try {
      evaluateExpression(line, variables, false, functions);
    } catch (e) {}
  }

  return { variables, functions };
}

function parseParamList(params: string): string[] {
  const trimmed = params.trim();
  return !trimmed
    ? []
    : trimmed
        .split(",")
        .map((i) => i.trim())
        .filter(Boolean);
}
export function parseFunctionDefinition(
  text: string,
): CustomFunctionDefinition | null {
  // Matches f(params) = body. Body can be anything including newlines.
  // `=(?!>)` so that a call like `f(5) =>` is not read as a definition.
  const m = text.match(/^([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=(?!>)\s*([\s\S]+)$/);
  return m
    ? { name: m[1], params: parseParamList(m[2]), body: m[3].trim() }
    : null;
}
export function parseFunctionHeader(
  text: string,
): Omit<CustomFunctionDefinition, "body"> | null {
  const m = text.match(/^([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=\s*$/);
  return m ? { name: m[1], params: parseParamList(m[2]) } : null;
}
