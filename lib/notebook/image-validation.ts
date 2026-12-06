import { MAX_IMAGE_BYTES } from "../math/limits"

// Bound decoded pixel memory before asking the browser to decode. Unknown
// formats are preserved in backups but cannot be displayed automatically.
export const MAX_IMAGE_PIXELS = 16_000_000
const MAX_IMAGE_SIDE = 16_384
const HEADER_BYTES = 2 * 1024 * 1024
export class ImageSafetyError extends Error {}

/** Read dimensions from bounded headers without decoding a full image. */
export async function imageDimensions(blob: Blob): Promise<{ width: number; height: number } | null> {
  const bytes = new Uint8Array(await blob.slice(0, HEADER_BYTES).arrayBuffer())
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = (i: number, little = false) => view.getUint16(i, little)
  const u32 = (i: number) => view.getUint32(i)
  if (bytes.length >= 24 && [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b) && u32(12) === 0x49484452)
    return { width: u32(16), height: u32(20) }
  if (bytes.length >= 10 && String.fromCharCode(...bytes.slice(0, 6)).match(/^GIF8[79]a$/))
    return { width: u16(6, true), height: u16(8, true) }
  if (bytes.length >= 30 && u32(0) === 0x52494646 && u32(8) === 0x57454250) {
    const tag = String.fromCharCode(...bytes.slice(12, 16))
    if (tag === "VP8X")
      return {
        width: 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16),
        height: 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16),
      }
    if (tag === "VP8L" && bytes[20] === 0x2f) {
      const bits = view.getUint32(21, true)
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) }
    }
    if (tag === "VP8 " && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a)
      return { width: u16(26, true) & 0x3fff, height: u16(28, true) & 0x3fff }
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let pos = 2
    while (pos + 3 < bytes.length) {
      if (bytes[pos++] !== 0xff) return null
      while (pos < bytes.length && bytes[pos] === 0xff) pos++
      const marker = bytes[pos++]
      if (marker === 0xd9 || marker === 0xda) break
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
      if (pos + 2 > bytes.length) break
      const length = u16(pos)
      if (length < 2 || pos + length > bytes.length) break
      if (
        ((marker >= 0xc0 && marker <= 0xc3) ||
          (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) ||
          (marker >= 0xcd && marker <= 0xcf)) &&
        length >= 7
      )
        return { width: u16(pos + 5), height: u16(pos + 3) }
      pos += length
    }
  }
  return null
}

export async function assertSafeImage(blob: Blob): Promise<void> {
  if (blob.size > MAX_IMAGE_BYTES)
    throw new ImageSafetyError("This image is too large (max 20 MB). Resize it before adding it.")
  const size = await imageDimensions(blob)
  if (!size || !size.width || !size.height)
    throw new ImageSafetyError("This photo format can't be verified safely. Use a PNG, JPEG, GIF, or WebP image.")
  if (size.width > MAX_IMAGE_SIDE || size.height > MAX_IMAGE_SIDE || size.width * size.height > MAX_IMAGE_PIXELS)
    throw new ImageSafetyError(
      "This photo has too many pixels or an unusually long side (max 16 megapixels and 16,384 pixels per side). Resize it before adding it.",
    )
}

/** A failure is reported without discarding the original backup bytes. */
export async function verifyImage(blob: Blob): Promise<boolean> {
  try {
    await assertSafeImage(blob)
    if (typeof createImageBitmap !== "function") return false
    const bitmap = await createImageBitmap(blob)
    bitmap.close()
    return true
  } catch {
    return false
  }
}
