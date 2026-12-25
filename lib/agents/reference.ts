import { readFileSync } from "node:fs"
import { join } from "node:path"
import { CATALOG } from "../notebook/suggestions"
import { TEMPLATES } from "../notebook/templates"
import { builtinSignatures } from "../math/evaluator"
import { UNIT_CONVERSIONS } from "../math/units"

// Package builds embed the same guide that Next traces from the repository.
declare const MATHPAD_LANGUAGE: string
export const language =
  typeof MATHPAD_LANGUAGE === "string"
    ? MATHPAD_LANGUAGE
    : readFileSync(join(process.cwd(), "docs/LANGUAGE.md"), "utf8")
export const templates = TEMPLATES
export const examples = templates
  .map((t) => `## ${t.title} (${t.subject})\n\n${t.description}\n\n~~~~text\n${t.text}\n~~~~`)
  .join("\n\n")
const catalog = CATALOG.filter((s) => s.kind === "function")
const signatures = builtinSignatures()
const functions = [
  ...catalog.map((f) => ({ ...f, ...signatures.find((s) => s.name === f.label.toLowerCase()), name: f.label })),
  ...signatures
    .filter((s) => !catalog.some((f) => f.label.toLowerCase() === s.name))
    .map((s) => ({ ...s, label: s.name, detail: "", aliases: [] as string[], category: "" })),
]
const units = Object.entries(UNIT_CONVERSIONS).map(([name, { type, base }]) => ({ name, type, base }))
export const references = new Map([
  ["language.md", language],
  ["examples.md", examples],
  ["functions.json", JSON.stringify(functions)],
  ["units.json", JSON.stringify(units)],
])
export const index = `# MathPad

Write plain text using decimal points. Define names before use and end calculations with =>. Check every notebook before sharing. Anyone with a link can read its source.

- [Agent setup](/agents)
- [Language](/docs/language.md)
- [Starter notebooks](/docs/examples.md)
- [Function examples](/docs/functions.json)
- [Units](/docs/units.json)
- [Full guide](/llms-full.txt)
- [Agent skill](/docs/skill.md)

Streamable HTTP MCP at /mcp when enabled. Use evaluate or explain with expression or source, create_notebook with source, and search_reference with query.
`
export function searchReference(query: string) {
  const q = query.trim().toLowerCase()
  const matches = (s: string) => s.toLowerCase().includes(q)
  return {
    functions: functions
      .filter((f) => matches([f.label, f.detail, f.category, ...(f.aliases ?? [])].join(" ")))
      .sort((a, b) => Number(b.label === q) - Number(a.label === q))
      .slice(0, 12),
    units: units
      .filter((u) => matches(u.name) || matches(u.type))
      .sort((a, b) => Number(b.name === query) - Number(a.name === query))
      .slice(0, 16),
    examples: templates.filter((t) => matches([t.id, t.title, t.subject, t.description].join(" "))).slice(0, 3),
    language: language.split("\n").filter(matches).slice(0, 12),
  }
}
