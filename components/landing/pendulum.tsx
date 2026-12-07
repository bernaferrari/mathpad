"use client"

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react"
import { formatDecimal, getNumberStyle, type DecimalMark } from "@/lib/notebook/locale"

const REST_DEG = 14
const REST_RAD = (REST_DEG * Math.PI) / 180
const MAX_PULL_RAD = (65 * Math.PI) / 180
const MAX_SIM_RAD = (76 * Math.PI) / 180
const MAX_OMEGA = 5.4

const PIVOT_X = 110
const PIVOT_Y = 24
const BOB_R = 11

const MIN_METRES = 0.25
const MAX_METRES = 9
const MIN_DRAWN = 80 // 0.25 m
const MAX_DRAWN = 190 // 9 m
const INITIAL_DRAWN = 102 // 1 m

// Inline unit factors so the landing page doesn't pull the full unit catalog.
const LENGTH_TO_M: Record<string, number> = {
  m: 1,
  meter: 1,
  meters: 1,
  metre: 1,
  metres: 1,
  cm: 0.01,
  mm: 0.001,
  km: 1000,
  um: 1e-6,
  µm: 1e-6,
  nm: 1e-9,
  in: 0.0254,
  inch: 0.0254,
  inches: 0.0254,
  ft: 0.3048,
  foot: 0.3048,
  feet: 0.3048,
  yd: 0.9144,
  mi: 1609.344,
}
const TIME_TO_S: Record<string, number> = {
  s: 1,
  sec: 1,
  second: 1,
  seconds: 1,
  ms: 0.001,
  us: 1e-6,
  µs: 1e-6,
  ns: 1e-9,
  min: 60,
  minute: 60,
  minutes: 60,
  h: 3600,
  hr: 3600,
  hour: 3600,
  hours: 3600,
}

const LENGTH_ASSIGN_RE =
  /^(\s*L\s*=\s*)(\d[\d_]*(?:[.,]\d+)?)(\s*(?:m|meter|meters|metre|metres|cm|mm|km|um|µm|nm|in|inch|inches|ft|foot|feet|yd|mi)\b)/

const drawnFromMetres = (metres: number) => Math.min(MAX_DRAWN, Math.max(MIN_DRAWN, 58 + 44 * Math.sqrt(metres)))

const metresFromDrawn = (drawn: number) => {
  const root = Math.max(0, (drawn - 58) / 44)
  return Math.min(MAX_METRES, Math.max(MIN_METRES, root * root))
}

/** iOS rubber-band tension past a limit: follows at 0.55 at first, never hits a dead stop. */
const rubberBand = (over: number, dimension: number) =>
  Math.sign(over) * (1 - 1 / ((Math.abs(over) * 0.55) / dimension + 1)) * dimension

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function positiveQuantity(value: unknown, unit: "m" | "s"): number | null {
  if (
    !value ||
    typeof value !== "object" ||
    !("__custom_type" in value) ||
    value.__custom_type !== "quantity" ||
    !("val" in value) ||
    typeof value.val !== "number" ||
    !("unit" in value) ||
    typeof value.unit !== "string"
  )
    return null
  const table = unit === "m" ? LENGTH_TO_M : TIME_TO_S
  const factor = Object.hasOwn(table, value.unit) ? table[value.unit] : undefined
  if (factor === undefined) return null
  const converted = value.val * factor
  return Number.isFinite(converted) && converted > 0 ? converted : null
}

/** Locate the last `L = <num> <unit>` assignment and format a new length in its unit. */
export function findLengthEdit(
  text: string,
  nextMetres: number,
  decimal: DecimalMark = getNumberStyle().decimal,
): { lineIndex: number; from: number; to: number; next: string } | null {
  const lines = text.split("\n")
  let inFence = false
  let match: { lineIndex: number; from: number; to: number; unit: string; usedComma: boolean } | null = null
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trimStart().startsWith("```")) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    const m = lines[i].match(LENGTH_ASSIGN_RE)
    if (!m) continue
    const unit = m[3].trim()
    if (!Object.hasOwn(LENGTH_TO_M, unit)) continue
    match = {
      lineIndex: i,
      from: m[1].length,
      to: m[1].length + m[2].length,
      unit,
      usedComma: m[2].includes(","),
    }
  }
  if (!match) return null
  const factor = LENGTH_TO_M[match.unit]
  const raw = nextMetres / factor
  let formatted: string
  if (raw >= 10) formatted = String(Math.round(raw))
  else if (raw >= 1) formatted = String(Number(raw.toFixed(1)))
  else formatted = String(Number((Math.round(raw * 20) / 20).toFixed(2)))
  const mark = match.usedComma ? "," : decimal
  if (mark === ",") formatted = formatted.replace(".", ",")
  return { lineIndex: match.lineIndex, from: match.from, to: match.to, next: formatted }
}

function arcPath(radius: number, fromRad: number, toRad: number): string {
  const x1 = PIVOT_X + radius * Math.sin(fromRad)
  const y1 = PIVOT_Y + radius * Math.cos(fromRad)
  const x2 = PIVOT_X + radius * Math.sin(toRad)
  const y2 = PIVOT_Y + radius * Math.cos(toRad)
  const sweep = toRad >= fromRad ? 0 : 1
  return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${radius.toFixed(1)} ${radius.toFixed(1)} 0 0 ${sweep} ${x2.toFixed(1)} ${y2.toFixed(1)}`
}

// Constant initial attributes so SSR renders crisp geometry and React never
// overwrites rAF-driven SVG attributes during subsequent re-renders.
const INITIAL_ARM_TRANSFORM = `rotate(${-REST_DEG} ${PIVOT_X} ${PIVOT_Y})`
const INITIAL_STRING_Y2 = PIVOT_Y + INITIAL_DRAWN - BOB_R + 1
const INITIAL_SHADOW_CY = PIVOT_Y + INITIAL_DRAWN + 3
const INITIAL_BOB_TRANSFORM = `translate(0 ${INITIAL_DRAWN})`
const INITIAL_LABEL_TRANSFORM = `translate(${PIVOT_X + 6} ${PIVOT_Y + INITIAL_DRAWN * 0.5})`
const INITIAL_AXIS_Y2 = PIVOT_Y + INITIAL_DRAWN + BOB_R + 6
const INITIAL_ARC_D = arcPath(INITIAL_DRAWN, -REST_RAD, REST_RAD)
const INITIAL_TRAIL_D = arcPath(INITIAL_DRAWN, 0, 0)

interface PendulumProps {
  variables: Record<string, unknown> | null
  onLengthChange?: (metres: number, scrub: boolean) => void
}

type DragMode = "idle" | "swing" | "resize"

export function Pendulum({ variables, onLengthChange }: PendulumProps) {
  const id = useId().replace(/:/g, "")
  const length = positiveQuantity(variables?.L, "m")
  const period = positiveQuantity(variables?.T, "s")
  const metres = length ?? 1
  const targetDrawn = drawnFromMetres(metres)
  // Real time while it stays watchable; extreme lengths are clamped, not faked.
  const half = length !== null && period !== null ? Math.min(6, Math.max(0.35, period / 2)) : null

  const svgRef = useRef<SVGSVGElement>(null)
  const armRef = useRef<SVGGElement>(null)
  const stringRef = useRef<SVGLineElement>(null)
  const shadowRef = useRef<SVGEllipseElement>(null)
  const bobGroupRef = useRef<SVGGElement>(null)
  const labelGroupRef = useRef<SVGGElement>(null)
  const axisRef = useRef<SVGLineElement>(null)
  const arcRef = useRef<SVGPathElement>(null)
  const trailRef = useRef<SVGPathElement>(null)

  const onLengthChangeRef = useRef(onLengthChange)
  useEffect(() => {
    onLengthChangeRef.current = onLengthChange
  }, [onLengthChange])

  const [dragMode, setDragMode] = useState<DragMode>("idle")
  const [liveMetres, setLiveMetres] = useState(metres)

  const simRef = useRef({
    theta: REST_RAD,
    omega: 0,
    drawn: targetDrawn,
    drawnVel: 0,
    targetDrawn,
    half,
    peakRad: REST_RAD,
    dragging: false,
    resizing: false,
    reducedMotion: false,
    lastEmittedMetres: -1,
  })

  useEffect(() => {
    simRef.current.targetDrawn = targetDrawn
    simRef.current.half = half
  }, [targetDrawn, half])

  const dragRef = useRef<{
    pointerId: number
    startClientX: number
    startClientY: number
    startDist: number
    moved: boolean
    resizing: boolean
    lastMoveTime: number
    samples: { t: number; theta: number }[]
  } | null>(null)

  // Paint all SVG geometry directly from mutable physics state — zero React renders per frame.
  const paint = (state: typeof simRef.current) => {
    const { theta, omega, drawn, dragging } = state
    const deg = (-theta * 180) / Math.PI
    armRef.current?.setAttribute("transform", `rotate(${deg.toFixed(2)} ${PIVOT_X} ${PIVOT_Y})`)
    stringRef.current?.setAttribute("y2", (PIVOT_Y + drawn - BOB_R + 1).toFixed(1))
    shadowRef.current?.setAttribute("cy", (PIVOT_Y + drawn + 3).toFixed(1))
    bobGroupRef.current?.setAttribute("transform", `translate(0 ${drawn.toFixed(1)})`)
    axisRef.current?.setAttribute("y2", (PIVOT_Y + drawn + BOB_R + 6).toFixed(1))

    if (labelGroupRef.current) {
      labelGroupRef.current.setAttribute("transform", `translate(${PIVOT_X + 6} ${(PIVOT_Y + drawn * 0.5).toFixed(1)})`)
    }

    const span = clamp(Math.max(REST_RAD, Math.abs(theta), state.peakRad), REST_RAD, MAX_SIM_RAD)
    arcRef.current?.setAttribute("d", arcPath(drawn, -span, span))

    if (trailRef.current) {
      const speed = Math.abs(omega)
      if (dragging || speed < 0.35 || state.half === null) {
        trailRef.current.setAttribute("opacity", "0")
      } else {
        const trailRad = clamp(omega * 0.085, -0.46, 0.46)
        const opacity = clamp((speed - 0.35) * 0.24, 0, 0.55)
        trailRef.current.setAttribute("d", arcPath(drawn, theta - trailRad, theta))
        trailRef.current.setAttribute("opacity", opacity.toFixed(3))
      }
    }
  }

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
    const syncMotion = () => {
      simRef.current.reducedMotion = mq.matches
      if (mq.matches) {
        simRef.current.theta = 0
        simRef.current.omega = 0
        simRef.current.peakRad = REST_RAD
        paint(simRef.current)
      }
    }
    syncMotion()
    mq.addEventListener("change", syncMotion)

    let raf = 0
    let lastTime = performance.now()
    paint(simRef.current)

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000))
      lastTime = now
      const s = simRef.current

      // Smooth critically damped spring for string length when not actively dragged.
      if (!s.dragging) {
        const diff = s.targetDrawn - s.drawn
        if (Math.abs(diff) > 0.05 || Math.abs(s.drawnVel) > 0.05) {
          const acc = diff * 210 - s.drawnVel * 28
          s.drawnVel += acc * dt
          s.drawn += s.drawnVel * dt
        } else {
          s.drawn = s.targetDrawn
          s.drawnVel = 0
        }
      }

      if (!s.dragging) {
        if (s.reducedMotion || s.half === null) {
          // Ease peacefully to rest when paused or reduced-motion is active.
          s.theta += (0 - s.theta) * Math.min(1, dt * 8)
          s.omega = 0
          s.peakRad += (REST_RAD - s.peakRad) * Math.min(1, dt * 4)
        } else {
          // Real nonlinear pendulum dynamics matched to the notebook's period (2 * half).
          const omega0 = Math.PI / s.half
          const steps = 4
          const subDt = dt / steps
          const restEnergy = omega0 * omega0 * (1 - Math.cos(REST_RAD))
          const maxEnergy = omega0 * omega0 * (1 - Math.cos(MAX_SIM_RAD))

          for (let i = 0; i < steps; i++) {
            const energy = 0.5 * s.omega * s.omega + omega0 * omega0 * (1 - Math.cos(s.theta))
            // Above resting swing: gentle physical damping settles throws smoothly.
            // Below resting swing: quiet escapement keeps the studio sway alive.
            let damping = 0
            if (energy > restEnergy * 1.03) {
              damping = 0.32
            } else if (energy < restEnergy * 0.96) {
              damping = -0.35
            }
            const alpha = -(omega0 * omega0) * Math.sin(s.theta) - damping * s.omega
            s.omega += alpha * subDt
            s.theta += s.omega * subDt

            // Soft ceiling on total energy so wild flicks stay below the ceiling beam.
            const nextEnergy = 0.5 * s.omega * s.omega + omega0 * omega0 * (1 - Math.cos(s.theta))
            if (nextEnergy > maxEnergy && Math.abs(s.omega) > 0.01) {
              const targetKinetic = Math.max(0, maxEnergy - omega0 * omega0 * (1 - Math.cos(s.theta)))
              s.omega = Math.sign(s.omega) * Math.sqrt(2 * targetKinetic)
            }
            if (Math.abs(s.theta) < 0.002 && Math.abs(s.omega) < 0.002) {
              s.omega = omega0 * REST_RAD * 0.35
            }
          }

          // Envelope arc gently follows the current peak amplitude.
          const currentAmp = Math.abs(s.theta)
          if (currentAmp > s.peakRad) s.peakRad = currentAmp
          else s.peakRad += (Math.max(REST_RAD, currentAmp) - s.peakRad) * Math.min(1, dt * 0.9)
        }
      }

      paint(s)
      raf = requestAnimationFrame(tick)
    }

    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      mq.removeEventListener("change", syncMotion)
    }
  }, [])

  const clientToSvg = (clientX: number, clientY: number) => {
    const svg = svgRef.current
    if (!svg) return null
    const ctm = svg.getScreenCTM()
    if (!ctm) return null
    const pt = svg.createSVGPoint()
    pt.x = clientX
    pt.y = clientY
    const mapped = pt.matrixTransform(ctm.inverse())
    return { x: mapped.x, y: mapped.y }
  }

  const endDrag = (pointerId: number, cancelled: boolean) => {
    const d = dragRef.current
    if (!d || d.pointerId !== pointerId) return
    dragRef.current = null
    const s = simRef.current
    s.dragging = false
    s.resizing = false
    s.drawnVel = 0
    setDragMode("idle")

    if (cancelled || s.reducedMotion || s.half === null) return

    if (!d.moved) {
      // Quick click/tap on the bob: give it a playful push.
      const dir = Math.abs(s.omega) > 0.08 ? Math.sign(s.omega) : s.theta >= 0 ? -1 : 1
      s.omega = clamp(s.omega + dir * 2.1, -MAX_OMEGA, MAX_OMEGA)
      return
    }

    const now = performance.now()
    // Sitting still > 90ms before release means placed, not thrown.
    if (now - d.lastMoveTime > 90 || d.samples.length < 2) {
      s.omega = 0
      return
    }

    const latest = d.samples[d.samples.length - 1]
    let anchor = d.samples[0]
    for (let i = d.samples.length - 2; i >= 0; i--) {
      anchor = d.samples[i]
      if (latest.t - anchor.t >= 45) break
    }
    const dt = (latest.t - anchor.t) / 1000
    if (dt > 0.008) {
      s.omega = clamp((latest.theta - anchor.theta) / dt, -MAX_OMEGA, MAX_OMEGA)
    } else {
      s.omega = 0
    }
  }

  const handlePointerDown = (e: ReactPointerEvent<SVGGElement>) => {
    // On phones the pendulum is a picture of the answer, not a toy: a finger
    // landing on it must scroll the page. L is changed in the notebook instead.
    if (e.pointerType === "touch") return
    if (e.button !== 0 && e.pointerType === "mouse") return
    e.preventDefault()
    e.stopPropagation()
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* synthetic events in tests may not have an active pointerId */
    }
    const pt = clientToSvg(e.clientX, e.clientY)
    const startDist = pt ? Math.hypot(pt.x - PIVOT_X, pt.y - PIVOT_Y) : simRef.current.drawn
    const now = performance.now()
    simRef.current.dragging = true
    simRef.current.resizing = false
    simRef.current.omega = 0
    simRef.current.lastEmittedMetres = -1
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startDist,
      moved: false,
      resizing: false,
      lastMoveTime: now,
      samples: [{ t: now, theta: simRef.current.theta }],
    }
    setDragMode("swing")
    paint(simRef.current)
  }

  const handlePointerMove = (e: ReactPointerEvent<SVGGElement>) => {
    const d = dragRef.current
    if (!d || d.pointerId !== e.pointerId) return
    const travel = Math.hypot(e.clientX - d.startClientX, e.clientY - d.startClientY)
    const threshold = e.pointerType === "touch" ? 8 : 3
    if (!d.moved && travel < threshold) return
    d.moved = true

    const pt = clientToSvg(e.clientX, e.clientY)
    if (!pt) return
    const dx = pt.x - PIVOT_X
    const dy = pt.y - PIVOT_Y
    const rawAngle = Math.atan2(dx, Math.max(14, dy))
    const absAngle = Math.abs(rawAngle)
    const boundedAngle =
      absAngle <= MAX_PULL_RAD
        ? rawAngle
        : Math.sign(rawAngle) * (MAX_PULL_RAD + rubberBand(absAngle - MAX_PULL_RAD, (35 * Math.PI) / 180))

    const s = simRef.current
    s.theta = boundedAngle
    if (Math.abs(boundedAngle) > s.peakRad) s.peakRad = Math.abs(boundedAngle)

    // Unlock radial length resizing only after deliberate radial intent (>10px)
    // so a casual sideways pull-and-flick doesn't accidentally alter L.
    const dist = Math.hypot(dx, dy)
    if (!d.resizing && Math.abs(dist - d.startDist) > 10) {
      d.resizing = true
      s.resizing = true
      setDragMode("resize")
    }
    if (d.resizing) {
      let visualDrawn = dist
      if (dist < MIN_DRAWN) visualDrawn = MIN_DRAWN + rubberBand(dist - MIN_DRAWN, 28)
      else if (dist > MAX_DRAWN) visualDrawn = MAX_DRAWN + rubberBand(dist - MAX_DRAWN, 32)
      s.drawn = visualDrawn
      const nextMetres = metresFromDrawn(clamp(dist, MIN_DRAWN, MAX_DRAWN))
      const rounded = nextMetres < 1 ? Math.round(nextMetres * 20) / 20 : Math.round(nextMetres * 10) / 10
      if (rounded !== s.lastEmittedMetres) {
        s.lastEmittedMetres = rounded
        setLiveMetres(rounded)
        onLengthChangeRef.current?.(rounded, true)
      }
    }

    const now = performance.now()
    d.lastMoveTime = now
    d.samples.push({ t: now, theta: boundedAngle })
    while (d.samples.length > 10 || (d.samples.length > 2 && now - d.samples[0].t > 120)) {
      d.samples.shift()
    }
    paint(s)
  }

  const handleKeyDown = (e: KeyboardEvent<SVGGElement>) => {
    const step = e.shiftKey ? 1 : 0.25
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      e.preventDefault()
      const next = clamp(Math.round((metres + step) * 20) / 20, MIN_METRES, MAX_METRES)
      onLengthChangeRef.current?.(next, false)
      return
    }
    if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      e.preventDefault()
      const next = clamp(Math.round((metres - step) * 20) / 20, MIN_METRES, MAX_METRES)
      onLengthChangeRef.current?.(next, false)
      return
    }
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault()
      const s = simRef.current
      if (!s.reducedMotion && s.half !== null) {
        const dir = Math.abs(s.omega) > 0.08 ? Math.sign(s.omega) : 1
        s.omega = clamp(s.omega + dir * 2.4, -MAX_OMEGA, MAX_OMEGA)
      }
    }
  }

  const scaleMarks = [0.25, 1, 4, 9]
  const pillText = dragMode === "resize" ? `${formatDecimal(liveMetres, liveMetres < 1 ? 2 : 1, 0)} m` : "L"
  const pillWidth = dragMode === "resize" ? Math.max(38, pillText.length * 7.2 + 10) : 15
  const pillTextX = dragMode === "resize" ? pillWidth / 2 - 2 : 5.5

  return (
    <figure className="np-pendulum mt-2 grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] items-center gap-2 border-t border-border/50 pt-1 select-none lg:mx-auto lg:mt-0 lg:block lg:w-full lg:max-w-60 lg:border-0 lg:pt-0">
      <svg
        ref={svgRef}
        viewBox="0 0 220 228"
        className="h-[clamp(7.5rem,22dvh,10.5rem)] w-full overflow-visible lg:h-auto"
      >
        <defs>
          <radialGradient id={`${id}-bob`} cx="35%" cy="32%" r="75%">
            <stop offset="0%" stopColor="oklch(0.97 0.02 85)" />
            <stop offset="38%" stopColor="oklch(0.74 0.09 75)" />
            <stop offset="100%" stopColor="oklch(0.42 0.07 60)" />
          </radialGradient>
          <linearGradient id={`${id}-beam`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--ink-soft)" stopOpacity="0.35" />
            <stop offset="100%" stopColor="var(--ink-soft)" stopOpacity="0.7" />
          </linearGradient>
          <pattern id={`${id}-hatch`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" stroke="var(--ink-soft)" strokeOpacity="0.45" strokeWidth="1.2" />
          </pattern>
        </defs>

        {/* Ceiling: a hatched beam, as in a physics diagram. */}
        <rect x="62" y="8" width="96" height="9" fill={`url(#${id}-hatch)`} />
        <line x1="62" x2="158" y1="17" y2="17" stroke={`url(#${id}-beam)`} strokeWidth="1.5" />

        {/* Reference: vertical through the pivot, dynamic swing arc, and quiet scale ticks while resizing. */}
        <line
          ref={axisRef}
          x1={PIVOT_X}
          x2={PIVOT_X}
          y1={PIVOT_Y}
          y2={INITIAL_AXIS_Y2}
          stroke="var(--ink-soft)"
          strokeOpacity="0.38"
          strokeDasharray="2 4"
        />
        <g
          aria-hidden="true"
          className="transition-opacity duration-150"
          style={{ opacity: dragMode === "resize" ? 1 : 0 }}
        >
          {scaleMarks.map((mark) => {
            const y = PIVOT_Y + drawnFromMetres(mark)
            return (
              <g key={mark}>
                <line
                  x1={PIVOT_X - 4}
                  x2={PIVOT_X + 4}
                  y1={y}
                  y2={y}
                  stroke="var(--def-ink)"
                  strokeOpacity="0.45"
                  strokeWidth="1"
                />
                <text
                  x={PIVOT_X - 8}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9.5"
                  fill="var(--ink-soft)"
                  className="tabular-nums"
                >
                  {mark} m
                </text>
              </g>
            )
          })}
        </g>
        <path
          ref={arcRef}
          d={INITIAL_ARC_D}
          fill="none"
          stroke="var(--ink-soft)"
          strokeOpacity={dragMode !== "idle" ? "0.52" : "0.35"}
          strokeDasharray="1 3"
          strokeLinecap="round"
        />
        {/* Motion trail: luminous when flung or swinging wide, invisible at rest. */}
        <path
          ref={trailRef}
          d={INITIAL_TRAIL_D}
          fill="none"
          stroke="oklch(0.74 0.09 75)"
          strokeWidth="3.5"
          strokeLinecap="round"
          opacity="0"
        />

        {/* The swinging arm: string, L badge, and draggable brass bob move together. */}
        <g ref={armRef} className={half === null ? undefined : "np-pendulum-arm"} transform={INITIAL_ARM_TRANSFORM}>
          <line
            ref={stringRef}
            x1={PIVOT_X}
            x2={PIVOT_X}
            y1={PIVOT_Y}
            y2={INITIAL_STRING_Y2}
            stroke="var(--ink)"
            strokeOpacity="0.82"
            strokeWidth="1.25"
          />
          <ellipse
            ref={shadowRef}
            cx={PIVOT_X + 2}
            cy={INITIAL_SHADOW_CY}
            rx={BOB_R}
            ry={BOB_R * 0.9}
            fill="var(--ink)"
            opacity="0.1"
          />
          {/* L, in the accent its definition wears on the page; shows live value while resizing. */}
          <g ref={labelGroupRef} transform={INITIAL_LABEL_TRANSFORM}>
            <rect
              x="-2"
              y="-12"
              width={pillWidth}
              height="17"
              rx="3.5"
              fill={
                dragMode === "resize"
                  ? "color-mix(in oklch, var(--def-ink) 16%, var(--paper))"
                  : "color-mix(in oklch, var(--def-ink) 8%, var(--paper))"
              }
              stroke={
                dragMode === "resize"
                  ? "color-mix(in oklch, var(--def-ink) 55%, transparent)"
                  : "color-mix(in oklch, var(--def-ink) 25%, transparent)"
              }
              strokeWidth="1"
            />
            <text
              x={pillTextX}
              y="1"
              textAnchor="middle"
              fontSize="12.5"
              fontStyle={dragMode === "resize" ? "normal" : "italic"}
              fontFamily={
                dragMode === "resize" ? "var(--font-sans)" : '"NP Math Letters", "STIX Two Math", Georgia, serif'
              }
              fill="var(--def-ink)"
              className="tabular-nums"
            >
              {pillText}
            </text>
          </g>

          {/* Interactive bob: drag sideways to pull/flick, up/down to resize L, click to push. */}
          <g
            ref={bobGroupRef}
            transform={INITIAL_BOB_TRANSFORM}
            role="slider"
            tabIndex={0}
            aria-label="Pendulum bob — drag to swing or resize length L"
            aria-valuemin={MIN_METRES}
            aria-valuemax={MAX_METRES}
            aria-valuenow={Number(metres.toFixed(2))}
            aria-valuetext={`${formatDecimal(metres, 2, 0)} metres`}
            data-dragging={dragMode !== "idle" ? dragMode : undefined}
            className="np-pendulum-bob"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={(e) => endDrag(e.pointerId, false)}
            onPointerCancel={(e) => endDrag(e.pointerId, true)}
            onLostPointerCapture={(e) => endDrag(e.pointerId, false)}
            onKeyDown={handleKeyDown}
          >
            {/* Generous invisible hit area for effortless grab on mouse & touch. */}
            <circle cx={PIVOT_X} cy={PIVOT_Y} r="26" fill="transparent" />
            {/* Quiet hover/active ring so the bob invites touch without visual noise. */}
            <circle cx={PIVOT_X} cy={PIVOT_Y} r={BOB_R + 5.5} className="np-pendulum-halo" />
            <circle cx={PIVOT_X} cy={PIVOT_Y} r={BOB_R} fill={`url(#${id}-bob)`} />
            <circle
              cx={PIVOT_X}
              cy={PIVOT_Y}
              r={BOB_R}
              fill="none"
              stroke="oklch(0.35 0.05 60)"
              strokeOpacity="0.52"
              strokeWidth="0.75"
            />
          </g>
        </g>

        {/* Pivot on top of the string. */}
        <circle
          cx={PIVOT_X}
          cy={PIVOT_Y}
          r="3.5"
          fill="var(--paper)"
          stroke="var(--ink)"
          strokeOpacity="0.75"
          strokeWidth="1.25"
        />
      </svg>
      <figcaption className="text-[12px] leading-snug text-muted-foreground tabular-nums lg:mt-1 lg:text-center">
        {half === null || period === null ? (
          variables === null ? (
            "Calculating swing time…"
          ) : (
            "Use a positive length L and time T to see the swing."
          )
        ) : (
          <>
            One swing every <span className="font-medium text-foreground">{formatDecimal(period, 2, 2)} s</span>
            {half !== period / 2 ? (
              <span className="block text-[11px]">shown at a watchable pace</span>
            ) : dragMode === "resize" ? (
              <span className="block text-[11px] text-foreground/80">
                L = {formatDecimal(liveMetres, liveMetres < 1 ? 2 : 1, 0)} m · release to swing
              </span>
            ) : dragMode === "swing" ? (
              <span className="block text-[11px] text-foreground/80">Release to swing · pull down to lengthen</span>
            ) : (
              <span className="block text-[11px] text-muted-foreground/80">
                <span className="pointer-coarse:hidden">Drag the bob to swing or resize</span>
                <span className="hidden pointer-coarse:inline">Edit L to change the swing</span>
              </span>
            )}
          </>
        )}
      </figcaption>
    </figure>
  )
}
