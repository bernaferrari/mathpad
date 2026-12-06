"use client"

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react"
import { createPortal } from "react-dom"
import { MathWorkerClient } from "@/lib/math/worker-client"
import { prettyName } from "@/lib/notebook/greek"
import { formatDecimal } from "@/lib/notebook/locale"
import { symbolHue } from "@/lib/notebook/symbol-hue"
import type { SelectionGraph, SelectionGraphRequest } from "@/lib/notebook/selection-graph-types"
import { cn } from "@/lib/utils"

export interface SelectionGraphAnchor {
  request: Omit<SelectionGraphRequest, "kind" | "variable">
  /** What the line calls the answer (`T` in `T = 2π sqrt(L/g)`), if it names it. */
  output?: string
  /** Viewport box of the selected line. */
  top: number
  bottom: number
  left: number
}

/** React's style object for a symbol's hue (the editor uses the string form). */
const hueStyle = (name: string) => ({ ["--np-h" as string]: symbolHue(name) }) as React.CSSProperties

const W = 288
const H = 132
const PAD = { l: 10, r: 10, t: 12, b: 12 }

function computeSelectionPlot(graph: SelectionGraph | null | undefined) {
  if (
    !graph ||
    graph.points.length < 2 ||
    !Number.isFinite(graph.min) ||
    !Number.isFinite(graph.max) ||
    graph.max === graph.min
  )
    return null
  const [ylo, yhi, low, high] = yWindow(graph.points)
  const n = graph.points.length - 1
  const sx = (i: number) => PAD.l + ((W - PAD.l - PAD.r) * i) / n
  const xOf = (x: number) => PAD.l + ((W - PAD.l - PAD.r) * (x - graph.min)) / (graph.max - graph.min)
  const sy = (y: number) => PAD.t + ((H - PAD.t - PAD.b) * (yhi - y)) / (yhi - ylo)
  let d = ""
  let pen = false
  graph.points.forEach((y, i) => {
    // Off-window values are clipped, and a jump across a pole lifts the pen.
    if (y === null || y < ylo - (yhi - ylo) || y > yhi + (yhi - ylo)) {
      pen = false
      return
    }
    const prev = graph.points[i - 1]
    if (pen && prev !== null && prev !== undefined && Math.abs(y - prev) > (yhi - ylo) * 0.9) pen = false
    d += `${pen ? "L" : "M"}${sx(i).toFixed(1)} ${Math.max(-4, Math.min(H + 4, sy(y))).toFixed(1)}`
    pen = true
  })
  const zeroY = ylo < 0 && yhi > 0 ? sy(0) : null
  const zeroX = graph.min < 0 && graph.max > 0 ? xOf(0) : null
  const current = graph.current ? { x: xOf(graph.current.x), y: sy(graph.current.y) } : null
  return { d, ylo, yhi, low, high, sx, sy, zeroY, zeroX, current, n }
}

function short(n: number): string {
  if (!Number.isFinite(n)) return ""
  if (n === 0) return "0"
  const abs = Math.abs(n)
  if (abs >= 1e6 || abs < 1e-3) return n.toExponential(1).replace("e+", "e")
  return formatDecimal(Number(n.toPrecision(3)), 6).replace("-", "−")
}

/** Vertical window: robust to poles (tan, 1/x), and keeps 0 when it's near. */
function yWindow(points: (number | null)[]): [number, number, number, number] {
  const finite = points.filter((y): y is number => y !== null && Number.isFinite(y)).sort((a, b) => a - b)
  if (finite.length === 0) return [-1, 1, 0, 0]
  const q = (p: number) => finite[Math.min(finite.length - 1, Math.max(0, Math.round(p * (finite.length - 1))))]
  let lo = finite[0]
  let hi = finite[finite.length - 1]
  const body = q(0.9) - q(0.1)
  if (body > 0 && hi - lo > 8 * body) {
    // Poles: frame the body of the curve and let the branches leave the card.
    ;[lo, hi] = [q(0.1) - body * 0.5, q(0.9) + body * 0.5]
  }
  const span = hi - lo || Math.abs(hi) || 1
  if (lo > 0 && lo < 0.35 * span) lo = 0
  if (hi < 0 && -hi < 0.35 * span) hi = 0
  const pad = Math.max((hi - lo) * 0.1, span * 0.1, 1e-6)
  // Window padded for breathing room; labels name the real extremes.
  return [lo - pad, hi + pad, Math.max(lo, finite[0]), Math.min(hi, finite[finite.length - 1])]
}

// Reuse a single warm worker across selections so selectionCache stays hot
// and selecting text never spawns/terminates a brand-new Web Worker.
let sharedSelectionClient: MathWorkerClient<SelectionGraphRequest, SelectionGraph | null> | null = null
let activeSelectionListener: ((g: SelectionGraph | null) => void) | null = null

function getSelectionClient() {
  if (!sharedSelectionClient) {
    sharedSelectionClient = new MathWorkerClient<SelectionGraphRequest, SelectionGraph | null>(
      (g) => activeSelectionListener?.(g),
      () => activeSelectionListener?.(null),
    )
  }
  return sharedSelectionClient
}

/**
 * A small live graph of the selected expression, under its line: what the
 * selection does as its input moves. Built from the notebook itself — the
 * scope above the line, the input's units, its current value marked.
 */
export function SelectionGraphCard({
  anchor,
  onClose,
  onReturnFocus,
}: {
  anchor: SelectionGraphAnchor
  onClose: () => void
  onReturnFocus?: () => void
}) {
  const { request } = anchor
  const key = JSON.stringify(request)
  const [pickedVar, setPickedVar] = useState<{ key: string; name: string } | null>(null)
  const variable = pickedVar?.key === key ? pickedVar.name : undefined
  const reqKey = `${key}|${variable ?? ""}`
  const [graphState, setGraphState] = useState<{ reqKey: string; data: SelectionGraph | null } | null>(null)
  const graph = graphState?.reqKey === reqKey ? graphState.data : undefined
  const [hoverState, setHoverState] = useState<{ reqKey: string; index: number | null } | null>(null)
  const hover = hoverState?.reqKey === reqKey ? hoverState.index : null
  const setHover = useCallback(
    (update: number | null | ((prev: number | null) => number | null)) => {
      setHoverState((prev) => {
        const current = prev?.reqKey === reqKey ? prev.index : null
        const next = typeof update === "function" ? update(current) : update
        return { reqKey, index: next }
      })
    },
    [reqKey],
  )
  const [placeAbove, setPlaceAbove] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    const listener = (g: SelectionGraph | null) => {
      if (active) setGraphState({ reqKey, data: g })
    }
    activeSelectionListener = listener
    const payload = JSON.parse(key) as SelectionGraphAnchor["request"]
    getSelectionClient().request({ kind: "selection", ...payload, ...(variable ? { variable } : {}) })
    return () => {
      active = false
      if (activeSelectionListener === listener) activeSelectionListener = null
    }
  }, [reqKey, key, variable])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [onClose])

  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 0
    setPlaceAbove(anchor.bottom + 8 + h > window.innerHeight && anchor.top - 8 - h > 0)
  }, [anchor.bottom, anchor.top, graph])

  const plot = useMemo(() => computeSelectionPlot(graph), [graph])

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    if (!graph || !plot) return
    const box = e.currentTarget.getBoundingClientRect()
    const fraction = (e.clientX - box.left - (PAD.l * box.width) / W) / (((W - PAD.l - PAD.r) * box.width) / W)
    setHover(Math.max(0, Math.min(plot.n, Math.round(fraction * plot.n))))
  }

  const width = Math.min(W + 2, window.innerWidth - 16)
  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8))
  // Nothing until the curve is ready: no spinner stage for a glance-sized card.
  if (!graph || !plot) return null

  const name = graph ? prettyName(graph.variable) : ""
  const out = anchor.output ? prettyName(anchor.output) : null
  const SUP: Record<string, string> = { "-": "⁻", "1": "¹", "2": "²", "3": "³", "4": "⁴" }
  const unit = (u?: string) =>
    u ? ` ${u.replace(/\^(-?\d)/g, (_, p: string) => [...p].map((c) => SUP[c] ?? c).join("")).replace(/\*/g, "·")}` : ""
  const hoverX = graph && hover !== null ? graph.min + ((graph.max - graph.min) * hover) / plot!.n : null
  const hoverY = graph && hover !== null ? graph.points[hover] : null

  return createPortal(
    <div
      ref={ref}
      role="figure"
      aria-label={graph ? `Graph of ${anchor.request.expression} as ${name} changes` : "Graphing selection"}
      className="np-selection-graph fixed z-40 overflow-hidden rounded-xl bg-popover text-popover-foreground shadow-(--elevation-popover)"
      style={{
        left,
        width,
        ...(placeAbove ? { bottom: window.innerHeight - anchor.top + 6 } : { top: anchor.bottom + 6 }),
      }}
      // Keep the selection (and focus) in the editor.
      onMouseDown={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === "Tab" && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const focusables = ref.current?.querySelectorAll<HTMLElement>('button, [tabindex="0"]')
          if (focusables?.length && document.activeElement === focusables[0]) {
            e.preventDefault()
            onReturnFocus?.()
          }
        }
      }}
      onBlur={(e) => {
        if (!document.hasFocus()) return
        const next = e.relatedTarget
        if (next instanceof Element && (ref.current?.contains(next) || next.closest(".np-editor"))) return
        onClose()
      }}
    >
      <div className="flex h-9 items-center gap-1 px-2.5 text-[12px] text-muted-foreground">
        {out ? (
          <span className="np-sg-name" style={hueStyle(anchor.output!)}>
            {out}
          </span>
        ) : (
          <span>It</span>
        )}{" "}
        <span>as</span>{" "}
        {graph.candidates.length > 1 ? (
          <span role="radiogroup" aria-label="Input" className="flex gap-0.5">
            {graph.candidates
              .map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={c === graph.variable}
                  aria-label={`Vary ${prettyName(c)}`}
                  onClick={() => setPickedVar({ key, name: c })}
                  style={hueStyle(c)}
                  className={cn(
                    "np-sg-name h-6 min-w-6 rounded-md px-1.5 text-[13px] transition-colors",
                    c === graph.variable ? "np-sg-chip-on" : "opacity-55 hover:bg-muted hover:opacity-100",
                  )}
                >
                  {prettyName(c)}
                </button>
              ))
              .flatMap((chip, i) => (i ? [" ", chip] : [chip]))}
          </span>
        ) : (
          <span className="np-sg-name" style={hueStyle(graph.variable)}>
            {name}
          </span>
        )}{" "}
        <span>changes</span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        tabIndex={0}
        role="slider"
        aria-label={`Inspect ${anchor.request.expression} along ${name}`}
        aria-valuemin={graph.min}
        aria-valuemax={graph.max}
        aria-valuenow={hoverX ?? graph.current?.x ?? graph.min}
        className="block w-full touch-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
        style={graph ? hueStyle(graph.variable) : undefined}
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => {
          if (!plot) return
          const step = e.shiftKey ? Math.max(1, Math.round(plot.n / 10)) : 1
          if (e.key === "ArrowRight") {
            e.preventDefault()
            setHover((h) => Math.min(plot.n, (h ?? Math.floor(plot.n / 2)) + step))
          } else if (e.key === "ArrowLeft") {
            e.preventDefault()
            setHover((h) => Math.max(0, (h ?? Math.floor(plot.n / 2)) - step))
          } else if (e.key === "Home") {
            e.preventDefault()
            setHover(0)
          } else if (e.key === "End") {
            e.preventDefault()
            setHover(plot.n)
          }
        }}
      >
        {plot && graph && (
          <>
            {plot.zeroY !== null && <line x1={0} x2={W} y1={plot.zeroY} y2={plot.zeroY} className="np-sg-axis" />}
            {plot.zeroX !== null && <line x1={plot.zeroX} x2={plot.zeroX} y1={0} y2={H} className="np-sg-axis" />}
            <path d={plot.d} className="np-sg-curve" />
            {plot.current && (
              <>
                <line x1={plot.current.x} x2={plot.current.x} y1={plot.current.y} y2={H} className="np-sg-guide" />
                <circle cx={plot.current.x} cy={plot.current.y} r={4} className="np-sg-now" />
              </>
            )}
            {hover !== null && hoverY !== null && hoverY !== undefined && (
              <>
                <line x1={plot.sx(hover)} x2={plot.sx(hover)} y1={0} y2={H} className="np-sg-guide" />
                <circle cx={plot.sx(hover)} cy={plot.sy(hoverY)} r={3.5} className="np-sg-hover" />
              </>
            )}
            <text x={W - 6} y={Math.max(10, plot.sy(plot.high) - 3)} textAnchor="end" className="np-sg-tick">
              {short(plot.high)}
            </text>
            <text x={W - 6} y={Math.min(H - 3, plot.sy(plot.low) + 11)} textAnchor="end" className="np-sg-tick">
              {short(plot.low)}
            </text>
          </>
        )}
      </svg>
      <div className="flex h-7 items-center justify-between gap-2 border-t border-border/60 px-2.5 text-[11px] tabular-nums text-muted-foreground">
        {graph && hoverX !== null ? (
          <span className="truncate">
            <span className="np-sg-name" style={hueStyle(graph.variable)}>
              {name}
            </span>{" "}
            = {short(hoverX)}
            {unit(graph.xUnit)}
            <span className="opacity-60"> → </span>
            <span className="font-medium text-foreground">
              {hoverY == null ? "undefined" : `${short(hoverY)}${unit(graph.yUnit)}`}
            </span>
          </span>
        ) : graph?.current ? (
          <span className="truncate">
            Now{" "}
            <span className="np-sg-name" style={hueStyle(graph.variable)}>
              {name}
            </span>{" "}
            = {short(graph.current.x)}
            {unit(graph.xUnit)}
            <span className="opacity-60"> → </span>
            <span className="font-medium text-foreground">
              {short(graph.current.y)}
              {unit(graph.yUnit)}
            </span>
          </span>
        ) : (
          <span className="truncate">
            {window.matchMedia("(hover: none)").matches
              ? "Touch the curve to read it"
              : "Point at the curve to read it"}
          </span>
        )}
        {hoverX === null && (
          <span className="shrink-0 opacity-70">
            <span className="np-sg-name" style={hueStyle(graph.variable)}>
              {name}
            </span>{" "}
            {short(graph.min)} to {short(graph.max)}
            {unit(graph.xUnit)}
          </span>
        )}
      </div>
    </div>,
    document.body,
  )
}
