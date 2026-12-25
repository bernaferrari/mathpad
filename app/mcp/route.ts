import { timingSafeEqual } from "node:crypto"
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import { mathpadServer } from "@/lib/agents/server"
import { configuredSiteUrl } from "@/lib/site-origin"

const limit = 128 * 1024
export async function POST(request: Request) {
  const token = process.env.MATHPAD_MCP_TOKEN
  if (!token) return new Response(null, { status: 404 })
  const origin = configuredSiteUrl() ?? new URL(request.url).origin
  const caller = request.headers.get("origin")
  if (caller !== null && caller !== origin) return new Response(null, { status: 403 })
  const presented = Buffer.from(request.headers.get("authorization") ?? "")
  const expected = Buffer.from("Bearer " + token)
  if (presented.length !== expected.length || !timingSafeEqual(presented, expected)) {
    return new Response(null, { status: 401, headers: { "WWW-Authenticate": "Bearer" } })
  }
  if (!request.body) return new Response(null, { status: 400 })
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      return new Response(null, { status: 413 })
    }
    chunks.push(value)
  }
  let parsedBody: unknown
  try {
    parsedBody = JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    return new Response(null, { status: 400 })
  }
  if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody))
    return new Response(null, { status: 400 })
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  const server = mathpadServer(origin)
  await server.connect(transport)
  try {
    return await transport.handleRequest(request, { parsedBody })
  } finally {
    await server.close()
  }
}
