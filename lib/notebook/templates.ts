/**
 * Starter notebooks. Every `=>` line must evaluate to a value — enforced by
 * test/golden_templates_eval.test.ts.
 */

export interface Template {
  id: string
  title: string
  subject: string
  description: string
  emoji: string
  text: string
}

export const WELCOME: Template = {
  id: "welcome",
  title: "Start here",
  subject: "Basics",
  description: "Calculate a total, change a value, and see the work",
  emoji: "👋",
  text: `# Welcome to MathPad
// A notebook that calculates as you write. End a calculation with => for an answer.

price = 12.50 usd
qty = 4
total = price * qty =>

// Try it: change qty to 5. The total updates to 62.50 USD.
// Select the highlighted answer to see how it was calculated.
// Name a value with =, then reuse it on the lines below.
// Use // for notes and # for headings. Open Examples when you're ready for more.`,
}

export const TEMPLATES: Template[] = [
  WELCOME,
  {
    id: "symbolic-cas",
    title: "Symbolic Calculus & CAS",
    subject: "Calculus",
    description: "Derivatives, integrals, limits, Taylor series, and rearranging formulas — with steps",
    emoji: "∫",
    text: `# Symbolic Calculus & CAS
// MathPad differentiates, integrates, and rearranges formulas symbolically.
// Click any answer pill to see the rules it used, step by step.

## Differentiate and integrate
deriv(sin(3x), x) =>
deriv(x^2 * cos(x), x) =>
integrate(x^2 + cos(2x), x) =>

## Limits and series
limit(sin(x) / x, x, 0) =>
taylor(sin(x), x, 0, 5) =>

## Rearrange formulas
solve(v = u + a * t, t) =>
solve(A = pi * r^2, r) =>

## Gradients
grad(x^2 * y + sin(y), x, y) =>

// Try it: paste LaTeX like \\frac{d}{dx}(x^3) straight into the notebook —
// MathPad converts it automatically.`,
  },
  {
    id: "projectile",
    title: "Projectile motion",
    subject: "Physics",
    description: "Peak height, range and flight time of a launched ball",
    emoji: "🏀",
    text: `# Projectile motion
// A ball is launched at speed v0 and angle deg. Ignore air resistance.

g = 9.81
v0 = 22
deg = 40
theta = deg * pi / 180

vx = v0 * cos(theta)
vy = v0 * sin(theta)

## Results
peak = vy^2 / (2 * g) =>
range = v0^2 * sin(2 * theta) / g =>
flight = 2 * vy / g =>

// Try it: drag deg toward 45 — the range is largest there.`,
  },
  {
    id: "grades",
    title: "Grades & averages",
    subject: "Statistics",
    description: "Mean, median, spread and a weighted final grade",
    emoji: "📊",
    text: `# Grades & averages

tests = [78, 85, 92, 88]
homework = [95, 90, 100, 85, 98]

mean(tests) =>
median(tests) =>
stdev(tests) =>
max(tests) - min(tests) =>

## Weighted final grade
test_weight = 0.6
hw_weight = 0.4
final = mean(tests) * test_weight + mean(homework) * hw_weight =>

// What do I need on the next test to average 90?
target = 90
needed = target * 5 - sum(tests) =>`,
  },
  {
    id: "budget",
    title: "Student budget",
    subject: "Money",
    description: "Part-time income, rent, food — and what's left",
    emoji: "💸",
    text: `# Monthly budget

## Income
job = 1200
allowance = 200
income = job + allowance =>

## Spending
rent = 650
food = 280
phone = 35
transport = 60
fun = 120
spending = rent + food + phone + transport + fun =>

## What's left
left = income - spending =>
savings_rate = left / income * 100 =>

// Saving for a laptop?
laptop = 900
months = laptop / left =>

## Where it goes
\`\`\`mermaid
pie title Monthly spending
  "Rent" : \${rent}
  "Food" : \${food}
  "Phone" : \${phone}
  "Transport" : \${transport}
  "Fun" : \${fun}
  "Left over" : \${left}
\`\`\`
// Drag rent or fun above — the chart follows.`,
  },
  {
    id: "geometry",
    title: "Shapes & angles",
    subject: "Geometry",
    description: "Areas, Pythagoras and circles",
    emoji: "📐",
    text: `# Shapes & angles

## Right triangle
a = 3
b = 4
c = sqrt(a^2 + b^2) =>
area_triangle = a * b / 2 =>

## Circle
r = 5
circumference = 2 * pi * r =>
area_circle = pi * r^2 =>

## Box
w = 2
h = 3
d = 4
volume = w * h * d =>
surface = 2 * (w*h + h*d + w*d) =>`,
  },
  {
    id: "algebra",
    title: "Functions & equations",
    subject: "Algebra",
    description: "Define functions, evaluate them, solve equations",
    emoji: "🧮",
    text: `# Functions & equations

f(x) = 2x + 3
f(10) =>

g(x) = x^2 - 4
g(3) =>

## Solve
solve("2x + 3 = 11") =>
solve("x^2 - 4 = 0") =>

## Quadratic formula
qa = 1
qb = -3
qc = 2
root1 = (-qb + sqrt(qb^2 - 4*qa*qc)) / (2*qa) =>
root2 = (-qb - sqrt(qb^2 - 4*qa*qc)) / (2*qa) =>`,
  },
  {
    id: "gas",
    title: "Ideal gas law",
    subject: "Chemistry",
    description: "PV = nRT with real numbers",
    emoji: "🧪",
    text: `# Ideal gas law
// PV = nRT, in SI units.

R = 8.314
n = 2
T = 298
V = 0.05

P = n * R * T / V =>
P_kPa = P / 1000 =>

// Double the temperature — what happens to pressure?
P2 = n * R * (2 * T) / V =>
P2 / P =>`,
  },
  {
    id: "units",
    title: "Unit conversions",
    subject: "Science",
    description: "Distance, time, mass, temperature, money",
    emoji: "🔁",
    text: `# Unit conversions

5 km in miles =>
26.2 miles in km =>
6 feet in cm =>
90 minutes in hours =>
2 days in hours =>
150 pounds in kg =>
100 C in F =>
98.6 F in C =>

// Exchange rates are approximate.
100 usd in eur =>`,
  },
]

export function templateById(id: string): Template | undefined {
  return TEMPLATES.find((t) => t.id === id)
}
