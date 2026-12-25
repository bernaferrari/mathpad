/**
 * Shape of a plot result produced by the plot/scatter/parametric/polar/implicit
 * builtins. Zero runtime imports — safe for the client bundle.
 */
export interface PlotPayload {
  __custom_type: "plot"
  kind?: "scatter" | "line" | "parametric" | "polar" | "implicit"
  /** Uniform samples of a function of x, as opposed to a list of observations. */
  sampled?: boolean
  data: { x: number; y: number | null }[]
  segments?: [number, number, number, number][]
  bounds?: [number, number, number, number]
  xKey?: string
  yKeys?: string[]
  chartType?: string
  label?: string
}

export function isPlotPayload(value: unknown): value is PlotPayload {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as Record<string, unknown>).__custom_type === "plot" &&
    Array.isArray((value as PlotPayload).data)
  )
}
