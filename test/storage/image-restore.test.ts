import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { remapNotebookImages } from "../../lib/notebook/backup"
import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"

let saved: Map<string, Blob>
beforeEach(() => {
  vi.resetModules()
  saved = new Map()
  vi.stubGlobal("indexedDB", {
    open() {
      const request: any = {}
      request.result = {
        transaction() {
          const transaction: any = {
            objectStore: () => ({
              get: (id: string) => ({ result: saved.get(id) }),
              put: (blob: Blob, id: string) => {
                saved.set(id, blob)
                return { result: id }
              },
              add: (blob: Blob, id: string) => {
                if (saved.has(id)) {
                  transaction.error = new DOMException("Already exists", "ConstraintError")
                  return { error: transaction.error }
                }
                saved.set(id, blob)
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

it("shares one image URL and releases it only after the last widget is removed", async () => {
  const { acquireImageURL } = await import("../../lib/notebook/images")
  saved.set("photo", new Blob([readFileSync("e2e/fixtures/triangle.png")], { type: "image/png" }))
  const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:shared")
  const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
  const first = acquireImageURL("photo"),
    second = acquireImageURL("photo")
  expect(await Promise.all([first.url, second.url])).toEqual(["blob:shared", "blob:shared"])
  expect(create).toHaveBeenCalledOnce()
  first.release()
  first.release()
  expect(revoke).not.toHaveBeenCalled()
  second.release()
  expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:shared")
})
it("does not create an image URL after its widget was removed during loading", async () => {
  const { acquireImageURL } = await import("../../lib/notebook/images")
  saved.set("photo", new Blob(["image"], { type: "image/png" }))
  const create = vi.spyOn(URL, "createObjectURL")
  const lease = acquireImageURL("photo")
  lease.release()
  expect(await lease.url).toBeNull()
  expect(create).not.toHaveBeenCalled()
})

it("does not cache a missing image after it has been restored", async () => {
  const { acquireImageURL } = await import("../../lib/notebook/images")
  const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:restored")
  const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
  const missing = acquireImageURL("photo")
  expect(await missing.url).toBeNull()
  saved.set("photo", new Blob([readFileSync("e2e/fixtures/triangle.png")], { type: "image/png" }))
  const restored = acquireImageURL("photo")
  expect(await restored.url).toBe("blob:restored")
  missing.release()
  expect(revoke).not.toHaveBeenCalled()
  restored.release()
  expect(create).toHaveBeenCalledOnce()
  expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:restored")
})

it("keeps both photos on an id collision and reuses the restored id next time", async () => {
  const { importImages } = await import("../../lib/notebook/images")
  saved.set("photo", new Blob(["original"], { type: "image/png" }))
  const incoming = { photo: { type: "image/png", data: btoa("different") } }
  const first = await importImages(incoming)
  const id = first.ids.get("photo")!
  expect(id).not.toBe("photo")
  expect(first.added).toBe(1)
  expect(await saved.get("photo")!.text()).toBe("original")
  expect(await saved.get(id)!.text()).toBe("different")
  const again = await importImages(incoming)
  expect(again.added).toBe(0)
  expect(again.ids.get("photo")).toBe(id)
  const notebooks = [
    { id: "n", title: "Photo", text: "![photo](local:photo)\n// local:photo", updatedAt: new Date().toISOString() },
  ]
  expect(remapNotebookImages(notebooks, first.ids)[0].text).toBe(`![photo](local:${id})\n// local:photo`)
})
it("does not copy a photo whose bytes already match", async () => {
  const { importImages } = await import("../../lib/notebook/images")
  saved.set("photo", new Blob(["same"], { type: "image/png" }))
  const result = await importImages({ photo: { type: "image/png", data: btoa("same") } })
  expect(result.added).toBe(0)
  expect(result.ids.get("photo")).toBe("photo")
})

it("uses the same content-derived IDs as older collision restores", async () => {
  const { importImages } = await import("../../lib/notebook/images")
  const expected = createHash("sha256").update("image/png").update("photo bytes").digest("hex")
  const result = await importImages({ photo: { type: "image/png", data: btoa("photo bytes") } })
  expect(result.ids.get("photo")).toBe(`import-${expected}`)
})
it("exports available images and lists missing images without blocking text backups", async () => {
  const { exportImages } = await import("../../lib/notebook/images")
  const missing: string[] = []
  expect(await exportImages(["missing"], missing)).toEqual({})
  expect(missing).toEqual(["missing"])
})

it("remaps the image source when its caption also mentions the old id", () => {
  const notebook = { id: "n", title: "Photo", text: "![local:photo](local:photo)", updatedAt: new Date().toISOString() }
  expect(remapNotebookImages([notebook], new Map([["photo", "new-photo"]]))[0].text).toBe(
    "![local:photo](local:new-photo)",
  )
})
