/**
 * Cheatsheet shown in the side panel. Each example is inserted into the
 * notebook on click; every `=>` line must evaluate (see golden tests).
 */

export interface CheatExample {
  code: string
  note: string
}

export interface CheatSection {
  title: string
  examples: CheatExample[]
}

export const CHEATSHEET: CheatSection[] = [
  {
    title: "Basics",
    examples: [
      { code: "2 + 3 * 4 =>", note: "Order of operations" },
      { code: "(2 + 3) * 4 =>", note: "Brackets first" },
      { code: "2^10 =>", note: "Powers" },
      { code: "sqrt(81) =>", note: "Square root" },
      { code: "17 % 5 =>", note: "Remainder" },
      { code: "round(3.14159, 2) =>", note: "Round to 2 decimals" },
    ],
  },
  {
    title: "Variables & functions",
    examples: [
      { code: "speed = 12\ntime = 3\ndistance = speed * time =>", note: "Name things, reuse them" },
      { code: "f(x) = 3x^2 - 2\nf(4) =>", note: "Define a function, then call it" },
      { code: "area(w, h) = w * h\narea(3, 5) =>", note: "Functions with two inputs" },
    ],
  },
  {
    title: "Percent",
    examples: [
      { code: "15% of 80 =>", note: "Percent of a number" },
      { code: "price = 40\nprice * (1 - 25%) =>", note: "25% off" },
    ],
  },
  {
    title: "Units",
    examples: [
      { code: "5 km in miles =>", note: "Distance" },
      { code: "3 hours in minutes =>", note: "Time" },
      { code: "68 F in C =>", note: "Temperature" },
      { code: "2.5 kg in pounds =>", note: "Mass" },
    ],
  },
  {
    title: "Statistics",
    examples: [
      { code: "data = [4, 8, 15, 16, 23, 42]\nmean(data) =>", note: "Average" },
      { code: "median([3, 1, 4, 1, 5]) =>", note: "Middle value" },
      { code: "stdev([2, 4, 4, 4, 5, 5, 7, 9]) =>", note: "Spread" },
      { code: "sum([10, 20, 30]) =>", note: "Total" },
    ],
  },
  {
    title: "Trig & logs",
    examples: [
      { code: "sin(pi / 2) =>", note: "Angles are in radians" },
      { code: "deg = 30\nsin(deg * pi / 180) =>", note: "Degrees → radians" },
      { code: "log(1000) =>", note: "Log base 10" },
      { code: "ln(e^2) =>", note: "Natural log" },
    ],
  },
  {
    title: "Algebra",
    examples: [
      { code: 'solve("3x - 7 = 11") =>', note: "Solve for x" },
      { code: 'solve("x^2 - 9 = 0") =>', note: "Both roots" },
    ],
  },
  {
    title: "Diagrams",
    examples: [
      {
        code: "```mermaid\nflowchart LR\n  A[Question] --> B{Know the formula?}\n  B -- Yes --> C[Solve]\n  B -- No --> D[Cheatsheet]\n  D --> C\n```",
        note: "A flowchart — click it later to edit",
      },
      {
        code: 'a = 30\nb = 70\n```mermaid\npie title Live chart\n  "A" : ${a}\n  "B" : ${b}\n```',
        note: "${value} puts your numbers in a chart",
      },
      {
        code: "```mermaid\nsequenceDiagram\n  Student->>Teacher: Is x = 4?\n  Teacher-->>Student: Show your work!\n```",
        note: "A sequence diagram",
      },
    ],
  },
  {
    title: "Notes & headings",
    examples: [
      { code: "# Lab report", note: "Big heading" },
      { code: "## Part 1", note: "Section heading" },
      { code: "// This line is just a note", note: "Notes are ignored by the math" },
    ],
  },
]
