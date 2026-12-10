/**
 * Golden suite — engine correctness pass #2.
 * Rule: the native engine never gives a confidently wrong answer. Anything it
 * cannot do correctly must come back as `type: "error"` with a clear message.
 */
import { describe, expect, it } from "vitest"
import { evaluateExpression, formatResult, parseVariableAssignment } from "../../../lib/calculator"
import { MathEngine } from "../../../lib/math-engine"
import { loose, type Loose } from "../../support/loose"

function res(expr: string, vars: Record<string, unknown> = {}, funcs?: any) {
  return evaluateExpression(expr, vars as any, false, funcs)
}
function ev(expr: string, vars: Record<string, unknown> = {}): Loose {
  return res(expr, vars).value
}
function q(val: number, unit: string) {
  return { val, unit, __custom_type: "quantity" }
}
function expectError(expr: string, msg?: RegExp, vars: Record<string, unknown> = {}) {
  const r = res(expr, vars)
  expect(r.type, `${expr} → ${JSON.stringify(r.value)}`).toBe("error")
  if (msg) expect(String(r.value)).toMatch(msg)
}
/** Quantity or converted-number result → [value, unit]. */
function vu(expr: string, vars: Record<string, unknown> = {}): [number, string] {
  const r = res(expr, vars)
  expect(r.type, `${expr} → ${JSON.stringify(r.value)}`).not.toBe("error")
  if (r.type === "quantity") return [loose(r.value).val, loose(r.value).unit]
  return [loose(r.value), r.unit ?? ""]
}

describe("1. mixed-unit arithmetic", () => {
  it("number-then-unit literals are quantities", () => {
    expect(vu("5 km")).toEqual([5, "km"])
    expect(vu("5 km * 2")).toEqual([10, "km"])
    expect(vu("10 kg * 9.8")[0]).toBeCloseTo(98)
  })

  it("adds compatible units in the left unit", () => {
    const [v, u] = vu("5 km + 1 mile")
    expect(v).toBeCloseTo(6.609344, 6)
    expect(u).toBe("km")
    const [m] = vu("1 mile + 5 km")
    expect(m).toBeCloseTo(1 + 5 / 1.609344, 6)
    expect(vu("2 hours + 30 min")[0]).toBeCloseTo(2.5)
  })

  it("currency arithmetic converts", () => {
    const [v, u] = vu("10 usd + 10 eur")
    expect(u.toLowerCase()).toBe("usd")
    expect(v).toBeCloseTo(10 + 10 / 0.92, 6)
    expect(vu("$5 + $3")[0]).toBe(8)
  })

  it("temperatures: same scale adds, cross-scale is an error", () => {
    expect(vu("10 C + 5 C")).toEqual([15, "C"])
    expect(vu("30 C - 10 C")).toEqual([20, "deltaC"])
    expectError("10 C + 50 F", /temperature/i)
  })

  it("incompatible dimensions error", () => {
    expectError("5 km + 3 kg", /km|kg/)
    expectError("5 km - 2 s")
    expectError("5 km > 3 kg")
  })

  it("ratios of same dimension are plain numbers", () => {
    expect(ev("10 km / 5 km")).toBeCloseTo(2)
    expect(ev("1 mile / 1 km")).toBeCloseTo(1.609344)
  })

  it("unit products and powers build compound units", () => {
    expect(vu("2 km * 3 km")).toEqual([6, "km^2"])
    expect(vu("2 km ^ 2")).toEqual([2, "km^2"])
  })

  it("converts expressions and variables", () => {
    const d = q(5, "km")
    const [mi, unit] = vu("d in miles", { d })
    expect(mi).toBeCloseTo(3.106856, 5)
    expect(unit).toBe("miles")
    expect(vu("(2 km + 300 m) in m")[0]).toBeCloseTo(2300)
    expect(vu("3 ft * 2 in inches")[0]).toBeCloseTo(72)
    expect(vu("12 in in feet")[0]).toBeCloseTo(1)
    expect(vu("5 in in cm")[0]).toBeCloseTo(12.7)
    expect(vu("(10 C + 5 C) in F")[0]).toBeCloseTo(59)
  })

  it("conversion errors are clear", () => {
    expectError("(2 km + 3 m) in kg", /convert/i)
    expectError("5 km in blargs", /blargs/)
    expectError("7 in kg")
  })

  it("assignment keeps the unit so later lines can convert", () => {
    const a = parseVariableAssignment("d = 5 km")
    expect(a?.value).toEqual(q(5, "km"))
    const b = parseVariableAssignment("e2 = 5 km in m")
    expect(b?.value).toEqual(q(5000, "m"))
  })

  it("speeds: compound length/time units", () => {
    const [v] = vu("10 m/s in km/h")
    expect(v).toBeCloseTo(36)
    expect(vu("60 km/h in m/s")[0]).toBeCloseTo(16.6667, 3)
    expect(vu("100 km / 2 hr")).toEqual([50, "km/hr"])
    expect(vu("50 km/h * 2 h")[0]).toBeCloseTo(100)
  })

  it("dates plus durations", () => {
    const r = res("today + 3 days")
    expect(r.type).toBe("date")
    const expected = new Date()
    expected.setDate(expected.getDate() + 3)
    expect((r.value as Date).getDate()).toBe(expected.getDate())
    expect(res("today + 1 week").type).toBe("date")
    expectError("today + 3", /unit/i)
    expect(ev("tomorrow - yesterday").val).toBeCloseTo(2)
  })
})

describe("2. i and e as user variables", () => {
  it("user variables win", () => {
    expect(ev("i + 1", { i: 3 })).toBe(4)
    expect(ev("e * 2", { e: 4 })).toBe(8)
    expect(ev("pi + 1", { pi: 1 })).toBe(2)
  })
  it("bare i and e keep their math meaning", () => {
    expect(res("i * i").type).toBe("complex")
    expect(ev("i * i").re).toBe(-1)
    expect(ev("e")).toBeCloseTo(Math.E)
    expect(ev("2e")).toBeCloseTo(2 * Math.E)
  })
})

describe("3. factorial", () => {
  it("postfix !", () => {
    expect(ev("5!")).toBe(120)
    expect(ev("0!")).toBe(1)
    expect(ev("3! + 1")).toBe(7)
    expect(ev("(2+1)!")).toBe(6)
    expect(ev("n!", { n: 4 })).toBe(24)
    expect(ev("2 * 3!")).toBe(12)
  })
  it("invalid factorials error", () => {
    expectError("(-1)!", /factorial/i)
    expectError("2.5!", /factorial/i)
    expectError("171!", /large|overflow/i)
  })
  it("prefix ! is still logical not, != still works", () => {
    expect(ev("!0")).toBe(1)
    expect(ev("!1")).toBe(0)
    expect(ev("3 != 2")).toBe(1)
    expect(ev("3 != 3")).toBe(0)
  })
})

describe("4. functions as arguments", () => {
  it("deriv / integrate accept built-in names", () => {
    expect(ev("deriv(sin, 0)")).toBeCloseTo(1, 9)
    expect(ev("deriv(cos, 0)")).toBeCloseTo(0, 9)
    expect(ev("integrate(sin, 0, pi)")).toBeCloseTo(2, 9)
  })
  it("deriv / integrate accept expressions in x", () => {
    expect(ev("deriv(x^2, 3)")).toBeCloseTo(6, 6)
    expect(ev("integrate(x^2, 0, 1)")).toBeCloseTo(1 / 3, 9)
    expect(ev("integrate(x^2, 0, 3)", { x: 100 })).toBeCloseTo(9, 9)
    expect(ev("integrate('x^2', 0, 1)")).toBeCloseTo(1 / 3, 9)
  })
  it("custom functions still work", () => {
    const funcs = { sq: { name: "sq", params: ["t"], body: "t * t" } }
    expect(res("deriv(sq, 2)", {}, funcs).value).toBeCloseTo(4, 6)
    expect(res("integrate(sq, 0, 1)", {}, funcs).value).toBeCloseTo(1 / 3, 9)
  })
  it("unknown function argument errors", () => {
    expectError("deriv(nope, 0)", /nope/)
    expectError("integrate(nope, 0, 1)", /nope/)
  })
  it("bare built-in used as a value gives a clear error", () => {
    expectError("sin", /sin is a function.*sin\(x\)/)
    expectError("sin + 1", /sin is a function/)
  })
})

describe("5. float noise in formatResult (raw value untouched)", () => {
  it("raw value is IEEE, display is clean", () => {
    const r = res("0.1 + 0.2")
    expect(r.value).toBeCloseTo(0.3, 15)
    expect(formatResult(r)).toBe("0.3")
    expect(formatResult(res("sin(pi)"))).toBe("0")
    expect(formatResult(res("-0"))).toBe("0")
    expect(formatResult(res("1/3"))).toBe("0.333333333333")
    expect(formatResult(res("5 km + 1 mile"))).toBe("6.609344 km")
    expect(formatResult(res("5 km in m"))).toBe("5000 m")
  })
})

describe("6. overflow and sqrt of negatives", () => {
  it("scientific notation literals", () => {
    expect(ev("1e3")).toBe(1000)
    expect(ev("2.5e-3")).toBe(0.0025)
    expect(ev("1E+2")).toBe(100)
  })
  it("overflow is an error, never 0", () => {
    expectError("1e309", /large|overflow/i)
    expectError("10^400", /large|overflow/i)
  })
  it("sqrt(-1) is i", () => {
    const r = res("sqrt(-1)")
    expect(r.type).toBe("complex")
    expect(loose(r.value).re).toBe(0)
    expect(loose(r.value).im).toBe(1)
    expect(ev("sqrt(-4)").im).toBe(2)
  })
  it("real-domain functions error outside their domain", () => {
    expectError("ln(-1)", /ln/)
    expectError("log(0)", /log/)
    expectError("asin(2)", /asin/)
    expectError('sqrt("abc")')
  })
})

describe("7. silent-wrong audit", () => {
  it("percent (Soulver semantics)", () => {
    expect(ev("20% of 150")).toBe(30)
    expect(ev("150 + 10%")).toBeCloseTo(165)
    expect(ev("150 - 10%")).toBeCloseTo(135)
    expect(ev("200 * 10%")).toBeCloseTo(20)
    expect(ev("50%")).toBe(0.5)
    expect(ev("p% of 80", { p: 25 })).toBe(20)
    expect(vu("$150 + 10%")[0]).toBeCloseTo(165)
  })
  it("implicit multiplication", () => {
    expect(ev("2(3)")).toBe(6)
    expect(ev("2x", { x: 4 })).toBe(8)
    expect(ev("2 x", { x: 4 })).toBe(8)
    expect(ev("(1+2)(3+4)")).toBe(21)
    expect(ev("2pi")).toBeCloseTo(2 * Math.PI)
    expect(ev("3x^2", { x: 2 })).toBe(12)
  })
  it("syntax errors are errors, not partial results", () => {
    expectError("(1+2", /\)/)
    expectError("1+2)", /\)/)
    expectError("3 4")
    expectError("1 +")
    expectError("[1, 2")
    expectError("max(1, 2")
  })
  it("division by zero and modulo", () => {
    expectError("1/0", /zero/i)
    expectError("0/0", /zero/i)
    expectError("5 mod 0", /zero/i)
    expect(ev("7 mod 3")).toBe(1)
    expect(ev("7 % 3")).toBe(1)
    expect(ev("-7 mod 3")).toBe(2)
    expect(ev("2 ** 3")).toBe(8)
  })
  it("comparisons", () => {
    expect(ev("3 > 2")).toBe(1)
    expect(ev("2 >= 2")).toBe(1)
    expect(ev("1 == 2")).toBe(0)
    expect(ev("5 km > 3 mi")).toBe(1)
    expect(ev("5 km < 4 mi")).toBe(1)
  })
  it("lists don't silently pad or index past the end", () => {
    expectError("[1, 2] + [1, 2, 3]", /length/i)
    expectError("[1, 2, 3][5]", /range/i)
    expect(ev("[1, 2] + [3, 4]")).toEqual([4, 6])
  })
  it("text in arithmetic errors", () => {
    expectError('"abc" * 2')
  })
  it("matrix helpers error instead of returning 0 or the input", () => {
    expectError("det([[1, 2, 3], [4, 5, 6]])", /square/i)
    expectError("inv([[1, 2], [2, 4]])", /singular/i)
    expect(ev("det([[1,0,0,0],[0,2,0,0],[0,0,3,0],[0,0,0,4]])")).toBe(24)
    const inv3 = ev("inv([[2,0,0],[0,4,0],[0,0,5]])")
    expect(inv3[1][1]).toBeCloseTo(0.25)
    expectError("matmul([[1, 2]], [[1, 2]])", /dimension/i)
  })
  it("empty stats error instead of 0 / Infinity", () => {
    expectError("avg([])")
    expectError("min([])")
    expectError("max([])")
    expect(ev("sum([])")).toBe(0)
  })
  it("a bare `name = expr` evaluates the right-hand side", () => {
    expect(ev("x = 5")).toBe(5)
  })
  it("a non-convergent equation is an error", () => {
    expectError("exp(x) = -1", /solution/i)
    expect(res("x^2 = -1").type).toBe("array") // complex pair ±i
    expectError("x * 0 = 5", /solution/i)
  })
})

describe("8. student coverage", () => {
  it("order of operations", () => {
    expect(ev("2 + 3 * 4")).toBe(14)
    expect(ev("(2 + 3) * 4")).toBe(20)
    expect(ev("10 - 4 - 3")).toBe(3)
    expect(ev("100 / 10 / 2")).toBe(5)
    expect(ev("2^3^2")).toBe(512)
    expect(ev("-3^2")).toBe(-9)
    expect(ev("8 / 2 * 4")).toBe(16)
  })
  it("fractions and decimals", () => {
    expect(ev("1/4 + 1/2")).toBe(0.75)
    expect(ev("3/4 * 2")).toBe(1.5)
    expect(ev(".5 + .25")).toBe(0.75)
    expect(ev("1_000 + 1")).toBe(1001)
  })
  it("powers and roots", () => {
    expect(ev("sqrt(16)")).toBe(4)
    expect(ev("cbrt(27)")).toBeCloseTo(3)
    expect(ev("cbrt(-8)")).toBeCloseTo(-2)
    expect(ev("nthroot(16, 4)")).toBeCloseTo(2)
    expect(ev("nthroot(-32, 5)")).toBeCloseTo(-2)
    expectError("nthroot(-16, 4)")
    expect(ev("2^-2")).toBe(0.25)
    expect(ev("4^0.5")).toBe(2)
  })
  it("trig in radians and degrees", () => {
    expect(ev("sin(pi/2)")).toBeCloseTo(1)
    expect(ev("sin(30 deg)")).toBeCloseTo(0.5)
    expect(ev("cos(60 degrees)")).toBeCloseTo(0.5)
    expect(ev("tan(45 deg)")).toBeCloseTo(1)
    expect(vu("pi rad in deg")[0]).toBeCloseTo(180)
    expect(vu("90 deg in rad")[0]).toBeCloseTo(Math.PI / 2)
  })
  it("log and ln", () => {
    expect(ev("log(1000)")).toBeCloseTo(3)
    expect(ev("log(8, 2)")).toBeCloseTo(3)
    expect(ev("ln(e^2)")).toBeCloseTo(2)
    expect(ev("exp(0)")).toBe(1)
  })
  it("rounding", () => {
    expect(ev("round(3.14159, 2)")).toBe(3.14)
    expect(ev("round(2.5)")).toBe(3)
    expect(ev("floor(-2.5)")).toBe(-3)
    expect(ev("ceil(-2.5)")).toBe(-2)
    expect(ev("round(1.005, 2)")).toBe(1.01)
  })
  it("statistics", () => {
    expect(ev("mean([2, 4, 6])")).toBe(4)
    expect(ev("median([3, 1, 2])")).toBe(2)
    expect(ev("stdev([2, 4, 4, 4, 5, 5, 7, 9])")).toBeCloseTo(2)
    expect(ev("mean(1, 2, 3)")).toBe(2)
    expect(ev("max(3, 9, 2)")).toBe(9)
  })
  it("physics conversions", () => {
    expect(vu("1 hour in seconds")[0]).toBe(3600)
    expect(vu("72 km/h in m/s")[0]).toBeCloseTo(20)
    expect(vu("300 K in C")[0]).toBeCloseTo(26.85)
    expect(vu("1 kg in g")[0]).toBe(1000)
    expectError("5 kg in m/s", /convert/i)
  })
  it("equation solving", () => {
    expect(ev('solve("2x + 3 = 11")')).toBe(4)
    expect(ev("2x + 3 = 11")).toBeCloseTo(4)
    expect(ev('solve("x/2 = 3")')).toBeCloseTo(6)
    expect(ev('solve("2(x + 1) = 10")')).toBeCloseTo(4)
    expect(ev('solve("x^3 = 8")')).toBeCloseTo(2)
  })
  it("quadratic roots", () => {
    expect(ev('solve("x^2 - 5x + 6 = 0")')).toEqual([2, 3])
    expect(ev('solve("x^2 = 4")')).toEqual([-2, 2])
    expect(ev('solve("x^2 + 2x + 1 = 0")')).toBe(-1)
    const c = ev('solve("x^2 + 1 = 0")')
    expect(c).toHaveLength(2)
    expect(c[0].__custom_type).toBe("complex")
  })
  it("simplify combines like terms symbolically", () => {
    expect(ev("simplify('2x + 3x')")).toBe("5x")
    expect(ev("simplify('x^2 + x')")).toBe("x^2 + x")
  })
})

describe("MathEngine records failed assignments", () => {
  function fakeDoc(lines: string[]) {
    return {
      textContent: lines.join("\n"),
      descendants(fn: (node: any, pos: number) => void) {
        let pos = 0
        for (const t of lines) {
          fn({ type: { name: "paragraph" }, textContent: t, attrs: {} }, pos)
          pos += t.length + 1
        }
      },
    }
  }
  const engine = new MathEngine({ showSteps: false })
  it("assignment without => surfaces an error at its pos", () => {
    const lines = ["a = 2", "y = x * 2", "z = a * 3"]
    const { doc } = engine.process(fakeDoc(lines))
    expect(doc.errors.get(6)).toMatch(/x/)
    expect(doc.errors.has(0)).toBe(false)
    expect(doc.variables.z).toBe(6)
    expect(doc.variables.y).toBeUndefined()
  })
  it("units flow through variables", () => {
    const lines = ["d = 5 km", "d in miles =>"]
    const { doc } = engine.process(fakeDoc(lines))
    const r = doc.results.get(9)!
    expect(r.type).toBe("number")
    expect(r.value).toBeCloseTo(3.106856, 5)
  })
})

describe("MathEngine compound assignment", () => {
  function fakeDoc(lines: string[]) {
    return {
      textContent: lines.join("\n"),
      descendants(fn: (node: any, pos: number) => void) {
        let pos = 0
        for (const t of lines) {
          fn({ type: { name: "paragraph" }, textContent: t, attrs: {} }, pos)
          pos += t.length + 1
        }
      },
    }
  }
  function run(lines: string[]) {
    return new MathEngine({ showSteps: false }).process(fakeDoc(lines)).doc
  }
  it("+= keeps units and /= 0 is an error, not a silent no-op", () => {
    const doc = run(["d = 5 km", "d += 1 mile", "n = 10", "n /= 0"])
    expect((doc.variables.d as any).val).toBeCloseTo(6.609344)
    expect(doc.variables.n).toBeUndefined() // Failed reassignments invalidate downstream values.
    expect(doc.errors.get("d = 5 km\nd += 1 mile\nn = 10\n".length)).toMatch(/zero/i)
  })
  it("+= on an undefined variable is an error", () => {
    const doc = run(["q += 1"])
    expect(doc.errors.get(0)).toBeDefined()
  })
})

describe("follow-ups found while probing", () => {
  it("spaced % is modulo, attached % is percent", () => {
    expect(ev("7 % -3")).toBe(-2)
    expect(ev("10 % 4")).toBe(2)
    expect(ev("50 + 10% - 5")).toBeCloseTo(50)
  })
  it("trig is exact at multiples of pi/2", () => {
    expect(ev("sin(pi)")).toBe(0)
    expect(ev("cos(pi/2)")).toBe(0)
    expect(ev("sin(180 deg)")).toBe(0)
    expectError("tan(pi/2)", /tan/)
  })
  it("tiny physical constants are not displayed as 0", () => {
    expect(formatResult(res("h * 2"))).not.toBe("0")
  })
})

describe("golden: equality is mathematical", () => {
  const v = (e: string) => evaluateExpression(e, {}).value
  it("0.1 + 0.2 == 0.3, as on paper", () => {
    expect(v("0.1 + 0.2 == 0.3")).toBe(1)
    expect(v("0.1 + 0.2 != 0.3")).toBe(0)
    expect(v("0.1 + 0.2 <= 0.3")).toBe(1)
    expect(v("0.1 + 0.2 > 0.3")).toBe(0)
    expect(v("sqrt(2)^2 == 2")).toBe(1)
  })
  it("still tells genuinely different numbers apart", () => {
    expect(v("1 == 1.000001")).toBe(0)
    expect(v("1e-20 == 0")).toBe(0)
    expect(v("2 > 1")).toBe(1)
  })
  it("cancels exact decimal arithmetic to zero", () => {
    expect(v("0.1 + 0.2 - 0.3")).toBe(0)
  })
})
