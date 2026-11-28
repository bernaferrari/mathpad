/**
 * Sparkline geometry types — zero runtime imports, so the editor can use
 * them without pulling the evaluator into the main browser bundle.
 */
export const SPARK_W = 64
export const SPARK_H = 20

export interface Sparkline {
  /** SVG path in a SPARK_W × SPARK_H box. */
  path: string
  /** y of the x-axis, when y = 0 is in view. */
  axisY: number | null
}
