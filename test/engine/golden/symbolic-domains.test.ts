import { describe, expect, it } from "vitest"
import { evaluateExpression } from "../../../lib/calculator"

describe("equation syntax", () => {
  it("does not round unquoted coefficients before finding roots", () => {
    const equation = "x^2 - 2*x + 0.9999999999999999 = 0"
    const expected = [0.99999999, 1.00000001]
    expect(evaluateExpression(`solve(${equation}, x)`).value).toEqual(expected)
    expect(evaluateExpression(`solve("${equation}", x)`).value).toEqual(expected)
  })

  it("treats an explicit target as a name, even when the notebook already assigned it", () => {
    for (const equation of ['"x^2 = 9"', "x^2 = 9"])
      for (const target of ['"x"', "x"])
        for (const scope of [{}, { x: 5 }])
          expect(evaluateExpression(`solve(${equation}, ${target})`, scope).value).toEqual([-3, 3])
    expect(evaluateExpression('solve("2x + 3 = 11", x)').value).toBe(4)
    expect(evaluateExpression('solve("x^3 = 2", x, 1)').value).toBeCloseTo(Math.cbrt(2))
  })
})

describe("real domains of inverse operations", () => {
  it.each([
    "0/(x-a)=1",
    "(a-a)/(x-a)=1",
    "(x-a)/0=2",
    "x=a/0",
    "0*(x-a)=2",
    "(x-a)^0=2",
    "1^(x-a)=2",
    "(x-a)^(-2)=-4",
    "(x-a)^(-2)=0",
    "(x-a)^(2/3)=-4",
    "sin(x-a)=2",
    "cos(x-a)=-2",
  ])("rejects invalid inversion of %s", (equation) => {
    expect(evaluateExpression(`solve("${equation}",x)`).type).toBe("error")
  })

  it("includes the conditions needed for division and negative powers", () => {
    expect(evaluateExpression("solve(x^2/x=a,x)").notice).toContain("x ≠ 0")
    expect(evaluateExpression("solve(a*x=b,x)").notice).toContain("a ≠ 0")
    expect(evaluateExpression("solve(a/x=b,x)").notice).toContain("a ≠ 0")
    expect(evaluateExpression("solve(a/x=b,x)").notice).toContain("b ≠ 0")
    expect(evaluateExpression("solve(x^(-2)=a,x)").notice).toContain("a > 0")
  })

  it("uses bound coefficients to check the domain without replacing the target", () => {
    expect(evaluateExpression("solve(b/(x-a)=1, x)", { b: 0 }).type).toBe("error")
    expect(evaluateExpression("solve((x-a)^n=4,x)", { n: -2, x: 1 }).value).toBe("0.5 + a, -0.5 + a")
  })

  it("shows the surviving negative branch when the positive path is invalid", () => {
    const result = evaluateExpression("solve((sqrt(x-a) + 1)^2=4,x)")
    expect(result.value).toBe("1 + a")
    const negative = evaluateExpression("solve((1 - sqrt(x-a))^2=4,x)")
    expect(negative.value).toBe("9 + a")
    expect(negative.steps?.some((step) => step.latex.includes("= -sqrt(4)"))).toBe(true)
  })

  it("returns every real branch and recovers the original value by substitution", () => {
    // For exponents p/q with q odd, |base| = n^q gives |result| = n^p.
    // Generate expected roots independently from that identity.
    for (const [p, q] of [
      [-4, 1],
      [-2, 1],
      [-1, 1],
      [2, 1],
      [2, 3],
      [-2, 3],
      [4, 3],
      [1, 3],
      [3, 1],
    ])
      for (const n of [1, 2, 3]) {
        const power = q === 1 ? String(p) : `${p}/${q}`
        const expression = `(x-a)^(${power})`
        const rhs = p < 0 ? `1/${n ** -p}` : String(n ** p)
        const result = evaluateExpression(`solve("${expression}=${rhs}",x)`)
        expect(result.type).toBe("string")
        for (const a of [-7, 0, 11]) {
          const roots = String(result.value)
            .split(", ")
            .map((solution) => {
              const x = evaluateExpression(solution, { a }).value
              expect(typeof x).toBe("number")
              expect(evaluateExpression(expression, { x, a }).value).toBeCloseTo(n ** p, 8)
              return Number(x)
            })
            .sort((x, y) => x - y)
          const expected = p % 2 === 0 ? [a - n ** q, a + n ** q] : [a + n ** q]
          expect(roots).toHaveLength(expected.length)
          expected.forEach((root, i) => expect(roots[i]).toBeCloseTo(root, 8))
        }
      }
  })
})
