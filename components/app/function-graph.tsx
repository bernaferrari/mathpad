"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Minus, Plus, RotateCcw } from "lucide-react"
import { evaluateExpression, type CustomFunctionDefinition } from "@/lib/calculator"
import { cleanNumber, formatNumber } from "@/lib/notebook/format"
import { Button } from "@/components/ui/button"

const W = 320
const H = 240
const SAMPLES = 240
const COLORS = ["var(--primary)", "oklch(0.62 0.17 30)", "oklch(0.6 0.14 160)", "oklch(0.58 0.16 320)"]

interface Series {
  name: string
  color: string
  points: (number | null)[]
}

function niceStep(span: number) {
  const raw = span / 6
  const mag = 10 ** Math.floor(Math.log10(raw))
  const n = raw / mag
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag
}

function ticks(min: number, max: number) {
  const step = niceStep(max - min)
  const out: number[] = []
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(cleanNumber(v))
  return out
}

/** Plots every one-input function defined in the notebook. */
export function FunctionGraph({
  functions,
  variables,
}: {
  functions: Record<string, CustomFunctionDefinition>
  variables: Record<string, unknown>
}) {
  const [center, setCenter] = useState(0)
  const [halfSpan, setHalfSpan] = useState(10)
  const [hoverX, setHoverX] = useState<number | null>(null)
  const drag = useRef<{ x: number; center: number } | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)

  // Native, non-passive wheel listener so zooming doesn't scroll the panel.
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      setHalfSpan((s) => Math.min(1e4, Math.max(0.01, s * (e.deltaY > 0 ? 1.15 : 0.87))))
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  })

  const xMin = center - halfSpan
  const xMax = center + halfSpan
  const plottable = Object.values(functions).filter((f) => f.params.length === 1).slice(0, 4)

  const series: Series[] = useMemo(() => {
    return plottable.map((fn, i) => {
      const points: (number | null)[] = []
      for (let s = 0; s <= SAMPLES; s++) {
        const x = xMin + ((xMax - xMin) * s) / SAMPLES
        const r = evaluateExpression(`${fn.name}(${x})`, variables, false, functions)
        points.push(typeof r.value === "number" && Number.isFinite(r.value) ? r.value : null)
      }
      return { name: fn.name, color: COLORS[i], points }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [functions, variables, xMin, xMax])

  const [yMin, yMax] = useMemo(() => {
    const ys = series.flatMap((s) => s.points.filter((p): p is number => p !== null)).sort((a, b) => a - b)
    if (ys.length === 0) return [-halfSpan * 0.75, halfSpan * 0.75]
    let lo = ys[Math.floor(ys.length * 0.03)]
    let hi = ys[Math.ceil(ys.length * 0.97) - 1]
    if (hi - lo < 1e-9) {
      lo -= 1
      hi += 1
    }
    const pad = (hi - lo) * 0.12
    return [Math.min(lo - pad, 0), Math.max(hi + pad, 0)]
  }, [series, halfSpan])

  const sx = (x: number) => ((x - xMin) / (xMax - xMin)) * W
  const sy = (y: number) => H - ((y - yMin) / (yMax - yMin)) * H

  const paths = series.map((s) => {
    let d = ""
    let pen = false
    s.points.forEach((y, idx) => {
      const x = xMin + ((xMax - xMin) * idx) / SAMPLES
      const prev = s.points[idx - 1]
      const jump = prev != null && y != null && Math.abs(sy(y) - sy(prev)) > H * 1.5
      if (y === null || jump || y < yMin - (yMax - yMin) * 4 || y > yMax + (yMax - yMin) * 4) {
        pen = false
        if (y === null) return
      }
      d += `${pen ? "L" : "M"}${sx(x).toFixed(1)},${sy(y).toFixed(1)}`
      pen = true
    })
    return { ...s, d }
  })

  if (plottable.length === 0) {
    return (
      <div className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
        <p className="font-medium text-foreground">Nothing to graph yet</p>
        <p className="mt-1">
          Define a function with one input and it appears here, e.g.{" "}
          <code className="font-mono text-foreground">f(x) = x^2 - 3</code>
        </p>
      </div>
    )
  }

  const toX = (clientX: number) => {
    const rect = svgRef.current!.getBoundingClientRect()
    return xMin + ((clientX - rect.left) / rect.width) * (xMax - xMin)
  }

  const hoverIdx =
    hoverX === null ? null : Math.round(((hoverX - xMin) / (xMax - xMin)) * SAMPLES)

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-xl border bg-paper">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="block w-full touch-none select-none"
          role="img"
          aria-label={`Graph of ${plottable.map((f) => f.name).join(", ")}`}
          onPointerDown={(e) => {
            drag.current = { x: e.clientX, center }
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => {
            if (drag.current) {
              const rect = svgRef.current!.getBoundingClientRect()
              const dx = ((e.clientX - drag.current.x) / rect.width) * (xMax - xMin)
              setCenter(drag.current.center - dx)
            } else {
              setHoverX(toX(e.clientX))
            }
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerLeave={() => setHoverX(null)}
        >
          {ticks(xMin, xMax).map((t) => (
            <line key={`x${t}`} x1={sx(t)} x2={sx(t)} y1={0} y2={H} stroke="var(--grid)" strokeWidth={1} />
          ))}
          {ticks(yMin, yMax).map((t) => (
            <line key={`y${t}`} x1={0} x2={W} y1={sy(t)} y2={sy(t)} stroke="var(--grid)" strokeWidth={1} />
          ))}
          <line x1={0} x2={W} y1={sy(0)} y2={sy(0)} stroke="var(--ink-soft)" strokeOpacity={0.5} />
          <line x1={sx(0)} x2={sx(0)} y1={0} y2={H} stroke="var(--ink-soft)" strokeOpacity={0.5} />
          {ticks(xMin, xMax)
            .filter((t) => t !== 0 && sx(t) > 14 && sx(t) < W - 14)
            .map((t) => (
              <text key={`tx${t}`} x={sx(t)} y={Math.min(H - 4, Math.max(12, sy(0) + 12))} fontSize={9} textAnchor="middle" fill="var(--ink-soft)">
                {formatNumber(t)}
              </text>
            ))}
          {ticks(yMin, yMax)
            .filter((t) => t !== 0 && sy(t) > 12 && sy(t) < H - 6)
            .map((t) => (
              <text key={`ty${t}`} x={Math.min(W - 4, Math.max(4, sx(0) + 4))} y={sy(t) - 3} fontSize={9} fill="var(--ink-soft)">
                {formatNumber(t)}
              </text>
            ))}
          {paths.map((p) => (
            <path key={p.name} d={p.d} fill="none" stroke={p.color} strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {hoverIdx !== null && hoverX !== null && (
            <g>
              <line x1={sx(hoverX)} x2={sx(hoverX)} y1={0} y2={H} stroke="var(--ink-soft)" strokeOpacity={0.35} strokeDasharray="3 3" />
              {series.map((s) => {
                const y = s.points[hoverIdx]
                return y == null || y < yMin || y > yMax ? null : (
                  <circle key={s.name} cx={sx(hoverX)} cy={sy(y)} r={4} fill={s.color} stroke="var(--paper)" strokeWidth={2} />
                )
              })}
            </g>
          )}
        </svg>
        <div className="absolute right-2 top-2 flex gap-1">
          <Button size="icon" variant="secondary" className="press size-7" aria-label="Zoom in" onClick={() => setHalfSpan((s) => Math.max(0.01, s / 2))}>
            <Plus className="size-3.5" />
          </Button>
          <Button size="icon" variant="secondary" className="press size-7" aria-label="Zoom out" onClick={() => setHalfSpan((s) => Math.min(1e4, s * 2))}>
            <Minus className="size-3.5" />
          </Button>
          <Button size="icon" variant="secondary" className="press size-7" aria-label="Reset view" onClick={() => { setCenter(0); setHalfSpan(10) }}>
            <RotateCcw className="size-3.5" />
          </Button>
        </div>
      </div>
      <ul className="space-y-1.5 text-sm">
        {series.map((s) => {
          const y = hoverIdx === null ? null : s.points[hoverIdx]
          const fn = functions[s.name.toLowerCase()] ?? functions[s.name]
          return (
            <li key={s.name} className="flex items-center gap-2 font-mono">
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
              <span className="truncate">
                {s.name}({fn?.params[0]}) = {fn?.body}
              </span>
              {hoverX !== null && y != null && (
                <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">
                  {s.name}({formatNumber(Number(hoverX.toFixed(2)))}) = {formatNumber(Number(y.toPrecision(4)))}
                </span>
              )}
            </li>
          )
        })}
      </ul>
      <p className="text-xs text-muted-foreground">Drag to move · scroll to zoom</p>
    </div>
  )
}
