import { describe, it, expect, vi, afterEach } from "vitest"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import { spawnSync } from "node:child_process"
import { POST } from "@/app/mcp/route"
import { evaluateExpression, evaluateNotebook, createShareLink } from "@/lib/agents/core"
import { readSharedFromHash } from "@/lib/notebook/share"
import { templates } from "@/lib/agents/reference"

afterEach(() => vi.unstubAllEnvs())
it("uses the previous line's scope for working, preserves exact values and reports both error paths", () => {
  const result = evaluateNotebook(
    "# Example\r\nn = 2\r\nn += 3 =>\r\n1/3 =>\r\n2^100 =>\r\nbad = missing\r\n5 km + 1 kg =>",
    { explain: true },
  )
  expect(result.valid).toBe(false)
  expect(result.answers[0]).toMatchObject({ line: 3, value: 5, steps: expect.arrayContaining(["2 + (3)"]) })
  expect(result.answers[1]).toMatchObject({ precision: "approximate", exact: { fraction: ["1", "3"] } })
  expect(result.answers[2].exactInteger).toBe(String(2n ** 100n))
  expect(result.errors.map((e) => e.line)).toEqual([6, 7])
  expect(result.errors[1].hint).toBeTruthy()
  expect(evaluateExpression("5 km in miles").answers[0].unit).toBe("miles")
})
it.each(templates)("evaluates $title", ({ text }) => {
  expect(evaluateNotebook(text).errors).toEqual([])
})
it("creates editor-compatible links", async () => {
  const source = "# Speed\n420 km / 6 hr =>"
  const url = new URL(await createShareLink(source, "https://example.org"))
  expect(url.pathname).toBe("/app")
  expect(await readSharedFromHash(url.hash)).toMatchObject({ title: "Speed", text: source })
})
it("distinguishes notebook and usage failures in CLI JSON", () => {
  const cli = (command: string, input: string) =>
    spawnSync(process.execPath, ["--import", "tsx", "lib/agents/cli.ts", command, "-", "--json"], {
      input,
      encoding: "utf8",
    })
  const ok = cli("run", "a = 5\na + 3 =>")
  expect(ok.status).toBe(0)
  expect(JSON.parse(ok.stdout).answers[0].value).toBe(8)
  const bad = cli("share", "1/0 =>")
  expect(bad.status).toBe(1)
  expect(JSON.parse(bad.stdout)).not.toHaveProperty("url")
  expect(cli("unknown", "").status).toBe(2)
}, 15000)
it("keeps remote evaluation off by default and restricts configured servers", async () => {
  vi.stubEnv("MATHPAD_MCP_TOKEN", "")
  const post = (headers: HeadersInit = {}) =>
    POST(new Request("https://example.org/mcp", { method: "POST", headers, body: "{}" }))
  expect((await post()).status).toBe(404)
  vi.stubEnv("MATHPAD_MCP_TOKEN", "test-only")
  expect((await post()).status).toBe(401)
  expect((await post({ origin: "https://other.example", authorization: "Bearer test-only" })).status).toBe(403)
})
describe.each(["stdio", "http"])("%s MCP", (mode) => {
  it("discovers resources, calculates, explains and rejects invalid links", async () => {
    vi.stubEnv("MATHPAD_MCP_TOKEN", "test-only")
    vi.stubEnv("SITE_URL", "https://example.org")
    const transport =
      mode === "stdio"
        ? new StdioClientTransport({ command: process.execPath, args: ["--import", "tsx", "lib/agents/stdio.ts"] })
        : new StreamableHTTPClientTransport(new URL("https://example.org/mcp"), {
            requestInit: { headers: { authorization: "Bearer test-only" } },
            fetch: async (url, init) =>
              init?.method === "POST" ? POST(new Request(url, init)) : new Response(null, { status: 405 }),
          })
    const client = new Client({ name: "test", version: "1" })
    try {
      await client.connect(transport)
      expect((await client.listTools()).tools).toHaveLength(4)
      expect((await client.listResources()).resources).toHaveLength(4)
      expect((await client.readResource({ uri: "mathpad://docs/language.md" })).contents[0]).toMatchObject({
        text: expect.stringContaining("=>"),
      })
      const call = (name: string, args: Record<string, string>) => client.callTool({ name, arguments: args })
      expect((await call("evaluate", { expression: "2+3" })).structuredContent).toMatchObject({
        answers: [{ value: 5 }],
      })
      expect((await call("explain", { source: "x = 3\nx*2 =>" })).structuredContent).toMatchObject({
        answers: [{ value: 6, steps: expect.any(Array) }],
      })
      expect((await call("create_notebook", { source: "missing =>" })).isError).toBe(true)
      expect((await call("create_notebook", { source: "5 =>" })).structuredContent).toMatchObject({
        url: expect.stringContaining("/app#nb="),
      })
      expect((await call("search_reference", { query: "sqrt" })).structuredContent).toMatchObject({
        functions: expect.any(Array),
      })
    } finally {
      await client.close()
    }
  }, 15000)
})
