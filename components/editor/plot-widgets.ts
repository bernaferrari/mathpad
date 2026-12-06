import type { PlotPayload } from "@/lib/notebook/plot-types"
import { SPARK_H, SPARK_W, type Sparkline } from "@/lib/notebook/sparkline-types"

const PLOT_W = 460
const PLOT_H = 200

/** Interactive inline graph card for plot/scatter/parametric/polar/implicit results. */
export function inlinePlotEl(plot: PlotPayload) {
  const el = document.createElement("span")
  el.className = "np-inline-plot"
  el.contentEditable = "false"

  const xs: number[] = []
  const ys: number[] = []
  for (const p of plot.data) {
    // Gap sentinels ({x: 0, y: null}) and non-finite samples never pull bounds.
    if (p.y !== null && Number.isFinite(p.x) && typeof p.y === "number" && Number.isFinite(p.y)) {
      xs.push(p.x)
      ys.push(p.y)
    }
  }
  if (plot.segments) {
    for (const [x1, y1, x2, y2] of plot.segments) {
      xs.push(x1, x2)
      ys.push(y1, y2)
    }
  }
  if (!xs.length || !ys.length) {
    el.textContent = "Empty plot"
    return el
  }
  let xMin = Math.min(...xs),
    xMax = Math.max(...xs)
  let yMin = Math.min(...ys),
    yMax = Math.max(...ys)
  if (plot.bounds) [xMin, xMax, yMin, yMax] = plot.bounds
  const padX = Math.max((xMax - xMin) * 0.06, 1e-9)
  const padY = Math.max((yMax - yMin) * 0.1, 1e-9)
  xMin -= padX
  xMax += padX
  yMin -= padY
  yMax += padY

  const sx = (x: number) => ((x - xMin) / (xMax - xMin)) * PLOT_W
  const sy = (y: number) => PLOT_H - ((y - yMin) / (yMax - yMin)) * PLOT_H

  const svg = document.createElementNS(SVG_NS, "svg")
  svg.setAttribute("viewBox", `0 0 ${PLOT_W} ${PLOT_H}`)
  svg.setAttribute("width", "100%")
  svg.setAttribute("height", "100%")
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet")

  const mk = (tag: string, attrs: Record<string, string>) => {
    const node = document.createElementNS(SVG_NS, tag)
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
    return node
  }

  const fmt = (value: number, step: number) => {
    const places = Math.max(0, 1 - Math.floor(Math.log10(step || 1)))
    if (value !== 0 && (Math.abs(value) < 1e-6 || Math.abs(value) >= 1e15 || places > 12))
      return String(
        Number(value.toPrecision(Math.min(17, Math.max(4, places + Math.floor(Math.log10(Math.abs(value))) + 1)))),
      )
    return String(Number(value.toFixed(Math.min(12, places))))
  }

  // Gridlines + tick labels
  const xStep = (xMax - xMin) / 4
  const yStep = (yMax - yMin) / 3
  for (let i = 1; i < 4; i++) {
    const tx = xMin + xStep * i
    svg.appendChild(
      mk("line", { x1: String(sx(tx)), x2: String(sx(tx)), y1: "0", y2: String(PLOT_H), stroke: "var(--grid)" }),
    )
    const label = mk("text", {
      x: String(sx(tx)),
      y: String(PLOT_H - 4),
      "font-size": "9",
      "text-anchor": "middle",
      fill: "var(--ink-soft)",
    })
    label.textContent = fmt(tx, xStep)
    svg.appendChild(label)
  }
  for (let i = 1; i < 3; i++) {
    const ty = yMin + yStep * i
    svg.appendChild(
      mk("line", { x1: "0", x2: String(PLOT_W), y1: String(sy(ty)), y2: String(sy(ty)), stroke: "var(--grid)" }),
    )
    const label = mk("text", { x: "4", y: String(sy(ty) - 3), "font-size": "9", fill: "var(--ink-soft)" })
    label.textContent = fmt(ty, yStep)
    svg.appendChild(label)
  }
  // Axes
  if (yMin < 0 && yMax > 0)
    svg.appendChild(
      mk("line", {
        x1: "0",
        x2: String(PLOT_W),
        y1: String(sy(0)),
        y2: String(sy(0)),
        stroke: "var(--ink-soft)",
        "stroke-opacity": "0.5",
      }),
    )
  if (xMin < 0 && xMax > 0)
    svg.appendChild(
      mk("line", {
        x1: String(sx(0)),
        x2: String(sx(0)),
        y1: "0",
        y2: String(PLOT_H),
        stroke: "var(--ink-soft)",
        "stroke-opacity": "0.5",
      }),
    )

  const ink = "var(--var-ink)"
  if (plot.kind === "implicit" && plot.segments) {
    for (const [x1, y1, x2, y2] of plot.segments) {
      svg.appendChild(
        mk("line", {
          x1: String(sx(x1)),
          y1: String(sy(y1)),
          x2: String(sx(x2)),
          y2: String(sy(y2)),
          stroke: ink,
          "stroke-width": "1.75",
        }),
      )
    }
  } else if (plot.kind === "scatter" || plot.chartType === "scatter") {
    for (const p of plot.data) {
      if (p.y === null) continue
      svg.appendChild(
        mk("circle", { cx: String(sx(p.x)), cy: String(sy(p.y)), r: "3", fill: ink, "fill-opacity": "0.85" }),
      )
    }
  } else {
    const segments: string[] = []
    let run: string[] = []
    let prevY: number | null = null
    const ySpan = yMax - yMin
    for (const p of plot.data) {
      // Vertical asymptotes break the line instead of smearing across the card,
      // but the finite point right after the jump starts the new run.
      const finite = p.y !== null && Number.isFinite(p.x) && Number.isFinite(p.y)
      const jump = finite && prevY !== null && Math.abs((p.y as number) - prevY) > ySpan * 0.75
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
    for (const pts of segments)
      svg.appendChild(
        mk("polyline", {
          points: pts,
          fill: "none",
          stroke: ink,
          "stroke-width": "2",
          "stroke-linejoin": "round",
          "stroke-linecap": "round",
        }),
      )
  }

  const readout = document.createElement("span")
  readout.className = "np-inline-plot-readout"
  const showPoint = (x: number, y: number) => {
    readout.textContent = `(${fmt(x, xStep / 100)}, ${fmt(y, yStep / 100)})`
    readout.classList.add("np-inline-plot-readout-on")
    return readout.textContent
  }
  svg.addEventListener("pointermove", (e) => {
    const matrix = svg.getScreenCTM()
    if (!matrix) return
    const pixel = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
    if (pixel.x < 0 || pixel.x > PLOT_W || pixel.y < 0 || pixel.y > PLOT_H) return
    showPoint(xMin + (pixel.x / PLOT_W) * (xMax - xMin), yMin + (1 - pixel.y / PLOT_H) * (yMax - yMin))
  })
  svg.addEventListener("pointerleave", () => readout.classList.remove("np-inline-plot-readout-on"))

  const frame = document.createElement("span")
  frame.className = "np-inline-plot-frame"
  svg.setAttribute("role", "img")
  svg.setAttribute("aria-label", plot.label || "Plot")
  frame.appendChild(svg)

  const inspect = document.createElement("input")
  inspect.type = "range"
  inspect.min = "0"
  inspect.max = String(xs.length - 1)
  inspect.value = "0"
  inspect.className = "np-inline-plot-inspect"
  inspect.setAttribute("aria-label", "Inspect plotted coordinates")
  const inspectPoint = () => {
    const index = inspect.valueAsNumber
    inspect.setAttribute("aria-valuetext", showPoint(xs[index], ys[index]))
  }
  inspect.addEventListener("focus", inspectPoint)
  inspect.addEventListener("input", inspectPoint)
  inspect.addEventListener("keydown", (event) => event.stopPropagation())
  inspect.addEventListener("blur", () => readout.classList.remove("np-inline-plot-readout-on"))
  frame.appendChild(inspect)
  el.appendChild(frame)
  el.appendChild(readout)
  return el
}

const SVG_NS = "http://www.w3.org/2000/svg"

export function sparkEl(name: string, spark: Sparkline, onOpen?: () => void) {
  // With nowhere to open, the spark is a labelled picture, not a dead control.
  const button = document.createElement(onOpen ? "button" : "span")
  if (onOpen) (button as HTMLButtonElement).type = "button"
  button.className = "np-spark"
  button.contentEditable = "false"
  if (onOpen) {
    button.title = `Graph of ${name} — click to open`
    button.setAttribute("aria-label", `Open the graph of ${name}`)
  } else {
    button.setAttribute("role", "img")
    button.setAttribute("aria-label", `Graph of ${name}`)
  }
  const svg = document.createElementNS(SVG_NS, "svg")
  svg.setAttribute("viewBox", `0 0 ${SPARK_W} ${SPARK_H}`)
  svg.setAttribute("width", String(SPARK_W))
  svg.setAttribute("height", String(SPARK_H))
  if (spark.axisY !== null) {
    const axis = document.createElementNS(SVG_NS, "line")
    axis.setAttribute("x1", "0")
    axis.setAttribute("x2", String(SPARK_W))
    axis.setAttribute("y1", String(spark.axisY))
    axis.setAttribute("y2", String(spark.axisY))
    axis.setAttribute("class", "np-spark-axis")
    svg.appendChild(axis)
  }
  const path = document.createElementNS(SVG_NS, "path")
  path.setAttribute("d", spark.path)
  path.setAttribute("class", "np-spark-line")
  svg.appendChild(path)
  button.appendChild(svg)
  button.addEventListener("mousedown", (e) => e.preventDefault())
  if (onOpen) {
    button.addEventListener("click", onOpen)
    // Inside the editable host Enter never reaches the button's native
    // activation — the editor consumes the keydown first — so activate
    // explicitly; preventDefault keeps the native click from double-firing.
    button.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key !== "Enter" && (e as KeyboardEvent).key !== " ") return
      e.preventDefault()
      e.stopPropagation()
      onOpen()
    })
  }
  return button
}
