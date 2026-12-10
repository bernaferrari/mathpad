import { afterEach, expect, it, vi } from "vitest"
import { decodeNotebook, encodeNotebook } from "../../lib/notebook/share"

afterEach(() => vi.unstubAllGlobals())
it("rejects oversized outgoing notebooks with a useful alternative", async () => {
  await expect(encodeNotebook({ decimal: ".", title: "Huge", text: "x".repeat(1_100_000) })).rejects.toThrow(
    /download|backup/i,
  )
})
it("limits decompressed share content", async () => {
  const json = new TextEncoder().encode(JSON.stringify({ d: ".", t: "Huge", x: "x".repeat(1_100_000) }))
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("deflate-raw"))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  const payload = "1" + btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
  expect(await decodeNotebook(payload)).toBeNull()
})
it("falls back to uncompressed links when raw deflate isn't available", async () => {
  vi.stubGlobal(
    "CompressionStream",
    class {
      constructor() {
        throw new TypeError("Unsupported compression")
      }
    },
  )
  const notebook = { decimal: "." as const, title: "Fallback", text: "x = 1" }
  const payload = await encodeNotebook(notebook)
  expect(payload[0]).toBe("0")
  expect(await decodeNotebook(payload)).toEqual(notebook)
})
it("rejects malformed metadata instead of coercing objects into titles", async () => {
  const payload = "0" + btoa(JSON.stringify({ d: ".", t: {}, x: "x = 1" })).replace(/=+$/, "")
  expect(await decodeNotebook(payload)).toBeNull()
})
