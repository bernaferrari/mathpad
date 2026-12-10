import { expect, it } from "vitest"
import { parseImageLine } from "../../lib/notebook/lines"
import { referencedImageIds, referencedMissingImageIds, remapNotebookImages } from "../../lib/notebook/backup"

it("represents a missing image without looking up a potentially unrelated local photo", () => {
  expect(parseImageLine("![picture](missing:photo)")).toEqual({ alt: "picture", src: "missing:photo", kind: "missing" })
})

it("marks unavailable references without reconnecting an unverified missing photo", () => {
  const input = [{ text: "![one](local:one)\n![two](local:two)\n![old](missing:old)" }]
  const output = remapNotebookImages(
    input,
    new Map([
      ["one", "copy-one"],
      ["old", "restored-old"],
    ]),
    new Set(["two"]),
  )
  expect(output[0].text).toBe("![one](local:copy-one)\n![two](missing:two)\n![old](missing:old)")
  expect([...referencedImageIds(output)]).toEqual(["copy-one"])
  expect([...referencedMissingImageIds(output)]).toEqual(["two", "old"])
})
