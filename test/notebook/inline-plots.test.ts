import { expect, it } from "vitest"
import { inlinePlotMarkup } from "@/components/editor/plot-widgets"
import { evaluateExpression } from "@/lib/calculator"
import { isPlotPayload } from "@/lib/notebook/plot-types"

function draw(source: string) {
  const { value } = evaluateExpression(source)
  if (!isPlotPayload(value)) throw new Error(String(value))
  return inlinePlotMarkup(value)
}

it("draws both points of a steep two-point line as one segment", () => {
  const svg = draw("plot([1,2], [10,20])")
  expect(svg.match(/<polyline/g)).toHaveLength(1)
  expect(svg).toMatch(/points="[^"]+ [^"]+"/)
})

it("breaks tangent at its poles without reporting false turning points or roots", () => {
  const svg = draw("plot(tan(x), -3, 3)")
  expect(svg.match(/<polyline/g)).toHaveLength(3)
  expect(svg).not.toMatch(/highest|lowest/)
  expect(svg.match(/zero at/g)).toHaveLength(1)
  expect(svg).toContain("zero at 0")
})

it("never interpolates a zero across a missing sample", () => {
  const svg = draw("plot(x^2 + 1/x, -10, 10)")
  expect(svg).toContain("zero at -1")
  expect(svg.match(/zero at/g)).toHaveLength(1)
})

it("keeps parametric branches separate even when only the horizontal coordinate jumps", () => {
  const svg = draw("parametric(tan(t), t, -3, 3)")
  expect(svg.match(/<polyline/g)).toHaveLength(3)
})

it("marks a tangency just once, with space in the tick row for its label", () => {
  const svg = draw("plot(x^2, -2, 2)")
  expect(svg.match(/np-plot-mark/g)).toHaveLength(1)
  expect(svg).toContain("min (0, 0)")
  expect(svg).not.toContain('x="244.0" y="212.0"')
})

it("distinguishes a near miss from an actual zero, including in the accessible label", () => {
  const svg = draw("plot(x^2 + 1e-9, -10, 10)")
  expect(svg).not.toContain("zero at")
  expect(svg).toContain("lowest 1e-9 at 0")
})

it("still marks the real endpoints and peak of the ball toss despite rounding noise", () => {
  const svg = draw("plot(20*x - 4.9*x^2, 0, 20/4.9)")
  expect(svg).toContain("highest 20.41 at 2.041")
  expect(svg).toContain("zero at 0")
  expect(svg).toContain("zero at 4.082")
})

it("keeps the curve and its labels finite for extreme vertical ranges", () => {
  const svg = draw("plot(1e308 * sin(x), -10, 10)")
  expect(svg).not.toMatch(/NaN|Infinity/)
  expect(svg).toContain("highest 1e+308")
})

it("uses the full plot width for both very large and very small horizontal ranges", () => {
  for (const bound of ["1e308", "1e-20"]) {
    const svg = draw(`plot(x, -${bound}, ${bound})`)
    expect(svg).not.toMatch(/NaN|Infinity/)
    expect(svg).toMatch(/points="44\.0,[^"]+ 444\.0,/)
    expect(svg).toContain("zero at 0")
  }
})
