import { expect, it } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { formatAnswer } from "../../lib/notebook/format"

const answer = (expression: string) => formatAnswer(expression, evaluateExpression(expression))

it("writes a solution the way it is written on paper", () => {
  expect(answer("solve(x^2 - 4 = 0, x)")).toBe("x = −2, x = 2")
  expect(answer('solve("2x + 3 = 11")')).toBe("x = 4")
  expect(answer("solve(v = u + a * t, t)")).toBe("t = (v - u) / a")
  expect(answer("solve(x^2 + 1 = 0, x)")).toBe("x = −i, x = i")
  expect(answer('solve("3x - 7 = 11", "x")')).toBe("x = 6")
})

it("marks each rounded root with ≈ instead of the whole answer", () => {
  expect(answer("solve(x^2 = 2, x)")).toBe("x ≈ −1.4142, x ≈ 1.4142")
  expect(answer('solve("x^3 - 5 = 0")')).toBe("x ≈ 1.71 · Numerical search may miss other roots")
})

it("keeps assignments and systems readable and leaves other lists alone", () => {
  expect(answer('roots = solve("x^2 - 9 = 0")')).toBe("x = −3, x = 3")
  expect(answer('solve(["x + y = 10", "x - y = 4"])')).toBe("x = 7, y = 3")
  expect(answer("[1, 2, 3]")).toBe("[1, 2, 3]")
})

it("never writes a message or an error as a root", () => {
  expect(answer("solve(sin(x) = 2, x)")).toBe("No real solutions")
  expect(answer("solve(x = x + 1, x)")).toBe("No solution — the two sides can never be equal")
  expect(answer("solve(x = x, x)")).toBe("Every value of x is a solution")
  expect(answer("solve(abs(x) = -1, x)")).not.toMatch(/^x =/)
})
