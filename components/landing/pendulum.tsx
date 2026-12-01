"use client"

import { useId, useMemo } from "react"
import { delocalize } from "@/lib/notebook/locale"
import { symbolHue } from "@/lib/notebook/symbol-hue"

const TO_METRES: Record<string, number> = { m: 1, cm: 0.01, mm: 0.001, km: 1000, ft: 0.3048, in: 0.0254 }
const SWING_DEG = 14

/** `L = 4 m`, `L = 80 cm` → metres; null when the line isn't a plain length. */
function readLength(text: string): number | null {
  const m = text.match(/^\s*L\s*=\s*([0-9]*\.?[0-9]+)\s*(m|cm|mm|km|ft|in)?\s*(?:\/\/.*)?$/m)
  if (!m) return null
  const metres = Number(m[1]) * TO_METRES[m[2] ?? "m"]
  return Number.isFinite(metres) && metres > 0 ? metres : null
}

/** `g = 9.81 m/s^2` → 9.81; Earth's value when it isn't written plainly. */
function readGravity(text: string): number {
  const m = text.match(/^\s*g\s*=\s*([0-9]*\.?[0-9]+)/m)
  const g = m ? Number(m[1]) : 9.81
  return Number.isFinite(g) && g > 0 ? g : 9.81
}

/**
 * The pendulum beside its notebook, drawn from the notebook: the string is
 * as long as `L` says (on a gentle scale), and it swings with the period the
 * page computes — one full trip out and back every T seconds, in real time.
 * Change `L` to 4 m and the bob visibly slows down.
 */
export function Pendulum({ text }: { text: string }) {
  const id = useId().replace(/:/g, "")
  const source = useMemo(() => delocalize(text), [text])
  const length = readLength(source)
  const gravity = readGravity(source)
  const metres = length ?? 1
  const period = 2 * Math.PI * Math.sqrt(metres / gravity)
  // Square-root scale: 25 cm to 10 m all fit, and longer still reads longer.
  const drawn = Math.min(176, Math.max(62, 58 + 62 * Math.sqrt(metres)))
  // Real time while it stays watchable; extreme lengths are clamped, not faked.
  const half = Math.min(6, Math.max(0.35, period / 2))
  const hue = symbolHue("L")
  const pivot = { x: 110, y: 30 }
  const bobR = 11
  const rad = (SWING_DEG * Math.PI) / 180
  const arcR = drawn
  const arcFrom = { x: pivot.x - arcR * Math.sin(rad), y: pivot.y + arcR * Math.cos(rad) }
  const arcTo = { x: pivot.x + arcR * Math.sin(rad), y: arcFrom.y }

  return (
    <figure className="np-pendulum pointer-events-none mx-auto w-full max-w-60 select-none" aria-hidden>
      <svg viewBox={`0 0 220 ${Math.round(pivot.y + drawn + bobR + 14)}`} className="w-full overflow-visible">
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
        <line x1={pivot.x} x2={pivot.x} y1={pivot.y} y2={pivot.y + drawn + bobR + 6} stroke="var(--ink-soft)" strokeOpacity="0.4" strokeDasharray="2 4" />
        <path
          d={`M${arcFrom.x.toFixed(1)} ${arcFrom.y.toFixed(1)} A${arcR} ${arcR} 0 0 0 ${arcTo.x.toFixed(1)} ${arcTo.y.toFixed(1)}`}
          fill="none"
          stroke="var(--ink-soft)"
          strokeOpacity="0.35"
          strokeDasharray="1 3"
          strokeLinecap="round"
        />

        {/* The swinging arm: string, bob and its label move together. */}
        <g className="np-pendulum-arm" style={{ transformOrigin: `${pivot.x}px ${pivot.y}px`, animationDuration: `${half}s`, ["--np-swing" as string]: `${SWING_DEG}deg` }}>
          <line x1={pivot.x} x2={pivot.x} y1={pivot.y} y2={pivot.y + drawn - bobR + 1} stroke="var(--ink)" strokeOpacity="0.8" strokeWidth="1.25" />
          <ellipse cx={pivot.x + 2} cy={pivot.y + drawn + 3} rx={bobR} ry={bobR * 0.9} fill="var(--ink)" opacity="0.1" />
          <circle cx={pivot.x} cy={pivot.y + drawn} r={bobR} fill={`url(#${id}-bob)`} />
          <circle cx={pivot.x} cy={pivot.y + drawn} r={bobR} fill="none" stroke="oklch(0.35 0.05 60)" strokeOpacity="0.5" strokeWidth="0.75" />
          {/* L, in the same hue as its chip on the page. */}
          <g transform={`translate(${pivot.x + 5} ${pivot.y + drawn * 0.5})`}>
            <rect x="-2" y="-12" width="15" height="17" rx="3.5" fill={`oklch(var(--chip-l) var(--chip-c) ${hue})`} stroke={`oklch(var(--chip-ring) ${hue} / 0.75)`} strokeWidth="1" />
            <text x="5.5" y="1" textAnchor="middle" fontSize="13" fontStyle="italic" fontFamily='"NP Math Letters", "STIX Two Math", Georgia, serif' fill={`oklch(var(--chip-ink) ${hue})`}>
              L
            </text>
          </g>
        </g>

        {/* Pivot on top of the string. */}
        <circle cx={pivot.x} cy={pivot.y} r="3.5" fill="var(--paper)" stroke="var(--ink)" strokeOpacity="0.75" strokeWidth="1.25" />
      </svg>
      <figcaption className="mt-1 text-center text-[12px] leading-snug text-muted-foreground tabular-nums">
        {length === null ? (
          "Give L a length to see it swing"
        ) : (
          <>
            One swing every <span className="font-medium text-foreground">{period.toFixed(2)} s</span>
            {half !== period / 2 && <span className="block text-[11px]">shown at a watchable pace</span>}
          </>
        )}
      </figcaption>
    </figure>
  )
}
