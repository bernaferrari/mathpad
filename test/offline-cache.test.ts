import { expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"

it("removes only old MathPad caches during activation", async () => {
  const events: Record<string, (event: unknown) => void> = {}
  const deleted: string[] = []
  runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), {
    self: {addEventListener: (name: string, handler: (event: unknown) => void) => { events[name] = handler }, clients: {claim: () => Promise.resolve()}},
    caches: {keys: async () => ["mathpad-v1", "mathpad-v2", "other-app-cache"], delete: async (key: string) => { deleted.push(key) }},
  })
  let done: Promise<unknown> = Promise.resolve()
  events.activate({waitUntil: (pending: Promise<unknown>) => { done = pending }})
  await done
  expect(deleted).toEqual(["mathpad-v1"])
})
