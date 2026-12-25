/**
 * Cheatsheet shown in the side panel. Each example is inserted into the
 * notebook on click; every `=>` line must evaluate (see golden tests).
 */

export interface CheatExample {
  code: string
  note: string
  keywords?: string[]
}

export interface CheatSection {
  title: string
  examples: CheatExample[]
  advanced?: boolean
  keywords?: string[]
}

export const CHEATSHEET: CheatSection[] = [
  {
    title: "Basics",
    examples: [
      { code: "2 + 3 * 4 =>", note: "Order of operations" },
      { code: "(2 + 3) * 4 =>", note: "Brackets first" },
      { code: "2^10 =>", note: "Powers" },
      { code: "sqrt(81) =>", note: "Square root", keywords: ["√", "root"] },
      { code: "1/2 + 1/3 =>", note: "Add fractions", keywords: ["fraction", "notation", "typeset"] },
      {
        code: "(1+2)/(3+3) =>",
        note: "Use a fraction template",
        keywords: ["fraction", "structure", "snippet", "tab"],
      },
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
      { code: "price = 40\nprice * (1 - 25%) =>", note: "25% off", keywords: ["discount", "sale", "saving"] },
    ],
  },
  {
    title: "Units",
    keywords: ["convert", "conversion"],
    examples: [
      { code: "5 km in miles =>", note: "Convert distance", keywords: ["conversion"] },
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
      { code: "stdev([2, 4, 4, 4, 5, 5, 7, 9]) =>", note: "Spread", keywords: ["standard deviation", "variability"] },
      { code: "stdevs([2, 4, 4, 4, 5, 5, 7, 9]) =>", note: "Spread from a sample", keywords: ["sample"] },
      { code: "sum([10, 20, 30]) =>", note: "Total" },
    ],
  },
  {
    title: "Trig & logs",
    advanced: true,
    examples: [
      { code: "sin(pi / 2) =>", note: "Angles are in radians" },
      { code: "deg = 30\nsin(deg * pi / 180) =>", note: "Degrees → radians" },
      { code: "log(1000) =>", note: "Log base 10" },
      { code: "ln(e^2) =>", note: "Natural log" },
    ],
  },
  {
    title: "Algebra",
    keywords: ["equation", "equations", "roots"],
    advanced: true,
    examples: [
      { code: 'solve("3x - 7 = 11", "x") =>', note: "Solve for x" },
      { code: 'solve("x^2 - 9 = 0", "x") =>', note: "Both roots" },
    ],
  },
  {
    title: "Diagrams",
    advanced: true,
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
    title: "Calculus",
    advanced: true,
    examples: [
      { code: "deriv(x^2, 3) =>", note: "Slope at x = 3", keywords: ["derivative", "differentiate"] },
      {
        code: "deriv(sin(3x), x) =>",
        note: "Symbolic derivative — click the answer for the chain rule steps",
        keywords: ["derivative", "symbolic", "chain rule"],
      },
      {
        code: "limit(sin(x) / x, x, 0) =>",
        note: "Limit — click the answer for L'Hôpital steps",
        keywords: ["limit", "lhopital"],
      },
      { code: "taylor(sin(x), x, 0, 5) =>", note: "Taylor series around 0", keywords: ["taylor", "series"] },
      {
        code: "integrate(x^2, 0, 1) =>",
        note: "Numerical area; split intervals around narrow peaks that sampling may miss",
        keywords: ["integral", "integration"],
      },
      {
        code: "grad(x^2 * y, x, y) =>",
        note: "Gradient vector of partial derivatives",
        keywords: ["gradient", "nabla"],
      },
      {
        code: "solve(v = u + a * t, t) =>",
        note: "Rearrange a formula symbolically",
        keywords: ["solve", "rearrange", "algebra"],
      },
    ],
  },
  {
    title: "Matrices",
    advanced: true,
    examples: [
      { code: "det([[1, 2], [3, 4]]) =>", note: "Determinant", keywords: ["matrix", "linear algebra"] },
      { code: "inv([[4, 1], [2, 3]]) =>", note: "Inverse matrix" },
      {
        code: "rref([[1, 2, 5], [3, 4, 11]]) =>",
        note: "Reduced row echelon form — row reduction",
        keywords: ["rref", "gauss", "elimination"],
      },
      { code: "rank([[1, 2], [2, 4]]) =>", note: "Rank — number of independent rows", keywords: ["rank"] },
      { code: "trace([[1, 2], [3, 4]]) =>", note: "Trace — sum of the diagonal", keywords: ["trace"] },
      {
        code: "norm([3, 4]) =>",
        note: 'Vector length; also matrix norms with norm(A, 1) or norm(A, "inf")',
        keywords: ["norm", "length", "magnitude"],
      },
      {
        code: "eigenvalues([[2, 1], [1, 2]]) =>",
        note: "Eigenvalues of a square matrix",
        keywords: ["eigen", "eigenvalues", "spectrum"],
      },
    ],
  },
  {
    title: "Tables & CSV",
    advanced: true,
    examples: [
      {
        code: 'dataframe([["score"], [60], [90]]).filter(score >= 70) =>',
        note: "Filter rows in a table",
        keywords: ["data", "dataframe"],
      },
      {
        code: 'read_csv("name,score\\nAna,90\\nBo,80").col("score") =>',
        note: "Read CSV text and select a numeric column. Import your own .csv file from the notebook menu",
        keywords: ["import", "data"],
      },
    ],
  },
  {
    title: "Notes & headings",
    examples: [
      { code: "# Lab report", note: "Big heading" },
      { code: "## Part 1", note: "Section heading" },
      { code: "This line is just a note", note: "Plain words are notes; // makes any line a note" },
    ],
  },
]

/** Search the task description as well as syntax, so users needn't know a function name. */
export function searchExamples(query: string): CheatSection[] {
  const filler = new Set([
    "how",
    "do",
    "i",
    "what",
    "is",
    "a",
    "an",
    "the",
    "of",
    "in",
    "to",
    "for",
    "calculate",
    "find",
  ])
  const words = query
    .toLowerCase()
    .trim()
    .replace(/[?!]+$/, "")
    .split(/\s+/)
    .filter((word) => word && !filler.has(word))
  return CHEATSHEET.map((section) => ({
    ...section,
    examples: section.examples.filter((example) => {
      const text =
        `${section.title} ${(section.keywords ?? []).join(" ")} ${example.note} ${example.code} ${(example.keywords ?? []).join(" ")}`.toLowerCase()
      return words.every((word) => text.includes(word))
    }),
  })).filter((section) => section.examples.length > 0)
}
