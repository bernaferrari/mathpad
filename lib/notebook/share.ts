/**
 * Share links carry the whole notebook in the URL fragment (`#nb=…`), so
 * nothing is uploaded: the fragment never reaches a server.
 * Format: "1" + base64url(deflate-raw(JSON)) when CompressionStream exists,
 * "0" + base64url(JSON) otherwise.
 */

export interface SharedNotebook {
  title: string
  text: string
}

const PARAM = "nb"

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
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream)
  return new Uint8Array(await new Response(out).arrayBuffer())
}

export async function encodeNotebook(nb: SharedNotebook): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify({ t: nb.title, x: nb.text }))
  if (typeof CompressionStream !== "undefined") {
    return "1" + toBase64Url(await pipe(json, new CompressionStream("deflate-raw")))
  }
  return "0" + toBase64Url(json)
}

export async function decodeNotebook(payload: string): Promise<SharedNotebook | null> {
  try {
    const version = payload[0]
    let bytes = fromBase64Url(payload.slice(1))
    if (version === "1") {
      if (typeof DecompressionStream === "undefined") return null
      bytes = await pipe(bytes, new DecompressionStream("deflate-raw"))
    } else if (version !== "0") {
      return null
    }
    const data = JSON.parse(new TextDecoder().decode(bytes))
    if (typeof data?.x !== "string") return null
    return { title: String(data.t ?? "Shared notebook"), text: data.x }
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
