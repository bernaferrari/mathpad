import { plotRuns } from "@/lib/notebook/graph-features"
import type { PlotPayload } from "@/lib/notebook/plot-types"
import { SPARK_H, SPARK_W, type Sparkline } from "@/lib/notebook/sparkline-types"

const PLOT_W = 460
const PLOT_H = 220
// Gutters keep tick labels off the curve: numbers live beside the plot, not on it.
const M = { left: 44, right: 16, top: 22, bottom: 28 }

/** A 1, 2 or 5 × 10ⁿ step that splits `span` into about `target` parts. */
function niceStep(span: number, target: number) {
  const raw = span / target
  const mag = 10 ** Math.floor(Math.log10(raw))
  const norm = raw / mag
  return (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag
}

function ticks(lo: number, hi: number, step: number) {
  const out: number[] = []
  const first = Math.ceil(lo / step - 1e-9)
  for (let k = first; k * step <= hi + step * 1e-9 && out.length < 12; k++) out.push(k * step)
  return out
}

/** A tick label: exactly as many decimals as the step needs, never "-0". */
function tickLabel(value: number, step: number) {
  const places = Math.max(0, -Math.floor(Math.log10(step) + 1e-9))
  if (Math.abs(value) < step * 1e-9) return "0"
  if (Math.abs(value) >= 1e6 || (Math.abs(value) < 1e-4 && value !== 0)) return value.toExponential(1)
  return value.toFixed(Math.min(12, places))
}

/** A point coordinate for people: four significant digits, trailing zeros dropped. */
function pointLabel(value: number, span: number) {
  if (Math.abs(value) <= span * Number.EPSILON * 8) return "0"
  return String(Number(value.toPrecision(4)))
}

interface KeyPoint {
  kind: "max" | "min" | "zero"
  x: number
  y: number
}

/**
 * The points a student looks for on a curve: the highest and lowest turning
 * points and where it crosses zero. Endpoints only count as crossings.
 */
function keyPoints(runs: ReturnType<typeof plotRuns>, xSpan: number, ySpan: number): KeyPoint[] {
  if (ySpan === 0) return []
  const out: KeyPoint[] = []
  const zeros: number[] = []
  // Only absorb floating point noise, such as the last sample of the ball toss.
  const tol = ySpan * Number.EPSILON * 8
  let highest = -Infinity
  let lowest = Infinity
  for (const run of runs) {
    for (const p of run) {
      highest = Math.max(highest, p.y)
      lowest = Math.min(lowest, p.y)
    }
  }
  for (const run of runs) {
    for (let i = 0; i < run.length; i++) {
      const a = run[i - 1],
        b = run[i],
        c = run[i + 1]
      if (Math.abs(b.y) <= tol) zeros.push(b.x)
      else if (c && Math.abs(c.y) > tol && Math.sign(b.y) !== Math.sign(c.y)) {
        zeros.push(b.x + (c.x - b.x) * (-b.y / (c.y - b.y)))
      }

      // Fit the turning point only when both neighbours belong to this branch.
      if (!a || !c || (b.y !== highest && b.y !== lowest)) continue
      const kind = b.y === highest ? "max" : "min"
      if (out.some((p) => p.kind === kind)) continue
      const denom = a.y - 2 * b.y + c.y
      if (denom === 0) continue
      const offset = (a.y - c.y) / (2 * denom)
      const x = b.x + (offset * (c.x - a.x)) / 2
      const y = b.y - ((a.y - c.y) * offset) / 4
      out.push({ kind, x, y })
    }
  }
  // Crowded labels are less useful than the curve. A tangency already has
  // a turning-point label, so don't print another label on top of it.
  if (zeros.length <= 4) {
    for (const x of zeros) {
      if (!out.some((p) => Math.abs(p.x - x) <= xSpan * 1e-9 && Math.abs(p.y) <= tol)) {
        out.push({ kind: "zero", x, y: 0 })
      }
    }
  }
  return out
}

/** An SVG element as plain data, so one drawing renders to the DOM or to markup. */
interface PlotNode {
  tag: string
  attrs: Record<string, string>
  children: PlotNode[]
  text?: string
}

function axisUnit(min: number, max: number) {
  const magnitude = Math.max(Math.abs(min), Math.abs(max))
  return magnitude > 1e100 || (magnitude > 0 && magnitude < 1e-9) ? magnitude : 1
}

/**
 * The plot as a tree: grid, ticks, curve, labelled key points and the hover
 * cursor. Pure — the server draws the same picture the editor does.
 */
function buildPlot(plot: PlotPayload) {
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
  if (!xs.length || !ys.length) return null
  const isCurve = plot.kind !== "implicit" && plot.kind !== "scatter" && plot.chartType !== "scatter"
  const isFunction = isCurve && (plot.kind === "line" || plot.kind === undefined)

  let xMin = Math.min(...xs),
    xMax = Math.max(...xs)
  let yMin = Math.min(...ys),
    yMax = Math.max(...ys)
  if (plot.bounds) [xMin, xMax, yMin, yMax] = plot.bounds
  // Work in scaled coordinates when even the span of two finite values can
  // overflow, or when a very small nonconstant curve would appear flat.
  const xUnit = axisUnit(xMin, xMax)
  const yUnit = axisUnit(yMin, yMax)
  xMin /= xUnit
  xMax /= xUnit
  yMin /= yUnit
  yMax /= yUnit
  const dataYSpan = yMax - yMin
  if (xMax === xMin) {
    const pad = Math.abs(xMax) * 0.5 || 1
    xMin -= pad
    xMax += pad
  }
  if (yMax === yMin) {
    const pad = Math.abs(yMax) * 0.5 || 1
    yMin -= pad
    yMax += pad
  }
  // A function is drawn over exactly the range asked for; points get air.
  if (!isFunction) {
    const padX = (xMax - xMin) * 0.06
    xMin -= padX
    xMax += padX
  }
  // Headroom above and below so the max/min labels sit inside the card.
  const padY = (yMax - yMin) * 0.14
  // A curve that rests on zero (within rounding) keeps zero as its floor.
  const yLoRaw = Math.abs(yMin) <= (yMax - yMin) * Number.EPSILON * 8 ? 0 : yMin
  yMin = yLoRaw >= 0 && yLoRaw - padY < 0 ? 0 : yLoRaw - padY
  yMax += padY

  const xStep = niceStep(xMax - xMin, 5)
  const yStep = niceStep(yMax - yMin, 4)
  const pw = PLOT_W - M.left - M.right
  const ph = PLOT_H - M.top - M.bottom
  const sx = (x: number) => M.left + ((x / xUnit - xMin) / (xMax - xMin)) * pw
  const scaledY = (y: number) => M.top + ph - ((y - yMin) / (yMax - yMin)) * ph
  const sy = (y: number) => scaledY(y / yUnit)
  const yLabel = (y: number) => (Math.abs(y) <= dataYSpan * Number.EPSILON * 8 ? "0" : pointLabel(y * yUnit, 0))

  const mk = (tag: string, attrs: Record<string, string>): PlotNode => ({ tag, attrs, children: [] })
  const svg = mk("svg", {
    viewBox: `0 0 ${PLOT_W} ${PLOT_H}`,
    width: "100%",
    height: "100%",
    preserveAspectRatio: "xMidYMid meet",
    role: "img",
  })
  const text = (x: number, y: number, label: string, attrs: Record<string, string> = {}) => {
    const t = mk("text", { x: x.toFixed(1), y: y.toFixed(1), "font-size": "12", fill: "var(--ink-soft)", ...attrs })
    t.text = label
    svg.children.push(t)
    return t
  }
  const xLabel = (x: number, label: string, attrs: Record<string, string>) => {
    // Even at the largest phone font size a label has to fit at the edge.
    const atEdge = x + label.length * 6 > PLOT_W - 5
    text(atEdge ? PLOT_W - 5 : x, PLOT_H - 8, label, { "text-anchor": atEdge ? "end" : "middle", ...attrs })
  }

  // Key points come first: a crossing of a zero line along the bottom edge is
  // read on the x axis itself, and the plain tick labels make room for it.
  const xSpan = Math.min(Number.MAX_VALUE, (xMax - xMin) * xUnit)
  const runs = isCurve ? plotRuns(plot) : []
  const scaledRuns = yUnit === 1 ? runs : runs.map((run) => run.map(({ x, y }) => ({ x, y: y / yUnit })))
  const marks = plot.sampled ? keyPoints(scaledRuns, xSpan, dataYSpan) : []
  const zeroOnFloor = yMin <= 0 && yMax >= 0 && Math.abs(sy(0) - (M.top + ph)) < 2
  const floorMarks = marks.filter((m) =>
    m.kind === "zero" ? zeroOnFloor : m.kind === "min" && scaledY(m.y) + 18 > PLOT_H - 24,
  )

  // Grid and tick labels, in the gutters.
  for (const scaled of ticks(xMin, xMax, xStep)) {
    const tx = scaled * xUnit
    if (!Number.isFinite(tx)) continue
    const x = sx(tx)
    svg.children.push(
      mk("line", { x1: `${x}`, x2: `${x}`, y1: `${M.top}`, y2: `${M.top + ph}`, stroke: "var(--grid)" }),
    )
    if (floorMarks.some((m) => Math.abs(sx(m.x) - x) < (m.kind === "min" ? 52 : 30))) continue
    xLabel(x, tickLabel(tx, xStep * xUnit), { class: "np-plot-tick" })
  }
  for (const ty of ticks(yMin, yMax, yStep)) {
    if (!Number.isFinite(ty * yUnit)) continue
    const y = scaledY(ty)
    svg.children.push(
      mk("line", { x1: `${M.left}`, x2: `${M.left + pw}`, y1: `${y}`, y2: `${y}`, stroke: "var(--grid)" }),
    )
    const label = tickLabel(ty * yUnit, yStep * yUnit)
    const tick = text(M.left - 7, y + 4, label, { "text-anchor": "end", class: "np-plot-tick" })
    if (label.length > 3) {
      tick.attrs.textLength = String(M.left - 10)
      tick.attrs.lengthAdjust = "spacingAndGlyphs"
    }
  }
  // Axes through zero, else the plot's own edges.
  const axisY = yMin <= 0 && yMax >= 0 ? sy(0) : M.top + ph
  const axisX = xMin <= 0 && xMax >= 0 ? sx(0) : M.left
  const axisStroke = { stroke: "var(--ink-soft)", "stroke-opacity": "0.55" }
  svg.children.push(
    mk("line", { x1: `${M.left}`, x2: `${M.left + pw}`, y1: `${axisY}`, y2: `${axisY}`, ...axisStroke }),
  )
  svg.children.push(mk("line", { x1: `${axisX}`, x2: `${axisX}`, y1: `${M.top}`, y2: `${M.top + ph}`, ...axisStroke }))

  // Unique per drawing: several plots (and the static preview) share one page.
  const clipId = `np-plot-clip-${Math.random().toString(36).slice(2, 10)}`
  const clip = mk("clipPath", { id: clipId })
  clip.children.push(mk("rect", { x: `${M.left}`, y: `${M.top - 2}`, width: `${pw}`, height: `${ph + 4}` }))
  svg.children.push(clip)
  const layer = mk("g", { "clip-path": `url(#${clipId})` })
  svg.children.push(layer)

  const ink = "var(--var-ink)"
  if (plot.kind === "implicit" && plot.segments) {
    for (const [x1, y1, x2, y2] of plot.segments) {
      layer.children.push(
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
  } else if (!isCurve) {
    for (const p of plot.data) {
      if (p.y === null) continue
      layer.children.push(
        mk("circle", { cx: String(sx(p.x)), cy: String(sy(p.y)), r: "3", fill: ink, "fill-opacity": "0.85" }),
      )
    }
  } else {
    for (const run of runs) {
      const pts = run.map((p) => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ")
      layer.children.push(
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
  }

  // Key points, labelled where they are: highest, lowest, and crossings of zero.
  const said: string[] = []
  for (const m of marks) {
    const cx = sx(m.x)
    const cy = scaledY(m.y)
    svg.children.push(
      mk("circle", {
        cx: cx.toFixed(1),
        cy: cy.toFixed(1),
        r: "3.5",
        fill: "var(--paper)",
        stroke: ink,
        "stroke-width": "1.75",
        class: "np-plot-mark",
      }),
    )
    const coords = `(${pointLabel(m.x, xSpan)}, ${yLabel(m.y)})`
    const label = m.kind === "zero" ? coords : `${m.kind} ${coords}`
    const nearLeft = cx < M.left + 48
    const nearRight = cx > M.left + pw - 48
    const anchor = nearLeft ? "start" : nearRight ? "end" : "middle"
    // Max above its point, min below. A crossing sits beside its dot, on the
    // inward side, just over the axis — clear of a curve leaving it upward.
    let lx = cx + (nearLeft ? -2 : nearRight ? 2 : 0)
    let ly = m.kind === "min" ? cy + 18 : cy - 9
    let zeroAnchor = "start"
    if (m.kind === "zero") {
      // A crossing's label goes in the empty quarter beside its dot: above
      // on the side the curve comes from below, never on the branch itself.
      const after = plot.data.find((p) => p.x > m.x + xSpan * 1e-6)
      const rising = after?.y != null && after.y > 0
      let left = rising
      let below = false
      if (left && nearLeft) [left, below] = [false, true]
      else if (!left && nearRight) [left, below] = [true, true]
      lx = cx + (left ? -9 : 9)
      ly = below ? cy + 18 : cy - 7
      zeroAnchor = left ? "end" : "start"
    }
    if (m.kind === "zero" && zeroOnFloor) {
      // On the floor: the crossing's x value, emphasised in the tick row below its dot.
      xLabel(cx, pointLabel(m.x, xSpan), {
        fill: "var(--ink)",
        "font-weight": "600",
        class: "np-plot-label",
      })
    } else
      text(lx, ly, label, {
        "text-anchor": m.kind === "zero" ? zeroAnchor : anchor,
        fill: "var(--ink)",
        "font-size": "12.5",
        "font-weight": "500",
        class: "np-plot-label",
      })
    said.push(
      m.kind === "max"
        ? `highest ${yLabel(m.y)} at ${pointLabel(m.x, xSpan)}`
        : m.kind === "min"
          ? `lowest ${yLabel(m.y)} at ${pointLabel(m.x, xSpan)}`
          : `crosses zero at ${pointLabel(m.x, xSpan)}`,
    )
  }

  // Hover and keyboard both snap a dot to the curve and read its coordinates.
  const cursor = mk("g", { class: "np-plot-cursor", opacity: "0" })
  const guide = mk("line", {
    y1: `${M.top}`,
    y2: `${M.top + ph}`,
    stroke: "var(--ink-soft)",
    "stroke-dasharray": "2 3",
  })
  const dot = mk("circle", { r: "4", fill: ink, stroke: "var(--paper)", "stroke-width": "1.5" })
  cursor.children.push(guide, dot)
  svg.children.push(cursor)

  const name = plot.label ? `Graph of ${plot.label}` : "Plot"
  const range = isFunction ? ` from ${pointLabel(xMin * xUnit, xSpan)} to ${pointLabel(xMax * xUnit, xSpan)}` : ""
  svg.attrs["aria-label"] = `${name}${range}${said.length ? `: ${said.join(", ")}` : ""}`
  return { svg, cursor, guide, dot, xs, ys, sx, sy, pw, ph }
}

const escapeXml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

function nodeMarkup(node: PlotNode): string {
  const attrs = Object.entries(node.attrs)
    .map(([k, v]) => ` ${k}="${escapeXml(v)}"`)
    .join("")
  const inner = (node.text !== undefined ? escapeXml(node.text) : "") + node.children.map(nodeMarkup).join("")
  return `<${node.tag}${attrs}>${inner}</${node.tag}>`
}

/**
 * The inline plot card as HTML, for server-rendered previews. Same tree, same
 * size as the live card, so swapping in the editor moves nothing.
 */
export function inlinePlotMarkup(plot: PlotPayload): string {
  const built = buildPlot(plot)
  const inner = built ? `<span class="np-inline-plot-frame">${nodeMarkup(built.svg)}</span>` : "Empty plot"
  return `<span class="np-inline-plot" contenteditable="false">${inner}</span>`
}

/** Interactive inline graph card for plot/scatter/parametric/polar/implicit results. */
export function inlinePlotEl(plot: PlotPayload) {
  const el = document.createElement("span")
  el.className = "np-inline-plot"
  el.contentEditable = "false"
  const built = buildPlot(plot)
  if (!built) {
    el.textContent = "Empty plot"
    return el
  }
  const { xs, ys, sx, sy, pw, ph } = built
  const dom = new Map<PlotNode, Element>()
  const render = (node: PlotNode): Element => {
    const out = document.createElementNS(SVG_NS, node.tag)
    for (const [k, v] of Object.entries(node.attrs)) out.setAttribute(k, v)
    if (node.text !== undefined) out.textContent = node.text
    for (const child of node.children) out.appendChild(render(child))
    dom.set(node, out)
    return out
  }
  const svg = render(built.svg) as SVGSVGElement
  const cursor = dom.get(built.cursor)!
  const guide = dom.get(built.guide)!
  const dot = dom.get(built.dot)!

  const readout = document.createElement("span")
  readout.className = "np-inline-plot-readout"
  const precise = (v: number) => String(Number(v.toPrecision(6)))
  const showPoint = (x: number, y: number) => {
    readout.textContent = `(${precise(x)}, ${precise(y)})`
    readout.classList.add("np-inline-plot-readout-on")
    if (sx(x) >= M.left && sx(x) <= M.left + pw && sy(y) >= M.top && sy(y) <= M.top + ph) {
      guide.setAttribute("x1", sx(x).toFixed(1))
      guide.setAttribute("x2", sx(x).toFixed(1))
      dot.setAttribute("cx", sx(x).toFixed(1))
      dot.setAttribute("cy", sy(y).toFixed(1))
      cursor.setAttribute("opacity", "1")
    }
    return readout.textContent
  }
  const hide = () => {
    readout.classList.remove("np-inline-plot-readout-on")
    cursor.setAttribute("opacity", "0")
  }
  svg.addEventListener("pointermove", (e) => {
    const matrix = svg.getScreenCTM()
    if (!matrix) return
    const pixel = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
    if (pixel.x < M.left || pixel.x > M.left + pw || pixel.y < 0 || pixel.y > PLOT_H) return hide()
    // Snap to an actual observation. Parametric curves can have several
    // points at the same x, so use both screen coordinates for those plots.
    let best = 0
    let nearest = Infinity
    for (let i = 0; i < xs.length; i++) {
      const dx = sx(xs[i]) - pixel.x
      const dy = plot.sampled ? 0 : sy(ys[i]) - pixel.y
      const distance = dx * dx + dy * dy
      if (distance < nearest) {
        best = i
        nearest = distance
      }
    }
    showPoint(xs[best], ys[best])
  })
  svg.addEventListener("pointerleave", hide)

  const frame = document.createElement("span")
  frame.className = "np-inline-plot-frame"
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
  inspect.addEventListener("blur", hide)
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

/** The mini graph beside `f(x) = …`, as HTML for server-rendered previews. */
export function sparkMarkup(name: string, spark: Sparkline): string {
  const axis =
    spark.axisY !== null
      ? `<line x1="0" x2="${SPARK_W}" y1="${spark.axisY}" y2="${spark.axisY}" class="np-spark-axis"></line>`
      : ""
  return (
    `<span class="np-spark" contenteditable="false" role="img" aria-label="Graph of ${escapeXml(name)}">` +
    `<svg viewBox="0 0 ${SPARK_W} ${SPARK_H}" width="${SPARK_W}" height="${SPARK_H}">${axis}` +
    `<path d="${escapeXml(spark.path)}" class="np-spark-line"></path></svg></span>`
  )
}
