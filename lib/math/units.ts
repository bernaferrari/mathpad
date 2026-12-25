// Host integrations can register vocabulary explicitly. Notebook expressions
// cannot mutate this shared vocabulary, because it outlives any one notebook.
export let DYNAMIC_UNITS: Record<string, { factor: number; type: string; base: string; dims: DimVector }> =
  Object.create(null)
export let DYNAMIC_CONSTANTS: Record<string, number> = Object.create(null)

export let unitVocabularyVersion = 0

export function clearCaches() {
  unitVocabularyVersion++
  DYNAMIC_UNITS = Object.create(null)
  DYNAMIC_CONSTANTS = Object.create(null)
}

export function registerUnit(name: string, factor: number, type: string, base: string = "") {
  unitVocabularyVersion++
  DYNAMIC_UNITS[name.toLowerCase()] = { factor, type, base: base || name, dims: { [`custom:${type}`]: 1 } }
}

export function registerConstant(name: string, value: number) {
  unitVocabularyVersion++
  DYNAMIC_CONSTANTS[name] = value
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
}

// =============================================================================
// Dimensional analysis: every unit carries an exponent vector over the base
// dimensions L (length), M (mass), T (time), I (current), Th (temperature
// difference), N (amount), A (angle), C (currency), D (digital data). Products,
// quotients and powers of quantities combine vectors; conversions compare them.
// =============================================================================
export type DimVector = Record<string, number>

/** Drop zero exponents; dimension vectors compare by their entries, not order. */
export function normalizeDims(dims: DimVector): DimVector {
  const out: DimVector = {}
  for (const key of Object.keys(dims).sort()) {
    if (dims[key] !== 0 && dims[key] !== undefined) out[key] = dims[key]
  }
  return out
}

function dimsKey(dims: DimVector): string {
  const norm = normalizeDims(dims)
  return Object.keys(norm)
    .sort()
    .map((key) => `${key}^${norm[key]}`)
    .join("*")
}

const SIGNATURE_NAMES: Record<string, string> = {
  "L^1": "length",
  "M^1": "weight",
  "T^1": "time",
  "A^1": "angle",
  "C^1": "currency",
  "L^3": "volume",
  "L^1*T^-1": "length/time",
}

/** Deterministic string key for a dimension vector, with legacy-friendly names. */
export function dimSignature(dims: DimVector): string {
  const key = dimsKey(dims)
  if (!key) return "dimensionless"
  return SIGNATURE_NAMES[key] ?? key
}

export function multiplyDims(a: DimVector, b: DimVector): DimVector {
  const out: DimVector = { ...a }
  for (const key of Object.keys(b)) out[key] = (out[key] ?? 0) + b[key]
  return normalizeDims(out)
}

export function divideDims(a: DimVector, b: DimVector): DimVector {
  const out: DimVector = { ...a }
  for (const key of Object.keys(b)) out[key] = (out[key] ?? 0) - b[key]
  return normalizeDims(out)
}

/** Scale every exponent; non-integer results are meaningless, so they return null. */
export function powerDims(a: DimVector, exp: number): DimVector | null {
  const out: DimVector = {}
  for (const key of Object.keys(a)) {
    const scaled = a[key] * exp
    if (!Number.isInteger(scaled)) return null
    out[key] = scaled
  }
  return normalizeDims(out)
}

export function isDimensionless(dims: DimVector): boolean {
  return Object.keys(normalizeDims(dims)).length === 0
}

// Keys are alphabetically sorted dimension letters, matching dimsKey.
const CANONICAL_DERIVED: Record<string, string> = {
  "L^1": "m",
  "L^2": "m^2",
  "L^3": "m^3",
  "M^1": "kg",
  "T^1": "s",
  "T^-1": "Hz",
  "L^1*T^-1": "m/s",
  "L^1*T^-2": "m/s^2",
  "L^1*M^1*T^-2": "N",
  "L^2*M^1*T^-2": "J",
  "L^2*M^1*T^-3": "W",
  "L^-1*M^1*T^-2": "Pa",
  "I^1": "A",
  "I^1*T^1": "coulomb",
  "I^-1*L^2*M^1*T^-3": "V",
  "I^-2*L^2*M^1*T^-3": "ohm",
  "N^1": "mol",
  "D^1": "B",
  "A^1": "rad",
  "C^1": "usd",
}

const DIM_SYMBOLS: Record<string, string> = {
  L: "m",
  M: "kg",
  T: "s",
  I: "A",
  Th: "K",
  N: "mol",
  A: "rad",
  C: "usd",
  D: "B",
}

/** Stable display unit for a dimension vector: named SI units where they exist. */
export function canonicalUnitForDims(dims: DimVector): string {
  const norm = normalizeDims(dims)
  const key = dimsKey(norm)
  if (!key) return ""
  if (CANONICAL_DERIVED[key]) return CANONICAL_DERIVED[key]
  const keys = Object.keys(norm).sort()
  const positive = keys.filter((k) => norm[k] > 0)
  const negative = keys.filter((k) => norm[k] < 0)
  const part = (k: string) => {
    const symbol = DIM_SYMBOLS[k] ?? k
    const power = Math.abs(norm[k])
    return power === 1 ? symbol : `${symbol}^${power}`
  }
  const numerator = positive.map(part).join("*") || "1"
  if (!negative.length) return numerator
  const den = negative.map(part).join("*")
  return `${numerator}/${negative.length > 1 ? `(${den})` : den}`
}

// --- Unit catalog ------------------------------------------------------------

interface UnitSeed {
  factor: number
  dims: DimVector
  base?: string
  type?: string
}

const LENGTH = { L: 1 },
  MASS = { M: 1 },
  TIME = { T: 1 },
  ANGLE = { A: 1 }
const AREA = { L: 2 },
  VOLUME = { L: 3 }
const FORCE = { M: 1, L: 1, T: -2 },
  ENERGY = { M: 1, L: 2, T: -2 },
  POWER = { M: 1, L: 2, T: -3 }
const PRESSURE = { M: 1, L: -1, T: -2 },
  FREQ = { T: -1 }
const SPEED = { L: 1, T: -1 }

const u = (factor: number, dims: DimVector, base?: string): UnitSeed => ({ factor, dims, base })

export const UNIT_SEEDS: Record<string, UnitSeed> = {
  // Length
  m: u(1, LENGTH, "m"),
  km: u(1000, LENGTH, "m"),
  cm: u(0.01, LENGTH, "m"),
  mm: u(0.001, LENGTH, "m"),
  um: u(1e-6, LENGTH, "m"),
  µm: u(1e-6, LENGTH, "m"),
  nm: u(1e-9, LENGTH, "m"),
  mi: u(1609.344, LENGTH, "m"),
  ft: u(0.3048, LENGTH, "m"),
  in: u(0.0254, LENGTH, "m"),
  yd: u(0.9144, LENGTH, "m"),
  nmi: u(1852, LENGTH, "m"),
  au: u(149597870700, LENGTH, "m"),
  ly: u(9.4607304725808e15, LENGTH, "m"),
  // Area
  ha: u(10000, AREA, "m^2"),
  hectare: u(10000, AREA, "m^2"),
  acre: u(4046.8564224, AREA, "m^2"),
  acres: u(4046.8564224, AREA, "m^2"),
  sqft: u(0.09290304, AREA, "m^2"),
  sqm: u(1, AREA, "m^2"),
  // Mass
  kg: u(1, MASS, "kg"),
  g: u(0.001, MASS, "kg"),
  mg: u(0.000001, MASS, "kg"),
  ug: u(1e-9, MASS, "kg"),
  µg: u(1e-9, MASS, "kg"),
  lb: u(0.45359237, MASS, "kg"),
  oz: u(0.028349523125, MASS, "kg"),
  tonne: u(1000, MASS, "kg"),
  metric_ton: u(1000, MASS, "kg"),
  ton: u(907.18474, MASS, "kg"),
  // Time
  ns: u(1e-9, TIME, "s"),
  us: u(1e-6, TIME, "s"),
  µs: u(1e-6, TIME, "s"),
  ms: u(0.001, TIME, "s"),
  s: u(1, TIME, "s"),
  min: u(60, TIME, "s"),
  hr: u(3600, TIME, "s"),
  day: u(86400, TIME, "s"),
  week: u(604800, TIME, "s"),
  month: u(2629746, TIME, "s"), // 1/12 Gregorian year
  year: u(31556952, TIME, "s"), // Gregorian year
  // Volume (tied to length cubed: 1 m^3 = 1000 L)
  L: u(0.001, VOLUME, "m^3"),
  mL: u(1e-6, VOLUME, "m^3"),
  ML: u(1e3, VOLUME, "m^3"),
  gal: u(3.785411784e-3, VOLUME, "m^3"),
  qt: u(9.46352946e-4, VOLUME, "m^3"),
  pt: u(4.73176473e-4, VOLUME, "m^3"),
  cup: u(2.365882365e-4, VOLUME, "m^3"),
  floz: u(2.95735295625e-5, VOLUME, "m^3"),
  cc: u(1e-6, VOLUME, "m^3"),
  // Angle
  deg: u(Math.PI / 180, ANGLE, "rad"),
  rad: u(1, ANGLE, "rad"),
  grad: u(Math.PI / 200, ANGLE, "rad"),
  turn: u(2 * Math.PI, ANGLE, "rad"),
  // Speed
  mph: u(0.44704, SPEED, "m/s"),
  knot: u(1852 / 3600, SPEED, "m/s"),
  // Fuel economy: distance per volume
  mpg: u(1609.344 / 3.785411784e-3, { L: -2 }, "1/m^2"),
  // Force
  N: u(1, FORCE, "N"),
  kN: u(1000, FORCE, "N"),
  mN: u(0.001, FORCE, "N"),
  lbf: u(4.4482216152605, FORCE, "N"),
  dyn: u(1e-5, FORCE, "N"),
  // Energy
  J: u(1, ENERGY, "J"),
  kJ: u(1e3, ENERGY, "J"),
  MJ: u(1e6, ENERGY, "J"),
  GJ: u(1e9, ENERGY, "J"),
  cal: u(4.184, ENERGY, "J"),
  kcal: u(4184, ENERGY, "J"),
  Wh: u(3600, ENERGY, "J"),
  kWh: u(3.6e6, ENERGY, "J"),
  eV: u(1.602176634e-19, ENERGY, "J"),
  keV: u(1.602176634e-16, ENERGY, "J"),
  MeV: u(1.602176634e-13, ENERGY, "J"),
  BTU: u(1055.05585262, ENERGY, "J"),
  // Power
  W: u(1, POWER, "W"),
  mW: u(1e-3, POWER, "W"),
  kW: u(1e3, POWER, "W"),
  MW: u(1e6, POWER, "W"),
  GW: u(1e9, POWER, "W"),
  hp: u(745.6998715822702, POWER, "W"),
  // Pressure
  Pa: u(1, PRESSURE, "Pa"),
  kPa: u(1e3, PRESSURE, "Pa"),
  MPa: u(1e6, PRESSURE, "Pa"),
  GPa: u(1e9, PRESSURE, "Pa"),
  bar: u(1e5, PRESSURE, "Pa"),
  mbar: u(100, PRESSURE, "Pa"),
  atm: u(101325, PRESSURE, "Pa"),
  psi: u(6894.757293168, PRESSURE, "Pa"),
  mmHg: u(133.322387415, PRESSURE, "Pa"),
  torr: u(101325 / 760, PRESSURE, "Pa"),
  // Frequency
  Hz: u(1, FREQ, "Hz"),
  kHz: u(1e3, FREQ, "Hz"),
  MHz: u(1e6, FREQ, "Hz"),
  GHz: u(1e9, FREQ, "Hz"),
  // Electrical
  A: u(1, { I: 1 }, "A"),
  mA: u(1e-3, { I: 1 }, "A"),
  uA: u(1e-6, { I: 1 }, "A"),
  V: u(1, { M: 1, L: 2, T: -3, I: -1 }, "V"),
  mV: u(1e-3, { M: 1, L: 2, T: -3, I: -1 }, "V"),
  kV: u(1e3, { M: 1, L: 2, T: -3, I: -1 }, "V"),
  ohm: u(1, { M: 1, L: 2, T: -3, I: -2 }, "ohm"),
  Ω: u(1, { M: 1, L: 2, T: -3, I: -2 }, "ohm"),
  kohm: u(1e3, { M: 1, L: 2, T: -3, I: -2 }, "ohm"),
  Mohm: u(1e6, { M: 1, L: 2, T: -3, I: -2 }, "ohm"),
  coulomb: u(1, { I: 1, T: 1 }, "coulomb"),
  farad: u(1, { M: -1, L: -2, T: 4, I: 2 }, "farad"),
  tesla: u(1, { M: 1, T: -2, I: -1 }, "tesla"),
  // Chemistry
  mol: u(1, { N: 1 }, "mol"),
  mmol: u(1e-3, { N: 1 }, "mol"),
  umol: u(1e-6, { N: 1 }, "mol"),
  // Digital data
  B: u(1, { D: 1 }, "B"),
  KB: u(1e3, { D: 1 }, "B"),
  MB: u(1e6, { D: 1 }, "B"),
  GB: u(1e9, { D: 1 }, "B"),
  TB: u(1e12, { D: 1 }, "B"),
  KiB: u(1024, { D: 1 }, "B"),
  MiB: u(1048576, { D: 1 }, "B"),
  GiB: u(1073741824, { D: 1 }, "B"),
  bit: u(0.125, { D: 1 }, "B"),
  Kb: u(125, { D: 1 }, "B"),
  Mb: u(125000, { D: 1 }, "B"),
  Gb: u(125000000, { D: 1 }, "B"),
  // Temperature: affine scales keep their own dimensionless-but-special type.
  C: { factor: 1, dims: {}, base: "C", type: "temperature" },
  F: { factor: 1, dims: {}, base: "F", type: "temperature" },
  K: { factor: 1, dims: { Th: 1 }, base: "K", type: "temperature" },
  deltaC: { factor: 1, dims: { Th: 1 }, base: "deltaC", type: "temperature difference" },
  deltaF: { factor: 5 / 9, dims: { Th: 1 }, base: "deltaC", type: "temperature difference" },
  deltaK: { factor: 1, dims: { Th: 1 }, base: "deltaC", type: "temperature difference" },
}

export const EXCHANGE_RATES: Record<string, number> = {
  usd: 1,
  eur: 0.92,
  gbp: 0.79,
  jpy: 152,
  brl: 5.8,
  cad: 1.38,
  aud: 1.53,
  chf: 0.88,
  cny: 7.25,
  inr: 84.5,
  mxn: 19.8,
}

export const EXCHANGE_RATES_NOTE = "Approximate static reference rates"

function buildConversions(): Record<string, { factor: number; type: string; base: string; dims: DimVector }> {
  const out: Record<string, { factor: number; type: string; base: string; dims: DimVector }> = {}
  for (const [name, seed] of Object.entries(UNIT_SEEDS)) {
    out[name] = {
      factor: seed.factor,
      type: seed.type ?? dimSignature(seed.dims),
      base: seed.base ?? canonicalUnitForDims(seed.dims),
      dims: normalizeDims(seed.dims),
    }
  }
  return out
}

export const UNIT_CONVERSIONS: Record<string, { factor: number; type: string; base: string; dims: DimVector }> =
  buildConversions()

// Spelled-out / plural names → canonical UNIT_CONVERSIONS key.
const UNIT_ALIASES: Record<string, string> = {
  meter: "m",
  meters: "m",
  metre: "m",
  metres: "m",
  kilometer: "km",
  kilometers: "km",
  kilometre: "km",
  kilometres: "km",
  centimeter: "cm",
  centimeters: "cm",
  centimetre: "cm",
  centimetres: "cm",
  millimeter: "mm",
  millimeters: "mm",
  millimetre: "mm",
  millimetres: "mm",
  micron: "um",
  microns: "um",
  micrometer: "um",
  micrometers: "um",
  nanometer: "nm",
  nanometers: "nm",
  mile: "mi",
  miles: "mi",
  foot: "ft",
  feet: "ft",
  inch: "in",
  inches: "in",
  yard: "yd",
  yards: "yd",
  yds: "yd",
  kilogram: "kg",
  kilograms: "kg",
  kgs: "kg",
  gram: "g",
  grams: "g",
  milligram: "mg",
  milligrams: "mg",
  microgram: "ug",
  micrograms: "ug",
  pound: "lb",
  pounds: "lb",
  lbs: "lb",
  ounce: "oz",
  ounces: "oz",
  tonnes: "tonne",
  tons: "ton",
  nanosecond: "ns",
  nanoseconds: "ns",
  microsecond: "us",
  microseconds: "us",
  millisecond: "ms",
  milliseconds: "ms",
  sec: "s",
  secs: "s",
  second: "s",
  seconds: "s",
  mins: "min",
  minute: "min",
  minutes: "min",
  h: "hr",
  hrs: "hr",
  hour: "hr",
  hours: "hr",
  days: "day",
  wk: "week",
  wks: "week",
  weeks: "week",
  months: "month",
  yr: "year",
  yrs: "year",
  years: "year",
  l: "L",
  liter: "L",
  liters: "L",
  litre: "L",
  litres: "L",
  milliliter: "mL",
  milliliters: "mL",
  millilitre: "mL",
  millilitres: "mL",
  megaliter: "ML",
  megaliters: "ML",
  megalitre: "ML",
  megalitres: "ML",
  gallon: "gal",
  gallons: "gal",
  quart: "qt",
  quarts: "qt",
  pint: "pt",
  pints: "pt",
  cups: "cup",
  degree: "deg",
  degrees: "deg",
  radian: "rad",
  radians: "rad",
  knots: "knot",
  kt: "knot",
  kph: "km/hr",
  kmh: "km/hr",
  deltac: "deltaC",
  deltaf: "deltaF",
  deltak: "deltaK",
  celsius: "C",
  fahrenheit: "F",
  kelvin: "K",
  newton: "N",
  newtons: "N",
  joule: "J",
  joules: "J",
  calorie: "cal",
  calories: "cal",
  watt: "W",
  watts: "W",
  horsepower: "hp",
  pascal: "Pa",
  pascals: "Pa",
  hertz: "Hz",
  amp: "A",
  amps: "A",
  ampere: "A",
  amperes: "A",
  volt: "V",
  volts: "V",
  ohms: "ohm",
  coulombs: "coulomb",
  farads: "farad",
  teslas: "tesla",
  mole: "mol",
  moles: "mol",
  byte: "B",
  bytes: "B",
  bits: "bit",
  hectare: "ha",
  hectares: "ha",
}

export type UnitInfo = { factor: number; type: string; base: string; dims: DimVector }

// These common shorthand spellings are accepted with their exact casing.
const SYMBOL_ALIASES: Record<string, string> = { ml: "mL", kwh: "kWh" }

function unitAlias(name: string): string | undefined {
  if (Object.hasOwn(SYMBOL_ALIASES, name)) return SYMBOL_ALIASES[name]
  const lower = name.toLowerCase()
  if (Object.hasOwn(UNIT_ALIASES, lower)) return UNIT_ALIASES[lower]
}

/** Canonical key for a simple (non-compound) unit name, or null. */
export function unitKey(name: string): string | null {
  if (Object.hasOwn(UNIT_CONVERSIONS, name)) return name
  return unitAlias(name) ?? null
}

// --- Compound unit parsing -----------------------------------------------------

interface CompoundFactor {
  factor: number
  dims: DimVector
  affine: boolean
}

function lookupSimpleUnit(name: string): UnitInfo | null {
  const key = unitKey(name)
  if (key) {
    if (key.includes("/") || /[²³^*·]/.test(key)) return resolveUnit(key)
    return UNIT_CONVERSIONS[key]
  }
  const nl = name.toLowerCase()
  if (DYNAMIC_UNITS[nl]) return DYNAMIC_UNITS[nl]
  if (EXCHANGE_RATES[nl]) return { factor: 1 / EXCHANGE_RATES[nl], type: "currency", base: "usd", dims: { C: 1 } }
  return null
}

/**
 * Parse a compound unit expression: `m^2`, `cm^3`, `m/s^2`, `kg*m/s^2`,
 * `N*m`, `kW*hr`, `kg/m^3`, `J/(kg*K)`, `s^-1`, `1/s`. Returns the combined
 * factor (relative to SI base dimensions) and dimension vector, or null.
 */
export function parseCompoundUnit(
  source: string,
): { factor: number; dims: DimVector; type: string; base: string } | null {
  const text = source.trim()
  if (!text) return null
  let i = 0
  const skipSpace = () => {
    while (i < text.length && /\s/.test(text[i])) i++
  }
  const scale = (s: CompoundFactor, power: number): CompoundFactor | null => {
    const dims = powerDims(s.dims, power)
    if (!dims) return null
    return { factor: Math.pow(s.factor, power), dims, affine: s.affine && power === 1 }
  }

  const parseExponent = (): number | null => {
    skipSpace()
    if (text[i] === "²") {
      i++
      return 2
    }
    if (text[i] === "³") {
      i++
      return 3
    }
    if (text[i] !== "^") return 1
    i++
    skipSpace()
    const m = text.slice(i).match(/^-?\d+/)
    if (!m) return null
    i += m[0].length
    return parseInt(m[0], 10)
  }

  const parseAtom = (): CompoundFactor | null => {
    skipSpace()
    if (text[i] === "(") {
      i++
      const inner = parseExpr()
      if (!inner) return null
      skipSpace()
      if (text[i] !== ")") return null
      i++
      const power = parseExponent()
      if (power === null) return null
      return scale(inner, power)
    }
    if (text[i] === "1" && !/[0-9.]/.test(text[i + 1] ?? "")) {
      i++
      return { factor: 1, dims: {}, affine: false }
    }
    const m = text.slice(i).match(/^[A-Za-zµμΩ][A-Za-z0-9_µμΩ]*/)
    if (!m) return null
    const name = m[0]
    i += name.length
    const info = lookupSimpleUnit(name)
    if (!info) return null
    const power = parseExponent()
    if (power === null) return null
    const affine = info.type === "temperature" && info.base !== "K"
    if (affine && power !== 1) return null
    const scaled = scale({ factor: info.factor, dims: info.dims, affine }, power)
    return scaled
  }

  const parseExpr = (): CompoundFactor | null => {
    let acc = parseAtom()
    if (!acc) return null
    while (true) {
      skipSpace()
      const ch = text[i]
      if (ch !== "*" && ch !== "·" && ch !== "×" && ch !== "/") return acc
      i++
      const next = parseAtom()
      if (!next) return null
      if (acc.affine || next.affine) return null
      if (ch === "/") {
        acc = { factor: acc.factor / next.factor, dims: divideDims(acc.dims, next.dims), affine: false }
      } else {
        acc = { factor: acc.factor * next.factor, dims: multiplyDims(acc.dims, next.dims), affine: false }
      }
    }
  }

  const result = parseExpr()
  skipSpace()
  if (!result || i !== text.length || result.affine) return null
  return {
    factor: result.factor,
    dims: normalizeDims(result.dims),
    type: dimSignature(result.dims),
    base: canonicalUnitForDims(result.dims),
  }
}

/** Is `name` a unit MathPad knows (km, miles, hours, usd…)? Used for display. */
export function isUnitName(name: string): boolean {
  return resolveUnit(name) !== null
}

/**
 * Resolve a unit name (case-insensitive, plural/spelled-out OK, compound
 * "a/b", "a*b^c" OK) or null. Used for conversion targets and quantity units.
 */
export function resolveUnit(name: string): UnitInfo | null {
  if (!name) return null
  if (/[/²³^*·×()]/.test(name)) {
    const compound = parseCompoundUnit(name)
    if (compound) return compound
    // A plain "a/b" that fails the full grammar is not a unit at all.
    if (name.includes("/")) return null
  }
  return lookupSimpleUnit(name)
}

const SINGLE_LETTER_UPPER = new Set(["C", "F", "K", "L", "N", "J", "W", "V", "A", "B"])

/**
 * Unit symbol as written in an expression (`5 km`, `10 C`, `3 usd`) → the
 * unit string to store on the quantity, or null. Stricter than resolveUnit:
 * single-letter lowercase aliases (c, f, k, l) are NOT units here, so `c`
 * stays the speed of light, and single-letter uppercase units (N, J, W, V, A,
 * B and the temperature scales C, F, K, L) only count after a number, so
 * `solve("2N + 1 = 9")` still treats N as an unknown. `h` is accepted (hours)
 * only after a number.
 */
export function expressionUnit(name: string, afterNumber: boolean): string | null {
  if (name === "$") return "usd"
  if (name === "€") return "eur"
  if (name === "£") return "gbp"
  if (Object.hasOwn(UNIT_CONVERSIONS, name)) {
    if (SINGLE_LETTER_UPPER.has(name) && !afterNumber) return null
    return name
  }
  const nl = name.toLowerCase()
  if (DYNAMIC_UNITS[nl]) return name
  if (EXCHANGE_RATES[nl]) return nl
  if (name.length > 1 && unitAlias(name)) return name
  if (name === "h" && afterNumber) return "h"
  return null
}

export const TIME_CALENDAR_UNITS: Record<string, "day" | "week" | "month" | "year"> = {
  day: "day",
  week: "week",
  month: "month",
  year: "year",
}

export function convertTemperature(val: number, from: string, to: string): number {
  if (from === to) return val
  let c = val
  if (from === "F") c = ((val - 32) * 5) / 9
  else if (from === "K") c = val - 273.15
  if (to === "F") return (c * 9) / 5 + 32
  if (to === "K") return c + 273.15
  return c
}

/** Convert `val fromUnit` into `toUnit`; throws for unknown/incompatible units. */
export function convertValue(val: number, fromUnit: string, toUnit: string): number {
  const fromInfo = resolveUnit(fromUnit)
  const toInfo = resolveUnit(toUnit)
  if (!fromInfo) throw new Error(`Unknown unit: ${fromUnit}`)
  if (!toInfo) throw new Error(`Unknown unit: ${toUnit}`)
  if (fromInfo.type !== toInfo.type) {
    const affineFrom = fromInfo.type === "temperature" && fromInfo.base !== "K"
    const affineTo = toInfo.type === "temperature" && toInfo.base !== "K"
    if (affineFrom || affineTo || dimsKey(normalizeDims(fromInfo.dims)) !== dimsKey(normalizeDims(toInfo.dims)))
      throw new Error(`Cannot convert ${fromUnit} to ${toUnit} — they measure different things`)
  }
  if (fromInfo.type === "temperature" && toInfo.type === "temperature")
    return convertTemperature(val, fromInfo.base, toInfo.base)
  return val * (fromInfo.factor / toInfo.factor)
}

/** `m^2` formatting helper: the power form of a simple unit, or null. */
export function formatUnitPower(unit: string, power: number): string {
  if (power === 1) return unit
  if (power === 2) return `${unit}^2`
  if (power === 3) return `${unit}^3`
  return `${unit}^${power}`
}

for (const registry of [UNIT_CONVERSIONS, UNIT_ALIASES, MATH_CONSTANTS, EXCHANGE_RATES, UNIT_SEEDS])
  Object.setPrototypeOf(registry, null)
