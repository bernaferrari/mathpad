import { expect, it, vi } from "vitest"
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

it("fetches static assets even when browser cache storage is unavailable", async () => {
  const events: Record<string, (event: any) => void> = {}
  const fetch = vi.fn(async () => new Response("asset"))
  runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), {
    self: {location: {origin: "https://mathpad.test"}, addEventListener: (name: string, handler: any) => {events[name] = handler}},
    URL, Response, fetch,
    caches: {open: async () => {throw new Error("Cache blocked")}, match: async () => {throw new Error("Cache blocked")}},
  })
  let response: Promise<Response> = Promise.resolve(new Response())
  events.fetch({request: {url: "https://mathpad.test/_next/static/chunk.js", method: "GET"}, respondWith(value: Promise<Response>) {response = value}, waitUntil() {}})
  expect(await (await response).text()).toBe("asset")
  expect(fetch).toHaveBeenCalledOnce()
})

it("keeps a successful network response when caching fails and extends the worker lifetime for caching", async () => {
  const events: Record<string, (event: any) => void> = {}
  const put = vi.fn(async () => {throw new Error("Quota exceeded")})
  const pending: Promise<unknown>[] = []
  const fetch = vi.fn(async () => new Response("page"))
  runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), {
    self: {location: {origin: "https://mathpad.test"}, addEventListener: (name: string, handler: any) => {events[name] = handler}},
    URL, Response, fetch,
    caches: {open: async () => ({put})},
  })
  let response: Promise<Response> = Promise.resolve(new Response())
  events.fetch({request: {url: "https://mathpad.test/app", method: "GET", mode: "navigate"}, respondWith(value: Promise<Response>) {response = value}, waitUntil(value: Promise<unknown>) {pending.push(value)}})
  expect(await (await response).text()).toBe("page")
  expect(pending).toHaveLength(1)
  await expect(Promise.all(pending)).resolves.toBeDefined()
  expect(put).toHaveBeenCalledOnce()
})
