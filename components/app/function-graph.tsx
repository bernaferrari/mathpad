"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { ArrowLeft, ArrowRight, Minus, Plus, RotateCcw } from "lucide-react"
import type { CustomFunctionDefinition } from "@/lib/calculator"
import { MathWorkerClient } from "@/lib/math/worker-client"
import type { GraphRequest } from "@/lib/math/notebook.worker"
import { formatNumber } from "@/lib/notebook/format"
import { formatDecimal } from "@/lib/notebook/locale"
import { graphBounds, graphPosition } from "@/lib/notebook/graph-scale"
import { IconButton } from "./icon-button"

const W = 320
const H = 240
const SAMPLES = 240
const SAMPLE_INTERVAL_MS = 80
const COLORS = ["var(--var-ink)", "oklch(0.6 0.16 28)", "oklch(0.56 0.13 158)", "var(--fn-ink)"]

interface Series {
  name: string
  color: string
  points: (number | null)[]
}

const EMPTY_SERIES: Series[] = []

function niceStep(raw: number) {
  const mag = 10 ** Math.floor(Math.log10(raw))
  const n = raw / mag
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag
}

function ticks(min: number, max: number) {
  const step = niceStep(max / 6 - min / 6)
  const out: number[] = []
  if (!Number.isFinite(step) || step <= 0) return out
  const first = Math.ceil(min / step) * step
  // Bound rendering even when adding a step cannot advance a large offset.
  for (let i = 0; i < 20; i++) {
    const value = first + i * step
    if (!Number.isFinite(value) || value > max || value === out.at(-1)) break
    out.push(value)
  }
  return out
}

/** Plots up to four one-input functions defined in the notebook. */
export function FunctionGraph({
  functions,
  variables,
  source,
  focus,
}: {
  functions: Record<string, CustomFunctionDefinition>
  variables: Record<string, unknown>
  source?: string
  focus?: { name: string }
}) {
  const [center, setCenter] = useState(0)
  const [halfSpan, setHalfSpan] = useState(10)
  const [hoverX, setHoverX] = useState<number | null>(null)
  const [chosen, setChosen] = useState<{ focus: typeof focus; names: string[] }>()
  const drag = useRef<{ x: number; center: number } | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)

  const xMin = center - halfSpan
  const xMax = center + halfSpan
  const available = Object.values(functions).filter((f) => f.params.length === 1)
  const focused = available.find((fn) => fn.name === focus?.name)
  const defaults = focused ? [focused, ...available.filter((fn) => fn !== focused)] : available
  const names =
    chosen &&
    chosen.focus === focus &&
    chosen.names.length === Math.min(4, available.length) &&
    chosen.names.every((name) => available.some((fn) => fn.name === name))
      ? chosen.names
      : defaults.slice(0, 4).map((fn) => fn.name)
  const selectedKey = JSON.stringify(names)
  const plottable = names.flatMap((name) => available.find((f) => f.name === name) ?? [])

  const hasFunctions = plottable.length > 0
  // Native, non-passive wheel listener so zooming doesn't scroll the panel.
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY === 0) return
      e.preventDefault()
      setHalfSpan((s) => Math.min(1e4, Math.max(0.01, s * (e.deltaY > 0 ? 1.15 : 0.87))))
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [hasFunctions])

  const request = useMemo<GraphRequest>(
    () => ({
      kind: "graph",
      functions,
      variables,
      source,
      functionNames: JSON.parse(selectedKey),
      min: xMin,
      max: xMax,
      samples: SAMPLES,
    }),
    [functions, variables, source, selectedKey, xMin, xMax],
  )
  const [result, setResult] = useState<{ request: GraphRequest; series: Series[]; error?: true }>()
  const scheduleSamples = useRef<((request: GraphRequest) => void) | null>(null)
  useEffect(() => {
    let queued: GraphRequest | undefined
    let sent: GraphRequest | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const client = new MathWorkerClient<GraphRequest, { name: string; points: (number | null)[] }[]>(
      (samples) => {
        if (sent) setResult({ request: sent, series: samples.map((series, i) => ({ ...series, color: COLORS[i] })) })
      },
      () => {
        if (sent && !queued) setResult({ request: sent, series: [], error: true })
      },
    )
    scheduleSamples.current = (next) => {
      queued = next
      // Coalesce moves without postponing the next sample during a drag.
      timer ??= setTimeout(() => {
        timer = undefined
        if (!queued) return
        sent = queued
        queued = undefined
        client.request(sent)
      }, SAMPLE_INTERVAL_MS)
    }
    return () => {
      scheduleSamples.current = null
      clearTimeout(timer)
      client.dispose()
    }
  }, [])

  useEffect(() => {
    if (hasFunctions) scheduleSamples.current?.(request)
  }, [hasFunctions, request])

  const series = result?.series ?? EMPTY_SERIES
  const sampleRange = result?.request ?? request
  const status = result?.request !== request ? "loading" : result.error ? "error" : "ready"
  const current = status === "ready"

  const [yMin, yMax] = useMemo(() => {
    const ys = series.flatMap((s) => s.points.filter((p): p is number => p !== null)).sort((a, b) => a - b)
    if (ys.length === 0) return [-halfSpan * 0.75, halfSpan * 0.75]
    return graphBounds(ys[Math.floor(ys.length * 0.03)], ys[Math.ceil(ys.length * 0.97) - 1])
  }, [series, halfSpan])

  const sx = (x: number) => ((x - xMin) / (xMax - xMin)) * W
  const sy = (y: number) => H - graphPosition(y, yMin, yMax) * H

  const paths = series.map((s) => {
    let d = ""
    let pen = false
    s.points.forEach((y, idx) => {
      const x = sampleRange.min + ((sampleRange.max - sampleRange.min) * idx) / SAMPLES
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
      <div className="rounded-xl border border-dashed border-border bg-paper/50 p-5 text-sm text-muted-foreground">
        <p className="font-medium text-foreground">Nothing to graph yet</p>
        <p className="mt-1 leading-relaxed">
          Define a function with one input and it appears here, e.g.{" "}
          <code className="rounded bg-secondary px-1 py-0.5 font-mono text-[13px] text-foreground">f(x) = x^2 - 3</code>
        </p>
      </div>
    )
  }

  const toX = (clientX: number) => {
    const rect = svgRef.current!.getBoundingClientRect()
    return xMin + ((clientX - rect.left) / rect.width) * (xMax - xMin)
  }

  const hoverIdx =
    hoverX === null || !current ? null : Math.max(0, Math.min(SAMPLES, Math.round(((hoverX - xMin) / (xMax - xMin)) * SAMPLES)))
  const sampledX = hoverIdx === null ? null : xMin + ((xMax - xMin) * hoverIdx) / SAMPLES
  const hoverLabel =
    sampledX === null
      ? ""
      : Math.abs(sampledX) >= 1e-6 && Math.abs(sampledX) < 1e15
        ? formatDecimal(sampledX, 8)
        : formatNumber(sampledX)
  let graphMessage = ""
  if (status === "loading") graphMessage = "Updating graph…"
  else if (status === "error") graphMessage = "Couldn't calculate the graph. Try simplifying the notebook or changing the view."
  else if (series.every((s) => s.points.every((y) => y === null))) graphMessage = "No values could be plotted in this range."
  else if (series.some((s) => s.points.length < SAMPLES + 1))
    graphMessage = "Only part of this range could be calculated. Try simplifying the notebook or changing the view."

  return (
    <div className="space-y-3" aria-busy={status === "loading"}>
      <div className="overflow-hidden rounded-xl bg-paper shadow-(--elevation-subtle)">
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
          onPointerCancel={() => (drag.current = null)}
          onLostPointerCapture={() => (drag.current = null)}
          onPointerLeave={() => setHoverX(null)}
        >
          {ticks(xMin, xMax).map((t) => (
            <line key={`x${t}`} x1={sx(t)} x2={sx(t)} y1={0} y2={H} stroke="var(--grid)" strokeWidth={1} />
          ))}
          {ticks(yMin, yMax).map((t) => (
            <line key={`y${t}`} x1={0} x2={W} y1={sy(t)} y2={sy(t)} stroke="var(--grid)" strokeWidth={1} />
          ))}
          <line x1={0} x2={W} y1={sy(0)} y2={sy(0)} stroke="var(--ink-soft)" strokeOpacity={0.45} />
          <line x1={sx(0)} x2={sx(0)} y1={0} y2={H} stroke="var(--ink-soft)" strokeOpacity={0.45} />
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
          {hoverIdx !== null && sampledX !== null && (
            <g>
              <line x1={sx(sampledX)} x2={sx(sampledX)} y1={0} y2={H} stroke="var(--ink-soft)" strokeOpacity={0.35} strokeDasharray="3 3" />
              {series.map((s) => {
                const y = s.points[hoverIdx]
                return y == null || y < yMin || y > yMax ? null : (
                  <circle key={s.name} cx={sx(sampledX)} cy={sy(y)} r={4} fill={s.color} stroke="var(--paper)" strokeWidth={2} />
                )
              })}
            </g>
          )}
        </svg>

        {/* Clean control toolbar directly under the graph — never obscures plotted curves */}
        <div className="flex items-center justify-between gap-1 border-t border-border/60 bg-card/55 px-1.5 py-1">
          <div className="flex items-center gap-0.5">
            <IconButton label="Move graph left" variant="ghost" className="size-11 text-muted-foreground hover:text-foreground" onClick={() => setCenter((c) => c - halfSpan)}>
              <ArrowLeft className="size-4" />
            </IconButton>
            <IconButton label="Move graph right" variant="ghost" className="size-11 text-muted-foreground hover:text-foreground" onClick={() => setCenter((c) => c + halfSpan)}>
              <ArrowRight className="size-4" />
            </IconButton>
          </div>
          <div className="flex items-center gap-0.5">
            <IconButton label="Zoom out" variant="ghost" className="size-11 text-muted-foreground hover:text-foreground" onClick={() => setHalfSpan((s) => Math.min(1e4, s * 2))}>
              <Minus className="size-4" />
            </IconButton>
            <IconButton label="Zoom in" variant="ghost" className="size-11 text-muted-foreground hover:text-foreground" onClick={() => setHalfSpan((s) => Math.max(0.01, s / 2))}>
              <Plus className="size-4" />
            </IconButton>
            <IconButton
              label="Reset view"
              variant="ghost"
              className="size-11 text-muted-foreground hover:text-foreground"
              onClick={() => {
                setCenter(0)
                setHalfSpan(10)
              }}
            >
              <RotateCcw className="size-3.5" />
            </IconButton>
          </div>
        </div>
      </div>

      <label className="block rounded-xl bg-paper px-3.5 py-2.5 text-xs text-muted-foreground shadow-(--elevation-subtle)">
        <span className="flex items-center justify-between gap-2">
          <span>Inspect x</span>
          <span className="font-mono font-medium text-foreground tabular-nums">{hoverLabel || formatNumber(center)}</span>
        </span>
        <input
          aria-label="Inspect graph at x"
          type="range"
          min={0}
          max={SAMPLES}
          step={1}
          value={hoverIdx ?? SAMPLES / 2}
          onChange={(e) => setHoverX(xMin + ((xMax - xMin) * Number(e.target.value)) / SAMPLES)}
          className="mt-1 block h-9 w-full accent-foreground"
        />
      </label>

      {available.length > 4 && (
        <div className="space-y-2 rounded-xl bg-paper p-3 shadow-(--elevation-subtle)">
          <p className="text-xs text-muted-foreground">Showing 4 of {available.length} functions. Choose which to graph.</p>
          <div className="grid grid-cols-2 gap-2">
            {names.map((name, index) => (
              <label key={index} className="text-xs text-muted-foreground">
                Function {index + 1}
                <select
                  aria-label={`Function ${index + 1}`}
                  value={name}
                  className="mt-1 block min-h-10 w-full rounded-lg border border-border bg-background px-2 text-sm text-foreground"
                  onChange={(event) => {
                    const next = [...names]
                    next[index] = event.target.value
                    setChosen({ focus, names: next })
                  }}
                >
                  {available.map((fn) => (
                    <option key={fn.name} value={fn.name} disabled={fn.name !== name && names.includes(fn.name)}>
                      {fn.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </div>
      )}

      {graphMessage && (
        <p role="status" className="px-0.5 text-xs text-muted-foreground">
          {graphMessage}
        </p>
      )}

      <ul className="divide-y divide-border/60 rounded-xl bg-paper text-[13px] shadow-(--elevation-subtle)" aria-live="polite">
        {series.map((s) => {
          const y = hoverIdx === null ? null : s.points[hoverIdx]
          const fn = functions[s.name.toLowerCase()] ?? functions[s.name]
          return (
            <li key={s.name} className="flex items-center gap-2.5 px-3.5 py-2 font-mono">
              <span className="size-2 shrink-0 rounded-full" style={{ background: s.color }} />
              <span className="truncate text-foreground">
                {s.name}({fn?.params[0]}) = {fn?.body}
              </span>
              {sampledX !== null && y != null && (
                <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">
                  {s.name}({hoverLabel}) ≈ {formatNumber(Number(y.toPrecision(4)))}
                </span>
              )}
            </li>
          )
        })}
      </ul>

      <p className="px-0.5 text-xs text-muted-foreground">Drag or use arrows to move · scroll or use buttons to zoom</p>
    </div>
  )
}
