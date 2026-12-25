/**
 * Pure geometric feature detection for plotted function series:
 * roots (zero crossings), local extrema (parabolically refined), and
 * pairwise intersection points. No DOM or engine dependencies.
 */

import type { PlotPayload } from "./plot-types"

export interface GraphFeature {
  kind: "root" | "min" | "max" | "intersection"
  x: number
  y: number
  label: string
  color: string
}

export interface FeatureSeries {
  name: string
  points: (number | null)[]
  color?: string
}

const SERIES_COLORS = ["#2563eb", "#dc2626", "#059669", "#7c3aed", "#d97706", "#0891b2"]
const MAX_FEATURES = 24

function formatCoord(v: number): string {
  if (!Number.isFinite(v)) return "0"
  const r = Math.abs(v) < 1e-10 ? 0 : v
  const s =
    Math.abs(r) >= 1000 || (Math.abs(r) < 0.001 && r !== 0) ? r.toPrecision(3) : String(Math.round(r * 1000) / 1000)
  return s
}

/** Robust 5th–95th percentile span of the finite samples — resistant to poles. */
function trimmedSpan(pts: (number | null)[]): number {
  const finite = pts.filter((v): v is number => v !== null && Number.isFinite(v)).sort((a, b) => a - b)
  if (finite.length < 4) return 0
  const lo = finite[Math.floor(finite.length * 0.05)]
  const hi = finite[Math.min(finite.length - 1, Math.ceil(finite.length * 0.95) - 1)]
  return hi - lo
}

/**
 * Is the segment (pts[i], pts[i + 1]) a vertical asymptote or jump discontinuity
 * rather than a genuine steep slope? Two signatures: the exact odd-pole geometry
 * (adjacent slopes opposite to the jump and much smaller), or a single segment
 * spanning nearly the whole trimmed range with no comparable adjacent slope.
 */
export function makeJumpCheck(pts: (number | null)[]): (i: number) => boolean {
  const span = trimmedSpan(pts)
  // Median segment magnitude: the slope scale of the bulk of the series, immune
  // to the few huge segments near a pole. Near an odd pole even the segments
  // adjacent to the jump are abnormally steep, so comparing the jump against
  // its immediate neighbors under-measures — comparing against the median does not.
  const deltas: number[] = []
  for (let k = 0; k + 1 < pts.length; k++) {
    const a = pts[k],
      b = pts[k + 1]
    if (a !== null && b !== null && Number.isFinite(a) && Number.isFinite(b))
      deltas.push(Math.abs((b as number) - (a as number)))
  }
  deltas.sort((a, b) => a - b)
  const medianDelta = deltas.length ? deltas[Math.floor(deltas.length / 2)] : 0
  return (i: number): boolean => {
    const y1 = pts[i],
      y2 = pts[i + 1]
    if (y1 === null || y2 === null || y1 === undefined || y2 === undefined) return false
    if (!Number.isFinite(y1) || !Number.isFinite(y2)) return false
    const jump = y2 - y1
    const absJump = Math.abs(jump)
    if (absJump === 0) return false
    const pv = i > 0 ? pts[i - 1] : null
    const nv = i + 2 < pts.length ? pts[i + 2] : null
    const dPrev = pv !== null && pv !== undefined && Number.isFinite(pv) ? y1 - (pv as number) : null
    const dNext = nv !== null && nv !== undefined && Number.isFinite(nv) ? (nv as number) - y2 : null
    if (
      dPrev !== null &&
      dNext !== null &&
      dPrev * jump < 0 &&
      dNext * jump < 0 &&
      absJump > 3 * Math.max(Math.abs(dPrev), Math.abs(dNext), 1e-12)
    )
      return true
    if (
      span > 0 &&
      absJump > 0.85 * span &&
      (dPrev === null || absJump > 6 * Math.abs(dPrev)) &&
      (dNext === null || absJump > 6 * Math.abs(dNext))
    )
      return true
    // Odd-pole sign geometry (both neighbors slope against the jump) with the
    // jump dwarfing the series' typical segment: tan(x)-style poles whose
    // neighbor segments are themselves pole-steep.
    if (
      dPrev !== null &&
      dNext !== null &&
      dPrev * jump < 0 &&
      dNext * jump < 0 &&
      medianDelta > 0 &&
      absJump > 4 * medianDelta
    )
      return true
    return false
  }
}

/** Keep drawing and feature detection on the same side of each gap or pole.
 * A steep change in supplied data is still a real connection between observations. */
export function plotRuns(plot: PlotPayload) {
  const freeCurve = plot.kind === "parametric" || plot.kind === "polar"
  const jumpY = plot.sampled || freeCurve ? makeJumpCheck(plot.data.map((p) => p.y)) : undefined
  const jumpX = freeCurve ? makeJumpCheck(plot.data.map((p) => (p.y === null ? null : p.x))) : undefined
  const runs: { x: number; y: number }[][] = []
  let run: { x: number; y: number }[] = []
  plot.data.forEach(({ x, y }, i) => {
    if (y === null || !Number.isFinite(x) || !Number.isFinite(y)) {
      run = []
      return
    }
    if (i > 0 && (jumpY?.(i - 1) || jumpX?.(i - 1))) run = []
    if (!run.length) runs.push(run)
    run.push({ x, y })
  })
  return runs
}

/**
 * Detect roots, extrema, and intersections for one or more uniformly-sampled
 * series over [xMin, xMax]. points.length should equal samples; null entries
 * are gaps (asymptotes, undefined regions) and break all detection runs.
 */
export function detectGraphFeatures(
  series: FeatureSeries[],
  xMin: number,
  xMax: number,
  samples?: number,
): GraphFeature[] {
  const features: GraphFeature[] = []
  if (!series.length || xMax <= xMin) return features
  for (const s of series) {
    if (!samples) samples = s.points.length
  }
  const n = samples ?? series[0].points.length
  if (n < 3) return features
  const dx = (xMax - xMin) / (n - 1)
  const xAt = (i: number) => xMin + i * dx

  const colorOf = (s: FeatureSeries, idx: number) => s.color ?? SERIES_COLORS[idx % SERIES_COLORS.length]

  // Roots + extrema per series
  series.forEach((s, si) => {
    const pts = s.points
    const color = colorOf(s, si)
    const isJump = makeJumpCheck(pts)
    for (let i = 0; i + 1 < n && i + 1 < pts.length; i++) {
      const y1 = pts[i],
        y2 = pts[i + 1]
      if (y1 === null || y2 === null || y1 === undefined || y2 === undefined) continue
      if (!Number.isFinite(y1) || !Number.isFinite(y2)) continue
      if (isJump(i)) continue
      // root: sign change or exact touch
      if ((y1 < 0 && y2 > 0) || (y1 > 0 && y2 < 0)) {
        const t = y1 / (y1 - y2)
        const x = xAt(i) + t * dx
        features.push({ kind: "root", x, y: 0, label: `Root: (${formatCoord(x)}, 0)`, color })
      } else if (y1 === 0 && (i === 0 || pts[i - 1] === null || pts[i - 1] !== 0)) {
        // exact hit — only count when the neighbours don't also vanish
        const prev = i > 0 ? pts[i - 1] : null
        const next = pts[i + 1]
        if ((prev === null || prev !== 0) && next !== 0)
          features.push({ kind: "root", x: xAt(i), y: 0, label: `Root: (${formatCoord(xAt(i))}, 0)`, color })
      }
    }
    const last = Math.min(n, pts.length) - 1
    const before = pts[last - 1]
    if (
      last === n - 1 &&
      pts[last] === 0 &&
      typeof before === "number" &&
      Number.isFinite(before) &&
      before !== 0 &&
      !isJump(last - 1)
    ) {
      const x = xAt(last)
      features.push({ kind: "root", x, y: 0, label: `Root: (${formatCoord(x)}, 0)`, color })
    }
    // extrema: interior sign change of the discrete slope, refined parabolically
    for (let i = 1; i + 1 < n && i + 1 < pts.length; i++) {
      const ym = pts[i - 1],
        y0 = pts[i],
        yp = pts[i + 1]
      if (ym === null || y0 === null || yp === null) continue
      if (![ym, y0, yp].every(Number.isFinite)) continue
      if (isJump(i - 1) || isJump(i)) continue
      const isMin = y0! <= ym! && y0! <= yp! && (y0! < ym! || y0! < yp!)
      const isMax = y0! >= ym! && y0! >= yp! && (y0! > ym! || y0! > yp!)
      if (!isMin && !isMax) continue
      // parabolic refinement through the three samples
      const denom = ym! - 2 * y0! + yp!
      let xoff = 0,
        yv = y0!
      if (denom !== 0) {
        xoff = (0.5 * (ym! - yp!)) / denom // in units of dx, relative to center sample
        if (Math.abs(xoff) > 1) xoff = 0
        else yv = y0! - ((ym! - yp!) * xoff) / 4
      }
      const x = xAt(i) + xoff * dx
      const kind = isMin ? "min" : "max"
      const cap = isMin ? "Min" : "Max"
      features.push({ kind, x, y: yv, label: `${cap}: (${formatCoord(x)}, ${formatCoord(yv)})`, color })
    }
  })

  // intersections between series pairs
  for (let a = 0; a < series.length; a++) {
    for (let b = a + 1; b < series.length; b++) {
      const pa = series[a].points,
        pb = series[b].points
      const color = colorOf(series[a], a)
      const jumpA = makeJumpCheck(pa),
        jumpB = makeJumpCheck(pb)
      for (let i = 0; i + 1 < n && i + 1 < pa.length && i + 1 < pb.length; i++) {
        const a1 = pa[i],
          a2 = pa[i + 1],
          b1 = pb[i],
          b2 = pb[i + 1]
        if ([a1, a2, b1, b2].some((v) => v === null || v === undefined || !Number.isFinite(v))) continue
        if (jumpA(i) || jumpB(i)) continue
        const d1 = (a1 as number) - (b1 as number)
        const d2 = (a2 as number) - (b2 as number)
        if (d1 === 0 && d2 === 0) continue
        if ((d1 < 0 && d2 > 0) || (d1 > 0 && d2 < 0)) {
          const t = d1 / (d1 - d2)
          const x = xAt(i) + t * dx
          const y = (a1 as number) + ((a2 as number) - (a1 as number)) * t
          features.push({
            kind: "intersection",
            x,
            y,
            label: `Intersection: (${formatCoord(x)}, ${formatCoord(y)})`,
            color,
          })
        } else if (d1 === 0 && d2 !== 0 && i === 0) {
          features.push({
            kind: "intersection",
            x: xMin,
            y: a1 as number,
            label: `Intersection: (${formatCoord(xMin)}, ${formatCoord(a1 as number)})`,
            color,
          })
        } else if (d2 === 0 && d1 !== 0 && i + 2 === n) {
          features.push({
            kind: "intersection",
            x: xMax,
            y: a2 as number,
            label: `Intersection: (${formatCoord(xMax)}, ${formatCoord(a2 as number)})`,
            color,
          })
        } else if (d1 === 0 && d2 !== 0) {
          // exact hit on a sample — count it once (the strict crossing test misses it)
          const a0 = pa[i - 1],
            b0 = pb[i - 1]
          if (
            a0 !== null &&
            b0 !== null &&
            a0 !== undefined &&
            b0 !== undefined &&
            Number.isFinite(a0) &&
            Number.isFinite(b0) &&
            (a0 as number) - (b0 as number) !== 0
          ) {
            const x = xAt(i)
            features.push({
              kind: "intersection",
              x,
              y: a1 as number,
              label: `Intersection: (${formatCoord(x)}, ${formatCoord(a1 as number)})`,
              color,
            })
          }
        }
      }
    }
  }

  // dedupe nearby points (same kind within a small radius), then cap
  const tol = ((xMax - xMin) / (n - 1)) * 1.5
  const deduped: GraphFeature[] = []
  for (const f of features) {
    const dupe = deduped.some(
      (g) => g.kind === f.kind && Math.abs(g.x - f.x) < tol && Math.abs(g.y - f.y) < Math.max(1e-9, tol),
    )
    if (!dupe) deduped.push(f)
  }
  return deduped.slice(0, MAX_FEATURES)
}
