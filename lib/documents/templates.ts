/** Award-demo templates — clean typography, minimal noise, live => lines. */

export const KILLER_TEMPLATES = [
  {
    id: "monthly-budget",
    name: "Monthly budget",
    description: "Income, expenses, what remains — one screen",
    html: `<p><strong>Monthly budget</strong></p>
<p></p>
<p>// Income</p>
<p>salary = 5200</p>
<p>side = 400</p>
<p>income = salary + side =></p>
<p></p>
<p>// Essentials</p>
<p>rent = 1650</p>
<p>groceries = 420</p>
<p>transit = 120</p>
<p>essentials = rent + groceries + transit =></p>
<p></p>
<p>// Life</p>
<p>dining = 180</p>
<p>fun = 150</p>
<p>life = dining + fun =></p>
<p></p>
<p>// Runway</p>
<p>spend = essentials + life =></p>
<p>left = income - spend =></p>
<p>save_rate = left / income =></p>
<p></p>
<p>// Drag any number. End lines with => for live totals.</p>
<p></p>`,
  },
  {
    id: "projectile",
    name: "Projectile motion",
    description: "Height, range, flight time — lab-notebook style",
    html: `<p><strong>Projectile motion</strong></p>
<p></p>
<p>g = 9.81</p>
<p>v0 = 22</p>
<p>deg = 40</p>
<p>theta = deg * pi / 180</p>
<p></p>
<p>vx = v0 * cos(theta)</p>
<p>vy = v0 * sin(theta)</p>
<p></p>
<p>// Peak height</p>
<p>h = (vy * vy) / (2 * g) =></p>
<p></p>
<p>// Range on flat ground</p>
<p>R = (v0 * v0) * sin(2 * theta) / g =></p>
<p></p>
<p>// Time of flight</p>
<p>T = (2 * vy) / g =></p>
<p></p>
<p>// Scrub v0 or deg — results update together.</p>
<p></p>`,
  },
  {
    id: "homework-set",
    name: "Homework set",
    description: "Two problems with worked lines",
    html: `<p><strong>Homework</strong> · Algebra warm-up</p>
<p></p>
<p>// Problem 1 — solve for x in spirit of 2x − 10 = 0</p>
<p>// (or use solve on Native when available)</p>
<p>x = 5</p>
<p>check = 2 * x - 10 =></p>
<p></p>
<p>// Problem 2 — average score</p>
<p>scores = [88, 91, 79, 94, 86]</p>
<p>avg = mean(scores) =></p>
<p>spread = max(scores) - min(scores) =></p>
<p></p>
<p>// Problem 3 — simple model</p>
<p>f(n) = 2 * n + 3</p>
<p>f(10) =></p>
<p></p>`,
  },
] as const

export function templateById(id: string) {
  return KILLER_TEMPLATES.find((t) => t.id === id)
}
