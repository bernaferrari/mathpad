import { convertSource, getNumberStyle, type DecimalMark } from "./locale"
/**
 * Share links carry the whole notebook in the URL fragment (`#nb=…`), so
 * nothing is uploaded: the fragment never reaches a server.
 * Format: "1" + base64url(deflate-raw(JSON)) when CompressionStream exists,
 * "0" + base64url(JSON) otherwise.
 */

export interface SharedNotebook {
  decimal: DecimalMark
  title: string
  text: string
}

const PARAM = "nb"
const MAX_SHARED_BYTES = 1_000_000
const MAX_PAYLOAD_LENGTH = Math.ceil((MAX_SHARED_BYTES * 4) / 3) + 1
const TOO_LARGE = "This notebook is too large for a share link. Download it or make a backup instead."

function toBase64Url(bytes: Uint8Array): string {
  let bin = ""
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/")
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

async function pipe(bytes: Uint8Array, stream: GenericTransformStream) {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(stream).getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      length += value.length
      if (length > MAX_SHARED_BYTES) {
        await reader.cancel()
        throw new Error(TOO_LARGE)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const out = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

export async function encodeNotebook(nb: SharedNotebook): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify({ t: nb.title, x: nb.text, d: nb.decimal }))
  if (json.length > MAX_SHARED_BYTES) throw new Error(TOO_LARGE)
  if (typeof CompressionStream !== "undefined") {
    try {
      return "1" + toBase64Url(await pipe(json, new CompressionStream("deflate-raw")))
    } catch {
      /* Some browsers expose CompressionStream without raw deflate. */
    }
  }
  return "0" + toBase64Url(json)
}

export async function decodeNotebook(payload: string): Promise<SharedNotebook | null> {
  try {
    if (payload.length > MAX_PAYLOAD_LENGTH || !/^[01][A-Za-z0-9_-]+$/.test(payload)) return null
    const version = payload[0]
    let bytes = fromBase64Url(payload.slice(1))
    if (version === "1") {
      if (typeof DecompressionStream === "undefined") return null
      bytes = await pipe(bytes, new DecompressionStream("deflate-raw"))
    } else if (version !== "0") {
      return null
    }
    if (bytes.length > MAX_SHARED_BYTES) return null
    const data: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
    if (!data || typeof data !== "object") return null
    const record = data as Record<string, unknown>
    if (typeof record.x !== "string" || typeof record.t !== "string") return null
    if (record.d !== "." && record.d !== ",") return null
    const decimal = getNumberStyle().decimal
    return { decimal, title: record.t, text: convertSource(record.x, record.d, decimal) }
  } catch {
    return null
  }
}

export async function buildShareUrl(nb: SharedNotebook, origin: string) {
  return `${origin}/app#${PARAM}=${await encodeNotebook(nb)}`
}

/** Read a shared notebook from `location.hash`, if any. */
export async function readSharedFromHash(hash: string) {
  const params = new URLSearchParams(hash.replace(/^#/, ""))
  const payload = params.get(PARAM)
  return payload ? decodeNotebook(payload) : null
}
