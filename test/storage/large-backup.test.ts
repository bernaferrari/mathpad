import { expect, it, vi } from "vitest"
import { buildBackup, parseBackup } from "../../lib/notebook/backup"
import { backupBlob, streamBackup } from "../../lib/notebook/large-backup"
import { MAX_IMPORT_BYTES } from "../../lib/math/limits"

const savedImages: Record<string, { type: string; data: string }> = {}
vi.mock("../../lib/notebook/images", () => ({
  exportImages: async (ids: Iterable<string>, missing: string[]) => {
    const result: Record<string, { type: string; data: string }> = Object.create(null)
    for (const id of ids)
      if (savedImages[id]) result[id] = savedImages[id]
      else missing.push(id)
    return result
  },
}))

const notebook = {
  id: "one",
  title: "Notes",
  text: "# Ciência\n![pic](local:photo)",
  decimal: "." as const,
  updatedAt: "2026-10-01T00:00:00.000Z",
}

it("builds compatible JSON one image at a time and preserves missing references", async () => {
  savedImages.photo = { type: "image/png", data: "YQ==" }
  const missing: string[] = []
  const now = new Date("2026-10-26T00:00:00Z")
  const blob = await backupBlob([notebook], ["photo", "missing"], missing, now)
  expect(parseBackup(await blob.text())).toEqual(
    buildBackup([notebook], { photo: savedImages.photo }, now, ["missing"]),
  )
})

it("streams a valid backup regardless of field order and restores images after validation", async () => {
  const input = {
    images: { photo: { type: "image/png", data: "YQ==" } },
    missingImages: ["gone"],
    notebooks: [notebook],
    version: 1,
    app: "mathpad",
  }
  const restored: string[] = []
  const result = await streamBackup(new Blob([JSON.stringify(input)]), async (id, image) => {
    restored.push(`${id}:${image.data}`)
  })
  expect(restored).toEqual(["photo:YQ=="])
  expect(result).toEqual({ notebooks: [notebook], missingImages: ["gone"] })
})

it("can avoid restoring photos not referenced by any imported notebook", async () => {
  const input = {
    images: { photo: { type: "image/png", data: "YQ==" }, orphan: { type: "image/png", data: "Yg==" } },
    notebooks: [notebook],
    version: 1,
    app: "mathpad",
  }
  const restored: string[] = []
  await streamBackup(
    new Blob([JSON.stringify(input)]),
    async (id) => {
      restored.push(id)
    },
    MAX_IMPORT_BYTES,
    true,
  )
  expect(restored).toEqual(["photo"])
})

it("never restores images from a truncated or foreign backup", async () => {
  const visitor = vi.fn(async () => {})
  for (const text of [
    '{"app":"mathpad","version":1,"notebooks":[],"images":{"photo":{"type":"image/png","data":"YQ=="}}',
    JSON.stringify({ app: "other", version: 1, notebooks: [], images: { photo: { type: "image/png", data: "YQ==" } } }),
  ]) {
    await expect(streamBackup(new Blob([text]), visitor)).rejects.toThrow()
  }
  expect(visitor).not.toHaveBeenCalled()
})

it("bounds a single oversized entry without restoring it", async () => {
  const visitor = vi.fn(async () => {})
  const text = JSON.stringify({
    app: "mathpad",
    version: 1,
    notebooks: [],
    images: { photo: { type: "image/png", data: "A".repeat(4096) } },
  })
  await expect(streamBackup(new Blob([text]), visitor, 1024)).rejects.toThrow(/too large/)
  expect(visitor).not.toHaveBeenCalled()
})

it("restores a previously exported backup larger than the old whole-file limit", async () => {
  const data = "AAAA".repeat(4_200_000)
  const blob = new Blob([
    JSON.stringify({
      app: "mathpad",
      version: 1,
      notebooks: [notebook],
      images: { a: { type: "image/png", data }, b: { type: "image/png", data } },
    }),
  ])
  expect(blob.size).toBeGreaterThan(MAX_IMPORT_BYTES)
  const sizes: number[] = []
  const result = await streamBackup(blob, async (_id, image) => {
    sizes.push(image.data.length)
  })
  expect(result.notebooks).toEqual([notebook])
  expect(sizes).toEqual([data.length, data.length])
}, 60_000)

it("identifies each skipped notebook in both restore paths", async () => {
  const input = JSON.stringify(buildBackup([notebook, { ...notebook, title: "Lab", updatedAt: "invalid" }], {}))
  const streamed = await streamBackup(new Blob([input]), async () => {})
  expect(streamed.skippedNotebooks).toEqual({ count: 1, labels: ["#2 “Lab”"] })
  expect(parseBackup(input)?.skippedNotebooks).toEqual(streamed.skippedNotebooks)
  expect(streamed.notebooks).toHaveLength(1)
})

it("counts every invalid notebook while bounding retained labels in both importers", async () => {
  const invalid = Array.from({ length: 20 }, () => ({ title: "x".repeat(2000) }))
  const input = JSON.stringify({ app: "mathpad", version: 1, notebooks: [...invalid, notebook] })
  const streamed = await streamBackup(new Blob([input]), async () => {})
  expect(streamed.skippedNotebooks).toEqual({ count: 20, labels: ["#1", "#2", "#3", "#4", "#5"] })
  expect(parseBackup(input)?.skippedNotebooks).toEqual(streamed.skippedNotebooks)
  expect(streamed.notebooks).toEqual([notebook])
})

it("reads an exported backup with more than 32 MiB of valid notebook bodies", async () => {
  const text = "x".repeat(1_000_000)
  const kept = Array.from({ length: 34 }, (_, i) => ({ ...notebook, id: `lab-${i}`, text }))
  const blob = await backupBlob(kept, [], [])
  expect(blob.size).toBeGreaterThan(MAX_IMPORT_BYTES)
  const restored = await streamBackup(blob, async () => {})
  expect(restored.notebooks).toEqual(kept)
}, 60_000)
