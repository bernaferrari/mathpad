// =============================================================================
// FROZEN SURFACE (see lib/CALCULATOR_OWNED.md)
// Canonical Native Calca engine. Prefer UI/templates/math-engine changes.
// Product imports: @/lib/calculator or @/lib/math (re-exports).
//
// Correctness contract (test/golden_*.test.ts): the engine never returns a
// confidently wrong answer. Anything it cannot evaluate correctly throws an
// Error with a student-friendly message, surfaced as `type: "error"`.
// =============================================================================

import { DataFrame, GroupedDataFrame } from "./dataframe";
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
      this.cache.delete(key);
      this.cache.set(key, value);
    }
    return value;
  }

  set(key: K, value: V): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxSize) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) this.cache.delete(firstKey);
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

function cleanupDynamicRegistries() {
  const unitKeys = Object.keys(DYNAMIC_UNITS);
  const constKeys = Object.keys(DYNAMIC_CONSTANTS);
  if (unitKeys.length > MAX_DYNAMIC_ENTRIES) {
    const toKeep = unitKeys.slice(-MAX_DYNAMIC_ENTRIES / 2);
    DYNAMIC_UNITS = Object.fromEntries(toKeep.map((k) => [k, DYNAMIC_UNITS[k]]));
  }
  if (constKeys.length > MAX_DYNAMIC_ENTRIES) {
    const toKeep = constKeys.slice(-MAX_DYNAMIC_ENTRIES / 2);
    DYNAMIC_CONSTANTS = Object.fromEntries(
      toKeep.map((k) => [k, DYNAMIC_CONSTANTS[k]]),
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
  yd: { factor: 0.9144, type: "length", base: "m" },
  kg: { factor: 1, type: "weight", base: "kg" },
  g: { factor: 0.001, type: "weight", base: "kg" },
  mg: { factor: 0.000001, type: "weight", base: "kg" },
  lb: { factor: 0.45359237, type: "weight", base: "kg" },
  oz: { factor: 0.028349523125, type: "weight", base: "kg" },
  ms: { factor: 0.001, type: "time", base: "s" },
  s: { factor: 1, type: "time", base: "s" },
  min: { factor: 60, type: "time", base: "s" },
  hr: { factor: 3600, type: "time", base: "s" },
  day: { factor: 86400, type: "time", base: "s" },
  week: { factor: 604800, type: "time", base: "s" },
  month: { factor: 2629746, type: "time", base: "s" }, // 1/12 Gregorian year
  year: { factor: 31556952, type: "time", base: "s" }, // Gregorian year
  L: { factor: 1, type: "volume", base: "L" },
  mL: { factor: 0.001, type: "volume", base: "L" },
  gal: { factor: 3.785411784, type: "volume", base: "L" },
  deg: { factor: Math.PI / 180, type: "angle", base: "rad" },
  rad: { factor: 1, type: "angle", base: "rad" },
  mph: { factor: 0.44704, type: "length/time", base: "m/s" },
  knot: { factor: 1852 / 3600, type: "length/time", base: "m/s" },
  C: { factor: 1, type: "temperature", base: "C" },
  F: { factor: 1, type: "temperature", base: "F" },
  K: { factor: 1, type: "temperature", base: "K" },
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
  yard: "yd", yards: "yd", yds: "yd",
  kilogram: "kg", kilograms: "kg", kgs: "kg",
  gram: "g", grams: "g",
  milligram: "mg", milligrams: "mg",
  pound: "lb", pounds: "lb", lbs: "lb",
  ounce: "oz", ounces: "oz",
  millisecond: "ms", milliseconds: "ms",
  sec: "s", secs: "s", second: "s", seconds: "s",
  mins: "min", minute: "min", minutes: "min",
  h: "hr", hrs: "hr", hour: "hr", hours: "hr",
  days: "day",
  wk: "week", wks: "week", weeks: "week",
  months: "month",
  yr: "year", yrs: "year", years: "year",
  l: "L", liter: "L", liters: "L", litre: "L", litres: "L",
  ml: "mL", milliliter: "mL", milliliters: "mL", millilitre: "mL", millilitres: "mL",
  gallon: "gal", gallons: "gal",
  degree: "deg", degrees: "deg",
  radian: "rad", radians: "rad",
  knots: "knot", kt: "knot",
  kph: "km/hr", kmh: "km/hr",
  c: "C", celsius: "C",
  f: "F", fahrenheit: "F",
  k: "K", kelvin: "K",
};

type UnitInfo = { factor: number; type: string; base: string };

/** Canonical key for a simple (non-compound) unit name, or null. */
function unitKey(name: string): string | null {
  if (UNIT_CONVERSIONS[name]) return name;
  const nl = name.toLowerCase();
  const alias = UNIT_ALIASES[nl] ?? UNIT_ALIASES[name];
  if (alias) return alias;
  if (UNIT_CONVERSIONS[nl]) return nl;
  if (UNIT_CONVERSIONS[name.toUpperCase()]) return name.toUpperCase();
  return null;
}

/**
 * Resolve a unit name (case-insensitive, plural/spelled-out OK, compound
 * "a/b" OK) or null. Used for conversion targets and quantity unit strings.
 */
/** Is `name` a unit MathPad knows (km, miles, hours, usd…)? Used for display. */
export function isUnitName(name: string): boolean {
  return resolveUnit(name) !== null;
}

function resolveUnit(name: string): UnitInfo | null {
  if (!name) return null;
  if (name.includes("/")) {
    const [a, b, ...rest] = name.split("/");
    if (rest.length) return null;
    const ia = resolveUnit(a.trim());
    const ib = resolveUnit(b.trim());
    if (!ia || !ib || ia.type.includes("/") || ib.type.includes("/")) return null;
    if (ia.type === "temperature" || ib.type === "temperature") return null;
    return {
      factor: ia.factor / ib.factor,
      type: `${ia.type}/${ib.type}`,
      base: `${ia.base}/${ib.base}`,
    };
  }
  const key = unitKey(name);
  if (key) {
    if (key.includes("/")) return resolveUnit(key);
    return UNIT_CONVERSIONS[key];
  }
  const nl = name.toLowerCase();
  if (DYNAMIC_UNITS[nl]) return DYNAMIC_UNITS[nl];
  if (EXCHANGE_RATES[nl])
    return { factor: 1 / EXCHANGE_RATES[nl], type: "currency", base: "usd" };
  return null;
}

/**
 * Unit symbol as written in an expression (`5 km`, `10 C`, `3 usd`) → the
 * unit string to store on the quantity, or null. Stricter than resolveUnit:
 * single-letter lowercase aliases (c, f, k, l) are NOT units here, so `c`
 * stays the speed of light. `h` is accepted (hours) only after a number.
 */
function expressionUnit(name: string, afterNumber: boolean): string | null {
  if (name === "$") return "usd";
  if (name === "€") return "eur";
  if (name === "£") return "gbp";
  if (UNIT_CONVERSIONS[name]) return name;
  const nl = name.toLowerCase();
  if (DYNAMIC_UNITS[nl]) return name;
  if (EXCHANGE_RATES[nl]) return nl;
  if (name.length > 1 && UNIT_ALIASES[nl]) return name;
  if (name === "h" && afterNumber) return "h";
  return null;
}

const TIME_CALENDAR_UNITS: Record<string, "day" | "week" | "month" | "year"> = {
  day: "day",
  week: "week",
  month: "month",
  year: "year",
};

function convertTemperature(val: number, from: string, to: string): number {
  if (from === to) return val;
  let c = val;
  if (from === "F") c = ((val - 32) * 5) / 9;
  else if (from === "K") c = val - 273.15;
  if (to === "F") return (c * 9) / 5 + 32;
  if (to === "K") return c + 273.15;
  return c;
}

/** Convert `val fromUnit` into `toUnit`; throws for unknown/incompatible units. */
function convertValue(val: number, fromUnit: string, toUnit: string): number {
  const fromInfo = resolveUnit(fromUnit);
  const toInfo = resolveUnit(toUnit);
  if (!fromInfo) throw new Error(`Unknown unit: ${fromUnit}`);
  if (!toInfo) throw new Error(`Unknown unit: ${toUnit}`);
  if (fromInfo.type !== toInfo.type)
    throw new Error(
      `Cannot convert ${fromUnit} to ${toUnit} — they measure different things`,
    );
  if (fromInfo.type === "temperature")
    return convertTemperature(val, fromInfo.base, toInfo.base);
  return (val * fromInfo.factor) / toInfo.factor;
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
  return !!v && typeof v === "object" && v.__custom_type === "complex";
}
function complex(re: number, im: number = 0): Complex {
  return { re, im, __custom_type: "complex" };
}
function isQuantity(v: any): v is Quantity {
  return !!v && typeof v === "object" && v.__custom_type === "quantity";
}
function quantity(val: number, unit: string): Quantity {
  return { val, unit, __custom_type: "quantity" };
}

/** Short human description of a value for error messages. */
function describe(v: any): string {
  if (typeof v === "string") return `text "${v.length > 20 ? v.slice(0, 20) + "…" : v}"`;
  if (isQuantity(v)) return `${v.val} ${v.unit}`;
  if (v instanceof Date) return "a date";
  if (Array.isArray(v)) return "a list";
  if (v === null || v === undefined) return "nothing";
  if (typeof v === "function") return "a function";
  if (typeof v === "object") return "an object";
  return String(v);
}

/** Coerce to a plain real number or throw a clear error. */
function toNum(v: any, where: string): number {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (isQuantity(v)) {
    const info = resolveUnit(v.unit);
    if (info?.type === "angle") return v.val * info.factor; // → radians
    throw new Error(`${where} needs a plain number, not ${describe(v)}`);
  }
  if (isComplex(v)) {
    if (v.im === 0) return v.re;
    throw new Error(`${where} doesn't support complex numbers`);
  }
  throw new Error(`${where} needs a number, not ${describe(v)}`);
}

const OPERATOR_WORDS: Record<string, string> = {
  "+": "add",
  "-": "subtract",
  "*": "multiply",
  "/": "divide",
};

function ensureSameDimension(op: string, l: Quantity, r: Quantity, li: UnitInfo, ri: UnitInfo) {
  if (li.type !== ri.type) {
    const verb = OPERATOR_WORDS[op] ?? "compare";
    throw new Error(
      `Can't ${verb} ${l.unit} and ${r.unit} — they measure different things`,
    );
  }
}

const COMPARISON_OPS = new Set([">", "<", ">=", "<=", "==", "!="]);

/**
 * Mathematical equality: 0.1 + 0.2 == 0.3 is true, as on paper. Values agree
 * to ~12 significant digits — the precision answers are shown with. (The
 * floating-point error itself stays visible: 0.1 + 0.2 - 0.3 is 5.55e-17.)
 */
export function nearlyEqual(l: number, r: number): boolean {
  if (l === r) return true;
  if (!Number.isFinite(l) || !Number.isFinite(r)) return false;
  return Math.abs(l - r) <= 1e-12 * Math.max(Math.abs(l), Math.abs(r));
}

function compareNumbers(op: string, l: number, r: number): number {
  switch (op) {
    case ">": return l > r && !nearlyEqual(l, r) ? 1 : 0;
    case "<": return l < r && !nearlyEqual(l, r) ? 1 : 0;
    case ">=": return l >= r || nearlyEqual(l, r) ? 1 : 0;
    case "<=": return l <= r || nearlyEqual(l, r) ? 1 : 0;
    case "==": return nearlyEqual(l, r) ? 1 : 0;
    case "!=": return nearlyEqual(l, r) ? 0 : 1;
  }
  return 0;
}

/** Numerator/denominator unit names of a compound unit (km/hr, mph). */
function compoundParts(unit: string): [string, string] | null {
  const key = unitKey(unit) ?? unit;
  if (key === "mph") return ["mi", "hr"];
  if (key === "knot") return ["nmi", "hr"];
  if (key.includes("/")) {
    const [a, b] = key.split("/");
    return [a.trim(), b.trim()];
  }
  return null;
}

function quantityBinary(op: string, left: any, right: any): any {
  // Quantity with a plain number
  if (!isQuantity(left) || !isQuantity(right)) {
    const qv = isQuantity(left) ? left : right;
    const other = isQuantity(left) ? right : left;
    const n = toNum(other, `${describe(qv)} ${op}`);
    const qLeft = isQuantity(left);
    switch (op) {
      case "+":
      case "-":
        // Soulver semantics: a bare number adopts the unit (5 km + 3 = 8 km)
        return quantity(evalNumber(op, qLeft ? qv.val : n, qLeft ? n : qv.val), qv.unit);
      case "*":
        return quantity(qv.val * n, qv.unit);
      case "/":
        if (!qLeft)
          throw new Error(`Can't divide a number by a unit (1/${qv.unit} isn't supported)`);
        if (n === 0) throw new Error("Division by zero");
        return quantity(qv.val / n, qv.unit);
      case "^":
        if (qLeft && n === 1) return qv;
        throw new Error(`Powers of units (${qv.unit}^${n}) aren't supported yet`);
      case "%":
      case "mod":
        if (!qLeft) break;
        return quantity(evalNumber(op, qv.val, n), qv.unit);
      default:
        if (COMPARISON_OPS.has(op))
          return compareNumbers(op, qLeft ? qv.val : n, qLeft ? n : qv.val);
    }
    throw new Error(`Can't use "${op}" with ${describe(qv)}`);
  }

  const l = left as Quantity;
  const r = right as Quantity;
  const li = resolveUnit(l.unit);
  const ri = resolveUnit(r.unit);
  if (!li) throw new Error(`Unknown unit: ${l.unit}`);
  if (!ri) throw new Error(`Unknown unit: ${r.unit}`);

  if (op === "+" || op === "-" || COMPARISON_OPS.has(op)) {
    ensureSameDimension(op, l, r, li, ri);
    let rVal: number;
    if (li.type === "temperature") {
      if (li.base !== ri.base && (op === "+" || op === "-"))
        throw new Error(
          `Adding temperatures in different scales (${l.unit}, ${r.unit}) is ambiguous — convert first, e.g. (${r.val} ${r.unit} in ${l.unit})`,
        );
      rVal = convertTemperature(r.val, ri.base, li.base);
    } else {
      rVal = (r.val * ri.factor) / li.factor;
    }
    if (op === "+") return quantity(l.val + rVal, l.unit);
    if (op === "-") return quantity(l.val - rVal, l.unit);
    return compareNumbers(op, l.val, rVal);
  }

  if (op === "/") {
    if (li.type === ri.type) {
      if (li.type === "temperature")
        throw new Error("Dividing temperatures isn't meaningful");
      if (r.val === 0) throw new Error("Division by zero");
      return (l.val * li.factor) / (r.val * ri.factor);
    }
    if (
      !li.type.includes("/") &&
      !ri.type.includes("/") &&
      li.type !== "temperature" &&
      ri.type !== "temperature"
    ) {
      if (r.val === 0) throw new Error("Division by zero");
      return quantity(l.val / r.val, `${l.unit}/${r.unit}`);
    }
    throw new Error(`Can't divide ${l.unit} by ${r.unit} — that unit isn't supported`);
  }

  if (op === "*") {
    // speed × time → distance (and other a/b × b)
    const tryCancel = (a: Quantity, ai: UnitInfo, b: Quantity, bi: UnitInfo) => {
      const parts = compoundParts(a.unit);
      if (!parts || !ai.type.includes("/")) return null;
      const [, denType] = ai.type.split("/");
      if (bi.type !== denType) return null;
      const numInfo = resolveUnit(parts[0]);
      const baseVal = a.val * ai.factor * b.val * bi.factor;
      if (numInfo) return quantity(baseVal / numInfo.factor, parts[0]);
      return quantity(baseVal, ai.base.split("/")[0]);
    };
    const res = tryCancel(l, li, r, ri) ?? tryCancel(r, ri, l, li);
    if (res) return res;
    throw new Error(
      `Multiplying ${l.unit} by ${r.unit} isn't supported yet (compound units like area aren't available)`,
    );
  }

  throw new Error(`Can't use "${op}" between ${l.unit} and ${r.unit}`);
}

function addToDate(d: Date, q: Quantity, sign: number): Date {
  const info = resolveUnit(q.unit);
  if (!info || info.type !== "time")
    throw new Error(`Can't add ${q.unit} to a date — use a time unit like days`);
  const key = unitKey(q.unit) ?? "";
  const out = new Date(d.getTime());
  const cal = TIME_CALENDAR_UNITS[key];
  if (cal && Number.isInteger(q.val)) {
    if (cal === "day") out.setDate(out.getDate() + sign * q.val);
    else if (cal === "week") out.setDate(out.getDate() + sign * 7 * q.val);
    else if (cal === "month") out.setMonth(out.getMonth() + sign * q.val);
    else out.setFullYear(out.getFullYear() + sign * q.val);
    return out;
  }
  return new Date(d.getTime() + sign * q.val * info.factor * 1000);
}

function dateBinary(op: string, left: any, right: any): any {
  const ld = left instanceof Date, rd = right instanceof Date;
  if (ld && rd) {
    if (op === "-") return quantity((left.getTime() - right.getTime()) / 86400000, "days");
    if (COMPARISON_OPS.has(op)) return compareNumbers(op, left.getTime(), right.getTime());
    throw new Error(`Can't use "${op}" between two dates`);
  }
  const d = ld ? left : right;
  const other = ld ? right : left;
  if (isQuantity(other)) {
    if (op === "+") return addToDate(d, other, 1);
    if (op === "-" && ld) return addToDate(d, other, -1);
  }
  if (typeof other === "number" && (op === "+" || op === "-"))
    throw new Error("Add a unit to the number, e.g. today + 3 days");
  throw new Error(`Can't use "${op}" with a date and ${describe(other)}`);
}

function complexPow(l: Complex, r: Complex): Complex {
  if (l.re === 0 && l.im === 0) {
    if (r.re > 0) return complex(0, 0);
    throw new Error("0 can't be raised to that power");
  }
  // l^r = exp(r * ln(l))
  const lnMag = Math.log(Math.hypot(l.re, l.im));
  const arg = Math.atan2(l.im, l.re);
  const re = r.re * lnMag - r.im * arg;
  const im = r.re * arg + r.im * lnMag;
  const mag = Math.exp(re);
  return complex(mag * Math.cos(im), mag * Math.sin(im));
}

function complexBinary(op: string, left: any, right: any): any {
  const l = isComplex(left) ? left : complex(toNum(left, "Complex math"), 0);
  const r = isComplex(right) ? right : complex(toNum(right, "Complex math"), 0);
  switch (op) {
    case "+":
      return complex(l.re + r.re, l.im + r.im);
    case "-":
      return complex(l.re - r.re, l.im - r.im);
    case "*":
      return complex(l.re * r.re - l.im * r.im, l.re * r.im + l.im * r.re);
    case "/": {
      const d = r.re * r.re + r.im * r.im;
      if (d === 0) throw new Error("Division by zero");
      return complex(
        (l.re * r.re + l.im * r.im) / d,
        (l.im * r.re - l.re * r.im) / d,
      );
    }
    case "^":
      // Exact integer powers by repeated multiplication (i^2 = -1 exactly)
      if (r.im === 0 && Number.isInteger(r.re) && Math.abs(r.re) <= 64) {
        let acc = complex(1, 0);
        for (let k = 0; k < Math.abs(r.re); k++) acc = complexBinary("*", acc, l);
        return r.re < 0 ? complexBinary("/", 1, acc) : acc;
      }
      return complexPow(l, r);
    case "==":
      return nearlyEqual(l.re, r.re) && nearlyEqual(l.im, r.im) ? 1 : 0;
    case "!=":
      return nearlyEqual(l.re, r.re) && nearlyEqual(l.im, r.im) ? 0 : 1;
  }
  throw new Error(`Complex numbers can't be used with "${op}"`);
}

function evalNumber(op: string, l: number, r: number): any {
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
    case "^": {
      if (l < 0 && !Number.isInteger(r)) return complexPow(complex(l, 0), complex(r, 0));
      if (l === 0 && r < 0) throw new Error("Division by zero (0 to a negative power)");
      return Math.pow(l, r);
    }
    case "%":
    case "mod":
      if (r === 0) throw new Error("Modulo by zero");
      // Floored modulo (sign follows the divisor): -7 mod 3 = 2
      return l - r * Math.floor(l / r);
    case "&&":
      return l && r ? 1 : 0;
    case "||":
      return l || r ? 1 : 0;
    case "xor":
      return (l && !r) || (!l && r) ? 1 : 0;
    case "=>":
      return r;
    case "=":
      throw new Error(
        `"=" can't be used inside an expression — use == to compare, or put the equation on its own line to solve it`,
      );
  }
  if (COMPARISON_OPS.has(op)) return compareNumbers(op, l, r);
  throw new Error(`Unknown operator "${op}"`);
}

function evalBinary(op: string, left: any, right: any): any {
  if (op === "..") {
    const start = Math.floor(toNum(left, "Range")),
      end = Math.floor(toNum(right, "Range"));
    const len = Math.abs(end - start) + 1;
    if (len > 2000) throw new ExecutionLimitError("Range too large (max 2000)");
    const step = end >= start ? 1 : -1;
    return Array.from({ length: len }, (_, i) => start + i * step);
  }
  if (op === "=>") return right;

  // Matrix products (true linear-algebra multiplication)
  if (op === "*" && LinearAlgebra.isMatrix(left) && (LinearAlgebra.isMatrix(right) || LinearAlgebra.isVector(right)))
    return LinearAlgebra.multiply(left, right);

  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length)
      throw new Error(
        `Lists have different lengths (${left.length} vs ${right.length})`,
      );
    return left.map((v, i) => evalBinary(op, v, right[i]));
  }
  if (Array.isArray(left)) return left.map((v) => evalBinary(op, v, right));
  if (Array.isArray(right)) return right.map((v) => evalBinary(op, left, v));

  if (left instanceof Date || right instanceof Date) return dateBinary(op, left, right);

  if (typeof left === "string" || typeof right === "string") {
    if (typeof left === "string" && typeof right === "string") {
      if (op === "+") return left + right;
      if (op === "==") return left === right ? 1 : 0;
      if (op === "!=") return left !== right ? 1 : 0;
    }
    const s = typeof left === "string" ? left : right;
    throw new Error(`Can't do math with ${describe(s)}`);
  }

  if (isQuantity(left) || isQuantity(right)) {
    if (isComplex(left) || isComplex(right))
      throw new Error("Units with complex numbers aren't supported");
    return quantityBinary(op, left, right);
  }

  if (isComplex(left) || isComplex(right)) return complexBinary(op, left, right);

  return evalNumber(op, toNum(left, `"${op}"`), toNum(right, `"${op}"`));
}

function factorial(v: any): number {
  const n = toNum(v, "Factorial");
  if (!Number.isInteger(n) || n < 0)
    throw new Error(`Factorial needs a whole number ≥ 0 (got ${n})`);
  if (n > 170) throw new Error(`${n}! is too large to represent (overflow)`);
  let r = 1;
  for (let k = 2; k <= n; k++) r *= k;
  return r;
}

function negate(v: any): any {
  if (Array.isArray(v)) return v.map(negate);
  if (isQuantity(v)) return quantity(-v.val, v.unit);
  if (isComplex(v)) return complex(-v.re, -v.im);
  return -toNum(v, "Negation");
}

// LRU cache for fetch/read_csv results (max 20 entries, ~5MB assuming 250KB per entry)
const FETCH_CACHE = new LRUCache<string, any>(20);

// Helper to convert array of arrays to list of objects for DataFrame
function toDataFrameData(data: any[]): any[] {
  if (!Array.isArray(data)) throw new Error("dataframe needs a list of rows");
  if (!data.length) return [];
  if (Array.isArray(data[0])) {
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
    if (!["http:", "https:"].includes(url.protocol)) return false;
    const hostname = url.hostname.toLowerCase();
    if (["localhost", "127.0.0.1", "0.0.0.0", "::1"].includes(hostname)) return false;
    const privateIpPatterns = [
      /^10\./,
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./,
      /^192\.168\./,
      /^169\.254\./,
      /^fc00:/i,
      /^fe80:/i,
      /\.local$/i,
      /\.internal$/i,
    ];
    if (privateIpPatterns.some((pattern) => pattern.test(hostname))) return false;
    if (hostname === "169.254.169.254") return false;
    return true;
  } catch {
    return false;
  }
}

/** Flatten function arguments into a list: f([1,2,3]) or f(1, 2, 3). */
function argList(a: any[]): any[] {
  const list = a.length === 1 && Array.isArray(a[0]) ? a[0] : a;
  return list.flat(Infinity);
}

/** Plain numbers for statistics; errors on empty lists and non-numbers. */
function numberList(a: any[], fname: string): number[] {
  const list = argList(a);
  if (!list.length) throw new Error(`${fname} needs at least one value`);
  return list.map((v) => toNum(v, fname));
}

/** Non-empty list for unit-aware aggregates. */
function valueList(a: any[], fname: string): any[] {
  const list = argList(a);
  if (!list.length) throw new Error(`${fname} needs at least one value`);
  return list;
}

function extremum(a: any[], fname: string, op: "<" | ">"): any {
  const list = valueList(a, fname);
  let best = list[0];
  if (!isQuantity(best)) toNum(best, fname);
  for (const v of list.slice(1)) {
    if (!isQuantity(v)) toNum(v, fname);
    if (evalBinary(op, v, best)) best = v;
  }
  return best;
}

/** Map a numeric function over plain numbers, keeping a quantity's unit. */
function keepUnit(v: any, fname: string, f: (n: number) => number): any {
  if (isQuantity(v)) return quantity(f(v.val), v.unit);
  if (Array.isArray(v)) return v.map((x) => keepUnit(x, fname, f));
  return f(toNum(v, fname));
}

function realDomain(fname: string, v: any, ok: (n: number) => boolean, rule: string): number {
  const n = toNum(v, fname);
  if (!ok(n)) throw new Error(`${fname} is only defined for ${rule} (got ${n})`);
  return n;
}

function roundHalfAwayFromZero(val: number, digits: number): number {
  if (!Number.isInteger(digits)) throw new Error("round: digits must be a whole number");
  const sign = val < 0 ? -1 : 1;
  const abs = Math.abs(val);
  // Shift via exponent notation to avoid 1.005 * 100 = 100.49999…
  const shifted = Math.round(Number(`${abs}e${digits}`));
  return sign * Number(`${shifted}e${-digits}`);
}

function requireMatrix(M: any, fname: string): number[][] {
  if (!LinearAlgebra.isMatrix(M)) throw new Error(`${fname} needs a matrix like [[1, 2], [3, 4]]`);
  const cols = M[0].length;
  if (!M.every((row: any[]) => row.length === cols))
    throw new Error(`${fname}: all matrix rows must have the same length`);
  return M;
}

function requireSquare(M: any, fname: string): number[][] {
  const m = requireMatrix(M, fname);
  if (m.length !== m[0].length)
    throw new Error(`${fname} needs a square matrix (got ${m.length}x${m[0].length})`);
  return m;
}

/**
 * Exact trig at multiples of π/2 (sin(pi) = 0, not 1.2e-16; tan(pi/2) is
 * undefined, not 1.6e16). Returns the quarter-turn index or null.
 */
function quarterTurn(x: number): number | null {
  if (!Number.isFinite(x) || Math.abs(x) > 1e9) return null;
  const k = x / (Math.PI / 2);
  const r = Math.round(k);
  if (Math.abs(k - r) > 1e-12 * Math.max(1, Math.abs(r))) return null;
  return ((r % 4) + 4) % 4;
}
function exactSin(x: number): number {
  const q = quarterTurn(x);
  return q === null ? Math.sin(x) : [0, 1, 0, -1][q];
}
function exactCos(x: number): number {
  const q = quarterTurn(x);
  return q === null ? Math.cos(x) : [1, 0, -1, 0][q];
}
function exactTan(x: number): number {
  const q = quarterTurn(x);
  if (q === null) return Math.tan(x);
  if (q % 2 === 1) throw new Error("tan is undefined at π/2 (90°) and its odd multiples");
  return 0;
}

const FUNCTIONS: Record<string, (args: any[], ctx?: any) => any> = {
  fetch: (a) => {
    const url = String(a[0]);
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
    registerUnit(String(a[0]), toNum(a[1], "unit"), String(a[2] || "custom"));
    cleanupDynamicRegistries();
    return `Unit ${a[0]} ok`;
  },
  const: (a) => {
    registerConstant(String(a[0]), toNum(a[1], "const"));
    cleanupDynamicRegistries();
    return `Const ${a[0]} ok`;
  },
  complex: (a) => complex(toNum(a[0] ?? 0, "complex"), toNum(a[1] ?? 0, "complex")),
  sin: (a: any[]) =>
    isComplex(a[0])
      ? complex(
          Math.sin(a[0].re) * Math.cosh(a[0].im),
          Math.cos(a[0].re) * Math.sinh(a[0].im),
        )
      : exactSin(toNum(a[0], "sin")),
  cos: (a: any[]) =>
    isComplex(a[0])
      ? complex(
          Math.cos(a[0].re) * Math.cosh(a[0].im),
          -Math.sin(a[0].re) * Math.sinh(a[0].im),
        )
      : exactCos(toNum(a[0], "cos")),
  tan: (a: any[]) => exactTan(toNum(a[0], "tan")),
  asin: (a: any[]) =>
    Math.asin(realDomain("asin", a[0], (n) => n >= -1 && n <= 1, "values from -1 to 1")),
  acos: (a: any[]) =>
    Math.acos(realDomain("acos", a[0], (n) => n >= -1 && n <= 1, "values from -1 to 1")),
  atan: (a: any[]) => Math.atan(toNum(a[0], "atan")),
  atan2: (a: any[]) => Math.atan2(toNum(a[0], "atan2"), toNum(a[1], "atan2")),
  sinh: (a: any[]) => Math.sinh(toNum(a[0], "sinh")),
  cosh: (a: any[]) => Math.cosh(toNum(a[0], "cosh")),
  tanh: (a: any[]) => Math.tanh(toNum(a[0], "tanh")),
  sqrt: (a: any[]) => {
    const v = a[0];
    if (isComplex(v)) return complexPow(v, complex(0.5, 0));
    const n = toNum(v, "sqrt");
    if (n < 0) return complex(0, Math.sqrt(-n));
    return Math.sqrt(n);
  },
  cbrt: (a: any[]) => Math.cbrt(toNum(a[0], "cbrt")),
  nthroot: (a: any[]) => {
    const x = toNum(a[0], "nthroot");
    const n = toNum(a[1], "nthroot");
    if (n === 0) throw new Error("nthroot: the root can't be 0");
    if (x < 0) {
      if (Number.isInteger(n) && Math.abs(n) % 2 === 1) return -Math.pow(-x, 1 / n);
      throw new Error(`nthroot: an even root of a negative number isn't a real number`);
    }
    return Math.pow(x, 1 / n);
  },
  abs: (a: any[]) =>
    isComplex(a[0]) ? Math.hypot(a[0].re, a[0].im) : keepUnit(a[0], "abs", Math.abs),
  log: (a: any[]) => {
    const x = realDomain("log", a[0], (n) => n > 0, "positive numbers");
    if (a.length > 1) {
      const b = realDomain("log base", a[1], (n) => n > 0 && n !== 1, "positive numbers other than 1");
      return Math.log(x) / Math.log(b);
    }
    return Math.log10(x);
  },
  ln: (a: any[]) => Math.log(realDomain("ln", a[0], (n) => n > 0, "positive numbers")),
  exp: (a) => {
    if (isComplex(a[0])) {
      const mag = Math.exp(a[0].re);
      return complex(mag * Math.cos(a[0].im), mag * Math.sin(a[0].im));
    }
    return Math.exp(toNum(a[0], "exp"));
  },
  transpose: (a) => {
    if (!Array.isArray(a[0])) throw new Error("transpose needs a matrix");
    if (!Array.isArray(a[0][0])) return a[0];
    const m = requireMatrix(a[0], "transpose");
    return m[0].map((_: any, i: number) => m.map((r: any) => r[i]));
  },
  matmul: (a) => {
    const A = requireMatrix(a[0], "matmul");
    const B = requireMatrix(a[1], "matmul");
    if (A[0].length !== B.length)
      throw new Error(
        `matmul: incompatible dimensions ${A.length}x${A[0].length} and ${B.length}x${B[0].length}`,
      );
    return LinearAlgebra.multiply(A, B);
  },
  det: (a: any[]) => LinearAlgebra.det(requireSquare(a[0], "det")),
  inv: (a: any[]) => LinearAlgebra.inv(requireSquare(a[0], "inv")),
  dot: (a: any[]) => {
    if (!LinearAlgebra.isVector(a[0]) || !LinearAlgebra.isVector(a[1]))
      throw new Error("dot needs two lists of numbers");
    return LinearAlgebra.dot(a[0], a[1]);
  },
  cross: (a: any[]) => {
    if (!LinearAlgebra.isVector(a[0]) || !LinearAlgebra.isVector(a[1]))
      throw new Error("cross needs two lists of numbers");
    return LinearAlgebra.cross(a[0], a[1]);
  },
  eye: (a: any[]) => {
    const n = toNum(a[0], "eye");
    return Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
    );
  },
  ones: (a: any[]) =>
    Array.from({ length: toNum(a[0], "ones") }, () =>
      Array.from({ length: toNum(a[1] ?? a[0], "ones") }, () => 1),
    ),
  zeros: (a: any[]) =>
    Array.from({ length: toNum(a[0], "zeros") }, () =>
      Array.from({ length: toNum(a[1] ?? a[0], "zeros") }, () => 0),
    ),
  zip: (a: any[]) => {
    const len = Math.min(...a.filter(Array.isArray).map((arr) => arr.length));
    if (len === Infinity) return [];
    return Array.from({ length: len }, (_, i) => a.map((arr) => arr[i]));
  },
  stack: (a: any[]) => a.flat(1),
  take: (a: any[]) => {
    if (!Array.isArray(a[0])) throw new Error("take needs a list");
    return a[0].slice(0, toNum(a[1], "take"));
  },
  unique: (a: any[]) => (Array.isArray(a[0]) ? [...new Set(a[0])] : a[0]),
  upper: (a: any[]) => String(a[0]).toUpperCase(),
  lower: (a: any[]) => String(a[0]).toLowerCase(),
  trim: (a: any[]) => String(a[0]).trim(),
  slice: (a: any[]) =>
    String(a[0]).slice(toNum(a[1], "slice"), a[2] !== undefined ? toNum(a[2], "slice") : undefined),
  len: (a: any[]) => {
    if (Array.isArray(a[0]) || typeof a[0] === "string") return a[0].length;
    throw new Error(`len needs a list or text, not ${describe(a[0])}`);
  },
  lookup: (a) => {
    const key = a[0],
      keys = a[1],
      values = a[2];
    if (!Array.isArray(keys) || !Array.isArray(values))
      throw new Error("lookup(key, keys, values) needs two lists");
    const idx = keys.indexOf(key);
    if (idx === -1 || idx >= values.length) throw new Error(`lookup: ${describe(key)} not found`);
    return values[idx];
  },
  round: (a) => {
    const digits = a[1] === undefined ? 0 : toNum(a[1], "round");
    return keepUnit(a[0], "round", (n) => roundHalfAwayFromZero(n, digits));
  },
  sum: (a: any[]) => {
    const list = argList(a);
    if (!list.length) return 0;
    let acc = list[0];
    if (!isQuantity(acc)) acc = toNum(acc, "sum");
    for (const v of list.slice(1)) acc = evalBinary("+", acc, v);
    return acc;
  },
  avg: (a: any[]) => {
    const list = valueList(a, "avg");
    return evalBinary("/", FUNCTIONS.sum([list]), list.length);
  },
  mean: (a: any[]) => FUNCTIONS.avg(a),
  min: (a: any[]) => extremum(a, "min", "<"),
  max: (a: any[]) => extremum(a, "max", ">"),
  pmt: (a: any[]) => {
    const r = toNum(a[0], "pmt"),
      n = toNum(a[1], "pmt"),
      pv = toNum(a[2], "pmt");
    if (n === 0) throw new Error("pmt: number of periods can't be 0");
    if (r === 0) return -pv / n;
    const pvif = Math.pow(1 + r, n);
    return -(r * pv * pvif) / (pvif - 1);
  },
  pv: (a: any[]) => toNum(a[2], "pv") / Math.pow(1 + toNum(a[0], "pv"), toNum(a[1], "pv")),
  fv: (a: any[]) => toNum(a[2], "fv") * Math.pow(1 + toNum(a[0], "fv"), toNum(a[1], "fv")),
  plot: (a) => {
    const xKey = a[1] || "x";
    const xArr = Array.isArray(a[0]) ? a[0] : [a[0]];
    const yArr = Array.isArray(a[1]) && Array.isArray(a[0]) ? a[1] : null;

    let data;
    if (yArr) {
      data = xArr.map((v: any, i: number) => ({
        x: Number(v),
        y: Number(yArr[i]),
      }));
    } else {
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
  slider: (a) => toNum(a[2] ?? a[0], "slider"),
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
  // deriv / integrate are evaluated lazily in evaluateAst (they accept
  // expressions in x); these entries serve pipes and pre-evaluated args.
  deriv: (a: any[], ctx: any) =>
    derivative(callableFromValue(a[0], ctx, "deriv"), toNum(a[1], "deriv")),
  integrate: (a: any[], ctx: any) =>
    integral(
      callableFromValue(a[0], ctx, "integrate"),
      toNum(a[1], "integrate"),
      toNum(a[2], "integrate"),
    ),
  read_csv: (a: any[]) => {
    const url = String(a[0]);
    const cached = FETCH_CACHE.get(url);
    if (cached instanceof DataFrame) return cached;
    if (cached !== undefined) return cached;

    if (url.startsWith("http://") || url.startsWith("https://")) {
      if (!isUrlAllowed(url)) {
        return `Error: URL not allowed (private networks blocked)`;
      }
    }

    FETCH_CACHE.set(url, "Loading...");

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
  dataframe: (a: any[]) => new DataFrame(toDataFrameData(a[0])),
  linreg: (a: any[]) => {
    const x = Array.isArray(a[0]) ? a[0] : [];
    const y = Array.isArray(a[1]) ? a[1] : [];
    if (x.length !== y.length || x.length < 2)
      throw new Error("linreg needs two lists of the same length (at least 2 points)");
    const points = x.map((v: any, i: number) => [toNum(v, "linreg"), toNum(y[i], "linreg")]);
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
  median: (a: any[]) => ss.median(numberList(a, "median")),
  stdev: (a: any[]) => ss.standardDeviation(numberList(a, "stdev")),
  normal: (a: any[]) => {
    const mean = a[0] === undefined ? 0 : toNum(a[0], "normal");
    const std = a[1] === undefined ? 1 : toNum(a[1], "normal");
    if (!(std > 0)) throw new Error("normal: standard deviation must be positive");
    return {
      cdf: (a: any[]) =>
        ss.cumulativeStdNormalProbability((toNum(a[0], "cdf") - mean) / std),
      pdf: (a: any[]) =>
        (1 / (std * Math.sqrt(2 * Math.PI))) *
        Math.exp(-0.5 * Math.pow((toNum(a[0], "pdf") - mean) / std, 2)),
      sample: () => {
        const u = 1 - Math.random();
        const v = Math.random();
        const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
        return z * std + mean;
      },
    };
  },
  first: (a: any[]) => {
    if (!Array.isArray(a[0])) return a[0];
    if (!a[0].length) throw new Error("first: the list is empty");
    return a[0][0];
  },
  last: (a: any[]) => {
    if (!Array.isArray(a[0])) return a[0];
    if (!a[0].length) throw new Error("last: the list is empty");
    return a[0][a[0].length - 1];
  },
  pow: (a: any[]) => evalBinary("^", a[0], a[1]),
  variance: (a: any[]) => ss.variance(numberList(a, "variance")),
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
  floor: (a: any[]) => keepUnit(a[0], "floor", Math.floor),
  ceil: (a: any[]) => keepUnit(a[0], "ceil", Math.ceil),
  stddev: (a: any[]) => FUNCTIONS.stdev(a),
  std: (a: any[]) => FUNCTIONS.stdev(a),
  corr: (a: any[]) => {
    const x = Array.isArray(a[0]) ? a[0].map((v: any) => toNum(v, "corr")) : [];
    const y = Array.isArray(a[1]) ? a[1].map((v: any) => toNum(v, "corr")) : [];
    if (x.length !== y.length || x.length < 2)
      throw new Error("corr needs two lists of the same length (at least 2 values)");
    return ss.sampleCorrelation(x, y);
  },
  correl: (a: any[]) => FUNCTIONS.corr(a),
  mode: (a: any[]) => ss.mode(numberList(a, "mode")),
  solve: (a: any[], ctx: any) => {
    // solve(["x + y = 10", "x - y = 4"]) — 2x2 linear system
    if (Array.isArray(a[0])) return solveLinearSystem(a[0].map(String), ctx);
    // solve(equation, variable?, guess?)
    const eq = String(a[0]);
    const targetVar = a[1] !== undefined ? String(a[1]) : undefined;
    const guess = a[2] !== undefined ? toNum(a[2], "solve") : undefined;
    const { roots } = solveForRoots(eq, ctx.variables || {}, ctx.customFunctions, targetVar, guess);
    return roots.length === 1 ? roots[0] : roots;
  },
  simplify: (a: any[]) => {
    const expr = String(a[0]);
    if (!Algebra.canSimplify(expr))
      throw new Error(
        "simplify only handles linear expressions in one variable, like 2x + 3x - 4",
      );
    return Algebra.simplify(expr).result;
  },
  // Helper to get full object if needed
  _solveFull: (a: any[]) => Algebra.solve(String(a[0])),
  _simplifyFull: (a: any[]) => Algebra.simplify(String(a[0])),
};

const ZERO_ARG_FUNCTIONS = new Set(["today", "now", "yesterday", "tomorrow"]);

// --- Calculus helpers --------------------------------------------------------

type RealFn = (x: number) => number;

function callableFromValue(v: any, ctx: any, where: string): RealFn {
  let name: string | null = null;
  if (v && typeof v === "object" && v.__customFn) name = v.__customFn;
  else if (typeof v === "string") name = v;
  if (name) {
    const fn = lookupCallable(name, ctx);
    if (fn) return fn;
    if (typeof v === "string") {
      // treat as an expression in x
      const ast = parseExpression(v);
      return (x) => toNum(evaluateAst(ast, { ...ctx, variables: { ...ctx.variables, x } }), where);
    }
    throw new Error(`${where}: unknown function ${name}`);
  }
  throw new Error(`${where} needs a function, like ${where}(sin, 0) or ${where}(x^2, 1)`);
}

function lookupCallable(name: string, ctx: any): RealFn | null {
  const lower = name.toLowerCase();
  const custom = ctx.customFunctions?.[lower] ?? ctx.customFunctions?.[name];
  if (custom && typeof custom === "object" && Array.isArray(custom.params)) {
    const ast = parseExpression(custom.body);
    return (x) =>
      toNum(
        evaluateAst(ast, {
          ...ctx,
          variables: { ...ctx.variables, [custom.params[0]]: x },
          depth: (ctx.depth ?? 0) + 1,
        }),
        name,
      );
  }
  const builtin = FUNCTIONS[lower];
  if (builtin && !ZERO_ARG_FUNCTIONS.has(lower))
    return (x) => toNum(builtin([x], ctx), name);
  return null;
}

/** Callable from an unevaluated argument: f, sin, "x^2", x^2, sin(x). */
function callableFromAst(node: AstNode, ctx: ExecutionContext, where: string): RealFn {
  if (node.type === "identifier") {
    const userVal = ctx.variables?.[node.name];
    if (userVal !== undefined && !(userVal && userVal.__customFn))
      throw new Error(`${where} needs a function — ${node.name} is a value`);
    const fn = lookupCallable(userVal?.__customFn ?? node.name, ctx);
    if (fn) return fn;
    if (node.name !== "x") throw new Error(`${where}: unknown function ${node.name}`);
  }
  if (node.type === "string") return callableFromValue(node.value, ctx, where);
  // An expression in x
  return (x) =>
    toNum(evaluateAst(node, { ...ctx, variables: { ...ctx.variables, x } }), where);
}

function finite(n: number, where: string): number {
  if (!Number.isFinite(n))
    throw new Error(`${where}: the function isn't defined (or blows up) in that range`);
  return n;
}

function derivative(f: RealFn, x: number): number {
  // 5-point central stencil, O(h^4)
  const h = 1e-3 * Math.max(1, Math.abs(x));
  const d =
    (-f(x + 2 * h) + 8 * f(x + h) - 8 * f(x - h) + f(x - 2 * h)) / (12 * h);
  return finite(d, "deriv");
}

function integral(f: RealFn, a: number, b: number): number {
  if (a === b) return 0;
  // Composite Simpson with 2000 panels
  const steps = 2000;
  const h = (b - a) / steps;
  let sum = f(a) + f(b);
  for (let i = 1; i < steps; i++) sum += (i % 2 ? 4 : 2) * f(a + i * h);
  return finite((h / 3) * sum, "integrate");
}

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
  /** whitespace immediately before this token */
  spaced?: boolean;
}
export type AstNode =
  | { type: "number"; value: number }
  | { type: "string"; value: string }
  | { type: "identifier"; name: string; /** written right after a value: prefer unit meaning */ unit?: boolean }
  | { type: "binary"; op: string; left: AstNode; right: AstNode }
  | { type: "unary"; op: string; expr: AstNode }
  | { type: "postfix"; op: "!" | "%"; expr: AstNode }
  | { type: "convert"; expr: AstNode; unit: string; keyword: string }
  | { type: "call"; name: string; args: AstNode[] }
  | { type: "array"; elements: AstNode[] }
  | { type: "object"; properties: { key: string; value: AstNode }[] }
  | { type: "pipe"; left: AstNode; right: AstNode }
  | { type: "member"; object: AstNode; property: string }
  | { type: "index"; object: AstNode; index: AstNode }
  | { type: "invocation"; callee: AstNode; args: AstNode[] };

const OPERATOR_ALIASES: Record<string, string> = {
  "·": "*",
  "×": "*",
  "÷": "/",
  "−": "-",
  "≥": ">=",
  "≤": "<=",
  "≠": "!=",
};

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const last = () => tokens[tokens.length - 1];
  let pendingSpace = false;
  const push = (t: Token) => {
    if (pendingSpace) t.spaced = true;
    pendingSpace = false;
    tokens.push(t);
  };
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      pendingSpace = true;
      i++;
      continue;
    }
    const two = input.substr(i, 2);
    // Trailing comments
    if (two === "//" || ch === "#") break;
    if (two === "..") {
      push({ type: "operator", value: ".." });
      i += 2;
      continue;
    }
    if (two === "**") {
      push({ type: "operator", value: "^" });
      i += 2;
      continue;
    }
    if (["==", "!=", ">=", "<=", "=>", "&&", "||"].includes(two)) {
      push({ type: "operator", value: two });
      i += 2;
      continue;
    }
    const startsNumber =
      /[0-9]/.test(ch) ||
      (ch === "." &&
        /[0-9]/.test(input[i + 1] ?? "") &&
        !(last() && ["identifier", "rparen", "rbracket"].includes(last().type)));
    if (startsNumber) {
      let v = "";
      let dots = 0;
      while (i < input.length && /[0-9._]/.test(input[i])) {
        if (input[i] === ".") {
          if (input[i + 1] === ".") break; // range operator
          dots++;
        }
        if (input[i] !== "_") v += input[i];
        i++;
      }
      if (dots > 1) throw new Error(`Invalid number "${v}"`);
      // Scientific notation: 1e3, 2.5e-3, 1E+5
      const exp = input.slice(i).match(/^[eE][+-]?[0-9]+/);
      if (exp) {
        v += exp[0];
        i += exp[0].length;
      }
      const num = parseFloat(v);
      if (!Number.isFinite(num)) throw new Error(`The number ${v} is too large (overflow)`);
      push({ type: "number", num });
      continue;
    }
    if (ch === ".") {
      push({ type: "dot", value: "." });
      i++;
      continue;
    }
    if ("()[]{}|:,".includes(ch)) {
      const types: Record<string, TokenType> = {
        "(": "lparen", ")": "rparen", "[": "lbracket", "]": "rbracket",
        "{": "lbrace", "}": "rbrace", "|": "pipe", ":": "colon", ",": "comma",
      };
      push({ type: types[ch], value: ch });
      i++;
      continue;
    }
    if ("$€£".includes(ch)) {
      push({ type: "identifier", value: ch });
      i++;
      continue;
    }
    if (ch === "°") {
      // °C / °F / °K, or a bare degree sign (angle)
      const m = input.slice(i + 1).match(/^([CFK])(?![A-Za-z0-9_])/);
      if (m) {
        push({ type: "identifier", value: m[1] });
        i += 2;
      } else {
        push({ type: "identifier", value: "deg" });
        i++;
      }
      continue;
    }
    if (ch === "√") {
      push({ type: "operator", value: "√" });
      i++;
      continue;
    }
    if (OPERATOR_ALIASES[ch]) {
      push({ type: "operator", value: OPERATOR_ALIASES[ch] });
      i++;
      continue;
    }
    if ("+-*/^%><=!".includes(ch)) {
      push({ type: "operator", value: ch });
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      let v = "";
      i++;
      while (i < input.length && input[i] !== ch) v += input[i++];
      if (i >= input.length) throw new Error("Missing closing quote");
      i++;
      push({ type: "string", value: v });
      continue;
    }
    if (ch === "π" || ch === "∞") {
      push({ type: "identifier", value: ch });
      i++;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let v = "";
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) v += input[i++];
      const lv = v.toLowerCase();
      if (lv === "and") push({ type: "operator", value: "&&" });
      else if (lv === "or") push({ type: "operator", value: "||" });
      else if (lv === "xor") push({ type: "operator", value: "xor" });
      else if (lv === "not") push({ type: "operator", value: "not" });
      else if (lv === "mod") push({ type: "operator", value: "mod" });
      else push({ type: "identifier", value: v });
      continue;
    }
    throw new Error(`Unexpected character "${ch}"`);
  }
  push({ type: "eof" });
  return tokens;
}

const CONVERSION_WORDS = new Set(["in", "to", "as"]);
const TERMINATORS = new Set<TokenType>(["eof", "rparen", "rbracket", "rbrace", "comma", "pipe"]);

function precedence(op: string): number | null {
  switch (op) {
    case "=>": return 0.01;
    case "=": return 0.05;
    case "||": return 0.1;
    case "xor": return 0.15;
    case "&&": return 0.2;
    case "==": case "!=": case ">": case "<": case ">=": case "<=": return 0.5;
    case "..": return 0.6;
    case "+": case "-": return 2;
    case "*": case "/": case "%": case "mod": return 3;
    case "^": return 4;
  }
  return null;
}

function describeToken(t: Token): string {
  if (t.type === "eof") return "end of line";
  if (t.type === "number") return String(t.num);
  return `"${t.value}"`;
}

export function parseExpression(input: string): AstNode {
  const tokens = tokenize(input);
  let idx = 0;
  const curr = () => tokens[idx] || { type: "eof" as TokenType };
  const peek = (k: number) => tokens[idx + k] || { type: "eof" as TokenType };
  const next = () => tokens[idx++];
  const match = (t: string) => curr().type === t || curr().value === t;
  const consume = (t: string) => (match(t) ? next() : null);
  const expect = (t: TokenType, what: string) => {
    if (curr().type === t) return next();
    if (curr().type === "eof") throw new Error(`Missing ${what}`);
    throw new Error(`Expected ${what} but found ${describeToken(curr())}`);
  };
  const isTerminator = (t: Token) =>
    TERMINATORS.has(t.type) || (t.type === "operator" && t.value === "=>");

  /** `in miles`, `to km/h` ahead (followed by end of expression)? */
  const conversionLength = (): number => {
    const t = curr();
    if (t.type !== "identifier" || !CONVERSION_WORDS.has(t.value!.toLowerCase())) return 0;
    if (peek(1).type !== "identifier") return 0;
    if (isTerminator(peek(2))) return 2;
    if (
      peek(2).type === "operator" &&
      peek(2).value === "/" &&
      peek(3).type === "identifier" &&
      isTerminator(peek(4))
    )
      return 4;
    return 0;
  };

  const parseArgs = (closer: TokenType, what: string): AstNode[] => {
    const args: AstNode[] = [];
    if (curr().type !== closer) {
      do args.push(pipe());
      while (consume("comma"));
    }
    expect(closer, what);
    return args;
  };

  /**
   * `%` attached to a value (`10%`) is a percent sign — unless an operand
   * directly follows (`10%3`). A spaced `%` (`7 % 3`, `7 % -3`) is modulo.
   * `of` always makes it a percent: `20 % of 150`.
   */
  const percentAhead = () => {
    if (!(curr().type === "operator" && curr().value === "%")) return false;
    const n = peek(1);
    if (n.type === "identifier" && n.value!.toLowerCase() === "of") return true;
    if (curr().spaced) return false;
    if (n.type === "identifier") return CONVERSION_WORDS.has(n.value!.toLowerCase());
    return !["number", "lparen", "lbracket", "string"].includes(n.type);
  };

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
      if ("$€£".includes(name) && curr().type === "number") {
        // $5 → 5 usd
        const amount = next().num!;
        node = {
          type: "binary",
          op: "*",
          left: { type: "number", value: amount },
          right: { type: "identifier", name, unit: true },
        };
      } else if (consume("lparen")) {
        node = { type: "call", name, args: parseArgs("rparen", `closing parenthesis ) for ${name}(`) };
      } else node = { type: "identifier", name };
    } else if (consume("lparen")) {
      node = pipe();
      expect("rparen", "closing parenthesis )");
    } else if (consume("lbracket")) {
      node = { type: "array", elements: parseArgs("rbracket", "closing bracket ]") };
    } else if (consume("lbrace")) {
      const props: { key: string; value: AstNode }[] = [];
      if (!match("rbrace"))
        do {
          const k = next();
          if (k.type !== "identifier" && k.type !== "string")
            throw new Error(`Expected a property name but found ${describeToken(k)}`);
          expect("colon", `":" after ${k.value}`);
          props.push({ key: k.value!, value: pipe() });
        } while (consume("comma"));
      expect("rbrace", "closing brace }");
      node = { type: "object", properties: props };
    } else if (t.type === "eof") {
      throw new Error("Incomplete expression — a value is missing at the end");
    } else if (t.type === "rparen") {
      throw new Error("Unexpected ) — there's no matching (");
    } else {
      throw new Error(`Unexpected ${describeToken(t)}`);
    }
    while (true) {
      if (match("dot")) {
        consume("dot");
        const m = next();
        if (!m || m.type !== "identifier") throw new Error("Expected a property name after \".\"");
        node = { type: "member", object: node, property: m.value! };
      } else if (curr().type === "lbracket") {
        next();
        const index = pipe();
        expect("rbracket", "closing bracket ]");
        node = { type: "index", object: node, index };
      } else if (
        curr().type === "lparen" &&
        (node.type === "member" || node.type === "call" || node.type === "invocation" || node.type === "index")
      ) {
        // (f)(x), obj.method(x) — but `2(3)` is implicit multiplication
        next();
        node = { type: "invocation", callee: node, args: parseArgs("rparen", "closing parenthesis )") };
      } else if (curr().type === "operator" && curr().value === "!") {
        next();
        node = { type: "postfix", op: "!", expr: node };
      } else if (percentAhead()) {
        next();
        node = { type: "postfix", op: "%", expr: node };
        if (curr().type === "identifier" && curr().value!.toLowerCase() === "of") {
          next();
          // `20% of 150` — binds like multiplication
          const right = binary(precedence("^")!, unary());
          node = { type: "binary", op: "*", left: node, right };
        }
      } else break;
    }
    return node;
  };

  // Unary +/- bind looser than ^ so that -2^2 = -(2^2) = -4.
  const unary = (): AstNode => {
    if (curr().type === "operator" && ["+", "-", "!", "not", "√"].includes(curr().value!)) {
      const raw = next().value!;
      const op = raw === "not" ? "!" : raw;
      const operand = unary();
      if (op === "√") return { type: "call", name: "sqrt", args: [binary(precedence("^")!, operand)] };
      return {
        type: "unary",
        op,
        expr: op === "!" ? operand : binary(precedence("^")!, operand),
      };
    }
    return prim();
  };

  /** Operator at the current position (including implicit multiplication). */
  const peekOp = (): { op: string; prec: number; implicit: boolean } | null => {
    const t = curr();
    if (t.type === "operator") {
      const p = precedence(t.value!);
      return p === null ? null : { op: t.value!, prec: p, implicit: false };
    }
    // Implicit multiplication: 2x, 2 km, 2(3), (1+2)(3+4), pi rad
    const prev = tokens[idx - 1];
    if (!prev) return null;
    if (conversionLength()) return null;
    if (t.type === "identifier" && t.value!.toLowerCase() === "of") return null;
    const prevOk = prev.type === "number" || prev.type === "rparen" || prev.type === "identifier";
    if (!prevOk) return null;
    if (t.type === "identifier" && prev.type === "number" && expressionUnit(t.value!, true))
      return { op: "*", prec: 3.5, implicit: true }; // `100 km / 2 hr`: 2 hr is one quantity
    if (t.type === "identifier" || (t.type === "lparen" && prev.type !== "identifier"))
      return { op: "*", prec: 3, implicit: true };
    return null;
  };

  const endsWithUnit = (n: AstNode): boolean =>
    (n.type === "identifier" && !!n.unit) ||
    (n.type === "binary" && n.op === "*" && endsWithUnit(n.right));

  const binary = (lev: number, left: AstNode): AstNode => {
    while (true) {
      const o = peekOp();
      if (!o || o.prec < lev) break;
      if (!o.implicit) next();
      let right = unary();
      if (right.type === "identifier" && (o.implicit || (o.op === "/" && endsWithUnit(left))))
        right = { ...right, unit: true }; // `5 km/h`: h means hours here
      // ^ is right-associative: 2^3^2 = 2^(3^2)
      while (true) {
        const n = peekOp();
        if (!n) break;
        if (n.prec > o.prec) right = binary(n.prec, right);
        else if (n.op === "^" && o.op === "^" && !n.implicit) right = binary(n.prec, right);
        else break;
      }
      left = { type: "binary", op: o.op, left, right };
    }
    return left;
  };

  const conversion = (): AstNode => {
    let node = binary(0, unary());
    let len: number;
    while ((len = conversionLength())) {
      const keyword = next().value!.toLowerCase();
      let unit = next().value!;
      if (len === 4) {
        next();
        unit += "/" + next().value!;
      }
      node = { type: "convert", expr: node, unit, keyword };
    }
    return node;
  };

  const pipe = (): AstNode => {
    let left = conversion();
    while (match("pipe")) {
      next();
      const right = conversion();
      left = { type: "pipe", left, right };
    }
    return left;
  };

  const ast = pipe();
  if (curr().type !== "eof") {
    const t = curr();
    if (t.type === "rparen") throw new Error("Unexpected ) — there's no matching (");
    throw new Error(`Unexpected ${describeToken(t)} — check for a missing operator`);
  }
  return ast;
}

function convertNode(value: any, unit: string, keyword: string): any {
  if (Array.isArray(value)) return value.map((v) => convertNode(v, unit, keyword));
  if (isQuantity(value)) return quantity(convertValue(value.val, value.unit, unit), unit);
  if (typeof value === "number" && keyword === "in") {
    // `5 in cm` → 5 inches in cm
    return quantity(convertValue(value, "in", unit), unit);
  }
  if (!resolveUnit(unit)) throw new Error(`Unknown unit: ${unit}`);
  throw new Error(
    `${describe(value)} has no unit to convert — write it with a unit, e.g. 5 km in m`,
  );
}

function functionValueError(name: string): Error {
  return new Error(`${name} is a function — call it like ${name}(x)`);
}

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
      const idx = evaluateAst(node.index, ctx, item);
      if (Array.isArray(obj)) {
        const pick = (i: any) => {
          const n = toNum(i, "List index");
          if (!Number.isInteger(n) || n < 0 || n >= obj.length)
            throw new Error(`Index ${n} is out of range (the list has ${obj.length} items, numbered from 0)`);
          return obj[n];
        };
        return Array.isArray(idx) ? idx.map(pick) : pick(idx);
      }
      if (obj !== null && typeof obj === "object" && (typeof idx === "string" || typeof idx === "number")) {
        if (!(idx in obj)) throw new Error(`No entry ${JSON.stringify(idx)}`);
        return obj[idx];
      }
      if (typeof obj === "string") {
        const n = toNum(idx, "Text index");
        if (!Number.isInteger(n) || n < 0 || n >= obj.length)
          throw new Error(`Index ${n} is out of range`);
        return obj[n];
      }
      throw new Error(`Can't index into ${describe(obj)}`);
    }
    case "object": {
      const res: any = {};
      for (const p of node.properties) {
        res[p.key] = evaluateAst(p.value, ctx, item);
      }
      return res;
    }
    case "identifier": {
      const n = node.name,
        nl = n.toLowerCase();
      if (item && typeof item === "object" && n in item) return item[n];
      if (n === "it" && item !== undefined) return item;
      // User variables win over constants, units and i/e
      if (ctx.variables && ctx.variables[n] !== undefined) return ctx.variables[n];
      if (node.unit) {
        const u = expressionUnit(n, true);
        if (u) return quantity(1, u);
      }
      if (DYNAMIC_CONSTANTS[n] !== undefined) return DYNAMIC_CONSTANTS[n];
      if (n === "i") return complex(0, 1);
      if (nl === "pi" || n === "π") return Math.PI;
      if (n === "e" || n === "E") return Math.E;
      if (nl === "infinity" || n === "∞") return Infinity;
      if (MATH_CONSTANTS[n] !== undefined) return MATH_CONSTANTS[n];
      const u = expressionUnit(n, false);
      if (u) return quantity(1, u);
      if (ZERO_ARG_FUNCTIONS.has(nl)) return FUNCTIONS[nl]([], ctx);
      if (ctx.customFunctions?.[nl] || ctx.customFunctions?.[n]) return { __customFn: nl };
      if (FUNCTIONS[nl]) throw functionValueError(n);
      throw new Error(`Undefined variable: ${n}`);
    }
    case "array":
      return node.elements.map((e) => evaluateAst(e, ctx, item));
    case "member": {
      const obj = evaluateAst(node.object, ctx, item);
      const prop = node.property;
      if (obj === null || obj === undefined) throw new Error(`Can't read .${prop} of nothing`);
      if (Array.isArray(obj) && prop === "length") return obj.length;
      if (typeof obj !== "object" || !(prop in obj))
        throw new Error(`${describe(obj)} has no property "${prop}"`);
      return obj[prop];
    }
    case "unary": {
      const v = evaluateAst(node.expr, ctx, item);
      if (node.op === "!") return v ? 0 : 1;
      return node.op === "-" ? negate(v) : v;
    }
    case "postfix": {
      const v = evaluateAst(node.expr, ctx, item);
      if (node.op === "!") return Array.isArray(v) ? v.map(factorial) : factorial(v);
      return evalBinary("/", v, 100);
    }
    case "convert":
      return convertNode(evaluateAst(node.expr, ctx, item), node.unit, node.keyword);
    case "binary": {
      // Soulver-style percent: 150 + 10% = 165, 150 - 10% = 135
      if (
        (node.op === "+" || node.op === "-") &&
        node.right.type === "postfix" &&
        node.right.op === "%"
      ) {
        const base = evaluateAst(node.left, ctx, item);
        const pct = evaluateAst(node.right.expr, ctx, item);
        const delta = evalBinary("*", base, evalBinary("/", pct, 100));
        return evalBinary(node.op, base, delta);
      }
      return evalBinary(
        node.op,
        evaluateAst(node.left, ctx, item),
        evaluateAst(node.right, ctx, item),
      );
    }
    case "call": {
      const name = node.name.toLowerCase();

      // Lazy evaluation for 'if'
      if (name === "if") {
        if (node.args.length < 2) throw new Error("if needs (condition, then, else)");
        const cond = evaluateAst(node.args[0], ctx, item);
        if (cond) return evaluateAst(node.args[1], ctx, item);
        if (node.args.length < 3) throw new Error("if needs an else value: if(cond, a, b)");
        return evaluateAst(node.args[2], ctx, item);
      }

      if (["map", "filter"].includes(name)) {
        const list = evaluateAst(node.args[0], ctx, item);
        if (!Array.isArray(list)) throw new Error(`${name} needs a list`);
        return (list as any)[name as "map" | "filter"]((it: any) =>
          evaluateAst(node.args[1], ctx, it),
        );
      }

      const custom = ctx.customFunctions?.[name] ?? ctx.customFunctions?.[node.name];

      if (!custom && (name === "deriv" || name === "integrate")) {
        const want = name === "deriv" ? 2 : 3;
        if (node.args.length !== want)
          throw new Error(
            name === "deriv"
              ? "deriv needs (function, x), e.g. deriv(sin, 0)"
              : "integrate needs (function, from, to), e.g. integrate(sin, 0, pi)",
          );
        const f = callableFromAst(node.args[0], ctx, name);
        const nums = node.args.slice(1).map((a) => toNum(evaluateAst(a, ctx, item), name));
        return name === "deriv" ? derivative(f, nums[0]) : integral(f, nums[0], nums[1]);
      }

      // `x(3)` where x is a number variable → implicit multiplication
      const userVal = ctx.variables?.[node.name];
      if (!custom && userVal !== undefined && !(userVal && userVal.__customFn)) {
        if (typeof userVal === "number" || isQuantity(userVal) || isComplex(userVal)) {
          if (node.args.length !== 1)
            throw new Error(`${node.name} is a value, not a function`);
          return evalBinary("*", userVal, evaluateAst(node.args[0], ctx, item));
        }
        if (typeof userVal === "function")
          return userVal(node.args.map((a) => evaluateAst(a, ctx, item)), ctx);
      }

      const args = node.args.map((a) => evaluateAst(a, ctx, item));
      const f = custom || FUNCTIONS[name];
      if (!f) throw new Error(`Unknown function: ${node.name}`);
      if (typeof f === "function") return f(args, ctx);
      return invokeCustom(f, node.name, args, ctx);
    }
    case "pipe": {
      const left = evaluateAst(node.left, ctx, item);
      if (node.right.type === "number")
        return evalBinary("%", left, evaluateAst(node.right, ctx, item));
      if (node.right.type === "call") {
        const right = node.right;
        const name = right.name.toLowerCase();
        if (["map", "filter"].includes(name)) {
          if (!Array.isArray(left)) throw new Error(`${name} needs a list`);
          return (left as any)[name as "map" | "filter"]((it: any) =>
            evaluateAst(right.args[0], ctx, it),
          );
        }
        if (!FUNCTIONS[name]) throw new Error(`Unknown function: ${right.name}`);
        return FUNCTIONS[name](
          [left, ...right.args.map((a) => evaluateAst(a, ctx, item))],
          ctx,
        );
      }
      if (node.right.type === "identifier") {
        const fn = FUNCTIONS[node.right.name.toLowerCase()];
        if (!fn) throw new Error(`Unknown function: ${node.right.name}`);
        return fn([left], ctx);
      }
      throw new Error("The right side of | must be a function");
    }
    case "invocation": {
      if (node.callee.type === "member") {
        const obj = evaluateAst(node.callee.object, ctx, item);
        const prop = node.callee.property;
        const func = obj?.[prop];
        const args = node.args.map((a) => evaluateAst(a, ctx, item));
        if (typeof func !== "function")
          throw new Error(`${describe(obj)} has no method "${prop}"`);
        // DataFrame methods take plain positional arguments
        if (obj instanceof DataFrame || obj instanceof GroupedDataFrame)
          return func.apply(obj, args);
        return func.apply(obj, [args, ctx]);
      }
      const callee = evaluateAst(node.callee, ctx, item);
      const args = node.args.map((a) => evaluateAst(a, ctx, item));
      if (typeof callee === "function") return callee(args, ctx);
      if (callee && callee.__customFn) {
        const f = ctx.customFunctions?.[callee.__customFn];
        if (f) return invokeCustom(f, callee.__customFn, args, ctx);
      }
      throw new Error(`${describe(callee)} is not a function`);
    }
  }
  throw new Error("Unsupported expression");
}

function invokeCustom(f: CustomFunctionDefinition, name: string, args: any[], ctx: ExecutionContext): any {
  if (args.length !== f.params.length)
    throw new Error(
      `${f.name || name} expects ${f.params.length} argument${f.params.length === 1 ? "" : "s"}, got ${args.length}`,
    );
  const scope = { ...ctx.variables };
  f.params.forEach((p: string, i: number) => (scope[p] = args[i]));
  return evaluateAst(parseExpression(f.body), {
    ...ctx,
    variables: scope,
    depth: ctx.depth + 1,
  });
}

// --- Equation solving --------------------------------------------------------

/** Index of the single top-level `=` (not ==, !=, <=, >=, =>) or -1. */
function findEquationSign(s: string): number {
  let found = -1;
  let quote: string | null = null;
  let depth = 0;
  for (let k = 0; k < s.length; k++) {
    const ch = s[k];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") depth--;
    else if (ch === "=" && depth === 0) {
      const prev = s[k - 1], nxt = s[k + 1];
      if (nxt === "=" || nxt === ">" || prev === "=" || prev === "!" || prev === "<" || prev === ">")
        continue;
      if (found !== -1) return -2; // more than one
      found = k;
    }
  }
  return found;
}

function unknownsIn(src: string, vars: any, funcs: any): string[] {
  const tokens = tokenize(src);
  const out = new Set<string>();
  tokens.forEach((t, k) => {
    if (t.type !== "identifier") return;
    const v = t.value!;
    if (tokens[k + 1]?.type === "lparen") return; // function call
    if (vars && vars[v] !== undefined) return;
    if (MATH_CONSTANTS[v] !== undefined || DYNAMIC_CONSTANTS[v] !== undefined) return;
    if (v === "i" || v === "π" || v === "∞" || v.toLowerCase() === "pi") return;
    if (expressionUnit(v, false)) return;
    if (FUNCTIONS[v.toLowerCase()] || funcs?.[v.toLowerCase()]) return;
    out.add(v);
  });
  return [...out];
}

function cleanRoot(r: number): number {
  const rounded = Math.round(r);
  if (Math.abs(r - rounded) < 1e-9 * Math.max(1, Math.abs(r))) return rounded;
  return Number(r.toPrecision(12));
}

/**
 * Solve `lhs = rhs` for one unknown. Exact for linear/quadratic equations,
 * numeric (bracketing + bisection) otherwise. Throws when there's no real
 * solution or the equation isn't solvable in one unknown.
 */
function solveForRoots(
  eq: string,
  vars: any,
  funcs: any,
  explicitTarget?: string,
  guess?: number,
): { roots: (number | Complex)[]; name: string } {
  const pos = findEquationSign(eq);
  if (pos < 0) throw new Error(`"${eq}" isn't an equation — it needs exactly one "="`);
  const lhsSrc = eq.slice(0, pos), rhsSrc = eq.slice(pos + 1);
  if (!lhsSrc.trim() || !rhsSrc.trim()) throw new Error("The equation needs something on both sides of =");

  let target = explicitTarget;
  if (!target) {
    const unknowns = [...new Set([...unknownsIn(lhsSrc, vars, funcs), ...unknownsIn(rhsSrc, vars, funcs)])];
    if (unknowns.length === 0) throw new Error("The equation has no unknown to solve for");
    if (unknowns.length > 1)
      throw new Error(`Can only solve for one unknown (found ${unknowns.join(", ")})`);
    target = unknowns[0];
  }
  const lhs = parseExpression(lhsSrc), rhs = parseExpression(rhsSrc);
  const baseCtx: ExecutionContext = {
    variables: vars,
    customFunctions: funcs,
    evaluateAst,
    opsCount: 0,
    startTime: Date.now(),
    depth: 0,
  };
  const f = (x: number): number => {
    const ctx = { ...baseCtx, variables: { ...vars, [target!]: x }, opsCount: 0 };
    const l = evaluateAst(lhs, ctx), r = evaluateAst(rhs, ctx);
    const d = evalBinary("-", l, r);
    if (isQuantity(d)) return d.val;
    if (typeof d !== "number") throw new Error("solve works with plain numbers");
    return d;
  };
  const safe = (x: number): number => {
    baseCtx.startTime = Date.now();
    try {
      return f(x);
    } catch (e: any) {
      if (/plain numbers|Undefined variable|Unknown function/.test(e?.message)) throw e;
      return NaN;
    }
  };
  const name = target;

  // 1) Polynomial of degree ≤ 2 (verified at extra points)
  const c = safe(0), f1 = safe(1), fm1 = safe(-1);
  if ([c, f1, fm1].every(Number.isFinite)) {
    const a = (f1 + fm1) / 2 - c;
    const b = (f1 - fm1) / 2;
    const poly = (x: number) => a * x * x + b * x + c;
    const scale = Math.max(1, Math.abs(a), Math.abs(b), Math.abs(c));
    const isPoly = [2, -3, 0.5, 7, -11.5, 40].every((x) => {
      const y = safe(x);
      return Number.isFinite(y) && Math.abs(y - poly(x)) <= 1e-9 * Math.max(scale * x * x, Math.abs(y), 1);
    });
    if (isPoly) {
      const tiny = 1e-12 * scale;
      if (Math.abs(a) <= tiny) {
        if (Math.abs(b) <= tiny) {
          if (Math.abs(c) <= tiny) throw new Error(`Every value of ${name} is a solution`);
          throw new Error("No solution — the two sides can never be equal");
        }
        return { roots: [cleanRoot(-c / b)], name };
      }
      const disc = b * b - 4 * a * c;
      if (Math.abs(disc) <= 1e-12 * Math.max(b * b, Math.abs(4 * a * c), 1))
        return { roots: [cleanRoot(-b / (2 * a))], name };
      if (disc < 0) {
        const re = cleanRoot(-b / (2 * a)), im = cleanRoot(Math.sqrt(-disc) / (2 * Math.abs(a)));
        return { roots: [complex(re, -im), complex(re, im)], name };
      }
      const sq = Math.sqrt(disc);
      const qv = -(b + (b >= 0 ? sq : -sq)) / 2;
      const roots = [qv / a, c / qv].map(cleanRoot).sort((x, y) => x - y);
      if (guess !== undefined) {
        roots.sort((x, y) => Math.abs(x - guess) - Math.abs(y - guess));
        return { roots: [roots[0]], name };
      }
      return { roots, name };
    }
  }

  // 2) Numeric root finding
  const isRoot = (x: number) => {
    const y = safe(x);
    return Number.isFinite(y) && Math.abs(y) <= 1e-9 * Math.max(1, Math.abs(x));
  };
  const bisect = (lo: number, hi: number, flo: number): number | null => {
    for (let k = 0; k < 200; k++) {
      const mid = (lo + hi) / 2;
      const fm = safe(mid);
      if (!Number.isFinite(fm)) return null;
      if (fm === 0 || hi - lo <= 1e-15 * Math.max(1, Math.abs(mid))) {
        lo = hi = mid;
        break;
      }
      if (Math.sign(fm) === Math.sign(flo)) {
        lo = mid;
        flo = fm;
      } else hi = mid;
    }
    const r = (lo + hi) / 2;
    // reject sign changes across poles (e.g. 1/x, tan)
    const fr = safe(r);
    if (!Number.isFinite(fr) || Math.abs(fr) > 1e-6 * Math.max(1, Math.abs(r))) return null;
    return r;
  };

  if (guess !== undefined) {
    // Secant from the guess, verified
    let x0 = guess, x1 = guess + (Math.abs(guess) > 1 ? guess * 1e-3 : 1e-3);
    for (let k = 0; k < 100; k++) {
      const y0 = safe(x0), y1 = safe(x1);
      if (!Number.isFinite(y0) || !Number.isFinite(y1)) break;
      if (y1 === 0) break;
      if (y1 === y0) break;
      const x2 = x1 - (y1 * (x1 - x0)) / (y1 - y0);
      x0 = x1;
      x1 = x2;
      if (Math.abs(x1 - x0) <= 1e-14 * Math.max(1, Math.abs(x1))) break;
    }
    if (Number.isFinite(x1) && isRoot(x1)) return { roots: [cleanRoot(x1)], name };
  }

  const grid = new Set<number>();
  for (let k = -2000; k <= 2000; k++) grid.add(k / 100); // -20..20
  for (let k = -1000; k <= 1000; k++) grid.add(k); // -1000..1000
  for (const p of [1e4, 1e5, 1e6, 1e7]) {
    grid.add(p);
    grid.add(-p);
  }
  const xs = [...grid].sort((p, q2) => p - q2);
  const found: number[] = [];
  const addRoot = (r: number) => {
    if (!found.some((x) => Math.abs(x - r) <= 1e-7 * Math.max(1, Math.abs(r)))) found.push(r);
  };
  let prevX = xs[0], prevY = safe(prevX);
  if (prevY === 0) addRoot(prevX);
  for (let k = 1; k < xs.length; k++) {
    const x = xs[k], y = safe(x);
    if (y === 0) addRoot(x);
    else if (Number.isFinite(y) && Number.isFinite(prevY) && prevY !== 0 && Math.sign(y) !== Math.sign(prevY)) {
      const r = bisect(prevX, x, prevY);
      if (r !== null) addRoot(r);
    }
    prevX = x;
    prevY = y;
    if (found.length > 20) break;
  }
  if (found.length > 10)
    throw new Error(
      `Too many solutions to list — give a starting guess: solve("${eq.trim()}", "${name}", 1)`,
    );
  if (!found.length) throw new Error("No real solution found");
  let roots = found.map(cleanRoot).sort((p, q2) => p - q2);
  if (guess !== undefined) {
    roots.sort((p, q2) => Math.abs(p - guess) - Math.abs(q2 - guess));
    roots = [roots[0]];
  }
  return { roots, name };
}

/** 2×2 linear system, any two unknowns. Returns "x = 5, y = 0". */
function solveLinearSystem(eqs: string[], ctx: any): string {
  if (eqs.length !== 2) throw new Error("solve can handle systems of exactly 2 equations");
  const vars = ctx.variables || {};
  const funcs = ctx.customFunctions;
  const parts = eqs.map((eq) => {
    const p = findEquationSign(eq);
    if (p < 0) throw new Error(`"${eq}" isn't an equation`);
    return [parseExpression(eq.slice(0, p)), parseExpression(eq.slice(p + 1))] as const;
  });
  const names = [
    ...new Set(eqs.flatMap((eq) => unknownsIn(eq.replace("=", " + "), vars, funcs))),
  ].sort();
  if (names.length !== 2)
    throw new Error(`A system of 2 equations needs exactly 2 unknowns (found ${names.join(", ") || "none"})`);
  const [u, v] = names;
  const g = (k: number, x: number, y: number) => {
    const c: ExecutionContext = {
      variables: { ...vars, [u]: x, [v]: y },
      customFunctions: funcs,
      evaluateAst,
      opsCount: 0,
      startTime: Date.now(),
      depth: 0,
    };
    return toNum(evalBinary("-", evaluateAst(parts[k][0], c), evaluateAst(parts[k][1], c)), "solve");
  };
  const coeffs = [0, 1].map((k) => {
    const c0 = g(k, 0, 0);
    const a = g(k, 1, 0) - c0;
    const b = g(k, 0, 1) - c0;
    const check = g(k, 2.5, -3.5);
    if (Math.abs(check - (a * 2.5 + b * -3.5 + c0)) > 1e-9 * Math.max(1, Math.abs(check)))
      throw new Error("solve can only handle linear systems of equations");
    return { a, b, c: -c0 };
  });
  const [e1, e2] = coeffs;
  const D = e1.a * e2.b - e2.a * e1.b;
  if (Math.abs(D) < 1e-12) throw new Error("The system has no unique solution");
  const x = cleanRoot((e1.c * e2.b - e2.c * e1.b) / D);
  const y = cleanRoot((e1.a * e2.c - e2.a * e1.c) / D);
  return `${u} = ${x}, ${v} = ${y}`;
}

/**
 * Backward-compatible numeric solver. Returns the root (nearest the guess
 * when one is given) or null when there is no real solution.
 */
export function solveEquation(
  eq: string,
  vars: any,
  explicitTarget?: string,
  explicitGuess?: number,
) {
  try {
    const { roots, name } = solveForRoots(eq, vars || {}, undefined, explicitTarget, explicitGuess);
    const real = roots.filter((r): r is number => typeof r === "number");
    if (!real.length) return null;
    return { value: real[0], name };
  } catch {
    return null;
  }
}

/** Store a result as a variable value: converted numbers keep their unit. */
function resultToValue(r: EvaluationResult): any {
  if (r.type === "number" && r.unit && typeof r.value === "number")
    return quantity(r.value, r.unit);
  return r.value;
}

function classify(res: any): EvaluationResult["type"] {
  if (res instanceof Date) return "date";
  if (Array.isArray(res))
    return res.length > 0 && typeof res[0] === "object" && res[0] !== null &&
      !isComplex(res[0]) && !isQuantity(res[0])
      ? "table"
      : "array";
  if (res instanceof DataFrame) return "dataframe";
  if (res && res.__custom_type === "plot") return "plot";
  if (isComplex(res)) return "complex";
  if (isQuantity(res)) return "quantity";
  const t = typeof res;
  if (t === "number" || t === "string" || t === "boolean") return t;
  return "object";
}

/** Final sanity check — non-finite numbers are errors, never silent values. */
function checkFinite(res: any, allowInfinity: boolean): void {
  const check = (n: number) => {
    if (Number.isNaN(n)) throw new Error("The result is undefined (not a real number)");
    if (!Number.isFinite(n) && !allowInfinity)
      throw new Error("The result is too large to represent (overflow)");
  };
  if (typeof res === "number") check(res);
  else if (isQuantity(res)) check(res.val);
  else if (isComplex(res)) {
    check(res.re);
    check(res.im);
  } else if (res === undefined) throw new Error("This expression doesn't produce a value");
  else if (res instanceof Date && Number.isNaN(res.getTime())) throw new Error("Invalid date");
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
  vars = vars || {};

  let p = expr.trim();
  if (!p) throw new Error("Empty");

  try {
    // "=>" chain with assignment: var = expr => result
    const chainMatch = p.match(/^([a-zA-Z_]\w*)\s*=\s*(.+?)\s*=>\s*(.+)$/);
    if (chainMatch) {
      const [, varName, lhsExpr, rhsExpr] = chainMatch;
      const lhsRes = evaluateExpression(lhsExpr, vars, showSteps, funcs);
      if (lhsRes.type === "error") return lhsRes;
      const newVars = { ...vars, [varName]: resultToValue(lhsRes) };
      return evaluateExpression(rhsExpr, newVars, showSteps, funcs);
    }

    // NLP pre-processing
    p = p.replace(/^what\s+is\s+/i, "");
    p = p.replace(/(\d+(?:\.\d+)?)%\s*tip\s*on\s*/gi, "($1/100) * ");

    // Date NLP: "5 days from now", "3 days ago"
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
      const tDate = new Date(untilMatch[1]);
      if (isNaN(tDate.getTime())) throw new Error(`Couldn't read the date "${untilMatch[1]}"`);
      const diff = tDate.getTime() - Date.now();
      return { value: Math.ceil(diff / 86400000), type: "number", steps: [] };
    }

    // Geometry NLP
    p = p.replace(/area\s+(?:of\s+)?rectangle\s+([\d.]+)\s+by\s+([\d.]+)/gi, "$1 * $2");
    p = p.replace(/area\s+(?:of\s+)?circle\s+radius\s+([\d.]+)/gi, "pi * $1^2");
    p = p.replace(/area\s+(?:of\s+)?square\s+side\s+([\d.]+)/gi, "$1^2");
    p = p.replace(/volume\s+(?:of\s+)?cube\s+side\s+([\d.]+)/gi, "$1^3");
    p = p.replace(
      /volume\s+(?:of\s+)?cylinder\s+radius\s+([\d.]+)\s+height\s+([\d.]+)/gi,
      "pi * $1^2 * $2",
    );

    // `name = expr` / `name: expr` → value of the right-hand side
    const assign = p.match(/^([a-zA-Z_]\w*)\s*(?:=(?![=>])|:)\s*(.+)$/);
    if (assign) return evaluateExpression(assign[2], vars, showSteps, funcs);

    // Equation: exactly one top-level "=" → solve for the unknown
    const eqPos = findEquationSign(p);
    if (eqPos >= 0) {
      const { roots, name } = solveForRoots(p, vars, funcs);
      const value = roots.length === 1 ? roots[0] : roots;
      const shown = roots.map((r) => (isComplex(r) ? formatComplex(r) : String(r))).join(", ");
      return {
        value,
        type: classify(value),
        steps: [{ latex: `${name} = ${shown}`, description: `Solved for ${name}` }],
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
    checkFinite(res, /infinity|∞/i.test(p));

    // `X in unit` at the top level keeps the historical shape
    if (ast.type === "convert" && isQuantity(res))
      return { value: res.val, type: "number", unit: res.unit, steps: [] };
    const type = classify(res);
    if (type === "quantity") return { value: res, type, unit: res.unit, steps: [] };
    return { value: res, steps: [], type };
  } catch (e: any) {
    return { value: e?.message || "Error", type: "error", steps: [] };
  }
}

/**
 * Parse `name = expr` (or +=, -=, *=, /=, :) and evaluate `expr` against the
 * given scope. `result` carries the full evaluation so callers can surface
 * errors instead of storing the error message as the variable's value.
 * `value` keeps units: `d = 5 km in m` stores the quantity 5000 m.
 */
export function parseVariableAssignment(
  text: string,
  vars: any = {},
  funcs?: any,
) {
  const m = text.match(/^([a-zA-Z_]\w*)\s*([=:](?![=>])|\+=|-=|\*=|\/=)\s*(.+)$/);
  if (!m) return null;
  try {
    const result = evaluateExpression(m[3], vars, false, funcs);
    return {
      name: m[1],
      value: resultToValue(result),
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

/**
 * Combine an existing variable with a compound-assignment operand
 * (`x += 2 km`). Throws on invalid combinations (undefined variable,
 * division by zero, incompatible units).
 */
export function applyAssignmentOperator(prev: any, next: any, op: string): any {
  if (op === "=" || op === ":") return next;
  const bin = { "+=": "+", "-=": "-", "*=": "*", "/=": "/" }[op];
  if (!bin) return next;
  if (prev === undefined) throw new Error(`Can't use ${op} before the variable has a value`);
  return evalBinary(bin, prev, next);
}

/** Display-only cleanup of float noise (0.1 + 0.2, sin(pi)); raw values are untouched. */
function displayNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  const r = Number(n.toPrecision(12));
  return String(Object.is(r, -0) ? 0 : r);
}

function formatComplex(c: Complex): string {
  const re = Number(displayNumber(c.re));
  const im = Number(displayNumber(c.im));
  const imStr = (v: number) => (v === 1 ? "i" : `${displayNumber(v)}i`);
  if (im === 0) return displayNumber(re);
  if (re === 0) return im < 0 ? `-${imStr(-im)}` : imStr(im);
  return `${displayNumber(re)} ${im > 0 ? "+" : "-"} ${imStr(Math.abs(im))}`;
}

function formatValue(v: any): string {
  if (typeof v === "number") return displayNumber(v);
  if (isQuantity(v)) return `${displayNumber(v.val)} ${v.unit}`;
  if (isComplex(v)) return formatComplex(v);
  if (Array.isArray(v)) {
    if (v.length > 10) return `[${v.slice(0, 5).map(formatValue).join(", ")}, ... (${v.length})]`;
    return `[${v.map(formatValue).join(", ")}]`;
  }
  if (v instanceof Date) return v.toDateString();
  if (v && typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export function formatResult(r: any) {
  if (!r.value && r.value !== 0) return "";
  if (r.type === "error") return String(r.value);
  if (r.type === "plot") return "[Plot]";
  if (r.type === "table") return `[Table ${r.value.length}]`;
  if (r.type === "dataframe") return (r.value as DataFrame).toString();
  if (typeof r.value === "number" && r.unit) return `${displayNumber(r.value)} ${r.unit}`;
  return formatValue(r.value);
}

export function parseDocument(doc: string) {
  const lines = doc.split("\n");
  const variables: any = {};
  const functions: any = {};

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("//") || line.startsWith("#")) continue;

    // Check function def start: f(...) = ...
    const funcMatch = line.match(/^([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=(?![=>])\s*(.*)$/);
    if (funcMatch) {
      const name = funcMatch[1];
      const params = parseParamList(funcMatch[2]);
      let funcBody = funcMatch[3].trim();

      let j = i + 1;
      while (j < lines.length) {
        const nextL = lines[j].trim();
        if (
          nextL &&
          !nextL.startsWith("//") &&
          (nextL.match(/^([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=\s*/) ||
            nextL.match(/^([a-zA-Z_]\w*)\s*=\s*/) ||
            nextL === "end")
        ) {
          break;
        }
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

    const assignMatch = line.match(/^([a-zA-Z_]\w*)\s*=(?![=>])\s*(.+)$/);
    if (assignMatch) {
      const [, name, expr] = assignMatch;
      const res = evaluateExpression(expr, variables, false, functions);
      if (res.type !== "error") variables[name] = resultToValue(res);
      continue;
    }

    evaluateExpression(line, variables, false, functions);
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
  // `=(?![>=])` so that a call like `f(5) =>` / `f(2) == 4` is not a definition.
  const m = text.match(/^([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=(?![>=])\s*([\s\S]+)$/);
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
