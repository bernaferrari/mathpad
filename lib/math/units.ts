// Unit Conversion System

export interface UnitInfo {
  factor: number;
  type: string;
  base: string;
}

export interface Quantity {
  val: number;
  unit: string;
  __custom_type: "quantity";
}

// Core unit definitions
export const UNIT_CONVERSIONS: Record<string, UnitInfo> = {
  // Length
  m: { factor: 1, type: "length", base: "m" },
  km: { factor: 1000, type: "length", base: "m" },
  cm: { factor: 0.01, type: "length", base: "m" },
  mm: { factor: 0.001, type: "length", base: "m" },
  mi: { factor: 1609.344, type: "length", base: "m" },
  ft: { factor: 0.3048, type: "length", base: "m" },
  in: { factor: 0.0254, type: "length", base: "m" },
  yd: { factor: 0.9144, type: "length", base: "m" },
  nm: { factor: 1852, type: "length", base: "m" }, // nautical mile

  // Weight/Mass
  kg: { factor: 1, type: "weight", base: "kg" },
  g: { factor: 0.001, type: "weight", base: "kg" },
  mg: { factor: 0.000001, type: "weight", base: "kg" },
  lb: { factor: 0.453592, type: "weight", base: "kg" },
  oz: { factor: 0.0283495, type: "weight", base: "kg" },
  ton: { factor: 1000, type: "weight", base: "kg" },

  // Time
  s: { factor: 1, type: "time", base: "s" },
  sec: { factor: 1, type: "time", base: "s" },
  min: { factor: 60, type: "time", base: "s" },
  hr: { factor: 3600, type: "time", base: "s" },
  hour: { factor: 3600, type: "time", base: "s" },
  day: { factor: 86400, type: "time", base: "s" },
  week: { factor: 604800, type: "time", base: "s" },
  year: { factor: 31536000, type: "time", base: "s" },

  // Temperature
  C: { factor: 1, type: "temperature", base: "C" },
  F: { factor: 1, type: "temperature", base: "F" },
  K: { factor: 1, type: "temperature", base: "K" },

  // Area
  ha: { factor: 10000, type: "area", base: "m2" },
  acre: { factor: 4046.86, type: "area", base: "m2" },

  // Volume
  L: { factor: 0.001, type: "volume", base: "m3" },
  liter: { factor: 0.001, type: "volume", base: "m3" },
  gal: { factor: 0.00378541, type: "volume", base: "m3" },
  ml: { factor: 0.000001, type: "volume", base: "m3" },

  // Speed
  mph: { factor: 0.44704, type: "speed", base: "m/s" },
  kph: { factor: 0.277778, type: "speed", base: "m/s" },
  knot: { factor: 0.514444, type: "speed", base: "m/s" },

  // Data
  B: { factor: 1, type: "data", base: "B" },
  KB: { factor: 1024, type: "data", base: "B" },
  MB: { factor: 1048576, type: "data", base: "B" },
  GB: { factor: 1073741824, type: "data", base: "B" },
  TB: { factor: 1099511627776, type: "data", base: "B" },
};

// Currency exchange rates (approximate)
export const EXCHANGE_RATES: Record<string, number> = {
  usd: 1,
  eur: 0.92,
  gbp: 0.78,
  jpy: 150,
  brl: 5.0,
  cad: 1.35,
  aud: 1.53,
  chf: 0.88,
  cny: 7.2,
  inr: 83,
  mxn: 17,
};

// Dynamic unit registry (runtime extensible)
const MAX_DYNAMIC_ENTRIES = 100;
let DYNAMIC_UNITS: Record<string, UnitInfo> = {};
let DYNAMIC_CONSTANTS: Record<string, number> = {};

export function registerUnit(
  name: string,
  factor: number,
  type: string,
  base: string = ""
): void {
  DYNAMIC_UNITS[name.toLowerCase()] = { factor, type, base: base || name };
  cleanupDynamicRegistries();
}

export function registerConstant(name: string, value: number): void {
  DYNAMIC_CONSTANTS[name] = value;
  cleanupDynamicRegistries();
}

export function getUnit(name: string): UnitInfo | undefined {
  return UNIT_CONVERSIONS[name.toLowerCase()] || DYNAMIC_UNITS[name.toLowerCase()];
}

export function getConstant(name: string): number | undefined {
  return DYNAMIC_CONSTANTS[name];
}

export function isCurrency(unit: string): boolean {
  return unit.toLowerCase() in EXCHANGE_RATES;
}

export function quantity(val: number, unit: string): Quantity {
  return { val, unit, __custom_type: "quantity" };
}

export function isQuantity(v: unknown): v is Quantity {
  return (
    typeof v === "object" &&
    v !== null &&
    (v as Quantity).__custom_type === "quantity"
  );
}

/**
 * Convert between compatible units
 */
export function convertUnit(
  value: number,
  fromUnit: string,
  toUnit: string
): number | null {
  const from = getUnit(fromUnit);
  const to = getUnit(toUnit);

  if (!from || !to) return null;

  // Handle temperature specially
  if (from.type === "temperature") {
    return convertTemperature(value, fromUnit, toUnit);
  }

  // Check type compatibility
  if (from.type !== to.type) return null;

  // Convert via base unit
  const baseValue = value * from.factor;
  return baseValue / to.factor;
}

/**
 * Temperature conversion with offset
 */
function convertTemperature(
  value: number,
  fromUnit: string,
  toUnit: string
): number {
  const from = fromUnit.toUpperCase();
  const to = toUnit.toUpperCase();

  // Convert to Celsius first
  let celsius: number;
  if (from === "C") celsius = value;
  else if (from === "F") celsius = ((value - 32) * 5) / 9;
  else if (from === "K") celsius = value - 273.15;
  else return value;

  // Convert from Celsius to target
  if (to === "C") return celsius;
  if (to === "F") return (celsius * 9) / 5 + 32;
  if (to === "K") return celsius + 273.15;
  return value;
}

/**
 * Parse unit conversion expression like "5 km to miles"
 */
export function parseUnitConversion(text: string): {
  value: number;
  fromUnit: string;
  toUnit: string;
} | null {
  const m = text.match(/^([\d.]+)\s*([a-zA-Z]+)\s*(?:to|in)\s*([a-zA-Z]+)$/i);
  if (!m) return null;
  return { value: Number(m[1]), fromUnit: m[2], toUnit: m[3] };
}

/**
 * Cleanup to prevent memory bloat
 */
function cleanupDynamicRegistries(): void {
  const unitKeys = Object.keys(DYNAMIC_UNITS);
  const constKeys = Object.keys(DYNAMIC_CONSTANTS);

  if (unitKeys.length > MAX_DYNAMIC_ENTRIES) {
    const toKeep = unitKeys.slice(-MAX_DYNAMIC_ENTRIES / 2);
    DYNAMIC_UNITS = Object.fromEntries(toKeep.map((k) => [k, DYNAMIC_UNITS[k]]));
  }

  if (constKeys.length > MAX_DYNAMIC_ENTRIES) {
    const toKeep = constKeys.slice(-MAX_DYNAMIC_ENTRIES / 2);
    DYNAMIC_CONSTANTS = Object.fromEntries(toKeep.map((k) => [k, DYNAMIC_CONSTANTS[k]]));
  }
}

export function clearDynamicRegistries(): void {
  DYNAMIC_UNITS = {};
  DYNAMIC_CONSTANTS = {};
}
