import { expect, it } from "vitest"
import { evaluateExpression } from "@/lib/calculator"
import { isPlotPayload } from "@/lib/notebook/plot-types"

it("distinguishes sampled functions from explicit line data", () => {
  const sampled = evaluateExpression("plot(1/x, -1, 1)").value
  const line = evaluateExpression("plot([1,2], [10,20])").value
  if (!isPlotPayload(sampled) || !isPlotPayload(line)) throw new Error("Missing plot")
  expect(sampled.sampled).toBe(true)
  expect(sampled.data[100]).toEqual({ x: 0, y: null })
  expect(line.sampled).toBeFalsy()
  expect(line.data).toEqual([
    { x: 1, y: 10 },
    { x: 2, y: 20 },
  ])
})

it("reports a missing plot argument in notebook terms", () => {
  expect(evaluateExpression("plot()")).toMatchObject({
    type: "error",
    value: expect.stringMatching(/plot.*function.*list/i),
  })
})

it("samples both endpoints and the interior even when subtracting the bounds overflows", () => {
  const plot = evaluateExpression("plot(x, -1e308, 1e308)").value
  if (!isPlotPayload(plot)) throw new Error(String(plot))
  expect(plot.data[0]).toEqual({ x: -1e308, y: -1e308 })
  expect(plot.data[100]).toEqual({ x: 0, y: 0 })
  expect(plot.data.at(-1)).toEqual({ x: 1e308, y: 1e308 })
  expect(plot.data.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))).toBe(true)
})
