import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { parseBackup } from "../../lib/notebook/backup"
import { readFileSync } from "node:fs"

const photo = () => new Blob([readFileSync("e2e/fixtures/triangle.png")], { type: "image/png" })

let images: Map<string, Blob>
beforeEach(() => {
  vi.resetModules()
  images = new Map()
  vi.stubGlobal("indexedDB", {
    open() {
      const request: any = {}
      request.result = {
        transaction() {
          const transaction: any = {
            objectStore: () => ({
              get: (id: string) => ({ result: images.get(id) }),
              put: (blob: Blob, id: string) => {
                images.set(id, blob)
                return { result: id }
              },
              add: (blob: Blob, id: string) => {
                if (images.has(id)) {
                  transaction.error = new DOMException("Key exists", "ConstraintError")
                  return { error: transaction.error }
                }
                images.set(id, blob)
                return { result: id }
              },
            }),
          }
          setTimeout(() => (transaction.error ? transaction.onabort() : transaction.oncomplete()), 0)
          return transaction
        },
      }
      queueMicrotask(() => request.onsuccess())
      return request
    },
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it("concurrent imports of different pictures with the same id keep both and remain idempotent", async () => {
  const { importImages } = await import("../../lib/notebook/images")
  const first = { photo: { type: "image/png", data: btoa("first") } }
  const second = { photo: { type: "image/png", data: btoa("second") } }
  const [a, b] = await Promise.all([importImages(first), importImages(second)])
  const aId = a.ids.get("photo")!,
    bId = b.ids.get("photo")!
  expect(aId).not.toBe(bId)
  expect(await images.get(aId)?.text()).toBe("first")
  expect(await images.get(bId)?.text()).toBe("second")
  expect((await importImages(first)).ids.get("photo")).toBe(aId)
  expect((await importImages(second)).ids.get("photo")).toBe(bId)
  expect(images.size).toBe(2)
})

it("hashes a new image in bounded chunks rather than making a full-size copy", async () => {
  const { importImages } = await import("../../lib/notebook/images")
  const original = Blob.prototype.arrayBuffer
  const sizes: number[] = []
  vi.spyOn(Blob.prototype, "arrayBuffer").mockImplementation(function (this: Blob) {
    sizes.push(this.size)
    return original.call(this)
  })
  await importImages({ fresh: { type: "image/png", data: btoa("a".repeat(600_000)) } })
  expect(sizes.length).toBeGreaterThan(1)
  expect(Math.max(...sizes)).toBeLessThanOrEqual(262_144)
})

it("compares an existing matching photo using bounded blob reads", async () => {
  const { importImages } = await import("../../lib/notebook/images")
  const text = "a".repeat(524_289)
  images.set("photo", new Blob([text], { type: "image/png" }))
  const original = Blob.prototype.arrayBuffer
  const sizes: number[] = []
  vi.spyOn(Blob.prototype, "arrayBuffer").mockImplementation(function (this: Blob) {
    sizes.push(this.size)
    return original.call(this)
  })
  const result = await importImages({ photo: { type: "image/png", data: btoa(text) } })
  expect(result.ids.get("photo")).toBe("photo")
  expect(result.added).toBe(0)
  expect(sizes.length).toBeGreaterThan(2)
  expect(Math.max(...sizes)).toBeLessThanOrEqual(262_144)
})

it.each([262_143, 262_144])("preserves both photos when bytes differ at position %s", async (position) => {
  const { importImages } = await import("../../lib/notebook/images")
  const text = "a".repeat(524_289)
  const changed = text.slice(0, position) + "b" + text.slice(position + 1)
  images.set("photo", new Blob([text], { type: "image/png" }))
  const input = { photo: { type: "image/png", data: btoa(changed) } }
  const result = await importImages(input)
  const id = result.ids.get("photo")!
  expect(id).not.toBe("photo")
  expect(await images.get("photo")?.text()).toBe(text)
  expect(await images.get(id)?.text()).toBe(changed)
  expect((await importImages(input)).ids.get("photo")).toBe(id)
})

it("decodes large images in bounded chunks without changing their bytes", async () => {
  const { base64ToBlob } = await import("../../lib/notebook/images")
  const original = "a".repeat(600_000) + "last"
  const encoded = btoa(original)
  const decode = vi.spyOn(globalThis, "atob")
  const blob = base64ToBlob(encoded, "image/png")
  expect(await blob.text()).toBe(original)
  expect(blob.type).toBe("image/png")
  expect(decode.mock.calls.length).toBeGreaterThan(1)
  expect(Math.max(...decode.mock.calls.map(([part]) => part.length))).toBeLessThanOrEqual(262_144)
})

it("preserves whitespace-tolerant base64 decoding and rejects misplaced padding", async () => {
  const { base64ToBlob } = await import("../../lib/notebook/images")
  expect(await base64ToBlob(" YW Jj\n", "image/png").text()).toBe("abc")
  expect(() => base64ToBlob("AA==" + "AAAA".repeat(70_000), "image/png")).toThrow()
})

it("never overwrites a saved image when a newly generated id collides", async () => {
  const { saveImageFile } = await import("../../lib/notebook/images")
  images.set("img-collision", new Blob(["old"], { type: "image/png" }))
  vi.stubGlobal("crypto", { randomUUID: vi.fn().mockReturnValueOnce("collision").mockReturnValue("fresh") })
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 40, height: 30, close() {} }))
  const id = await saveImageFile(photo())
  expect(id).toBe("img-fresh")
  expect(await images.get("img-collision")?.text()).toBe("old")
  expect(await images.get(id)?.arrayBuffer()).toEqual(await photo().arrayBuffer())
})

it("does not write a photo if its insertion is cancelled while decoding", async () => {
  const { saveImageFile } = await import("../../lib/notebook/images")
  let finish!: (bitmap: { width: number; height: number; close: () => void }) => void
  const close = vi.fn()
  vi.stubGlobal(
    "createImageBitmap",
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  let needed = true
  const pending = saveImageFile(photo(), () => needed)
  await vi.waitFor(() => expect(finish).toBeTypeOf("function"))
  needed = false
  finish({ width: 1, height: 1, close })
  await expect(pending).rejects.toThrow(/removed|cancelled/i)
  expect(close).toHaveBeenCalledOnce()
  expect(images.size).toBe(0)
})

it("rejects oversized image dimensions before requesting a bitmap", async () => {
  const { saveImageFile } = await import("../../lib/notebook/images")
  const bytes = Buffer.from(readFileSync("e2e/fixtures/triangle.png"))
  bytes.writeUInt32BE(5000, 16)
  bytes.writeUInt32BE(4000, 20)
  const decode = vi.fn()
  vi.stubGlobal("createImageBitmap", decode)
  await expect(saveImageFile(new Blob([bytes], { type: "image/png" }))).rejects.toThrow(/pixels/i)
  expect(decode).not.toHaveBeenCalled()
  expect(images.size).toBe(0)
})

it("retains damaged backup bytes while reporting that they cannot be verified", async () => {
  const { importImages } = await import("../../lib/notebook/images")
  const result = await importImages({ photo: { type: "image/png", data: btoa("not an image") } }, true)
  expect(result.unverified).toEqual(["photo"])
  expect(await images.get(result.ids.get("photo")!)?.text()).toBe("not an image")
})

it("falls back to binary records when IndexedDB cannot persist blobs", async () => {
  const values = new Map<string, unknown>()
  vi.stubGlobal("indexedDB", {
    open() {
      const request: any = {}
      request.result = {
        transaction() {
          const transaction: any = {
            objectStore: () => ({
              get: (id: string) => ({ result: values.get(id) }),
              add: (value: unknown, id: string) => {
                if (value instanceof Blob) {
                  transaction.error = new DOMException("Blob storage unavailable", "UnknownError")
                  return { error: transaction.error }
                }
                values.set(id, value)
                return { result: id }
              },
            }),
          }
          setTimeout(() => (transaction.error ? transaction.onabort() : transaction.oncomplete()), 0)
          return transaction
        },
      }
      queueMicrotask(() => request.onsuccess())
      return request
    },
  })
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 40, height: 30, close() {} }))
  const { saveImageFiles, getImage, importImages } = await import("../../lib/notebook/images")
  const [id] = await saveImageFiles([photo()])
  expect(await (await getImage(id))?.arrayBuffer()).toEqual(await photo().arrayBuffer())
  const data = readFileSync("e2e/fixtures/triangle.png").toString("base64")
  const restored = await importImages({ restored: { type: "image/png", data } })
  expect(await (await getImage(restored.ids.get("restored")!))?.arrayBuffer()).toEqual(await photo().arrayBuffer())
})

it("retries generated-id collisions without overwriting either photo", async () => {
  const { saveImageFile } = await import("../../lib/notebook/images")
  vi.stubGlobal("crypto", {})
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 40, height: 30, close() {} }))
  vi.spyOn(Date, "now").mockReturnValue(1000)
  vi.spyOn(Math, "random").mockReturnValueOnce(0.5).mockReturnValue(0.75)
  const oldId = `img-${(1000).toString(36)}-${(0.5).toString(36).slice(2, 8)}`
  images.set(oldId, new Blob(["old"], { type: "image/png" }))
  const id = await saveImageFile(photo())
  expect(id).not.toBe(oldId)
  expect(await images.get(oldId)?.text()).toBe("old")
  expect(await images.get(id)?.arrayBuffer()).toEqual(await photo().arrayBuffer())
})

it.each(["no canvas context", "canvas creation throws", "drawing throws"])("closes the bitmap if %s", async (mode) => {
  const { saveImageFile } = await import("../../lib/notebook/images")
  const close = vi.fn()
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 2000, height: 1000, close }))
  vi.stubGlobal("document", {
    createElement() {
      if (mode === "canvas creation throws") throw new Error("Canvas unavailable")
      return {
        width: 0,
        height: 0,
        getContext() {
          if (mode === "no canvas context") return null
          return {
            drawImage() {
              throw new Error("Drawing unavailable")
            },
          }
        },
      }
    },
  })
  await expect(saveImageFile(photo())).rejects.toThrow()
  expect(close).toHaveBeenCalledOnce()
  expect(images.size).toBe(0)
})

it.each(["error", "abort"])("backs up healthy photos when another photo has a read %s", async (failure) => {
  const { exportImages } = await import("../../lib/notebook/images")
  images.set("bad", new Blob(["bad"], { type: "image/png" }))
  images.set("good", new Blob(["good"], { type: "image/png" }))
  vi.stubGlobal(
    "FileReader",
    class {
      result: string | null = null
      error: Error | null = null
      onload?: () => void
      onerror?: () => void
      onabort?: () => void
      readAsDataURL(blob: Blob) {
        void blob.text().then((text) => {
          if (text === "bad") {
            this.error = new Error("Read failed")
            if (failure === "abort") this.onabort?.()
            else this.onerror?.()
          } else {
            this.result = `data:image/png;base64,${btoa(text)}`
            this.onload?.()
          }
        })
      }
    },
  )
  const missing: string[] = []
  expect(await exportImages(["bad", "good"], missing)).toEqual({ good: { type: "image/png", data: btoa("good") } })
  expect(missing).toEqual(["bad"])
})

it("retains notebooks and reports images whose base64 padding is invalid", () => {
  const backup = parseBackup(
    JSON.stringify({
      app: "mathpad",
      version: 1,
      notebooks: [{ id: "n", title: "N", text: "important work", decimal: ".", updatedAt: "2026-10-01T00:00:00.000Z" }],
      images: { bad: { type: "image/png", data: "AA=" }, good: { type: "image/png", data: "AA==" } },
    }),
  )!
  expect(backup.notebooks[0].text).toBe("important work")
  expect(backup.images.bad).toBeUndefined()
  expect(backup.images.good.data).toBe("AA==")
  expect(backup.missingImages).toContain("bad")
})

it.each(["A", "AA=", "AAA==", "AAAA=", "A==="])("rejects non-decodable base64 %s", (data) => {
  const backup = parseBackup(
    JSON.stringify({ app: "mathpad", version: 1, notebooks: [], images: { bad: { type: "image/png", data } } }),
  )!
  expect(backup.images.bad).toBeUndefined()
  expect(backup.missingImages).toEqual(["bad"])
})

it.each(["", "AA", "AAA", "AAAA", "AA==", "AAA="])("accepts decodable base64 %s", (data) => {
  const backup = parseBackup(
    JSON.stringify({ app: "mathpad", version: 1, notebooks: [], images: { good: { type: "image/png", data } } }),
  )!
  expect(backup.images.good.data).toBe(data)
})

it("preserves unavailable image ids listed in a backup", () => {
  const backup = parseBackup(
    JSON.stringify({ app: "mathpad", version: 1, notebooks: [], images: {}, missingImages: ["photo"] }),
  )!
  expect(backup.missingImages).toEqual(["photo"])
})
