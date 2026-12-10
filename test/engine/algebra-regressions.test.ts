import { expect, it } from "vitest"
import { Algebra } from "../../lib/algebra"
import { parseDocument } from "../../lib/calculator"

it("simplifies explicit coefficient multiplication without creating constants", () => {
  expect(Algebra.simplify("2*x + 3*x").result).toBe("5.0x")
  expect(Algebra.solve("2*x + 10 = 20").result).toBe("x = 5")
})
it("does not round small coefficients to zero", () => {
  expect(Algebra.simplify("0.01x + 0.02x").result).toBe("0.03x")
  expect(Algebra.simplify("x + 0.001").result).toBe("1.0x + 0.001")
})
it("inverts inverse trig functions rather than returning a placeholder zero", () => {
  expect(Algebra.solve("asin(x) = 0.5").result).toBe("x = 0.4794")
})
it("reports an impossible real inverse instead of showing NaN", () => {
  expect(Algebra.solve("sin(x) = 2").result).toMatch(/No real solutions/)
})
it("uses the editor's top-to-bottom and compound assignment rules for plain documents", () => {
  const { variables } = parseDocument("f(t) = t * 2\nx = f(3)\nx += 4")
  expect(variables.x).toBe(10)
})
it("clears failed definitions in plain documents", () => {
  const { variables } = parseDocument("x = 1\nx = missing + 1")
  expect(variables.x).toBeUndefined()
})

it("solves systems with constants, repeated variables and terms on both sides", () => {
  expect(Algebra.solveSystem(["x + x + y + 2 = 12", "x - y = 5"]).result).toBe("x = 5, y = 0")
  expect(Algebra.solveSystem(["2*x + y = 10", "x = y + 5"]).result).toBe("x = 5, y = 0")
})
it("rejects nonlinear systems rather than discarding their exponents", () => {
  expect(Algebra.solveSystem(["x^2 + y = 10", "x - y = 5"]).result).toMatch(/only handle linear systems/)
})
it("rejects inverse-trig equations outside their principal output range", () => {
  expect(Algebra.solve("asin(x) = 2").result).toBe("No real solutions")
})
