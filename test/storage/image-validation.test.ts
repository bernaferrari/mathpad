import { expect, it, vi, afterEach } from "vitest"
import { assertSafeImage, imageDimensions, verifyImage } from "../../lib/notebook/image-validation"

afterEach(() => vi.unstubAllGlobals())

it("reads GIF, JPEG and WebP dimensions without decoding the image", async () => {
  const gif = new Uint8Array([71, 73, 70, 56, 57, 97, 40, 0, 30, 0])
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 30, 0, 40, 3, 1, 0, 0, 2, 0, 0, 3, 0, 0])
  const webp = new Uint8Array(30)
  webp.set(new TextEncoder().encode("RIFF"), 0)
  webp.set(new TextEncoder().encode("WEBPVP8X"), 8)
  webp[24] = 39
  webp[27] = 29
  for (const bytes of [gif, jpeg, webp])
    expect(await imageDimensions(new Blob([bytes]))).toEqual({ width: 40, height: 30 })
})

it("rejects unrecognized and extreme image dimensions before decoding", async () => {
  const decode = vi.fn()
  vi.stubGlobal("createImageBitmap", decode)
  await expect(assertSafeImage(new Blob(["not an image"], { type: "image/png" }))).rejects.toThrow(/verified safely/)
  const gif = new Uint8Array([71, 73, 70, 56, 57, 97, 0xff, 0xff, 1, 0])
  await expect(assertSafeImage(new Blob([gif], { type: "image/gif" }))).rejects.toThrow(/long side/)
  expect(decode).not.toHaveBeenCalled()
})

it("marks a damaged file with a plausible header as unverified", async () => {
  const gif = new Uint8Array([71, 73, 70, 56, 57, 97, 40, 0, 30, 0])
  vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("bad image data")))
  expect(await verifyImage(new Blob([gif], { type: "image/gif" }))).toBe(false)
})
