/**
 * "Typing works like search": as a student types a word, MathPad suggests
 * functions, units, constants and their own names — matched by spelling *or*
 * meaning (typing `root` finds sqrt, `average` finds mean).
 */
import type { CustomFunctionDefinition } from "@/lib/calculator"
import { formatValue } from "./format"

export type SuggestionKind = "function" | "unit" | "constant" | "variable" | "your-function"

export interface Suggestion {
  kind: SuggestionKind
  /** What's inserted (and shown in bold). */
  label: string
  /** One-line plain-English description. */
  detail: string
  /** Words that find it by meaning. */
  aliases?: string[]
  /** A runnable example, shown with its live answer. */
  example?: string
  /** Functions insert `name()` with the caret inside. */
  call?: boolean
}

const fn = (label: string, detail: string, example: string, aliases: string[] = []): Suggestion => ({
  kind: "function",
  label,
  detail,
  example,
  aliases,
  call: true,
})

const unit = (label: string, detail: string, example: string, aliases: string[] = []): Suggestion => ({
  kind: "unit",
  label,
  detail,
  example,
  aliases,
})

const constant = (label: string, detail: string, example: string, aliases: string[] = []): Suggestion => ({
  kind: "constant",
  label,
  detail,
  example,
  aliases,
})

export const CATALOG: Suggestion[] = [
  // Roots, powers, rounding
  fn("sqrt", "Square root", "sqrt(81)", ["root", "square root", "radical"]),
  fn("cbrt", "Cube root", "cbrt(27)", ["cube root", "root"]),
  fn("nthroot", "n-th root: nthroot(x, n)", "nthroot(16, 4)", ["root"]),
  fn("pow", "Power: pow(x, n) is x^n", "pow(2, 10)", ["power", "exponent"]),
  fn("abs", "Absolute value — distance from zero", "abs(-7)", ["absolute", "magnitude"]),
  fn("round", "Round to n decimals: round(x, n)", "round(3.14159, 2)", ["decimals", "nearest"]),
  fn("floor", "Round down", "floor(2.7)", ["round down"]),
  fn("ceil", "Round up", "ceil(2.1)", ["ceiling", "round up"]),
  fn("exp", "e to the power x", "exp(1)", ["exponential"]),
  fn("ln", "Natural logarithm (base e)", "ln(e^2)", ["logarithm", "natural log"]),
  fn("log", "Logarithm, base 10", "log(1000)", ["logarithm"]),
  // Trig (radians)
  fn("sin", "Sine — angle in radians, or use deg", "sin(30 deg)", ["sine", "trig"]),
  fn("cos", "Cosine — angle in radians, or use deg", "cos(60 deg)", ["cosine", "trig"]),
  fn("tan", "Tangent — angle in radians, or use deg", "tan(45 deg)", ["tangent", "trig"]),
  fn("asin", "Inverse sine (answer in radians)", "asin(1)", ["arcsin", "inverse sine"]),
  fn("acos", "Inverse cosine (answer in radians)", "acos(0)", ["arccos", "inverse cosine"]),
  fn("atan", "Inverse tangent (answer in radians)", "atan(1)", ["arctan", "inverse tangent"]),
  // Lists & statistics
  fn("sum", "Add up a list", "sum([2, 4, 6])", ["total", "add up"]),
  fn("mean", "Average of a list", "mean([4, 8, 15])", ["average", "avg"]),
  fn("median", "Middle value of a list", "median([3, 1, 4, 1, 5])", ["middle"]),
  fn("mode", "Most common value", "mode([1, 2, 2, 3])", ["most common", "frequent"]),
  fn("stdev", "Standard deviation — how spread out", "stdev([2, 4, 4, 4, 5, 5, 7, 9])", ["standard deviation", "spread", "sd"]),
  fn("variance", "Variance — spread, squared", "variance([2, 4, 4, 4, 5, 5, 7, 9])", ["spread"]),
  fn("min", "Smallest value", "min([3, 7, 2])", ["minimum", "smallest", "lowest"]),
  fn("max", "Largest value", "max([3, 7, 2])", ["maximum", "largest", "highest"]),
  fn("len", "How many items in a list", "len([5, 6, 7])", ["count", "length", "size"]),
  fn("sort", "Sort a list, smallest first", "sort([3, 1, 2])", ["order"]),
  // Algebra & calculus
  fn("solve", "Solve an equation for x", 'solve("2x + 3 = 11", "x")', ["equation", "roots", "find x"]),
  fn("deriv", "Slope of a function at a point: deriv(f, x)", "deriv(sin, 0)", ["derivative", "slope", "rate"]),
  fn("integrate", "Area under a function: integrate(f, a, b)", "integrate(sin, 0, pi)", ["integral", "area under"]),
  fn("det", "Determinant of a square matrix", "det([[1, 2], [3, 4]])", ["determinant", "matrix"]),
  {
    kind: "function",
    label: "today",
    detail: "Today's date — add days, weeks…",
    example: "today + 3 days",
    aliases: ["date", "now"],
  },
  // Constants
  constant("pi", "π ≈ 3.1416 — circle constant", "2 * pi", ["circle"]),
  constant("tau", "τ = 2π", "tau / 2", ["circle"]),
  constant("phi", "Golden ratio φ ≈ 1.618", "phi", ["golden ratio"]),
  constant("e", "Euler's number ≈ 2.718", "e^2", ["euler"]),
  constant("c", "Speed of light, m/s", "c", ["speed of light", "light"]),
  constant("G", "Gravitational constant", "G", ["gravity", "gravitational"]),
  constant("h", "Planck constant", "h", ["planck"]),
  constant("kB", "Boltzmann constant", "kB", ["boltzmann"]),
  constant("NA", "Avogadro's number", "NA", ["avogadro", "mole"]),
  // Units — length
  unit("m", "Metres · length", "2.5 m in cm", ["meter", "metre", "meters", "length"]),
  unit("km", "Kilometres · length", "5 km in miles", ["kilometer", "kilometre", "length"]),
  unit("cm", "Centimetres · length", "30 cm in inches", ["centimeter", "centimetre", "length"]),
  unit("mm", "Millimetres · length", "25 mm in cm", ["millimeter", "length"]),
  unit("miles", "Miles · length", "26.2 miles in km", ["mi", "mile", "length"]),
  unit("feet", "Feet · length", "6 feet in cm", ["ft", "foot", "length"]),
  unit("inches", "Inches · length", "12 inches in cm", ["inch", "length"]),
  unit("yd", "Yards · length", "100 yd in m", ["yard", "yards", "length"]),
  // Mass
  unit("kg", "Kilograms · mass", "70 kg in pounds", ["kilogram", "kilo", "mass", "weight"]),
  unit("g", "Grams · mass", "500 g in kg", ["gram", "grams", "mass", "weight"]),
  unit("mg", "Milligrams · mass", "250 mg in g", ["milligram", "mass"]),
  unit("pounds", "Pounds · mass", "150 pounds in kg", ["lb", "lbs", "pound", "mass", "weight"]),
  unit("oz", "Ounces · mass", "16 oz in pounds", ["ounce", "ounces", "mass"]),
  // Time
  unit("seconds", "Seconds · time", "90 seconds in minutes", ["s", "sec", "second", "time"]),
  unit("minutes", "Minutes · time", "90 minutes in hours", ["min", "minute", "time"]),
  unit("hours", "Hours · time", "3 hours in minutes", ["hr", "hour", "time"]),
  unit("days", "Days · time", "2 days in hours", ["day", "time"]),
  unit("weeks", "Weeks · time", "3 weeks in days", ["week", "wk", "time"]),
  unit("months", "Months · time", "6 months in days", ["month", "time"]),
  unit("years", "Years · time", "2 years in days", ["year", "yr", "time"]),
  // Volume, speed, angle, temperature
  unit("L", "Litres · volume", "2 L in mL", ["liter", "litre", "volume"]),
  unit("mL", "Millilitres · volume", "500 mL in L", ["milliliter", "volume"]),
  unit("gal", "Gallons · volume", "1 gal in L", ["gallon", "gallons", "volume"]),
  unit("mph", "Miles per hour · speed", "60 mph in km/h", ["speed", "velocity"]),
  unit("knot", "Knots · speed", "10 knot in km/h", ["knots", "speed"]),
  unit("deg", "Degrees · angle", "sin(30 deg)", ["degree", "degrees", "angle"]),
  unit("rad", "Radians · angle", "pi rad in deg", ["radian", "radians", "angle"]),
  unit("C", "Degrees Celsius · temperature", "100 C in F", ["celsius", "temperature"]),
  unit("F", "Degrees Fahrenheit · temperature", "98.6 F in C", ["fahrenheit", "temperature"]),
  unit("K", "Kelvin · temperature", "300 K in C", ["kelvin", "temperature"]),
  // Money (approximate rates)
  unit("usd", "US dollars · money", "100 usd in eur", ["dollar", "dollars", "money"]),
  unit("eur", "Euros · money", "50 eur in usd", ["euro", "euros", "money"]),
  unit("gbp", "British pounds · money", "20 gbp in usd", ["sterling", "money"]),
  unit("jpy", "Japanese yen · money", "1000 jpy in usd", ["yen", "money"]),
  unit("brl", "Brazilian reais · money", "100 brl in usd", ["real", "reais", "money"]),
]

/** Suggestions for the notebook's own names, defined above the caret. */
export function userSuggestions(
  variables: Record<string, unknown>,
  functions: Record<string, CustomFunctionDefinition>,
): Suggestion[] {
  const out: Suggestion[] = []
  for (const [name, value] of Object.entries(variables)) {
    out.push({ kind: "variable", label: name, detail: `= ${formatValue(value)}` })
  }
  for (const f of Object.values(functions)) {
    out.push({
      kind: "your-function",
      label: f.name,
      detail: `${f.name}(${f.params.join(", ")}) = ${f.body}`,
      call: true,
    })
  }
  return out
}

const KIND_BONUS: Record<SuggestionKind, number> = {
  variable: 12,
  "your-function": 12,
  function: 4,
  constant: 2,
  unit: 0,
}

function score(s: Suggestion, q: string): number {
  const label = s.label.toLowerCase()
  if (label === q) return 120
  if (label.startsWith(q)) return 100 - label.length * 0.5
  const aliases = s.aliases ?? []
  if (aliases.some((a) => a === q)) return 95
  if (aliases.some((a) => a.startsWith(q))) return 80
  if (q.length >= 3 && aliases.some((a) => a.split(" ").some((w) => w.startsWith(q)))) return 70
  if (q.length >= 3 && s.detail.toLowerCase().split(/[^a-z]+/).some((w) => w.startsWith(q))) return 40
  return 0
}

export interface SearchContext {
  /** The word follows a number or `in`/`to` (e.g. `5 km in mi|`): units first. */
  expectUnit?: boolean
}

/** Is the text before a word a place where a unit belongs? */
export function expectsUnit(textBeforeWord: string): boolean {
  return /(\d\s*|\b(in|to)\s+)$/.test(textBeforeWord)
}

/** Rank suggestions for a typed word. Empty when there's nothing worth showing. */
export function searchSuggestions(
  query: string,
  user: Suggestion[],
  context: SearchContext = {},
  limit = 6,
): Suggestion[] {
  const q = query.toLowerCase()
  if (!q) return []
  // One letter is too little to search the catalog; only the student's own names.
  const pool = q.length < 2 ? user : [...user, ...CATALOG]
  const seen = new Set<string>()
  const ranked = pool
    .map((s) => ({ s, score: score(s, q) }))
    .filter(({ score }) => score > 0)
    .map(({ s, score }) => ({
      s,
      score: score + KIND_BONUS[s.kind] + (context.expectUnit && s.kind === "unit" ? 30 : 0),
    }))
    .sort((a, b) => b.score - a.score)
    .filter(({ s }) => (seen.has(s.label) ? false : (seen.add(s.label), true)))
    .slice(0, limit)
    .map(({ s }) => s)

  // Nothing to complete: the word is already a whole name and accepting
  // would only swallow the key press (Enter should start a new line).
  if (ranked.some((s) => s.label === query && !s.call)) return []
  return ranked
}
