"use client"

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { ArrowLeft, ArrowRight, Minus, Plus, RotateCcw } from "lucide-react"
import type { CustomFunctionDefinition } from "@/lib/calculator"
import { MathWorkerClient } from "@/lib/math/worker-client"
import type { GraphRequest } from "@/lib/math/notebook.worker"
import { formatNumber } from "@/lib/notebook/format"
import { formatDecimal } from "@/lib/notebook/locale"
import { graphBounds, graphPosition, keepFeaturesReadable } from "@/lib/notebook/graph-scale"
import { detectGraphFeatures, type GraphFeature } from "@/lib/notebook/graph-features"
import type { PlotPayload } from "@/lib/notebook/plot-types"
import { cn } from "@/lib/utils"
import { IconButton } from "./icon-button"
import { PLOT_FRAME, PlotPlaceholder, TOOLBAR } from "./graph-frame"

const SAMPLES = 240
const SAMPLE_INTERVAL_MS = 80
const FEATURE_LIMIT = 6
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
function plotXBounds(plots: PlotPayload[]): [number, number] | undefined {
  let min = Infinity,
    max = -Infinity
  const include = (x: number) => {
    if (Number.isFinite(x)) {
      min = Math.min(min, x)
      max = Math.max(max, x)
    }
  }
  for (const plot of plots) {
    if (plot.bounds) {
      include(plot.bounds[0])
      include(plot.bounds[1])
      continue
    }
    for (const point of plot.data) if (point.y !== null) include(point.x)
    for (const [x1, , x2] of plot.segments ?? []) {
      include(x1)
      include(x2)
    }
  }
  return min <= max ? [min, max] : undefined
}

export function FunctionGraph({
  functions,
  variables,
  source,
  focus,
  plots = [],
}: {
  functions: Record<string, CustomFunctionDefinition>
  variables: Record<string, unknown>
  source?: string
  focus?: import("@/lib/math/notebook.worker").GraphFocus
  plots?: PlotPayload[]
}) {
  const [pan, setPan] = useState<number>()
  const [zoom, setZoom] = useState<number>()
  const [yManual, setYManual] = useState<{ center: number; halfSpan: number } | null>(null)
  const [pinned, setPinned] = useState<GraphFeature | null>(null)
  const [allFeatures, setAllFeatures] = useState(false)
  const [hoverX, setHoverX] = useState<number | null>(null)
  const [chosen, setChosen] = useState<{ focus: typeof focus; names: string[] }>()
  const drag = useRef<{ x: number; y: number; center: number; yCenter: number; yHalf: number } | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)

  const focused = focus?.definition
  const focusKey = focus ? `${focus.definition.name}:${focus.line}:${focus.definition.body}` : ""
  const [prevFocusKey, setPrevFocusKey] = useState(focusKey)
  if (prevFocusKey !== focusKey) {
    setPrevFocusKey(focusKey)
    setPan(undefined)
    setZoom(undefined)
    setYManual(null)
    setPinned(null)
    setHoverX(null)
  }
  const available = Object.values(focused ? { ...functions, [focused.name.toLowerCase()]: focused } : functions).filter(
    (f) => f.params.length === 1,
  )
  const explicitBounds = !available.length && plots.length ? plotXBounds(plots) : undefined
  const defaultCenter = explicitBounds ? explicitBounds[0] / 2 + explicitBounds[1] / 2 : 0
  const defaultHalfSpan = explicitBounds ? Math.max(0.01, (explicitBounds[1] / 2 - explicitBounds[0] / 2) * 1.08) : 10
  const center = pan ?? defaultCenter
  const halfSpan = zoom ?? defaultHalfSpan
  const setCenter = (update: number | ((value: number) => number)) =>
    setPan((previous) => (typeof update === "number" ? update : update(previous ?? defaultCenter)))
  const setHalfSpan = useCallback(
    (update: number | ((value: number) => number)) =>
      setZoom((previous) => (typeof update === "number" ? update : update(previous ?? defaultHalfSpan))),
    [defaultHalfSpan],
  )
  const xMin = center - halfSpan
  const xMax = center + halfSpan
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
  const hasPlots = plots.length > 0
  const hasVisual = hasFunctions || hasPlots
  // Draw in real pixels so labels and markers keep their size at any width —
  // a scaled viewBox blows a 9px label up to 30px in a wide dialog.
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  useLayoutEffect(() => {
    const el = frameRef.current
    if (!el) return
    const measure = () => {
      const w = Math.round(el.clientWidth)
      const h = Math.round(el.clientHeight)
      if (w > 0 && h > 0) setSize((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [hasVisual])
  const W = size?.w ?? 320
  const H = size?.h ?? 240
  // Latest auto Y bounds for initializing manual control mid-gesture.
  const autoY = useRef<[number, number]>([-7.5, 7.5])
  // Native, non-passive wheel listener so zooming doesn't scroll the panel.
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY === 0) return
      e.preventDefault()
      const factor = e.deltaY > 0 ? 1.15 : 0.87
      if (e.shiftKey) {
        // Shift+wheel zooms the Y axis independently of X.
        setYManual((prev) => {
          const base = prev ?? {
            center: (autoY.current[0] + autoY.current[1]) / 2,
            halfSpan: Math.max(0.01, (autoY.current[1] - autoY.current[0]) / 2),
          }
          return { center: base.center, halfSpan: Math.min(1e6, Math.max(0.001, base.halfSpan * factor)) }
        })
        return
      }
      setHalfSpan((s) => Math.min(1e4, Math.max(0.01, s * factor)))
      // With Y locked, a plain X zoom scales Y proportionally so shapes keep their aspect.
      setYManual((prev) =>
        prev ? { center: prev.center, halfSpan: Math.min(1e6, Math.max(0.001, prev.halfSpan * factor)) } : prev,
      )
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [hasFunctions, hasPlots, setHalfSpan])

  // The notebook hands over fresh objects after every evaluation, even when
  // nothing changed. Keyed by content, an unchanged notebook keeps its curve
  // instead of resampling and flashing back to "loading".
  const inputKey = useMemo(() => {
    try {
      return JSON.stringify([source ?? null, source === undefined ? variables : null, functions, focusKey], (_, v) =>
        typeof v === "bigint" ? `${v}n` : v,
      )
    } catch {
      return {}
    }
  }, [functions, variables, source, focusKey])
  const [inputs, setInputs] = useState({ key: inputKey, value: { functions, variables, source, focus } })
  if (inputs.key !== inputKey) setInputs({ key: inputKey, value: { functions, variables, source, focus } })
  const request = useMemo<GraphRequest>(
    () => ({
      kind: "graph",
      ...inputs.value,
      functionNames: JSON.parse(selectedKey),
      min: xMin,
      max: xMax,
      samples: SAMPLES,
    }),
    [inputs, selectedKey, xMin, xMax],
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
      if (!sent) {
        // The first curve goes out at once: no debounce before anything is drawn.
        sent = queued
        queued = undefined
        client.request(sent)
        return
      }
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
  const status = !hasFunctions ? "ready" : result?.request !== request ? "loading" : result.error ? "error" : "ready"
  const current = status === "ready"

  const detected = useMemo(
    () =>
      // The worker emits one point per interval boundary — intervals + 1 points —
      // and detection converts index to x with dx = span / (n - 1). Passing the
      // point count keeps the sampled grid exact even when a series is partial.
      series.length ? detectGraphFeatures(series, sampleRange.min, sampleRange.max, SAMPLES + 1) : [],
    [series, sampleRange.min, sampleRange.max],
  )
  const features = current ? detected : []

  const [autoYMin, autoYMax] = useMemo(() => {
    const ys = series.flatMap((s) => s.points.filter((p): p is number => p !== null))
    for (const plot of plots) {
      for (const p of plot.data) if (typeof p.y === "number" && Number.isFinite(p.y)) ys.push(p.y)
      if (plot.segments)
        for (const [, y1, , y2] of plot.segments) {
          if (Number.isFinite(y1)) ys.push(y1)
          if (Number.isFinite(y2)) ys.push(y2)
        }
    }
    ys.sort((a, b) => a - b)
    if (ys.length === 0) return [-halfSpan * 0.75, halfSpan * 0.75]
    const bounds = graphBounds(ys[Math.floor(ys.length * 0.03)], ys[Math.ceil(ys.length * 0.97) - 1])
    return plots.length ? bounds : keepFeaturesReadable(bounds, detected, halfSpan * 0.75)
  }, [series, plots, halfSpan, detected])
  useEffect(() => {
    autoY.current = [autoYMin, autoYMax]
  }, [autoYMin, autoYMax])
  const yMin = yManual ? yManual.center - yManual.halfSpan : autoYMin
  const yMax = yManual ? yManual.center + yManual.halfSpan : autoYMax

  const sx = (x: number) => ((x - xMin) / (xMax - xMin)) * W
  const sy = (y: number) => H - graphPosition(y, yMin, yMax) * H

  const paths = series.map((s) => {
    let d = ""
    let pen = false
    s.points.forEach((y, idx) => {
      const x = sampleRange.min + ((sampleRange.max - sampleRange.min) * idx) / SAMPLES
      const prev = s.points[idx - 1]
      const jump = prev != null && y != null && Math.abs(sy(y) - sy(prev)) > H * 1.5
      if (y === null || !Number.isFinite(y) || y < yMin - (yMax - yMin) * 4 || y > yMax + (yMax - yMin) * 4) {
        pen = false
        return
      }
      if (jump) pen = false
      d += `${pen ? "L" : "M"}${sx(x).toFixed(1)},${sy(y).toFixed(1)}`
      pen = true
    })
    return { ...s, d }
  })

  // The features actually drawn — circles, and the keyboard-accessible pin
  // buttons — are the same set, so neither can reference an invisible one.
  const visibleFeatures = features.filter((f) => !(f.x < xMin || f.x > xMax || f.y < yMin || f.y > yMax))

  if (plottable.length === 0 && plots.length === 0) {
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
    const rect = svgRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return xMin
    return xMin + ((clientX - rect.left) / rect.width) * (xMax - xMin)
  }

  // Nothing sampled yet: the frame shows the same breathing grid as the
  // loading chunk, and axes, labels and curve all arrive together.
  const initial = hasFunctions && !result
  const updating = status === "loading" && !initial
  const hoverIdx =
    hoverX === null || !current
      ? null
      : Math.max(0, Math.min(SAMPLES, Math.round(((hoverX - xMin) / (xMax - xMin)) * SAMPLES)))
  const sampledX = hoverIdx === null ? null : xMin + ((xMax - xMin) * hoverIdx) / SAMPLES
  const hoverLabel =
    sampledX === null
      ? ""
      : Math.abs(sampledX) >= 1e-6 && Math.abs(sampledX) < 1e15
        ? formatDecimal(sampledX, 8)
        : formatNumber(sampledX)
  // Problems that leave nothing to look at sit on the plot; a partial range
  // is a footnote under it.
  let blocking = ""
  let footnote = ""
  if (status === "error") blocking = "Couldn't calculate the graph. Try simplifying the notebook or changing the view."
  else if (status === "ready" && hasFunctions && !hasPlots && series.every((s) => s.points.every((y) => y === null)))
    blocking = "No values could be plotted in this range."
  else if (status === "ready" && series.some((s) => s.points.length < SAMPLES + 1))
    footnote = "Only part of this range could be calculated. Try simplifying the notebook or changing the view."

  const xTicks = ticks(xMin, xMax)
  const yTicks = ticks(yMin, yMax)
  const xAxisY = Math.min(H - 8, Math.max(16, sy(0) + 16))
  const yAxisX = Math.min(W - 6, Math.max(6, sx(0) + 6))
  const yLabelsRight = sx(0) > W - 48
  const samePoint = (a: GraphFeature | null, b: GraphFeature) => !!a && a.kind === b.kind && a.x === b.x && a.y === b.y
  // Periodic curves find dozens of points; list the ones nearest the middle
  // of the view (plus whatever is pinned), in reading order.
  const shownFeatures = allFeatures
    ? visibleFeatures
    : visibleFeatures
        .map((f, i) => ({ f, i, d: samePoint(pinned, f) ? -1 : Math.abs(f.x - center) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, FEATURE_LIMIT)
        .sort((a, b) => a.i - b.i)
        .map(({ f }) => f)
  const currentPin = visibleFeatures.find((feature) => samePoint(pinned, feature))
  const togglePin = (f: GraphFeature) => setPinned((prev) => (samePoint(prev, f) ? null : f))
  const fitY = () => setYManual(null)
  const tool = "size-11 text-muted-foreground hover:text-foreground"

  return (
    <div className="@container space-y-3" aria-busy={status === "loading"}>
      <div className="overflow-hidden rounded-xl bg-paper shadow-(--elevation-subtle) has-[input[type=range]:focus-visible]:ring-2 has-[input[type=range]:focus-visible]:ring-ring/60">
        <div ref={frameRef} className={PLOT_FRAME}>
          {initial && <PlotPlaceholder />}
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="absolute inset-0 block size-full cursor-grab touch-none select-none active:cursor-grabbing"
            role="img"
            aria-label={
              plottable.length ? `Graph of ${plottable.map((f) => f.name).join(", ")}` : "Graph of notebook plots"
            }
            onPointerDown={(e) => {
              if (e.button !== 0) return
              const yc = yManual?.center ?? (yMin + yMax) / 2
              const yh = yManual?.halfSpan ?? Math.max(0.001, (yMax - yMin) / 2)
              drag.current = { x: e.clientX, y: e.clientY, center, yCenter: yc, yHalf: yh }
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={(e) => {
              if (drag.current) {
                const rect = svgRef.current?.getBoundingClientRect()
                if (!rect || rect.width <= 0 || rect.height <= 0) return
                const dxPx = e.clientX - drag.current.x
                const dyPx = e.clientY - drag.current.y
                if (Math.abs(dxPx) < 3 && Math.abs(dyPx) < 3) return
                setHoverX(null)
                setCenter(drag.current.center - (dxPx / rect.width) * (xMax - xMin))
                if (Math.abs(dyPx) > 6 || yManual) {
                  const dy = (dyPx / rect.height) * (yMax - yMin)
                  setYManual({ center: drag.current.yCenter + dy, halfSpan: drag.current.yHalf })
                }
              } else if (e.pointerType === "mouse") {
                setHoverX(toX(e.clientX))
              }
            }}
            onPointerUp={(e) => {
              const start = drag.current
              drag.current = null
              // A tap (no drag) inspects that x — the touch stand-in for hover.
              if (start && Math.abs(e.clientX - start.x) < 3 && Math.abs(e.clientY - start.y) < 3)
                setHoverX(toX(e.clientX))
            }}
            onPointerCancel={() => (drag.current = null)}
            onLostPointerCapture={() => (drag.current = null)}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") setHoverX(null)
            }}
          >
            {size && !initial && (
              <g className="motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200">
                {xTicks.map((t) => (
                  <line key={`x${t}`} x1={sx(t)} x2={sx(t)} y1={0} y2={H} stroke="var(--grid)" />
                ))}
                {yTicks.map((t) => (
                  <line key={`y${t}`} x1={0} x2={W} y1={sy(t)} y2={sy(t)} stroke="var(--grid)" />
                ))}
                <line x1={0} x2={W} y1={sy(0)} y2={sy(0)} stroke="var(--ink-soft)" strokeOpacity={0.35} />
                <line x1={sx(0)} x2={sx(0)} y1={0} y2={H} stroke="var(--ink-soft)" strokeOpacity={0.35} />
                <g
                  fontSize={11}
                  fill="var(--ink-soft)"
                  className="tabular-nums"
                  style={{ fontFeatureSettings: '"tnum"' }}
                >
                  {xTicks
                    .filter((t) => t !== 0 && sx(t) > 16 && sx(t) < W - 16)
                    .map((t) => (
                      <text key={`tx${t}`} x={sx(t)} y={xAxisY} textAnchor="middle">
                        {formatNumber(t)}
                      </text>
                    ))}
                  {yTicks
                    .filter((t) => t !== 0 && sy(t) > 14 && sy(t) < H - 8)
                    .map((t) => (
                      <text
                        key={`ty${t}`}
                        x={yLabelsRight ? sx(0) - 6 : yAxisX}
                        y={sy(t) + 4}
                        textAnchor={yLabelsRight ? "end" : "start"}
                      >
                        {formatNumber(t)}
                      </text>
                    ))}
                </g>
                {paths.map((p) => (
                  <path
                    key={p.name}
                    d={p.d}
                    fill="none"
                    stroke={p.color}
                    strokeWidth={2.25}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                ))}
                {plots.map((plot, pi) => {
                  const color = COLORS[(pi + series.length) % COLORS.length]
                  if (plot.kind === "implicit" && plot.segments) {
                    return (
                      <g key={`plot${pi}`}>
                        {plot.segments.map(([x1, y1, x2, y2], si) => (
                          <line
                            key={si}
                            x1={sx(x1)}
                            y1={sy(y1)}
                            x2={sx(x2)}
                            y2={sy(y2)}
                            stroke={color}
                            strokeWidth={2}
                          />
                        ))}
                      </g>
                    )
                  }
                  if (plot.kind === "scatter" || plot.chartType === "scatter") {
                    return (
                      <g key={`plot${pi}`}>
                        {plot.data.map((p, di) =>
                          p.y === null ? null : (
                            <circle key={di} cx={sx(p.x)} cy={sy(p.y)} r={3} fill={color} fillOpacity={0.85} />
                          ),
                        )}
                      </g>
                    )
                  }
                  // line / parametric / polar: polylines breaking at null (singular)
                  // samples and at vertical-asymptote jumps
                  const segments: string[] = []
                  let run: string[] = []
                  let prevY: number | null = null
                  for (const p of plot.data) {
                    const finite = p.y !== null && Number.isFinite(p.y) && Number.isFinite(p.x)
                    const jump = finite && prevY !== null && Math.abs((p.y as number) - prevY) > (yMax - yMin) * 0.75
                    if (!finite || jump) {
                      if (run.length) {
                        segments.push(run.join(" "))
                        run = []
                      }
                    }
                    if (finite) run.push(`${sx(p.x).toFixed(1)},${sy(p.y as number).toFixed(1)}`)
                    prevY = p.y
                  }
                  if (run.length) segments.push(run.join(" "))
                  return segments.length ? (
                    <g key={`plot${pi}`}>
                      {segments.map((pts, si) => (
                        <polyline
                          key={si}
                          points={pts}
                          fill="none"
                          stroke={color}
                          strokeWidth={2.25}
                          strokeLinejoin="round"
                          strokeLinecap="round"
                        />
                      ))}
                    </g>
                  ) : null
                })}
                {hoverIdx !== null && sampledX !== null && (
                  <line
                    x1={sx(sampledX)}
                    x2={sx(sampledX)}
                    y1={0}
                    y2={H}
                    stroke="var(--ink-soft)"
                    strokeOpacity={0.4}
                    strokeDasharray="3 4"
                  />
                )}
                {visibleFeatures.map((f, fi) => {
                  const on = samePoint(pinned, f)
                  return (
                    <g
                      key={`feat${fi}`}
                      className="cursor-pointer"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => togglePin(f)}
                    >
                      {/* Generous invisible hit area around a small dot. */}
                      <circle cx={sx(f.x)} cy={sy(f.y)} r={12} fill="transparent" />
                      <circle
                        cx={sx(f.x)}
                        cy={sy(f.y)}
                        r={on ? 5 : 3.75}
                        fill={on ? f.color : "var(--paper)"}
                        stroke={f.color}
                        strokeWidth={2}
                      />
                      <title>{f.label}</title>
                    </g>
                  )
                })}
                {hoverIdx !== null &&
                  sampledX !== null &&
                  series.map((s) => {
                    const y = s.points[hoverIdx]
                    return y == null || y < yMin || y > yMax ? null : (
                      <circle
                        key={s.name}
                        cx={sx(sampledX)}
                        cy={sy(y)}
                        r={4.5}
                        fill={s.color}
                        stroke="var(--paper)"
                        strokeWidth={2}
                      />
                    )
                  })}
                {currentPin && (
                  <text
                    x={Math.min(W - 6, Math.max(6, sx(currentPin.x) + 10))}
                    y={Math.max(16, sy(currentPin.y) - 10)}
                    textAnchor={sx(currentPin.x) > W - 140 ? "end" : "start"}
                    fontSize={12}
                    fontWeight={500}
                    fill="var(--ink)"
                    stroke="var(--paper)"
                    strokeWidth={4}
                    paintOrder="stroke"
                    className="select-none"
                  >
                    {currentPin.label}
                  </text>
                )}
              </g>
            )}
          </svg>

          {/* Readout: the values under the cursor. */}
          {!initial && !blocking && sampledX !== null && (
            <div className="pointer-events-none absolute top-2 left-2 max-w-[calc(100%-3rem)] rounded-lg bg-background/80 px-2.5 py-1.5 text-xs shadow-xs backdrop-blur-sm">
              <div className="space-y-0.5 font-mono tabular-nums">
                <div className="text-muted-foreground">x = {hoverLabel}</div>
                {series.map((s) => {
                  const y = hoverIdx === null ? null : s.points[hoverIdx]
                  return (
                    <div key={s.name} className="flex items-center gap-1.5 text-foreground">
                      <span className="size-1.5 shrink-0 rounded-full" style={{ background: s.color }} />
                      <span className="truncate">
                        {s.name}({hoverLabel}) ≈ {y == null ? "—" : formatNumber(Number(y.toPrecision(4)))}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {updating && (
            <span
              aria-hidden
              className="pointer-events-none absolute top-3 right-3 size-1.5 rounded-full bg-muted-foreground/60 motion-safe:animate-pulse"
            />
          )}
          <span role="status" className="sr-only">
            {initial || updating ? "Updating graph…" : ""}
          </span>

          {blocking && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <p
                role="status"
                className="max-w-xs rounded-lg bg-background/85 px-3 py-2 text-center text-xs text-muted-foreground shadow-xs backdrop-blur-sm"
              >
                {blocking}
              </p>
            </div>
          )}

          {/* Keyboard stand-in for hover: tab into the plot, arrows move the cursor. */}
          <input
            aria-label="Inspect graph at x"
            type="range"
            min={0}
            max={SAMPLES}
            step={1}
            value={hoverIdx ?? SAMPLES / 2}
            onChange={(e) => setHoverX(xMin + ((xMax - xMin) * Number(e.target.value)) / SAMPLES)}
            className="sr-only"
          />
        </div>

        <div className={TOOLBAR}>
          <div className="flex items-center">
            <IconButton label="Move graph left" className={tool} onClick={() => setCenter((c) => c - halfSpan / 2)}>
              <ArrowLeft className="size-4" />
            </IconButton>
            <IconButton label="Move graph right" className={tool} onClick={() => setCenter((c) => c + halfSpan / 2)}>
              <ArrowRight className="size-4" />
            </IconButton>
          </div>
          <div className="flex items-center">
            {yManual && (
              <button
                type="button"
                onClick={fitY}
                className="mr-1 h-8 rounded-full bg-muted px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent"
              >
                Fit height
              </button>
            )}
            <IconButton label="Zoom out" className={tool} onClick={() => setHalfSpan((s) => Math.min(1e4, s * 2))}>
              <Minus className="size-4" />
            </IconButton>
            <IconButton label="Zoom in" className={tool} onClick={() => setHalfSpan((s) => Math.max(0.01, s / 2))}>
              <Plus className="size-4" />
            </IconButton>
            <IconButton
              label="Reset view"
              className={tool}
              onClick={() => {
                setPan(undefined)
                setZoom(undefined)
                setYManual(null)
                setPinned(null)
                setHoverX(null)
              }}
            >
              <RotateCcw className="size-3.5" />
            </IconButton>
          </div>
        </div>
      </div>

      {footnote && (
        <p role="status" className="px-0.5 text-xs text-muted-foreground">
          {footnote}
        </p>
      )}

      {visibleFeatures.length > 0 && (
        <div role="group" aria-label="Points of interest" className="flex flex-wrap gap-1.5">
          {shownFeatures.map((f, index) => {
            const on = samePoint(pinned, f)
            const [kind, coords] = f.label.split(": ")
            return (
              <button
                key={index}
                type="button"
                aria-pressed={on}
                onClick={() => togglePin(f)}
                className={cn(
                  "inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 text-xs transition-colors",
                  on
                    ? "bg-foreground text-background"
                    : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {series.length > 1 && (
                  <span className="size-1.5 shrink-0 rounded-full" style={{ background: f.color }} />
                )}
                <span className="font-medium">{kind}</span>
                <span className="font-mono tabular-nums">{coords}</span>
              </button>
            )
          })}
          {visibleFeatures.length > FEATURE_LIMIT && (
            <button
              type="button"
              onClick={() => setAllFeatures((v) => !v)}
              className="inline-flex min-h-8 items-center rounded-full px-3 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              {allFeatures ? "Show fewer" : `${visibleFeatures.length - shownFeatures.length} more`}
            </button>
          )}
        </div>
      )}

      {available.length > 4 && (
        <div className="space-y-2 rounded-xl bg-paper p-3 shadow-(--elevation-subtle)">
          <p className="text-xs text-muted-foreground">
            Showing 4 of {available.length} functions. Choose which to graph.
          </p>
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

      {plottable.length > 0 && (
        <ul className="space-y-1 px-0.5 text-[13px]">
          {plottable.map((fn, i) => (
            <li key={fn.name} className="flex items-center gap-2.5 font-mono">
              <span className="size-2 shrink-0 rounded-full" style={{ background: COLORS[i] }} />
              <span className="truncate text-foreground">
                {fn.name}({fn.params[0]}) = {fn.body}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
