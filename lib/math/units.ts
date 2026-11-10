// Host integrations can register vocabulary explicitly. Notebook expressions
// cannot mutate this shared vocabulary, because it outlives any one notebook.
export let DYNAMIC_UNITS: Record<string, { factor: number; type: string; base: string }> = Object.create(null);
export let DYNAMIC_CONSTANTS: Record<string, number> = Object.create(null);

export let unitVocabularyVersion = 0;

export function clearCaches() {
  unitVocabularyVersion++;
  DYNAMIC_UNITS = Object.create(null);
  DYNAMIC_CONSTANTS = Object.create(null);
}

export function registerUnit(
  name: string,
  factor: number,
  type: string,
  base: string = "",
) {
  unitVocabularyVersion++;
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
  deltaC: { factor: 1, type: "temperature difference", base: "deltaC" },
  deltaF: { factor: 5 / 9, type: "temperature difference", base: "deltaC" },
  deltaK: { factor: 1, type: "temperature difference", base: "deltaC" },
};

export const EXCHANGE_RATES: Record<string, number> = {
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
  deltac: "deltaC", deltaf: "deltaF", deltak: "deltaK",
  c: "C", celsius: "C",
  f: "F", fahrenheit: "F",
  k: "K", kelvin: "K",
};

export type UnitInfo = { factor: number; type: string; base: string };

/** Canonical key for a simple (non-compound) unit name, or null. */
export function unitKey(name: string): string | null {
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

export function resolveUnit(name: string): UnitInfo | null {
  if (!name) return null;
  if (name.includes("/")) {
    const [a, b, ...rest] = name.split("/");
    if (rest.length) return null;
    const ia = resolveUnit(a.trim());
    const ib = resolveUnit(b.trim());
    if (!ia || !ib || ia.type.includes("/") || ib.type.includes("/")) return null;
    if (ia.type.startsWith("temperature") || ib.type.startsWith("temperature")) return null;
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
export function expressionUnit(name: string, afterNumber: boolean): string | null {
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

export const TIME_CALENDAR_UNITS: Record<string, "day" | "week" | "month" | "year"> = {
  day: "day",
  week: "week",
  month: "month",
  year: "year",
};

export function convertTemperature(val: number, from: string, to: string): number {
  if (from === to) return val;
  let c = val;
  if (from === "F") c = ((val - 32) * 5) / 9;
  else if (from === "K") c = val - 273.15;
  if (to === "F") return (c * 9) / 5 + 32;
  if (to === "K") return c + 273.15;
  return c;
}

/** Convert `val fromUnit` into `toUnit`; throws for unknown/incompatible units. */
export function convertValue(val: number, fromUnit: string, toUnit: string): number {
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
  return val * (fromInfo.factor / toInfo.factor);
}


for (const registry of [UNIT_CONVERSIONS, UNIT_ALIASES, MATH_CONSTANTS, EXCHANGE_RATES]) Object.setPrototypeOf(registry, null);
