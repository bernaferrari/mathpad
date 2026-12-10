import { expect, it } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { oddRootPower } from "../../lib/math/operations"
import { formatAnswer } from "../../lib/notebook/format"

const answer = (expression: string) => formatAnswer(expression, evaluateExpression(expression))

it("takes the real root for odd roots of negative numbers, as on paper", () => {
  expect(answer("(-8)^(1/3)")).toBe("−2")
  expect(answer("(-8)^(2/3)")).toBe("4")
  expect(answer("(-8)^(-1/3)")).toBe("−0.5")
  expect(answer("(-32)^(1/5)")).toBe("−2")
  expect(answer("(-1/8)^(1/3)")).toBe("−0.5")
  expect(answer("(-2)^(1/3)")).toBe("−1.2599")
  expect(answer("(-8.5)^(1/3)")).toBe("−2.0408")
})

it("keeps even roots of negative numbers complex", () => {
  expect(answer("(-4)^(1/2)")).toBe("2i")
  expect(answer("(-8)^0.5")).toBe("2.8284i")
  expect(answer("sqrt(-4)")).toBe("2i")
})

it("only treats small odd denominators as roots", () => {
  expect(oddRootPower(1 / 3)).toEqual({ numerator: 1, denominator: 3 })
  expect(oddRootPower(2 / 6)).toEqual({ numerator: 1, denominator: 3 })
  expect(oddRootPower(-4 / 5)).toEqual({ numerator: -4, denominator: 5 })
  expect(oddRootPower(0.5)).toBeUndefined()
  expect(oddRootPower(0.333)).toBeUndefined()
  expect(oddRootPower(Math.PI)).toBeUndefined()
})
