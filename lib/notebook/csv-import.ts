import Papa from "papaparse"
import { notebookFromFile } from "./backup"

// The evaluator limits one expression to 100,000 characters. Leave room for
// quoting and the assignment, and reject before allocating a large parse tree.
export const MAX_CSV_IMPORT_BYTES = 80_000

/** Turn a rectangular CSV with named columns into a self-contained notebook. */
export function notebookFromCsv(fileName: string, source: string): { title: string; text: string } {
  if (new TextEncoder().encode(source).length > MAX_CSV_IMPORT_BYTES)
    throw new Error("CSV is too large. Import a smaller selection (up to 80 KB).")
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(source))
    throw new Error("CSV contains unsupported control characters.")
  const parsed = Papa.parse<string[]>(source.replace(/^\uFEFF/, ""), { skipEmptyLines: "greedy" })
  if (parsed.errors.length) throw new Error(`Couldn't read CSV: ${parsed.errors[0].message}`)
  const [headers, ...rows] = parsed.data
  if (!headers || headers.length < 2 || !rows.length)
    throw new Error("CSV needs a header row, at least two columns, and a data row.")
  if (headers.some((header) => !header.trim()) || new Set(headers).size !== headers.length)
    throw new Error("CSV column names must be nonempty and unique.")
  if (rows.some((row) => row.length !== headers.length))
    throw new Error("CSV rows must have the same number of cells as the header.")
  const csv = Papa.unparse([headers, ...rows])
  const assignment = `data = read_csv(${JSON.stringify(csv)})`
  if (assignment.length > 99_000) throw new Error("CSV is too large after quoting. Import a smaller selection.")
  const title = notebookFromFile(fileName, "").title.replace(/[\r\n\u2028\u2029]/g, " ")
  const lines = [
    `# ${title}`,
    "",
    "// CSV data stays in this notebook. Edit the calculations below.",
    assignment,
    "",
    "// Preview the first 10 rows",
    "data.head(10) =>",
  ]
  const numericColumn = headers.findIndex((_, index) => {
    const cells = rows.map((row) => row[index].trim()).filter(Boolean)
    return cells.length > 0 && cells.every((cell) => Number.isFinite(Number(cell)))
  })
  if (numericColumn >= 0) {
    lines.push(
      "",
      "// Change the column name to analyze another measurement.",
      `values = data.col(${JSON.stringify(headers[numericColumn])})`,
      "// Empty cells are excluded from these statistics.",
      "len(values) =>",
      "mean(values) =>",
      "min(values) =>",
      "max(values) =>",
    )
  } else {
    lines.push("", '// Use data.col("column name") to select numeric values.')
  }
  return { title, text: lines.join("\n") }
}
