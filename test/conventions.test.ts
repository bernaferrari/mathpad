import { readdirSync } from "node:fs"
import { join, relative } from "node:path"
import { expect, it } from "vitest"

// Keeps the suite findable: see test/README.md.

const root = new URL(".", import.meta.url).pathname
const FOLDERS = ["engine", "notebook", "storage", "worker", "site"]
const PROVENANCE = /(?:^|[-_/])(?:audit|review|fix(?:es)?|findings?|enhancements?|enterprise|misc|v\d+)(?:[-_.]|$)/

function testFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === "support" ? [] : testFiles(path)
    return entry.name.endsWith(".test.ts") ? [relative(root, path)] : []
  })
}

const files = testFiles(root).filter((file) => file !== "conventions.test.ts")

it("finds the suite", () => {
  expect(files.length).toBeGreaterThan(50)
})

it.each(files)("%s lives in a feature folder", (file) => {
  expect(FOLDERS).toContain(file.split("/")[0])
})

it.each(files)("%s is named in kebab-case after a feature", (file) => {
  const name = file.split("/").pop()!
  expect(name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*\.test\.ts$/)
  expect(file).not.toMatch(PROVENANCE)
})
