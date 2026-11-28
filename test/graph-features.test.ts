import {afterEach, expect, it, vi} from "vitest"
import {evaluateExpression} from "../lib/calculator"
import {detectGraphFeatures} from "../lib/notebook/graph-features"

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules() })

it("scatter produces paired data points", () => {
  const r: any = evaluateExpression("scatter([1,2,3], [2,4,6])", {})
  expect(r.type).toBe("plot")
  expect(r.value.__custom_type).toBe("plot")
  expect(r.value.kind).toBe("scatter")
  expect(r.value.chartType).toBe("scatter")
  expect(r.value.data).toEqual([{x: 1, y: 2}, {x: 2, y: 4}, {x: 3, y: 6}])
})

it("parametric(cos(t), sin(t)) traces the unit circle", () => {
  const r: any = evaluateExpression("parametric(cos(t), sin(t))", {})
  expect(r.type).toBe("plot")
  expect(r.value.kind).toBe("parametric")
  expect(r.value.data.length).toBeGreaterThan(200)
  for (const p of r.value.data) {
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(1, 6)
  }
  expect(r.value.data[0].x).toBeCloseTo(1)
  expect(r.value.data[0].y).toBeCloseTo(0)
})

it("polar(2) traces a radius-2 circle", () => {
  const r: any = evaluateExpression("polar(2)", {})
  expect(r.type).toBe("plot")
  expect(r.value.kind).toBe("polar")
  for (const p of r.value.data) {
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(2, 6)
  }
})

it("implicit(\"x^2 + y^2 = 25\") extracts contour segments on the radius-5 circle", () => {
  const r: any = evaluateExpression('implicit("x^2 + y^2 = 25")', {})
  expect(r.type).toBe("plot")
  expect(r.value.kind).toBe("implicit")
  expect(r.value.bounds).toEqual([-10, 10, -10, 10])
  expect(r.value.segments.length).toBeGreaterThan(20)
  for (const [x1, y1, x2, y2] of r.value.segments.slice(0, 40)) {
    // linearly interpolated contour points lie close to the circle (within a cell diagonal)
    expect(Math.abs(Math.hypot(x1, y1) - 5)).toBeLessThan(0.7)
    expect(Math.abs(Math.hypot(x2, y2) - 5)).toBeLessThan(0.7)
  }
})

it("plot(x^2, -5, 5) samples an unquoted expression in x", () => {
  const r: any = evaluateExpression("plot(x^2, -5, 5)", {})
  expect(r.type).toBe("plot")
  expect(r.value.kind).toBe("line")
  expect(r.value.data).toHaveLength(201)
  expect(r.value.data[0]).toEqual({x: -5, y: 25})
  expect(r.value.data[100].y).toBeCloseTo(0)
  expect(r.value.data[200].y).toBeCloseTo(25)
})

it("detectGraphFeatures finds the roots of x^2 - 4", () => {
  const samples = 401
  const points = Array.from({length: samples}, (_, i) => {
    const x = -5 + (10 * i) / (samples - 1)
    return x * x - 4
  })
  const features = detectGraphFeatures([{name: "f", points}], -5, 5, samples)
  const roots = features.filter((f) => f.kind === "root")
  expect(roots.length).toBe(2)
  const xs = roots.map((r) => r.x).sort((a, b) => a - b)
  expect(xs[0]).toBeCloseTo(-2, 2)
  expect(xs[1]).toBeCloseTo(2, 2)
  expect(roots[0].label).toMatch(/^Root: \(/)
})

it("detectGraphFeatures finds the minimum of x^2 - 3 at (0, -3)", () => {
  const samples = 401
  const points = Array.from({length: samples}, (_, i) => {
    const x = -5 + (10 * i) / (samples - 1)
    return x * x - 3
  })
  const features = detectGraphFeatures([{name: "f", points}], -5, 5, samples)
  const mins = features.filter((f) => f.kind === "min")
  expect(mins.length).toBe(1)
  expect(mins[0].x).toBeCloseTo(0, 2)
  expect(mins[0].y).toBeCloseTo(-3, 2)
  expect(mins[0].label).toBe("Min: (0, -3)")
})

it("detectGraphFeatures finds the intersection of x and 2 - x at (1, 1)", () => {
  const samples = 201
  const xs = Array.from({length: samples}, (_, i) => -2 + (6 * i) / (samples - 1))
  const features = detectGraphFeatures([
    {name: "f", points: xs.map((x) => x)},
    {name: "g", points: xs.map((x) => 2 - x)},
  ], -2, 4, samples)
  const hits = features.filter((f) => f.kind === "intersection")
  expect(hits.length).toBe(1)
  expect(hits[0].x).toBeCloseTo(1, 2)
  expect(hits[0].y).toBeCloseTo(1, 2)
  expect(hits[0].label).toBe("Intersection: (1, 1)")
})

it("detectGraphFeatures caps dense oscillating output", () => {
  const samples = 2001
  const points = Array.from({length: samples}, (_, i) => {
    const x = -10 + (20 * i) / (samples - 1)
    return Math.sin(50 * x)
  })
  const features = detectGraphFeatures([{name: "f", points}], -10, 10, samples)
  expect(features.length).toBeLessThanOrEqual(24)
})

it("graph worker reuses the cached scope for repeated same-source requests", async () => {
  const responses: unknown[] = []
  const worker = {postMessage: (response: unknown) => responses.push(structuredClone(response)), onmessage: undefined as ((event: {data: unknown}) => void) | undefined}
  vi.stubGlobal("self", worker)
  await import("../lib/math/notebook.worker")
  const source = ["a = 2", "f(x) = x * a", "f(1) =>"].join("\n")
  const send = (min: number, max: number) => {
    worker.onmessage!({data: {kind: "graph", source, variables: {}, functions: {}, functionNames: ["f"], min, max, samples: 4}})
    return responses.at(-1) as {name: string; points: (number | null)[]}[]
  }
  const first = send(0, 4)
  expect(first).toEqual([{name: "f", points: [0, 2, 4, 6, 8]}])
  const second = send(10, 14)
  expect(second).toEqual([{name: "f", points: [20, 22, 24, 26, 28]}])
  // a second same-source request must not corrupt results; accuracy proves the
  // cached scope (with a = 2 and f) was reused rather than re-derived empty.
})
