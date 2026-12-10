import { expect, it } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { DataFrame } from "../../lib/dataframe"
import { loose } from "../support/loose"

it("keeps standard deviations and medians finite when the result is representable", () => {
  expect(evaluateExpression("stdev([1e308,1e308])").value).toBe(0)
  expect(loose(evaluateExpression("stdev([-1e200,1e200])").value) / 1e200).toBeCloseTo(1, 12)
  expect(loose(evaluateExpression("median([1e308,1e308])").value) / 1e308).toBeCloseTo(1, 12)
  expect(loose(evaluateExpression("stdev([-1e308,1e308])").value) / 1e308).toBeCloseTo(1, 12)
  expect(loose(evaluateExpression("stdev([-1e-200,1e-200])").value) / 1e-200).toBeCloseTo(1, 12)
  expect(loose(evaluateExpression("variance([-1e150,1e150])").value) / 1e300).toBeCloseTo(1, 12)
})

it("calculates dataframe statistics without overflowing intermediate sums", () => {
  const frame = new DataFrame([
    { category: "a", amount: 1e308 },
    { category: "a", amount: 1e308 },
  ])
  const stats = frame.describe().amount
  expect(stats.mean / 1e308).toBeCloseTo(1, 12)
  expect(stats.median / 1e308).toBeCloseTo(1, 12)
  expect(stats.std).toBe(0)
  expect(loose(frame.groupBy("category").agg({ amount: "mean" }).data[0].amount_mean) / 1e308).toBeCloseTo(1, 12)
  const cancelled = new DataFrame([
    { g: "a", v: 1e308 },
    { g: "a", v: 1e308 },
    { g: "a", v: -1e308 },
  ])
  expect(loose(cancelled.groupBy("g").agg({ v: "sum" }).data[0].v_sum) / 1e308).toBeCloseTo(1, 12)
})

it("centers deviations before rounding a large mean", () => {
  expect(evaluateExpression("stdev([1e16, 1e16+2])").value).toBeCloseTo(1, 12)
  expect(evaluateExpression("variance([1e16, 1e16+2])").value).toBeCloseTo(1, 12)
  expect(new DataFrame([{ v: 1e16 }, { v: 1e16 + 2 }]).describe().v.std).toBeCloseTo(1, 12)
})

it("keeps correlation and regression accurate across large offsets and scales", () => {
  const fit = evaluateExpression("linreg(x,y)", { x: [1e16, 1e16 + 2], y: [1, 2] })
  expect(fit.type, String(fit.value)).not.toBe("error")
  expect(loose(fit.value).slope).toBeCloseTo(0.5, 12)
  expect(loose(fit.value).r2).toBeCloseTo(1, 12)
  expect(loose(fit.value).predict(1e16 + 2)).toBeCloseTo(2, 12)
  expect(evaluateExpression("corr([1e200,2e200],[1e200,2e200])").value).toBeCloseTo(1, 12)
  expect(evaluateExpression("corr([-1e308,1e308],[-1e308,1e308])").value).toBeCloseTo(1, 12)
  const wide = evaluateExpression("linreg([-1e308,1e308],[-1e308,1e308])")
  expect(wide.type, String(wide.value)).not.toBe("error")
  expect(loose(wide.value).slope).toBeCloseTo(1, 12)
  expect(loose(wide.value).intercept).toBeCloseTo(0, 12)
  expect(evaluateExpression("corr([1,2],[2,1])").value).toBeCloseTo(-1, 12)
  expect(evaluateExpression("corr([1,1],[1,2])").type).toBe("error")
  expect(evaluateExpression("linreg([1,1],[1,2])").type).toBe("error")
  const constant = evaluateExpression("linreg([1,2],[3,3])")
  expect(loose(constant.value).slope).toBe(0)
  expect(loose(constant.value).predict(20)).toBe(3)
  expect(loose(constant.value).r2).toBe(1)
})

it("preserves the order of equal-key rows when sorting", () => {
  const rows = [
    { key: 1, id: "a" },
    { key: 1, id: "b" },
    { key: 0, id: "c" },
  ]
  expect(loose(evaluateExpression('sort(rows,"key")', { rows }).value).map((row: { id: string }) => row.id)).toEqual([
    "c",
    "a",
    "b",
  ])
})
