import { readFileSync } from "node:fs"
import { parseArgs } from "node:util"

const help = `MathPad • use decimal points and end notebook answers with =>
  mathpad eval '5 km in miles'
  mathpad explain 'solve("2x + 3 = 11")'
  mathpad run|check|share [file|-]
  mathpad examples [topic]
  mathpad docs [query]
  --json                 machine-readable output
  --origin URL           share using this site (default MATHPAD_ORIGIN or http://localhost:3000)
  --help                 show help
Use - for stdin, -- before negative expressions. Explain accepts a single expression or stdin (-) for a notebook.
Share links include all source. Exit codes are 0 for success, 1 for math errors and 2 for usage or I/O errors.`

async function main() {
  const {
    values,
    positionals: [command, ...args],
  } = parseArgs({
    allowPositionals: true,
    options: { json: { type: "boolean" }, help: { type: "boolean", short: "h" }, origin: { type: "string" } },
  })
  const print = (data: unknown, text: string) => console.log(values.json ? JSON.stringify(data) : text)
  if (!command || values.help) return print({ help }, help)
  const query = args.join(" ")
  if (command === "docs") {
    const { language, searchReference } = await import("./reference")
    if (!query) return print({ language }, language)
    const result = searchReference(query)
    return print(result, JSON.stringify(result, null, 2))
  }
  if (command === "examples") {
    const { TEMPLATES } = await import("../notebook/templates")
    const list = TEMPLATES.filter((t) =>
      [t.title, t.id, t.description, t.subject].join(" ").toLowerCase().includes(query.toLowerCase()),
    )
    return print({ examples: list }, list.map((t) => (query ? t.text : t.subject + " · " + t.title)).join("\n\n"))
  }
  if (!["eval", "run", "check", "explain", "share"].includes(command)) throw new Error("Unknown command. Try --help")
  const expression = command === "eval" || (command === "explain" && query !== "-" && !!query)
  if (!expression && args.length > 1) throw new Error("Expected one notebook file")
  const source = query === "-" || !query ? readFileSync(0, "utf8") : expression ? query : readFileSync(query, "utf8")
  const { evaluateExpression, evaluateNotebook, createShareLink } = await import("./core")
  const result = (expression ? evaluateExpression : evaluateNotebook)(source, { explain: command === "explain" })
  if (!result.valid) process.exitCode = 1
  const errors = result.errors.map((e) => `Line ${e.line}: ${e.message} ${e.hint ?? ""}`.trim())
  if (command === "check")
    return print({ valid: result.valid, errors: result.errors }, result.valid ? "OK" : errors.join("\n"))
  if (command === "share" && result.valid) {
    return createShareLink(source, values.origin ?? process.env.MATHPAD_ORIGIN ?? "http://localhost:3000").then((url) =>
      print({ ...result, url }, url),
    )
  }
  const answers = result.answers.map((a) => {
    const prefix = expression ? "" : `Line ${a.line}: `
    const value = (a.precision === "unqualified" ? "" : "≈ ") + a.display + (a.notice ? " · " + a.notice : "")
    const steps = a.steps?.map((step, i) => step + (a.notes?.[i] ? "  — " + a.notes[i] : "")).join("\n")
    return prefix + (steps ? steps + (a.steps?.at(-1) === value ? "" : "\n" + value) : value)
  })
  print(result, [...answers, ...errors].join("\n"))
}
main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  if (process.argv.includes("--json")) console.log(JSON.stringify({ error: message }))
  else console.error(message)
  process.exitCode = 2
})
