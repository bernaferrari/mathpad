import { afterEach, expect, it, vi } from "vitest"
import { evaluateExpression as evaluate } from "../../../lib/calculator"
import { explainLine } from "../../../lib/notebook/explain"
import { formatAnswer, formatValue } from "../../../lib/notebook/format"
import { resolveNumberStyle, setNumberStyle } from "../../../lib/notebook/locale"
import { loose } from "../../support/loose"

afterEach(() => setNumberStyle(resolveNumberStyle(".", "en-US")))

it.each([
  ["-5 km", -5, "km"],
  ["-5 h", -5, "h"],
  ["2^2 km", 4, "km"],
  ["3! m", 6, "m"],
  ["5% km", 0.05, "km"],
  ["2 * -5 km", -10, "km"],
  ["-10 C in F", 14, "F"],
  ["-40 F in C", -40, "C"],
  ["-2 h in min", -120, "min"],
  ["3 kg * 2 usd/kg", 6, "usd"],
  ["2 hr * 10 eur/hr", 20, "eur"],
  ["(30 C - 20 C) in F", 18, "deltaF"],
] as const)("evaluates quantity %s", (source, value, unit) => {
  const result = evaluate(source)
  expect(result.unit).toBe(unit)
  expect(result.type === "quantity" ? loose(result.value).val : result.value).toBeCloseTo(value)
})

it.each([
  ["sin x * cos x", 1, Math.sin(1) * Math.cos(1)],
  ["2 sin x * 3", 1, 6 * Math.sin(1)],
  ["ln x / ln 2", 8, 3],
  ["sqrt x * 2", 4, 4],
  ["sin 2 pi x", 0.25, 1],
  ["sin x^2", 2, Math.sin(4)],
  ["sin(-30 deg)", 0, -0.5],
  ["10 / area of rectangle 2 by 5", 0, 1],
  ["10 / area of circle radius 2", 0, 10 / (4 * Math.PI)],
  ["100 / 20% tip on 50", 0, 10],
] as const)("keeps argument and phrase boundaries in %s", (source, x, expected) => {
  expect(evaluate(source, { x }).value).toBeCloseTo(expected)
})

it("uses inches only for literals and reads plain angles as radians", () => {
  expect(evaluate("5 in cm").value).toBeCloseTo(12.7)
  expect(evaluate("asin(0.5) in deg").value).toBeCloseTo(30)
  expect(evaluate("width in cm", { width: 5 }).value).toMatch(/no unit/)
  expect(evaluate("(2 + 3) in cm").value).toMatch(/no unit/)
})

const solve = (equation: string) => evaluate(`solve(${JSON.stringify(equation)})`)
it.each([
  ["x^3 - 5 = 0", [Math.cbrt(5)]],
  ["x^3 - 3x + 1 = 0", [-1.87938524157, 0.347296355334, 1.53208888624]],
  ["x^4 - 10 = 0", [-(10 ** 0.25), 10 ** 0.25]],
  ["exp(x) - 2 = 0", [Math.log(2)]],
  ["sqrt(2x + 1) = 3", [4]],
  ["x^0.5 = 3", [9]],
  ["x^x = 27", [3]],
  ["(x-2000)*(x-3000)*(x-1) = 0", [1, 2000, 3000]],
  ["(x - 0.005)(x - 0.007)(x-5) = 0", [0.005, 0.007, 5]],
  ["(x - 1/3)^2 * (x + 1) = 0", [-1, 1 / 3]],
] as const)("finds and qualifies numerical roots for %s", (equation, expected) => {
  const result = solve(equation)
  const roots = Array.isArray(result.value) ? result.value : [result.value]
  expect(roots).toHaveLength(expected.length)
  roots.forEach((value, i) => expect(value).toBeCloseTo(expected[i], 9))
  // Exact root counts also certify repeated roots and non-real pairs.
  const complete = [
    "x^3 - 5 = 0",
    "x^4 - 10 = 0",
    "(x - 1/3)^2 * (x + 1) = 0",
    "x^3 - 3x + 1 = 0",
    "(x-2000)*(x-3000)*(x-1) = 0",
    "(x - 0.005)(x - 0.007)(x-5) = 0",
  ].includes(equation)
  if (complete) expect(formatAnswer("", result)).not.toContain("may miss other roots")
  else expect(formatAnswer("", result)).toContain("may miss other roots")
})

it("verifies a guessed root and rejects poles, jumps and nonnumeric equations", () => {
  expect(evaluate('solve("x^3 - x - 1 = 0", "x", 1.3)').value).toBeCloseTo(1.324717957)
  expect(solve("1/(x-0.013) = 0").type).toBe("error")
  expect(solve("x^4 + 1e-30 = 0").type).toBe("error")
  expect(evaluate('solve("x^4 + 1e-30 = 0", "x", 0)').type).toBe("error")
  expect(solve("if(x < 0.013, -1, 1) = 0").type).toBe("error")
  expect(solve('if(x > 0, "no", "yes") = 0').value).toMatch(/plain numbers/)
})

it("distinguishes repeated decimal roots, decimal singularities and compact variable names", () => {
  expect(solve("x^2 - 0.2x + 0.01 = 0").value).toBe(0.1)
  expect(solve("x^2 - 2.2x + 1.21 = 0").value).toBe(1.1)
  expect(evaluate('solve(["0.1x + 0.3y = 0.4", "0.3x + 0.9y = 1.3"])').value).toMatch(/no unique/)
  expect(evaluate('solve(["x + y = 2", "x + 1.0000000001y = 2.0000000001"])').value).toBe("x = 1, y = 1")
  expect(solve("2m + 3 = 11").value).toBe(4)
  expect(solve("2pi = 6").type).toBe("error")
})

it("keeps row fields available without exposing internal list-item fields", () => {
  expect(loose(evaluate("map([1 m, 2 m], it * val)", { val: 2 }).value).map((v: { val: number }) => v.val)).toEqual([
    2, 4,
  ])
  expect(evaluate("map([[1,2],[3,4]], sum(it) * length)", { length: 5 }).value).toEqual([15, 35])
  expect(evaluate("map([{val: 5}], val)", { val: 2 }).value).toEqual([5])
})

it("orders compatible quantities and returns all tied modes", () => {
  expect(loose(evaluate("sort([3 m, 10 cm, 2 m])").value).map((v: { val: number }) => v.val)).toEqual([10, 2, 3])
  expect(evaluate('sort([2, "a", 1])').type).toBe("error")
  expect(evaluate("mode([1,1,2,2])").value).toEqual([1, 2])
})

it("keeps the distinction between near integers and exact integers in answers", () => {
  for (const source of ["0.99999", "normal().cdf(4.5)", "99.99996", "1.00004 m", "[0.99999, 2]"]) {
    const result = evaluate(source)
    expect(formatValue(result.value)).not.toMatch(/^(1|100|1 m|\[1, 2\])$/)
  }
  expect(formatValue(evaluate("e^(i*pi)").value)).toBe("−1")
  expect(formatValue(evaluate("(-1)^0.5").value)).toBe("i")
  expect(formatValue(evaluate("complex(1, 1e-16)").value)).toContain("i")
})

it("keeps the conversion unit and arithmetic grouping in working", () => {
  const quantity = evaluate("5 km").value
  expect(explainLine("d in m =>", { d: quantity, m: 3 }, {}, evaluate("d in m", { d: quantity }))?.steps).toContain(
    "(5 km) in m",
  )
  expect(explainLine("max(n, 3) =>", { n: 5600 }, {}, evaluate("max(n, 3)", { n: 5600 }))?.steps).toContain(
    "max(5600, 3)",
  )
  expect(explainLine("n^2 =>", { n: 1.5e20 }, {}, evaluate("n^2", { n: 1.5e20 }))?.steps).toContain("(1.5 × 10²⁰)^2")
})

it("formats Arabic locale answers with digits the calculator can read", () => {
  setNumberStyle(resolveNumberStyle("auto", "ar-EG"))
  expect(formatValue(1.5)).toBe("1.5")
  expect(evaluate(formatValue(1.5)).value).toBe(1.5)
})

it("evaluates recursion and solver samples without reading unrelated bindings", ({ onTestFinished }) => {
  // Count binding reads and evaluator operations independently of host scheduling.
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now())
  onTestFinished(() => clock.mockRestore())
  let reads = 0
  const scope = Object.create(null)
  for (let i = 0; i < 2000; i++)
    Object.defineProperty(scope, `v${i}`, {
      enumerable: true,
      get: () => {
        reads++
        return i
      },
    })
  const functions = {
    fib: { name: "fib", params: ["n"], body: "if(n < 2, n, fib(n - 1) + fib(n - 2))" },
    f: { name: "f", params: ["t"], body: "t" },
  }
  expect(evaluate("fib(18)", scope, false, functions).value).toBe(2584)
  expect(evaluate('solve("x^3 + f(x) = 20")', scope, false, functions).type).toBe("number")
  expect(reads).toBe(0)
})

it.each(['solve("exp(x) = 0", "x", -1000)', 'solve("exp(-x^2) = 0", "x", 100)', 'solve("exp(x) = 0")'])(
  "rejects an underflow plateau as a root in %s",
  (source) => {
    expect(evaluate(source).type).toBe("error")
  },
)

it("keeps very close quadratic roots distinct in the value, display and guess selection", () => {
  const equation = "x^2 - 2.0000000000001x + 1.0000000000001 = 0"
  const result = solve(equation)
  expect(result.value).toEqual([1, 1.0000000000001])
  expect(formatAnswer("", result)).toBe("[1, 1.0000000000001]")
  expect(evaluate(`solve("${equation}", "x", 1.0000000000001)`).value).toBe(1.0000000000001)
})

it("converts signed inch literals without treating computed numbers as inches", () => {
  expect(evaluate("-5 in cm").value).toBeCloseTo(-12.7)
  expect(evaluate("+5 in cm").value).toBeCloseTo(12.7)
  expect(evaluate("-width in cm", { width: 5 }).value).toMatch(/no unit/)
  expect(evaluate("-(2 + 3) in cm").value).toMatch(/no unit/)
})
