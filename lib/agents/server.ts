import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { evaluateExpression, evaluateNotebook, createShareLink } from "./core"
import { references, searchReference } from "./reference"

function response(data: Record<string, unknown>, isError = false) {
  return { isError, structuredContent: data, content: [{ type: "text" as const, text: JSON.stringify(data) }] }
}
export function mathpadServer(origin: string) {
  const server = new McpServer({ name: "mathpad", version: "0.1.0" })
  const source = z
    .string()
    .min(1)
    .max(32000)
    .regex(/\S/)
    .describe("Plain MathPad notebook. Use decimal points and end answer lines with =>.")
  const expression = z.string().trim().min(1).max(4096).describe("One expression, such as 5 km in miles.")
  const annotations = { readOnlyHint: true, openWorldHint: false }
  for (const tool of ["evaluate", "explain"]) {
    server.registerTool(
      tool,
      {
        description: `${tool === "explain" ? "Show step-by-step work for" : "Calculate"} one expression or a full notebook. Supply exactly one of expression or source. Returns one-based line numbers and errors.`,
        annotations,
        inputSchema: { expression: expression.optional(), source: source.optional() },
      },
      ({ expression, source }) => {
        if (!!expression === !!source) return response({ error: "Supply exactly one of expression or source" }, true)
        const options = { explain: tool === "explain" }
        const result = expression ? evaluateExpression(expression, options) : evaluateNotebook(source!, options)
        return response({ ...result }, !result.valid)
      },
    )
  }
  server.registerTool(
    "create_notebook",
    {
      description:
        "Validate a notebook and return an editable link containing all source. Anyone with the link can read it. No upload to storage.",
      annotations,
      inputSchema: { source },
    },
    async ({ source }) => {
      const result = evaluateNotebook(source)
      if (!result.valid) return response({ ...result }, true)
      return response({ ...result, url: await createShareLink(source, origin) })
    },
  )
  server.registerTool(
    "search_reference",
    {
      description: "Search functions, units, starter notebooks and syntax by keyword.",
      annotations,
      inputSchema: { query: z.string().trim().min(1).max(160) },
    },
    ({ query }) => response(searchReference(query)),
  )
  for (const [name, text] of references) {
    const mimeType = name.endsWith(".json") ? "application/json" : "text/markdown"
    server.registerResource(name, `mathpad://docs/${name}`, { mimeType }, (uri) => ({
      contents: [{ uri: uri.href, mimeType, text }],
    }))
  }
  return server
}
