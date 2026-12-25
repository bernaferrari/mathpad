import type { DecimalMark } from "@/lib/notebook/locale"

/* Landing-page demo notebooks. Data only: the client bundle imports this. */

export type DemoId = "ball" | "quick" | "physics" | "algebra" | "stats"

export interface Demo {
  id: DemoId
  label: string
  /** The notebook's name (its `# ` heading). */
  title: string
  hint: string
  source: string
  /** What the engine answers on each `=>` line, by line index. */
  answers: Record<number, string>
  /** Rounded answers in the server-rendered preview. */
  approximate?: number[]
  /** Values shown for `${name}` in notes. */
  inline?: Record<string, string>
}

export const DEMOS: Demo[] = [
  {
    id: "ball",
    label: "Ball toss",
    title: "When does the ball land?",
    hint: "Change 20 to 30. Compare the flight time in seconds and the peak height in metres.",
    source: `# When does the ball land?
Throw a ball straight up at v metres per second.

v = 20
h(t) = v * t - 4.9 * t^2
land = v / 4.9 =>
top = h(v / 9.8) =>

plot(h, 0, land) =>`,
    answers: { 5: "4.0816", 6: "20.4082", 8: "graph" },
    approximate: [5, 6],
  },
  {
    id: "quick",
    label: "Pizza",
    title: "Pizza night",
    hint: "Change the pizza count to 6, then open the cost per friend.",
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
    hint: "Drag the launch speed or angle to recompute flight time, range and peak height.",
    source: `# Projectile motion
v0 = 24 m/s
theta = 38 deg
g = 9.81 m/s^2

flight = 2 * v0 * sin(theta) / g =>
range = v0 * cos(theta) * flight =>
peak = (v0 * sin(theta))^2 / (2 * g) =>`,
    answers: { 5: "3.0124 s", 6: "56.9715 m", 7: "11.1278 m" },
    approximate: [5, 6, 7],
  },
  {
    id: "algebra",
    label: "Algebra",
    title: "Solving & calculus",
    hint: "Change the 4 in f′(4) to another point and compare the slope.",
    source: `# Solving & calculus
f(x) = x^2 - 5x + 6
f(4) =>

solve(f(x) = 0) =>
deriv(f, 4) =>
integrate(f, 0, 3) =>`,
    answers: { 2: "2", 4: "x = 2, x = 3", 5: "3", 6: "4.5" },
  },
  {
    id: "stats",
    label: "Stats",
    title: "Pendulum lab",
    hint: "Paste trial data, compute the spread, and quote values in your notes with ${avg}.",
    source: `# Pendulum lab
trials = [9.78, 9.84, 9.81, 9.79, 9.83]
avg = mean(trials) =>
spread = stdevs(trials) =>
err = abs(avg - 9.8) / 9.8 * 100 =>

Measured gravity averaged \${avg}.`,
    answers: { 2: "9.81", 3: "0.0255", 4: "0.102" },
    approximate: [3, 4],
    inline: { avg: "9.81" },
  },
]

export interface PreviewLine {
  className?: string
  html: string
}

export type DemoPreviews = Record<DemoId, Record<DecimalMark, PreviewLine[]>>
