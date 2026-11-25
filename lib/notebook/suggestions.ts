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
  /** Visual math glyph shown in the autocomplete badge (e.g. √x, ∫, Σ). */
  glyph?: string
  /** Short domain tag (e.g. Algebra, Calculus, Stats, Length). */
  category?: string
  /** Words that find it by meaning. */
  aliases?: string[]
  /** A runnable example, shown with its live answer. */
  example?: string
  /** Functions insert `name()` with the caret inside. */
  call?: boolean
}

const fn = (
  label: string,
  detail: string,
  example: string,
  aliases: string[] = [],
  glyph?: string,
  category?: string,
): Suggestion => ({
  kind: "function",
  label,
  detail,
  glyph,
  category,
  example,
  aliases,
  call: true,
})

const unit = (
  label: string,
  detail: string,
  example: string,
  aliases: string[] = [],
  glyph?: string,
  category?: string,
): Suggestion => ({
  kind: "unit",
  label,
  detail,
  glyph,
  category,
  example,
  aliases,
})

const constant = (
  label: string,
  detail: string,
  example: string,
  aliases: string[] = [],
  glyph?: string,
  category = "Constant",
): Suggestion => ({
  kind: "constant",
  label,
  detail,
  glyph,
  category,
  example,
  aliases,
})

export const CATALOG: Suggestion[] = [
  // Roots, powers, rounding
  fn("sqrt", "Square root", "sqrt(81)", ["root", "square root", "radical"], "√x", "Roots"),
  fn("cbrt", "Cube root", "cbrt(27)", ["cube root", "root"], "∛x", "Roots"),
  fn("nthroot", "n-th root: nthroot(x, n)", "nthroot(16, 4)", ["root"], "ⁿ√x", "Roots"),
  fn("pow", "Power: pow(x, n) is x^n", "pow(2, 10)", ["power", "exponent"], "xⁿ", "Powers"),
  fn("abs", "Absolute value — distance from zero", "abs(-7)", ["absolute", "magnitude"], "|x|", "Arithmetic"),
  fn("round", "Round to n decimals: round(x, n)", "round(3.14159, 2)", ["decimals", "nearest"], "≈", "Rounding"),
  fn("floor", "Round down", "floor(2.7)", ["round down"], "⌊x⌋", "Rounding"),
  fn("ceil", "Round up", "ceil(2.1)", ["ceiling", "round up"], "⌈x⌉", "Rounding"),
  fn("exp", "e to the power x", "exp(1)", ["exponential"], "eˣ", "Logs"),
  fn("ln", "Natural logarithm (base e)", "ln(e^2)", ["logarithm", "natural log"], "ln", "Logs"),
  fn("log", "Logarithm, base 10", "log(1000)", ["logarithm"], "log", "Logs"),
  // Trig (radians)
  fn("sin", "Sine — angle in radians, or use deg", "sin(30 deg)", ["sine", "trig"], "sin", "Trig"),
  fn("cos", "Cosine — angle in radians, or use deg", "cos(60 deg)", ["cosine", "trig"], "cos", "Trig"),
  fn("tan", "Tangent — angle in radians, or use deg", "tan(45 deg)", ["tangent", "trig"], "tan", "Trig"),
  fn("asin", "Inverse sine (answer in radians)", "asin(1)", ["arcsin", "inverse sine"], "sin⁻¹", "Trig"),
  fn("acos", "Inverse cosine (answer in radians)", "acos(0)", ["arccos", "inverse cosine"], "cos⁻¹", "Trig"),
  fn("atan", "Inverse tangent (answer in radians)", "atan(1)", ["arctan", "inverse tangent"], "tan⁻¹", "Trig"),
  // Lists & statistics
  fn("sum", "Add up a list", "sum([2, 4, 6])", ["total", "add up"], "Σ", "Stats"),
  fn("mean", "Average of a list", "mean([4, 8, 15])", ["average", "avg"], "x̄", "Stats"),
  fn("median", "Middle value of a list", "median([3, 1, 4, 1, 5])", ["middle"], "x̃", "Stats"),
  fn("mode", "Most common value", "mode([1, 2, 2, 3])", ["most common", "frequent"], "Mo", "Stats"),
  fn("stdev", "Standard deviation — how spread out", "stdev([2, 4, 4, 4, 5, 5, 7, 9])", ["standard deviation", "spread", "sd"], "σ", "Stats"),
  fn("variance", "Variance — spread, squared", "variance([2, 4, 4, 4, 5, 5, 7, 9])", ["spread"], "σ²", "Stats"),
  fn("min", "Smallest value", "min([3, 7, 2])", ["minimum", "smallest", "lowest"], "min", "Stats"),
  fn("max", "Largest value", "max([3, 7, 2])", ["maximum", "largest", "highest"], "max", "Stats"),
  fn("len", "How many items in a list", "len([5, 6, 7])", ["count", "length", "size"], "#n", "Lists"),
  fn("sort", "Sort a list, smallest first", "sort([3, 1, 2])", ["order"], "↑", "Lists"),
  // Algebra & calculus
  fn("solve", "Solve an equation for x", 'solve("2x + 3 = 11", "x")', ["equation", "roots", "find x"], "x=?", "Algebra"),
  fn("deriv", "Slope of a function at a point: deriv(f, x)", "deriv(sin, 0)", ["derivative", "slope", "rate"], "d/dx", "Calculus"),
  fn("integrate", "Area under a function: integrate(f, a, b)", "integrate(sin, 0, pi)", ["integral", "area under"], "∫", "Calculus"),
  fn("det", "Determinant of a square matrix", "det([[1, 2], [3, 4]])", ["determinant", "matrix"], "|A|", "Matrix"),
  {
    kind: "function",
    label: "today",
    detail: "Today's date — add days, weeks…",
    glyph: "t₀",
    category: "Date",
    example: "today + 3 days",
    aliases: ["date", "now"],
  },
  // Constants
  constant("pi", "π ≈ 3.1416 — circle constant", "2 * pi", ["circle"], "π", "Constant"),
  constant("tau", "τ = 2π", "tau / 2", ["circle"], "τ", "Constant"),
  constant("phi", "Golden ratio φ ≈ 1.618", "phi", ["golden ratio"], "φ", "Constant"),
  constant("e", "Euler's number ≈ 2.718", "e^2", ["euler"], "e", "Constant"),
  constant("c", "Speed of light, m/s", "c", ["speed of light", "light"], "c", "Physics"),
  constant("G", "Gravitational constant", "G", ["gravity", "gravitational"], "G", "Physics"),
  constant("h", "Planck constant", "h", ["planck"], "h", "Physics"),
  constant("kB", "Boltzmann constant", "kB", ["boltzmann"], "kB", "Physics"),
  constant("NA", "Avogadro's number", "NA", ["avogadro", "mole"], "Nₐ", "Chemistry"),
  // Units — length
  unit("m", "Metres · length", "2.5 m in cm", ["meter", "metre", "meters", "length"], "m", "Length"),
  unit("km", "Kilometres · length", "5 km in miles", ["kilometer", "kilometre", "length"], "km", "Length"),
  unit("cm", "Centimetres · length", "30 cm in inches", ["centimeter", "centimetre", "length"], "cm", "Length"),
  unit("mm", "Millimetres · length", "25 mm in cm", ["millimeter", "length"], "mm", "Length"),
  unit("miles", "Miles · length", "26.2 miles in km", ["mi", "mile", "length"], "mi", "Length"),
  unit("feet", "Feet · length", "6 feet in cm", ["ft", "foot", "length"], "ft", "Length"),
  unit("inches", "Inches · length", "12 inches in cm", ["inch", "length"], "in", "Length"),
  unit("yd", "Yards · length", "100 yd in m", ["yard", "yards", "length"], "yd", "Length"),
  // Mass
  unit("kg", "Kilograms · mass", "70 kg in pounds", ["kilogram", "kilo", "mass", "weight"], "kg", "Mass"),
  unit("g", "Grams · mass", "500 g in kg", ["gram", "grams", "mass", "weight"], "g", "Mass"),
  unit("mg", "Milligrams · mass", "250 mg in g", ["milligram", "mass"], "mg", "Mass"),
  unit("pounds", "Pounds · mass", "150 pounds in kg", ["lb", "lbs", "pound", "mass", "weight"], "lb", "Mass"),
  unit("oz", "Ounces · mass", "16 oz in pounds", ["ounce", "ounces", "mass"], "oz", "Mass"),
  // Time
  unit("seconds", "Seconds · time", "90 seconds in minutes", ["s", "sec", "second", "time"], "s", "Time"),
  unit("minutes", "Minutes · time", "90 minutes in hours", ["min", "minute", "time"], "min", "Time"),
  unit("hours", "Hours · time", "3 hours in minutes", ["hr", "hour", "time"], "hr", "Time"),
  unit("days", "Days · time", "2 days in hours", ["day", "time"], "d", "Time"),
  unit("weeks", "Weeks · time", "3 weeks in days", ["week", "wk", "time"], "wk", "Time"),
  unit("months", "Months · time", "6 months in days", ["month", "time"], "mo", "Time"),
  unit("years", "Years · time", "2 years in days", ["year", "yr", "time"], "yr", "Time"),
  // Volume, speed, angle, temperature
  unit("L", "Litres · volume", "2 L in mL", ["liter", "litre", "volume"], "L", "Volume"),
  unit("mL", "Millilitres · volume", "500 mL in L", ["milliliter", "volume"], "mL", "Volume"),
  unit("gal", "Gallons · volume", "1 gal in L", ["gallon", "gallons", "volume"], "gal", "Volume"),
  unit("mph", "Miles per hour · speed", "60 mph in km/h", ["speed", "velocity"], "mph", "Speed"),
  unit("knot", "Knots · speed", "10 knot in km/h", ["knots", "speed"], "kn", "Speed"),
  unit("deg", "Degrees · angle", "sin(30 deg)", ["degree", "degrees", "angle"], "°", "Angle"),
  unit("rad", "Radians · angle", "pi rad in deg", ["radian", "radians", "angle"], "rad", "Angle"),
  unit("C", "Degrees Celsius · temperature", "100 C in F", ["celsius", "temperature"], "°C", "Temp"),
  unit("F", "Degrees Fahrenheit · temperature", "98.6 F in C", ["fahrenheit", "temperature"], "°F", "Temp"),
  unit("K", "Kelvin · temperature", "300 K in C", ["kelvin", "temperature"], "K", "Temp"),
  // Money (approximate rates)
  unit("usd", "US dollars · money", "100 usd in eur", ["dollar", "dollars", "money"], "$", "Currency"),
  unit("eur", "Euros · money", "50 eur in usd", ["euro", "euros", "money"], "€", "Currency"),
  unit("gbp", "British pounds · money", "20 gbp in usd", ["sterling", "money"], "£", "Currency"),
  unit("jpy", "Japanese yen · money", "1000 jpy in usd", ["yen", "money"], "¥", "Currency"),
  unit("brl", "Brazilian reais · money", "100 brl in usd", ["real", "reais", "money"], "R$", "Currency"),
]

/** Suggestions for the notebook's own names, defined above the caret. */
export function userSuggestions(
  variables: Record<string, unknown>,
  functions: Record<string, CustomFunctionDefinition>,
): Suggestion[] {
  const out: Suggestion[] = []
  for (const [name, value] of Object.entries(variables)) {
    out.push({
      kind: "variable",
      label: name,
      detail: `= ${formatValue(value)}`,
      glyph: name.slice(0, 2),
      category: "Variable",
    })
  }
  for (const f of Object.values(functions)) {
    out.push({
      kind: "your-function",
      label: f.name,
      detail: `${f.name}(${f.params.join(", ")}) = ${f.body}`,
      glyph: `${f.name.slice(0, 1)}(x)`,
      category: "Function",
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
