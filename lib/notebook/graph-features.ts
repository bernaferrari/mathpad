/**
 * Pure geometric feature detection for plotted function series:
 * roots (zero crossings), local extrema (parabolically refined), and
 * pairwise intersection points. No DOM or engine dependencies.
 */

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
  const s = Math.abs(r) >= 1000 || (Math.abs(r) < 0.001 && r !== 0) ? r.toPrecision(3) : String(Math.round(r * 1000) / 1000)
  return s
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
    for (let i = 0; i + 1 < n && i + 1 < pts.length; i++) {
      const y1 = pts[i], y2 = pts[i + 1]
      if (y1 === null || y2 === null || y1 === undefined || y2 === undefined) continue
      if (!Number.isFinite(y1) || !Number.isFinite(y2)) continue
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
    // extrema: interior sign change of the discrete slope, refined parabolically
    for (let i = 1; i + 1 < n && i + 1 < pts.length; i++) {
      const ym = pts[i - 1], y0 = pts[i], yp = pts[i + 1]
      if (ym === null || y0 === null || yp === null) continue
      if (![ym, y0, yp].every(Number.isFinite)) continue
      const isMin = y0! <= ym! && y0! <= yp! && (y0! < ym! || y0! < yp!)
      const isMax = y0! >= ym! && y0! >= yp! && (y0! > ym! || y0! > yp!)
      if (!isMin && !isMax) continue
      // parabolic refinement through the three samples
      const denom = ym! - 2 * y0! + yp!
      let xoff = 0, yv = y0!
      if (denom !== 0) {
        xoff = 0.5 * (ym! - yp!) / denom // in units of dx, relative to center sample
        if (Math.abs(xoff) > 1) xoff = 0
        else yv = y0! - (ym! - yp!) * xoff / 4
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
      const pa = series[a].points, pb = series[b].points
      const color = colorOf(series[a], a)
      for (let i = 0; i + 1 < n && i + 1 < pa.length && i + 1 < pb.length; i++) {
        const a1 = pa[i], a2 = pa[i + 1], b1 = pb[i], b2 = pb[i + 1]
        if ([a1, a2, b1, b2].some((v) => v === null || v === undefined || !Number.isFinite(v))) continue
        const d1 = (a1 as number) - (b1 as number)
        const d2 = (a2 as number) - (b2 as number)
        if (d1 === 0 && d2 === 0) continue
        if ((d1 < 0 && d2 > 0) || (d1 > 0 && d2 < 0)) {
          const t = d1 / (d1 - d2)
          const x = xAt(i) + t * dx
          const y = (a1 as number) + ((a2 as number) - (a1 as number)) * t
          features.push({ kind: "intersection", x, y, label: `Intersection: (${formatCoord(x)}, ${formatCoord(y)})`, color })
        } else if (d1 === 0 && d2 !== 0 && i > 0) {
          // exact hit on a sample — count it once (the strict crossing test misses it)
          const a0 = pa[i - 1], b0 = pb[i - 1]
          if (a0 !== null && b0 !== null && a0 !== undefined && b0 !== undefined &&
              Number.isFinite(a0) && Number.isFinite(b0) && (a0 as number) - (b0 as number) !== 0) {
            const x = xAt(i)
            features.push({ kind: "intersection", x, y: a1 as number, label: `Intersection: (${formatCoord(x)}, ${formatCoord(a1 as number)})`, color })
          }
        }
      }
    }
  }

  // dedupe nearby points (same kind within a small radius), then cap
  const tol = (xMax - xMin) / (n - 1) * 1.5
  const deduped: GraphFeature[] = []
  for (const f of features) {
    const dupe = deduped.some((g) => g.kind === f.kind && Math.abs(g.x - f.x) < tol && Math.abs(g.y - f.y) < Math.max(1e-9, tol))
    if (!dupe) deduped.push(f)
  }
  return deduped.slice(0, MAX_FEATURES)
}
