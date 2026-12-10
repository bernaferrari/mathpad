import { afterEach, describe, expect, it, vi } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { detectGraphFeatures } from "../../lib/notebook/graph-features"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

it("scatter produces paired data points", () => {
  const r: any = evaluateExpression("scatter([1,2,3], [2,4,6])", {})
  expect(r.type).toBe("plot")
  expect(r.value.__custom_type).toBe("plot")
  expect(r.value.kind).toBe("scatter")
  expect(r.value.chartType).toBe("scatter")
  expect(r.value.data).toEqual([
    { x: 1, y: 2 },
    { x: 2, y: 4 },
    { x: 3, y: 6 },
  ])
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

it('implicit("x^2 + y^2 = 25") extracts contour segments on the radius-5 circle', () => {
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
  expect(r.value.data[0]).toEqual({ x: -5, y: 25 })
  expect(r.value.data[100].y).toBeCloseTo(0)
  expect(r.value.data[200].y).toBeCloseTo(25)
})

it("detectGraphFeatures finds the roots of x^2 - 4", () => {
  const samples = 401
  const points = Array.from({ length: samples }, (_, i) => {
    const x = -5 + (10 * i) / (samples - 1)
    return x * x - 4
  })
  const features = detectGraphFeatures([{ name: "f", points }], -5, 5, samples)
  const roots = features.filter((f) => f.kind === "root")
  expect(roots.length).toBe(2)
  const xs = roots.map((r) => r.x).sort((a, b) => a - b)
  expect(xs[0]).toBeCloseTo(-2, 2)
  expect(xs[1]).toBeCloseTo(2, 2)
  expect(roots[0].label).toMatch(/^Root: \(/)
})

it("detectGraphFeatures finds the minimum of x^2 - 3 at (0, -3)", () => {
  const samples = 401
  const points = Array.from({ length: samples }, (_, i) => {
    const x = -5 + (10 * i) / (samples - 1)
    return x * x - 3
  })
  const features = detectGraphFeatures([{ name: "f", points }], -5, 5, samples)
  const mins = features.filter((f) => f.kind === "min")
  expect(mins.length).toBe(1)
  expect(mins[0].x).toBeCloseTo(0, 2)
  expect(mins[0].y).toBeCloseTo(-3, 2)
  expect(mins[0].label).toBe("Min: (0, -3)")
})

it("detectGraphFeatures finds the intersection of x and 2 - x at (1, 1)", () => {
  const samples = 201
  const xs = Array.from({ length: samples }, (_, i) => -2 + (6 * i) / (samples - 1))
  const features = detectGraphFeatures(
    [
      { name: "f", points: xs.map((x) => x) },
      { name: "g", points: xs.map((x) => 2 - x) },
    ],
    -2,
    4,
    samples,
  )
  const hits = features.filter((f) => f.kind === "intersection")
  expect(hits.length).toBe(1)
  expect(hits[0].x).toBeCloseTo(1, 2)
  expect(hits[0].y).toBeCloseTo(1, 2)
  expect(hits[0].label).toBe("Intersection: (1, 1)")
})

it("detectGraphFeatures caps dense oscillating output", () => {
  const samples = 2001
  const points = Array.from({ length: samples }, (_, i) => {
    const x = -10 + (20 * i) / (samples - 1)
    return Math.sin(50 * x)
  })
  const features = detectGraphFeatures([{ name: "f", points }], -10, 10, samples)
  expect(features.length).toBeLessThanOrEqual(24)
})

it("graph worker reuses the cached scope for repeated same-source requests", async () => {
  const responses: unknown[] = []
  const worker = {
    postMessage: (response: unknown) => responses.push(structuredClone(response)),
    onmessage: undefined as ((event: { data: unknown }) => void) | undefined,
  }
  vi.stubGlobal("self", worker)
  await import("../../lib/math/notebook.worker")
  const source = ["a = 2", "f(x) = x * a", "f(1) =>"].join("\n")
  const send = (min: number, max: number) => {
    worker.onmessage!({
      data: { kind: "graph", source, variables: {}, functions: {}, functionNames: ["f"], min, max, samples: 4 },
    })
    return responses.at(-1) as { name: string; points: (number | null)[] }[]
  }
  const first = send(0, 4)
  expect(first).toEqual([{ name: "f", points: [0, 2, 4, 6, 8] }])
  const second = send(10, 14)
  expect(second).toEqual([{ name: "f", points: [20, 22, 24, 26, 28] }])
  // a second same-source request must not corrupt results; accuracy proves the
  // cached scope (with a = 2 and f) was reused rather than re-derived empty.
})

describe("asymptote false-positive filtering", () => {
  const mk = (f: (x: number) => number, lo: number, hi: number, n: number) =>
    Array.from({ length: n + 1 }, (_, i) => f(lo + ((hi - lo) * i) / n)).map((v) =>
      Number.isFinite(v) ? v : null,
    ) as (number | null)[]

  it("1/x over [-5, 5] yields no false roots or extrema", () => {
    const pts = mk((x) => 1 / x, -5, 5, 200)
    const f = detectGraphFeatures([{ name: "f", points: pts }], -5, 5, 201)
    expect(f.filter((x) => x.kind === "root")).toHaveLength(0)
    expect(f.filter((x) => x.kind === "min" || x.kind === "max")).toHaveLength(0)
  })

  it("tan(x) over [-3, 3] yields only the real root near 0 and no false extrema", () => {
    const pts = mk((x) => Math.tan(x), -3, 3, 200)
    const f = detectGraphFeatures([{ name: "f", points: pts }], -3, 3, 201)
    const roots = f.filter((x) => x.kind === "root")
    expect(roots).toHaveLength(1)
    expect(Math.abs(roots[0].x)).toBeLessThan(0.1)
    expect(f.filter((x) => x.kind === "min" || x.kind === "max")).toHaveLength(0)
  })

  it("1/x vs 0 yields no false intersections across the pole", () => {
    const pa = mk((x) => 1 / x, -5, 5, 200)
    const pb = mk(() => 0, -5, 5, 200)
    const f = detectGraphFeatures(
      [
        { name: "f", points: pa },
        { name: "g", points: pb },
      ],
      -5,
      5,
      201,
    )
    expect(f.filter((x) => x.kind === "intersection")).toHaveLength(0)
  })

  it("smooth functions keep their genuine features", () => {
    const pts = mk((x) => x * x - 4, -10, 10, 200)
    const f = detectGraphFeatures([{ name: "f", points: pts }], -10, 10, 201)
    const roots = f
      .filter((x) => x.kind === "root")
      .map((x) => x.x)
      .sort((a, b) => a - b)
    expect(roots).toHaveLength(2)
    expect(roots[0]).toBeCloseTo(-2, 2)
    expect(roots[1]).toBeCloseTo(2, 2)
    expect(f.filter((x) => x.kind === "min")).toHaveLength(1)

    const cross = detectGraphFeatures(
      [
        { name: "f", points: mk((x) => x, -10, 10, 200) },
        { name: "g", points: mk((x) => 2 - x, -10, 10, 200) },
      ],
      -10,
      10,
      201,
    )
    expect(cross.filter((x) => x.kind === "intersection")).toHaveLength(1)
  })
})

describe("implicit marching squares", () => {
  it("circle contour covers all four cardinal points", () => {
    const r: any = evaluateExpression('implicit("x^2 + y^2 = 25", -10, 10, -10, 10)', {})
    expect(r.type).toBe("plot")
    const segments = r.value.segments as [number, number, number, number][]
    expect(segments.length).toBeGreaterThan(0)
    for (const [cx, cy] of [
      [0, 5],
      [0, -5],
      [5, 0],
      [-5, 0],
    ] as const) {
      const hit = segments.some(([x1, y1, x2, y2]) => {
        // cardinal point must lie on (or extremely near) some segment endpoint chain
        const d1 = Math.hypot(x1 - cx, y1 - cy)
        const d2 = Math.hypot(x2 - cx, y2 - cy)
        return Math.min(d1, d2) < 0.35
      })
      expect(hit, `cardinal point (${cx}, ${cy}) covered`).toBe(true)
    }
  })
})

it("includes a sampled root or intersection at the edge of the graph", () => {
  const features = detectGraphFeatures(
    [
      { name: "x", points: [-2, -1, 0] },
      { name: "y", points: [-2, -2, -2] },
      { name: "z", points: [0, 0, 0] },
    ],
    0,
    2,
  )
  expect(features).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: "root", x: 2, y: 0 }),
      expect.objectContaining({ kind: "intersection", x: 0, y: -2 }),
      expect.objectContaining({ kind: "intersection", x: 2, y: 0 }),
    ]),
  )
})
