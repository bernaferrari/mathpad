import type { DecimalMark } from "@/lib/notebook/locale"

/* Landing-page demo notebooks. Data only: the client bundle imports this. */

export type DemoId = "quick" | "physics" | "algebra" | "stats"

export interface Demo {
  id: DemoId
  label: string
  /** The notebook's name (its `# ` heading). */
  title: string
  /** The Values panel before the live editor reports its own. */
  values: { name: string; value: string; fn?: boolean }[]
  hint: string
  source: string
  /** What the engine answers on each `=>` line, by line index. */
  answers: Record<number, string>
  /** Values shown for `${name}` in notes. */
  inline?: Record<string, string>
}

export const DEMOS: Demo[] = [
  {
    id: "quick",
    label: "Quick math",
    title: "Pizza night",
    values: [
      { name: "pizzas", value: "3" }, { name: "slices", value: "24" }, { name: "friends", value: "5" },
      { name: "each", value: "4.8" }, { name: "price", value: "14.5" }, { name: "cost", value: "43.5" },
    ],
    hint: "Click any line to edit it, drag a number on another line, or click an answer to see the work.",
    source: `# Pizza night
pizzas = 3
slices = pizzas * 8 =>
friends = 5
each = slices / friends =>

price = 14.50
cost = pizzas * price =>
cost / friends =>`,
    answers: { 2: "24", 4: "4.8", 7: "43.5", 8: "8.7" },
  },
  {
    id: "physics",
    label: "Physics",
    title: "Projectile motion",
    values: [
      { name: "v0", value: "24" }, { name: "theta", value: "38 deg" }, { name: "g", value: "9.81" },
      { name: "flight", value: "3.0124" }, { name: "range", value: "56.9715" }, { name: "peak", value: "11.1278" },
    ],
    hint: "Drag the launch speed or angle to recompute flight time, range and peak height.",
    source: `# Projectile motion
v0 = 24
theta = 38 deg
g = 9.81

flight = 2 * v0 * sin(theta) / g =>
range = v0 * cos(theta) * flight =>
peak = (v0 * sin(theta))^2 / (2 * g) =>`,
    answers: { 5: "3.0124", 6: "56.9715", 7: "11.1278" },
  },
  {
    id: "algebra",
    label: "Algebra",
    title: "Solving & calculus",
    values: [{ name: "f(x)", value: "x^2 - 5x + 6", fn: true }],
    hint: "Define a function, find its roots, then differentiate and integrate it.",
    source: `# Solving & calculus
f(x) = x^2 - 5x + 6
f(4) =>

solve("x^2 - 5x + 6 = 0", "x") =>
deriv(f, 4) =>
integrate(f, 0, 3) =>`,
    answers: { 2: "2", 4: "[2, 3]", 5: "3", 6: "4.5" },
  },
  {
    id: "stats",
    label: "Lab stats",
    title: "Pendulum lab",
    values: [
      { name: "trials", value: "[9.78, 9.84, 9.81, 9.79, 9.83]" }, { name: "avg", value: "9.81" },
      { name: "spread", value: "0.0228" }, { name: "err", value: "0.102" },
    ],
    hint: "Paste trial data, compute the spread, and quote values in your notes with ${avg}.",
    source: `# Pendulum lab
trials = [9.78, 9.84, 9.81, 9.79, 9.83]
avg = mean(trials) =>
spread = stdev(trials) =>
err = abs(avg - 9.8) / 9.8 * 100 =>

Measured gravity averaged \${avg}.`,
    answers: { 2: "9.81", 3: "0.0228", 4: "0.102" },
    inline: { avg: "9.81" },
  },
]

export interface PreviewLine {
  className?: string
  html: string
}

export type DemoPreviews = Record<DemoId, Record<DecimalMark, PreviewLine[]>>
