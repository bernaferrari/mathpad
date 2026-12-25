import { describe, expect, it } from "vitest"
import { evaluateNotebook } from "../../../lib/agents/core"

/** The last answer of a notebook, as shown. */
const last = (source: string) => {
  const { answers, errors } = evaluateNotebook(source)
  expect(errors).toEqual([])
  return answers.at(-1)!
}
const shown = (source: string) => last(source).display
const failure = (source: string) => evaluateNotebook(source).errors[0]?.message

describe("a unit after a number is the unit, whatever is defined", () => {
  it.each([
    ["m = 70 kg\ng = 9.81 m/s^2\nF = m * g =>", "686.7 N"],
    ["m = 2\n5 m =>", "5 m"],
    ["m = 2\n5 * m =>", "10"],
    ["m = 2\n5m =>", "10"],
    ["s = 4\n10 m/s =>", "10 m/s"],
    ["g = 9.81\n5 g =>", "5 g"],
    ["m = 2 kg\nv = 3 m/s\n0.5 m v^2 =>", "9 J"],
    ["m = 2 kg\nv = 3 m/s\n1/2 m v^2 =>", "9 J"],
  ])("%s", (source, answer) => expect(shown(source)).toBe(answer))

  it("says so when the name could have meant either", () => {
    expect(last("m = 2\n5 m =>").notice).toMatch(/unit/)
    expect(last("5 m =>").notice).toBeUndefined()
    expect(evaluateNotebook("m = 2\nd = 5 m").hints?.[0].message).toMatch(/unit/)
    // `m/s^2` can only be a unit, so there is nothing to point out.
    expect(evaluateNotebook("m = 70 kg\ng = 9.81 m/s^2").hints).toBeUndefined()
  })
})

describe("paper notation", () => {
  it.each([
    ["f(x) = x^3 - 2x\nf'(3) =>", "25"],
    ["f(x) = x^3\nf''(2) =>", "12"],
    ["|2 - 9| =>", "7"],
    ["x = -4\n2|x| =>", "8"],
    ["h = 5 ft 10 in\nh in cm =>", "177.8 cm"],
    ["1 hour 30 min in min =>", "90 min"],
    ["1/2 cup in mL =>", "118.2941 mL"],
    ["half of 80 =>", "40"],
    ["50 is what % of 200 =>", "25"],
    ["5 choose 2 =>", "10"],
  ])("%s", (source, answer) => expect(shown(source)).toBe(answer))

  it("explains input it won't guess at", () => {
    expect(failure("1,000 * 3 =>")).toBe("Write 1000 without the comma")
    expect(failure("3 x 4 =>")).toBe("Use * to multiply")
    expect(failure("total cost = 5 =>")).toBe("A name can’t contain spaces")
    expect(failure("what is this =>")).not.toMatch(/undefined|Give it a value/i)
  })
})

describe("systems, inequalities and whole numbers", () => {
  it.each([
    ["solve([x + y = 5, x - y = 1]) =>", "x = 3, y = 2"],
    ['solve(["x + y + z = 6", "x - y = 0", "z = 3"]) =>', "x = 1.5, y = 1.5, z = 3"],
    ["2x + 1 > 5 =>", "x > 2"],
    ["solve(5 - 2t > 1, t) =>", "t < 2"],
    ["solve(x^2 - 4 < 0) =>", "−2 < x < 2"],
    ["solve((x-1)/(x+2) >= 0) =>", "x < −2 or x ≥ 1"],
    ["solve(1/x < 1) =>", "x < 0 or x > 1"],
    ["solve(|x-2| < 3) =>", "−1 < x < 5"],
    ["solve(x^2 > 0) =>", "x ≠ 0"],
    ["x = 4\nx > 3 =>", "true"],
    ["solve(1/x = 2) =>", "x = 0.5"],
    ["gcd(12, 18) =>", "6"],
    ["lcm(4, 6) =>", "12"],
    ["primefactors(60) =>", "[2, 2, 3, 5]"],
  ])("%s", (source, answer) => expect(shown(source)).toBe(answer))

  it.each(["solve(x + y = 1, x + y = 2) =>", "solve(sin(x) > 0) =>", "solve(x^2 + 1 < 0) =>", "1/x = 0 =>"])(
    "%s is refused rather than guessed",
    (source) => expect(failure(source)).toBeTruthy(),
  )

  it("marks rounded boundaries as approximate", () => {
    expect(last("solve(x^2 >= 2) =>").precision).toBe("approximate")
  })

  it.each([
    ["1 / (|x| + 1) > 0", "Every real value of x"],
    ["1 / |x| > 0", "x ≠ 0"],
    ["|x| / x > 0", "x > 0"],
    ["1 / (|x| - x) > 0", "x < 0"],
    ["|x| <= x", "x ≥ 0"],
    ["|x| > -1e-10", "Every real value of x"],
    ["0 < x < 1e-13", "0 < x < 1e−13"],
    ["1.00001 < x < 1.00002", "1.00001 < x < 1.00002"],
    ["1 < x < 1.000000000000001", "1 < x < 1.000000000000001"],
    ["(x-1.00001)*(x-1.00002) < 0", "1.00001 < x < 1.00002"],
    ["1e16 + x > 1e16", "x > 0"],
  ])("keeps the correct real domain for %s", (condition, answer) => {
    expect(shown(`solve(${condition}) =>`)).toBe(answer)
  })

  it("keeps the excluded point when a factor cancels", () => {
    expect(last("simplify((x^2 - 1)/(x - 1)) =>").notice).toContain("≠ 0")
  })

  it("distinguishes a small root from a nearby pole", () => {
    expect(last("solve((x-1e-10)/x = 0) =>").value).toBe(1e-10)
    expect(last("solve((x-1.00001)*(x-1.00002)/(x-1.00001) = 0) =>").value).toBe(1.00002)
    expect(failure("solve((x-1)^2/(x-1) = 0) =>")).toBeTruthy()
    expect(failure("solve((x^2-2)/(1e-10*x^2-2e-10) = 0) =>")).toBeTruthy()
  })

  it.each([
    ["solve((x-pi)*(x-3)/(x-pi)=0)", 3],
    ["solve((x-pi)*(x-3)/(x-pi)<=0)", "x ≤ 3"],
    ["solve((x-e)*(x-2)/(x-e)<=0)", "x ≤ 2"],
    ["a = pi\nsolve((x-a)*(x-3)/(x-a)=0)", 3],
    ["solve((x+pi)*(x-3)/(x+pi)<=0)", "x < −3.1416 or −3.1416 < x ≤ 3"],
  ])("keeps nonliteral poles excluded in %s", (source, expected) => {
    expect(last(source + " =>").value).toBe(expected)
  })

  it.each(["1 < x < 1.0000000000000002", "1 < x < 1.0000000000000001", "0.1 < x < 0.100000000000000001"])(
    "reports insufficient precision when the interval cannot be sampled: %s",
    (condition) => expect(failure(`solve(${condition}) =>`)).toMatch(/precision/i),
  )

  it("allows coincident bounds with equivalent values", () => {
    expect(shown("solve(1/3 <= x <= 2/6) =>")).toBe("x = 0.3333")
  })
})

describe("population and sample spread", () => {
  it("names which one it used", () => {
    expect(last("stdev([2, 4, 4, 4, 5, 5, 7, 9]) =>")).toMatchObject({ value: 2, notice: "population" })
    expect(last("stdevs([1, 2, 3, 4]) =>").value).toBeCloseTo(1.2909944, 6)
    expect(last("vars([1, 2, 3, 4]) =>").value).toBeCloseTo(5 / 3, 12)
  })
  it("rejects a second argument instead of ignoring it", () => {
    expect(failure("stdev([1, 2, 3], 1) =>")).toBeTruthy()
  })
})
