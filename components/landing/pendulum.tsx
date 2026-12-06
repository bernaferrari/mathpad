"use client"

import { useId } from "react"
import { formatDecimal } from "@/lib/notebook/locale"

const SWING_DEG = 14

// Inline unit factors so the landing page doesn't pull the full 48 KB unit catalog.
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

export function Pendulum({ variables }: { variables: Record<string, unknown> | null }) {
  const id = useId().replace(/:/g, "")
  const length = positiveQuantity(variables?.L, "m")
  const period = positiveQuantity(variables?.T, "s")
  const metres = length ?? 1
  // Square-root scale: 25 cm to 10 m all fit, and longer still reads longer.
  const drawn = Math.min(176, Math.max(62, 58 + 62 * Math.sqrt(metres)))
  // Real time while it stays watchable; extreme lengths are clamped, not faked.
  const half = length !== null && period !== null ? Math.min(6, Math.max(0.35, period / 2)) : null
  const pivot = { x: 110, y: 30 }
  const bobR = 11
  const rad = (SWING_DEG * Math.PI) / 180
  const arcR = drawn
  const arcFrom = { x: pivot.x - arcR * Math.sin(rad), y: pivot.y + arcR * Math.cos(rad) }
  const arcTo = { x: pivot.x + arcR * Math.sin(rad), y: arcFrom.y }

  return (
    <figure className="np-pendulum pointer-events-none mt-2 grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] items-center gap-2 border-t border-border/50 pt-1 select-none lg:mx-auto lg:mt-0 lg:block lg:w-full lg:max-w-60 lg:border-0 lg:pt-0">
      <svg
        aria-hidden="true"
        viewBox={`0 0 220 ${Math.round(pivot.y + drawn + bobR + 14)}`}
        className="h-[clamp(6rem,16dvh,8rem)] w-full overflow-visible lg:h-auto"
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
        <rect x="62" y="14" width="96" height="9" fill={`url(#${id}-hatch)`} />
        <line x1="62" x2="158" y1="23" y2="23" stroke={`url(#${id}-beam)`} strokeWidth="1.5" />

        {/* Reference: the vertical through the pivot and the swing's path. */}
        <line
          x1={pivot.x}
          x2={pivot.x}
          y1={pivot.y}
          y2={pivot.y + drawn + bobR + 6}
          stroke="var(--ink-soft)"
          strokeOpacity="0.4"
          strokeDasharray="2 4"
        />
        <path
          d={`M${arcFrom.x.toFixed(1)} ${arcFrom.y.toFixed(1)} A${arcR} ${arcR} 0 0 0 ${arcTo.x.toFixed(1)} ${arcTo.y.toFixed(1)}`}
          fill="none"
          stroke="var(--ink-soft)"
          strokeOpacity="0.35"
          strokeDasharray="1 3"
          strokeLinecap="round"
        />

        {/* The swinging arm: string, bob and its label move together. */}
        <g
          className={half === null ? undefined : "np-pendulum-arm"}
          style={{
            transformOrigin: `${pivot.x}px ${pivot.y}px`,
            animationDuration: half === null ? undefined : `${half}s`,
            ["--np-swing" as string]: `${SWING_DEG}deg`,
          }}
        >
          <line
            x1={pivot.x}
            x2={pivot.x}
            y1={pivot.y}
            y2={pivot.y + drawn - bobR + 1}
            stroke="var(--ink)"
            strokeOpacity="0.8"
            strokeWidth="1.25"
          />
          <ellipse
            cx={pivot.x + 2}
            cy={pivot.y + drawn + 3}
            rx={bobR}
            ry={bobR * 0.9}
            fill="var(--ink)"
            opacity="0.1"
          />
          <circle cx={pivot.x} cy={pivot.y + drawn} r={bobR} fill={`url(#${id}-bob)`} />
          <circle
            cx={pivot.x}
            cy={pivot.y + drawn}
            r={bobR}
            fill="none"
            stroke="oklch(0.35 0.05 60)"
            strokeOpacity="0.5"
            strokeWidth="0.75"
          />
          {/* L, in the accent its definition wears on the page. */}
          <g transform={`translate(${pivot.x + 5} ${pivot.y + drawn * 0.5})`}>
            <rect
              x="-2"
              y="-12"
              width="15"
              height="17"
              rx="3.5"
              fill="color-mix(in oklch, var(--def-ink) 8%, var(--paper))"
              stroke="color-mix(in oklch, var(--def-ink) 25%, transparent)"
              strokeWidth="1"
            />
            <text
              x="5.5"
              y="1"
              textAnchor="middle"
              fontSize="13"
              fontStyle="italic"
              fontFamily='"NP Math Letters", "STIX Two Math", Georgia, serif'
              fill="var(--def-ink)"
            >
              L
            </text>
          </g>
        </g>

        {/* Pivot on top of the string. */}
        <circle
          cx={pivot.x}
          cy={pivot.y}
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
            {half !== period / 2 && <span className="block text-[11px]">shown at a watchable pace</span>}
          </>
        )}
      </figcaption>
    </figure>
  )
}
