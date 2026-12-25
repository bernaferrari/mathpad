/**
 * "Typing works like search": as a student types a word, MathPad suggests
 * functions, units, constants and their own names — matched by spelling *or*
 * meaning (typing `root` finds sqrt, `average` finds mean).
 */
import type { CustomFunctionDefinition } from "@/lib/calculator"
import { formatValue } from "./format"

export type SuggestionKind = "function" | "unit" | "constant" | "variable" | "your-function" | "structure"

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
  /** The example's answer, precomputed so the popup never needs the evaluator. */
  exampleResult?: string
  /** Tab-navigable insertion template with ${1:placeholder} slots. */
  snippet?: string
  /** Functions insert `name()` with the caret inside. */
  call?: boolean
  /** A notebook function's parameter names, shown as `f(x)`. */
  params?: string[]
}

const fn = (
  label: string,
  detail: string,
  example: string,
  aliases: string[] = [],
  glyph?: string,
  category?: string,
  snippet?: string,
): Suggestion => ({
  kind: "function",
  label,
  detail,
  glyph,
  category,
  ...(snippet ? { snippet } : {}),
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
  fn(
    "stdev",
    "Standard deviation of a whole population",
    "stdev([2, 4, 4, 4, 5, 5, 7, 9])",
    ["standard deviation", "spread", "sd"],
    "σ",
    "Stats",
  ),
  fn(
    "stdevs",
    "Standard deviation from a sample (n − 1)",
    "stdevs([2, 4, 4, 4, 5, 5, 7, 9])",
    ["sample standard deviation", "spread", "sd"],
    "s",
    "Stats",
  ),
  fn("vars", "Variance from a sample (n − 1)", "vars([2, 4, 4, 4, 5, 5, 7, 9])", ["sample variance"], "s²", "Stats"),
  fn("gcd", "Greatest common divisor", "gcd(12, 18)", ["common factor", "hcf"], "gcd", "Numbers"),
  fn("lcm", "Least common multiple", "lcm(4, 6)", ["common multiple"], "lcm", "Numbers"),
  fn("isprime", "Is this a prime number?", "isprime(97)", ["prime"], "p?", "Numbers"),
  fn("primefactors", "Prime factors of a whole number", "primefactors(60)", ["prime", "factorize"], "2·3", "Numbers"),
  fn("variance", "Variance of a whole population", "variance([2, 4, 4, 4, 5, 5, 7, 9])", ["spread"], "σ²", "Stats"),
  fn("min", "Smallest value", "min([3, 7, 2])", ["minimum", "smallest", "lowest"], "min", "Stats"),
  fn("max", "Largest value", "max([3, 7, 2])", ["maximum", "largest", "highest"], "max", "Stats"),
  fn("len", "How many items in a list", "len([5, 6, 7])", ["count", "length", "size"], "#n", "Lists"),
  fn("sort", "Sort a list, smallest first", "sort([3, 1, 2])", ["order"], "↑", "Lists"),
  // Algebra & calculus
  fn(
    "solve",
    "Solve an equation for x",
    'solve("2x + 3 = 11", "x")',
    ["equation", "roots", "find x"],
    "x=?",
    "Algebra",
  ),
  fn(
    "deriv",
    "Slope of a function at a point: deriv(f, x)",
    "deriv(sin, 0)",
    ["derivative", "slope", "rate", "differentiate", "d/dx"],
    "d/dx",
    "Calculus",
    "deriv(${1:expr}, ${2:x})",
  ),
  fn(
    "integrate",
    "Area under a function: integrate(f, a, b)",
    "integrate(sin, 0, pi)",
    ["integral", "area under", "antiderivative", "area under curve"],
    "∫",
    "Calculus",
    "integrate(${1:expr}, ${2:x})",
  ),
  fn("det", "Determinant of a square matrix", "det([[1, 2], [3, 4]])", ["determinant", "matrix"], "|A|", "Matrix"),
  fn(
    "diff",
    "Symbolic derivative: diff(x^3, x)",
    "diff(x^3, x)",
    ["derivative", "differentiate", "slope"],
    "d/dx",
    "Calculus",
  ),
  fn(
    "expand",
    "Expand brackets: expand((x + 1)^3)",
    "expand((x + 1)^3)",
    ["multiply out", "brackets", "distribution"],
    "a(b+c)",
    "Algebra",
  ),
  fn(
    "factor",
    "Factor a polynomial: factor(x^2 - 5x + 6)",
    "factor(x^2 - 5x + 6)",
    ["factorise", "factorize", "roots"],
    "ab",
    "Algebra",
  ),
  fn(
    "simplify",
    "Combine like terms: simplify(2x + 3x)",
    "simplify(2x + 3x)",
    ["collect", "terms", "reduce"],
    "2x+3x",
    "Algebra",
  ),
  fn(
    "prod",
    "Product of a list or indexed: prod(k, k, 1, 5)",
    "prod(k, k, 1, 5)",
    ["product", "multiply all"],
    "∏",
    "Algebra",
  ),
  fn(
    "piecewise",
    "Cases: piecewise(1, 3 > 2, 0)",
    "piecewise(1, 3 > 2, 0)",
    ["cases", "condition", "piece"],
    "{",
    "Algebra",
  ),
  fn(
    "limit",
    "Limit of an expression as x approaches a point",
    "limit(sin(x)/x, x, 0)",
    ["limit", "approaches", "tend", "lhopital", "infinity"],
    "lim",
    "Calculus",
    "limit(${1:expr}, ${2:x}, ${3:0})",
  ),
  fn(
    "taylor",
    "Taylor series expansion around a point",
    "taylor(sin(x), x, 0, 5)",
    ["taylor", "maclaurin", "series", "expansion", "polynomial"],
    "T\u2099",
    "Calculus",
    "taylor(${1:expr}, ${2:x}, ${3:0}, ${4:5})",
  ),
  fn(
    "grad",
    "Gradient vector of partial derivatives",
    "grad(x^2 * y, x, y)",
    ["gradient", "nabla", "partial", "vector derivative"],
    "\u2207",
    "Calculus",
    "grad(${1:expr}, ${2:x}, ${3:y})",
  ),
  fn(
    "nCr",
    "Combinations — ways to choose k from n",
    "nCr(5, 2)",
    ["choose", "combination", "binomial", "ncr"],
    "C",
    "Combinatorics",
  ),
  fn("nPr", "Permutations — ways to arrange k from n", "nPr(5, 2)", ["permutation", "npr"], "P", "Combinatorics"),
  constant(
    "infinity",
    "Infinity — for limits and unbounded values",
    "limit(1/x, x, infinity)",
    ["inf", "infinity", "unbounded"],
    "\u221e",
  ),
  fn(
    "linsolve",
    "Solve a linear system: linsolve(A, b)",
    "linsolve([[2, 1], [1, -1]], [5, 1])",
    ["linear system", "equations", "matrix"],
    "Ax=b",
    "Matrix",
  ),
  fn(
    "trace",
    "Trace — sum of a matrix's diagonal",
    "trace([[1, 2], [3, 4]])",
    ["trace", "diagonal sum", "matrix"],
    "tr",
    "Matrix",
  ),
  fn(
    "rref",
    "Reduced row echelon form of a matrix",
    "rref([[1, 2], [3, 4]])",
    ["row reduce", "gauss", "echelon", "elimination"],
    "R",
    "Matrix",
  ),
  fn(
    "rank",
    "Rank of a matrix — independent rows",
    "rank([[1, 2], [2, 4]])",
    ["rank", "independent", "dimension"],
    "rk",
    "Matrix",
  ),
  fn(
    "norm",
    "Length of a vector or matrix norm",
    "norm([3, 4])",
    ["length", "magnitude", "euclidean", "frobenius"],
    "\u2016v\u2016",
    "Matrix",
  ),
  fn(
    "eigenvalues",
    "Eigenvalues of a square matrix",
    "eigenvalues([[2, 1], [1, 2]])",
    ["eigen", "eigenvalues", "spectrum", "eig", "characteristic"],
    "\u03bb",
    "Matrix",
  ),
  // Graphing
  fn(
    "scatter",
    "Scatter plot of points: scatter(xs, ys)",
    "scatter([1, 2, 3], [2, 4, 6])",
    ["points", "scatterplot", "dots"],
    "∴",
    "Graphing",
  ),
  fn(
    "parametric",
    "Parametric curve: parametric(xExpr, yExpr)",
    "parametric(cos(t), sin(t))",
    ["curve", "parameter", "lissajous"],
    "(x,y)",
    "Graphing",
  ),
  fn("polar", "Polar plot: polar(rExpr)", "polar(1 + cos(theta))", ["cardioid", "radius", "angle"], "r(θ)", "Graphing"),
  fn(
    "implicit",
    'Implicit curve: implicit("x^2 + y^2 = 25")',
    'implicit("x^2 + y^2 = 25")',
    ["contour", "level curve", "circle"],
    "F=0",
    "Graphing",
  ),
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
  // Force, energy, power, pressure, frequency
  unit("N", "Newtons · force", "5 kg * 9.8 m/s^2", ["newton", "newtons", "force"], "N", "Force"),
  unit("J", "Joules · energy", "10 N * 5 m", ["joule", "joules", "energy"], "J", "Energy"),
  unit("W", "Watts · power", "100 J / 5 s", ["watt", "watts", "power"], "W", "Power"),
  unit("Pa", "Pascals · pressure", "200 N / 4 m^2", ["pascal", "pascals", "pressure"], "Pa", "Pressure"),
  unit("Hz", "Hertz · frequency", "1 / 0.5 s", ["hertz", "frequency"], "Hz", "Frequency"),
  unit("kWh", "Kilowatt-hours · energy", "1 kWh in MJ", ["kilowatt", "electricity", "energy"], "kWh", "Energy"),
  unit("atm", "Atmospheres · pressure", "1 atm in kPa", ["atmosphere", "pressure"], "atm", "Pressure"),
  // Electrical & chemistry
  unit("V", "Volts · voltage", "12 V", ["volt", "volts", "voltage"], "V", "Electrical"),
  unit("A", "Amps · current", "2 A", ["amp", "amps", "ampere", "current"], "A", "Electrical"),
  unit("ohm", "Ohms · resistance", "12 V / 2 A", ["ohms", "resistance", "Ω"], "Ω", "Electrical"),
  unit("mol", "Moles · amount of substance", "2 mol", ["mole", "moles", "chemistry"], "mol", "Chemistry"),
  // Compound & digital units
  unit("m^2", "Square metres · area", "100 cm^2 in m^2", ["square meter", "area", "sqm"], "m²", "Area"),
  unit("m/s^2", "Metres per second² · acceleration", "9.8 m/s^2", ["acceleration", "gravity"], "m/s²", "Acceleration"),
  unit("MB", "Megabytes · digital data", "100 MB in GB", ["megabyte", "megabytes", "data", "storage"], "MB", "Data"),
  unit("GB", "Gigabytes · digital data", "2 GB in MB", ["gigabyte", "gigabytes", "data", "storage"], "GB", "Data"),
  // Structures — not calculator functions but notation with Tab-navigable slots.
  {
    kind: "structure",
    label: "fraction",
    detail: "Stacked fraction · Tab between numerator and denominator",
    glyph: "a/b",
    category: "Structure",
    aliases: ["frac", "numerator", "denominator"],
    snippet: "(${1:a})/(${2:b})",
  },
  {
    kind: "structure",
    label: "power",
    detail: "Base and exponent",
    glyph: "xⁿ",
    category: "Structure",
    aliases: ["exponent"],
    snippet: "(${1:x})^(${2:n})",
  },
  {
    kind: "structure",
    label: "matrix",
    detail: "2 × 2 matrix · Tab between cells",
    glyph: "[ ]",
    category: "Structure",
    aliases: ["grid"],
    snippet: "[[${1:a}, ${2:b}], [${3:c}, ${4:d}]]",
  },
  {
    kind: "structure",
    label: "definite integral",
    detail: "Integral with lower and upper bounds",
    glyph: "∫",
    category: "Structure",
    aliases: ["definite", "bounds"],
    snippet: "integrate(${1:x}, ${2:x}, ${3:0}, ${4:1})",
  },
  {
    kind: "structure",
    label: "summation",
    detail: "Sum a term from a lower to an upper limit",
    glyph: "∑",
    category: "Structure",
    aliases: ["sigma", "bounded sum"],
    snippet: "sum(${1:i}, ${2:i}, ${3:1}, ${4:4})",
  },
  // Money (approximate rates)
  unit("usd", "US dollars · money", "100 usd in eur", ["dollar", "dollars", "money"], "$", "Currency"),
  unit("eur", "Euros · money", "50 eur in usd", ["euro", "euros", "money"], "€", "Currency"),
  unit("gbp", "British pounds · money", "20 gbp in usd", ["sterling", "money"], "£", "Currency"),
  unit("jpy", "Japanese yen · money", "1000 jpy in usd", ["yen", "money"], "¥", "Currency"),
  unit("brl", "Brazilian reais · money", "100 brl in usd", ["real", "reais", "money"], "R$", "Currency"),
]

// Answers to the catalog examples, precomputed with the engine (verified by
// test/notebook/suggestions.test.ts) so the autocomplete popup stays evaluator-free.
const EXAMPLE_RESULTS: Record<string, string> = {
  sqrt: "9",
  cbrt: "3",
  nthroot: "2",
  pow: "1,024",
  abs: "7",
  round: "3.14",
  floor: "2",
  ceil: "3",
  exp: "2.7183",
  ln: "2",
  log: "3",
  sin: "0.5",
  cos: "0.5",
  tan: "1",
  asin: "1.5708",
  acos: "1.5708",
  atan: "0.7854",
  sum: "12",
  mean: "9",
  median: "3",
  mode: "2",
  stdev: "2",
  variance: "4",
  stdevs: "2.1381",
  vars: "4.5714",
  gcd: "6",
  lcm: "12",
  isprime: "true",
  primefactors: "[2, 2, 3, 5]",
  min: "2",
  max: "7",
  len: "3",
  sort: "[1, 2, 3]",
  solve: "4",
  limit: "1",
  taylor: "x - x^3 / 6 + x^5 / 120",
  grad: "[2x * y, x^2]",
  nCr: "10",
  nPr: "20",
  infinity: "0",
  deriv: "1",
  integrate: "2",
  det: "\u22122",
  pi: "6.2832",
  tau: "3.1416",
  phi: "1.618",
  e: "7.3891",
  c: "299,792,458",
  G: "6.6743 \u00d7 10\u207b\u00b9\u00b9",
  h: "6.62607 \u00d7 10\u207b\u00b3\u2074",
  kB: "1.380649 \u00d7 10\u207b\u00b2\u00b3",
  NA: "6.022141 \u00d7 10\u00b2\u00b3",
  m: "250 cm",
  km: "3.1069 miles",
  cm: "11.811 inches",
  mm: "2.5 cm",
  miles: "42.1648 km",
  feet: "182.88 cm",
  inches: "30.48 cm",
  yd: "91.44 m",
  kg: "154.3236 pounds",
  g: "0.5 kg",
  mg: "0.25 g",
  pounds: "68.0389 kg",
  oz: "1 pounds",
  seconds: "1.5 minutes",
  minutes: "1.5 hours",
  hours: "180 minutes",
  days: "48 hours",
  weeks: "21 days",
  months: "182.6213 days",
  years: "730.485 days",
  L: "2,000 mL",
  mL: "0.5 L",
  gal: "3.7854 L",
  mph: "96.5606 km/h",
  knot: "18.52 km/h",
  deg: "0.5",
  rad: "180 deg",
  C: "212 \u00b0F",
  F: "37 \u00b0C",
  K: "26.85 \u00b0C",
  usd: "92.00 EUR",
  diff: "3x^2",
  expand: "x^3 + 3x^2 + 3x + 1",
  factor: "(x - 2)(x - 3)",
  simplify: "5x",
  prod: "120",
  piecewise: "1",
  linsolve: "[2, 1]",
  trace: "5",
  rref: "[[1, 0], [0, 1]]",
  rank: "1",
  norm: "5",
  eigenvalues: "[3, 1]",
  scatter: "graph",
  parametric: "graph",
  polar: "graph",
  implicit: "graph",
  N: "49 N",
  J: "50 J",
  W: "20 W",
  Pa: "50 Pa",
  Hz: "2 Hz",
  kWh: "3.6 MJ",
  atm: "101.325 kPa",
  V: "12 V",
  A: "2 A",
  ohm: "6 Ω",
  mol: "2 mol",
  "m^2": "0.01 m²",
  "m/s^2": "9.8 m/s²",
  MB: "0.1 GB",
  GB: "2,000 MB",
  eur: "54.35 USD",
  gbp: "25.32 USD",
  jpy: "6.58 USD",
  brl: "17.24 USD",
}

for (const item of CATALOG) {
  if (item.example && EXAMPLE_RESULTS[item.label] !== undefined) item.exampleResult = EXAMPLE_RESULTS[item.label]
}

// "today + 3 days" depends on the day, so it is computed here the same way the
// engine does — calendar days, formatted like any other date answer.
{
  const date = new Date()
  date.setDate(date.getDate() + 3)
  const exampleResult = date.toLocaleDateString("en-US", {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
  })
  const item = CATALOG.find((suggestion) => suggestion.label === "today")
  if (item) item.exampleResult = exampleResult
}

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
      detail: f.body ? `= ${f.body}` : "Defined above",
      params: f.params,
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
  structure: 3,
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
  if (
    q.length >= 3 &&
    s.detail
      .toLowerCase()
      .split(/[^a-z]+/)
      .some((w) => w.startsWith(q))
  )
    return 40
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
  if (ranked.some((s) => s.label === query && !s.call && !s.snippet)) return []
  return ranked
}
