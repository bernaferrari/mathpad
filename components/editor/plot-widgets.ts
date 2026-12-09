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
  if (Math.abs(value) <= span * 1e-9) return "0"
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
function keyPoints(points: { x: number; y: number }[], xSpan: number, ySpan: number): KeyPoint[] {
  if (points.length < 3 || ySpan <= 1e-12) return []
  const out: KeyPoint[] = []
  let hi = 0
  let lo = 0
  points.forEach((p, i) => {
    if (p.y > points[hi].y) hi = i
    if (p.y < points[lo].y) lo = i
  })
  // A turning point between samples: fit a parabola through the three around it.
  // Only a real turning point counts: evenly spaced neighbours on both sides
  // (no gap beside it, so never the spike next to an asymptote). Between
  // samples, a parabola through the three finds the true top.
  const refine = (i: number, kind: "max" | "min"): KeyPoint | null => {
    if (i <= 0 || i >= points.length - 1) return null
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]]
    const h = (c.x - a.x) / 2
    if (Math.abs(b.x - a.x - h) > h * 1e-6 || Math.abs(c.y - a.y) > ySpan * 0.5) return null
    const denom = a.y - 2 * b.y + c.y
    if (Math.abs(denom) < 1e-15) return { kind, ...b }
    const shift = (h * (a.y - c.y)) / (2 * denom)
    return { kind, x: b.x + shift, y: b.y - ((a.y - c.y) * (a.y - c.y)) / (8 * denom) }
  }
  for (const mark of [refine(hi, "max"), refine(lo, "min")]) if (mark) out.push(mark)

  // Candidate crossings: samples that are zero, and sign changes between samples
  // (never across an asymptote jump). Near each crossing keep the best one.
  const tol = ySpan * 1e-9
  const candidates: { x: number; err: number }[] = []
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    if (Math.abs(a.y) <= tol) candidates.push({ x: a.x, err: Math.abs(a.y) })
    const b = points[i + 1]
    if (b && Math.abs(a.y) > tol && Math.abs(b.y) > tol && Math.sign(a.y) !== Math.sign(b.y)) {
      if (Math.abs(b.y - a.y) < ySpan * 0.75) candidates.push({ x: a.x + ((b.x - a.x) * -a.y) / (b.y - a.y), err: 0 })
    }
  }
  const zeros: { x: number; err: number }[] = []
  for (const c of candidates) {
    const last = zeros[zeros.length - 1]
    if (last && c.x - last.x <= xSpan / 50) {
      if (c.err < last.err) zeros[zeros.length - 1] = c
    } else zeros.push(c)
  }
  if (zeros.length <= 4) for (const z of zeros) out.push({ kind: "zero", x: z.x, y: 0 })
  return out
}

/** An SVG element as plain data, so one drawing renders to the DOM or to markup. */
interface PlotNode {
  tag: string
  attrs: Record<string, string>
  children: PlotNode[]
  text?: string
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
  const dataYSpan = yMax - yMin
  if (xMax - xMin < 1e-12) {
    xMin -= 1
    xMax += 1
  }
  if (yMax - yMin < 1e-12) {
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
  const yLoRaw = Math.abs(yMin) <= (yMax - yMin) * 1e-9 ? 0 : yMin
  yMin = yLoRaw >= 0 && yLoRaw - padY < 0 ? 0 : yLoRaw - padY
  yMax += padY

  const xStep = niceStep(xMax - xMin, 5)
  const yStep = niceStep(yMax - yMin, 4)
  const pw = PLOT_W - M.left - M.right
  const ph = PLOT_H - M.top - M.bottom
  const sx = (x: number) => M.left + ((x - xMin) / (xMax - xMin)) * pw
  const sy = (y: number) => M.top + ph - ((y - yMin) / (yMax - yMin)) * ph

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

  // Key points come first: a crossing of a zero line along the bottom edge is
  // read on the x axis itself, and the plain tick labels make room for it.
  const xSpan = xMax - xMin
  const samples = plot.data.filter(
    (p): p is { x: number; y: number } => p.y !== null && Number.isFinite(p.x) && Number.isFinite(p.y),
  )
  const marks = isFunction ? keyPoints(samples, xSpan, dataYSpan) : []
  const zeroOnFloor = yMin <= 0 && yMax >= 0 && Math.abs(sy(0) - (M.top + ph)) < 2
  const floorMarks = zeroOnFloor ? marks.filter((m) => m.kind === "zero").map((m) => sx(m.x)) : []

  // Grid and tick labels, in the gutters.
  for (const tx of ticks(xMin, xMax, xStep)) {
    const x = sx(tx)
    svg.children.push(
      mk("line", { x1: `${x}`, x2: `${x}`, y1: `${M.top}`, y2: `${M.top + ph}`, stroke: "var(--grid)" }),
    )
    if (floorMarks.some((fx) => Math.abs(fx - x) < 30)) continue
    text(x, PLOT_H - 8, tickLabel(tx, xStep), { "text-anchor": "middle", class: "np-plot-tick" })
  }
  for (const ty of ticks(yMin, yMax, yStep)) {
    const y = sy(ty)
    svg.children.push(
      mk("line", { x1: `${M.left}`, x2: `${M.left + pw}`, y1: `${y}`, y2: `${y}`, stroke: "var(--grid)" }),
    )
    text(M.left - 7, y + 4, tickLabel(ty, yStep), { "text-anchor": "end", class: "np-plot-tick" })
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
  const curve: { x: number; y: number }[] = []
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
      if (finite) {
        run.push(`${sx(p.x).toFixed(1)},${sy(p.y as number).toFixed(1)}`)
        curve.push({ x: p.x, y: p.y as number })
      }
      prevY = p.y
    }
    if (run.length) segments.push(run.join(" "))
    for (const pts of segments)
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

  // Key points, labelled where they are: highest, lowest, and crossings of zero.
  const said: string[] = []
  for (const m of marks) {
    const cx = sx(m.x)
    const cy = sy(m.y)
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
    const coords = `(${pointLabel(m.x, xSpan)}, ${pointLabel(m.y, dataYSpan || 1)})`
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
      const after = samples.find((p) => p.x > m.x + xSpan * 1e-6)
      const rising = after ? after.y > 0 : false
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
      text(Math.min(cx, PLOT_W - 18), PLOT_H - 8, pointLabel(m.x, xSpan), {
        "text-anchor": "middle",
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
        ? `highest ${pointLabel(m.y, dataYSpan || 1)} at ${pointLabel(m.x, xSpan)}`
        : m.kind === "min"
          ? `lowest ${pointLabel(m.y, dataYSpan || 1)} at ${pointLabel(m.x, xSpan)}`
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
  const range = isFunction ? ` from ${pointLabel(xMin, xSpan)} to ${pointLabel(xMax, xSpan)}` : ""
  svg.attrs["aria-label"] = `${name}${range}${said.length ? `: ${said.join(", ")}` : ""}`
  return { svg, cursor, guide, dot, xs, ys, curve, sx, sy, xMin, xMax, yMin, yMax, xSpan, pw, ph }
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
  const { xs, ys, curve, sx, sy, xMin, xMax, yMin, yMax, xSpan, pw } = built
  const ph = built.ph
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
    if (x >= xMin && x <= xMax && y >= yMin && y <= yMax) {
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
    const x = xMin + ((pixel.x - M.left) / pw) * xSpan
    if (curve.length) {
      let best = curve[0]
      for (const p of curve) if (Math.abs(p.x - x) < Math.abs(best.x - x)) best = p
      showPoint(best.x, best.y)
    } else showPoint(x, yMin + (1 - (pixel.y - M.top) / ph) * (yMax - yMin))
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
