import { expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"

it("removes only old MathPad caches during activation", async () => {
  const events: Record<string, (event: unknown) => void> = {}
  const deleted: string[] = []
  runInNewContext(readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8"), {
    self: {
      addEventListener: (name: string, handler: (event: unknown) => void) => {
        events[name] = handler
      },
      clients: { claim: () => Promise.resolve() },
    },
    caches: {
      keys: async () => ["mathpad-v1", "mathpad-v2", "other-app-cache"],
      delete: async (key: string) => {
        deleted.push(key)
      },
    },
  })
  let done: Promise<unknown> = Promise.resolve()
  events.activate({
    waitUntil: (pending: Promise<unknown>) => {
      done = pending
    },
  })
  await done
  expect(deleted).toEqual(["mathpad-v1"])
})

it("fetches static assets even when browser cache storage is unavailable", async () => {
  const events: Record<string, (event: any) => void> = {}
  const fetch = vi.fn(async () => new Response("asset"))
  runInNewContext(readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8"), {
    self: {
      location: { origin: "https://mathpad.test" },
      addEventListener: (name: string, handler: any) => {
        events[name] = handler
      },
    },
    URL,
    Response,
    fetch,
    caches: {
      open: async () => {
        throw new Error("Cache blocked")
      },
      match: async () => {
        throw new Error("Cache blocked")
      },
    },
  })
  let response: Promise<Response> = Promise.resolve(new Response())
  events.fetch({
    request: { url: "https://mathpad.test/_next/static/chunk.js", method: "GET" },
    respondWith(value: Promise<Response>) {
      response = value
    },
    waitUntil() {},
  })
  expect(await (await response).text()).toBe("asset")
  expect(fetch).toHaveBeenCalledOnce()
})

it("keeps a successful network response when caching fails and extends the worker lifetime for caching", async () => {
  const events: Record<string, (event: any) => void> = {}
  const put = vi.fn(async () => {
    throw new Error("Quota exceeded")
  })
  const pending: Promise<unknown>[] = []
  const fetch = vi.fn(async () => new Response("page"))
  runInNewContext(readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8"), {
    self: {
      location: { origin: "https://mathpad.test" },
      addEventListener: (name: string, handler: any) => {
        events[name] = handler
      },
    },
    URL,
    Response,
    fetch,
    caches: { open: async () => ({ put }) },
  })
  let response: Promise<Response> = Promise.resolve(new Response())
  events.fetch({
    request: { url: "https://mathpad.test/app", method: "GET", mode: "navigate" },
    respondWith(value: Promise<Response>) {
      response = value
    },
    waitUntil(value: Promise<unknown>) {
      pending.push(value)
    },
  })
  expect(await (await response).text()).toBe("page")
  expect(pending).toHaveLength(1)
  await expect(Promise.all(pending)).resolves.toBeDefined()
  expect(put).toHaveBeenCalledOnce()
})

function installHarness(options: { activeWorker?: boolean } = {}) {
  const events: Record<string, (event: any) => void> = {}
  const added: string[] = []
  const addedAll: string[][] = []
  const skipWaiting = vi.fn(async () => undefined)
  const html = `<html><head><link href="/_next/static/css/app-a1b2.css" rel="stylesheet"></head>
    <body><script src="/_next/static/chunks/main-c3d4.js"></script><script src='/_next/static/chunks/react-e5f6.js'></script></body></html>`
  const fetch = vi.fn(async (input: any) => {
    const url = typeof input === "string" ? input : input.url
    if (url === "/" || url === "/app" || url.endsWith("/") || url.endsWith("/app"))
      return new Response(html, { status: 200 })
    return new Response("asset", { status: 200 })
  })
  const cache = {
    addAll: async (urls: string[]) => {
      addedAll.push(urls)
    },
    add: async (url: string) => {
      added.push(url)
    },
    put: async () => undefined,
    match: async () => undefined,
    keys: async () => [],
    delete: async () => true,
  }
  const self: Record<string, unknown> = {
    location: { origin: "https://mathpad.test" },
    addEventListener: (name: string, handler: any) => {
      events[name] = handler
    },
    skipWaiting,
    clients: { claim: () => Promise.resolve() },
  }
  if (options.activeWorker) self.registration = { active: {} }
  runInNewContext(readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8"), {
    self,
    URL,
    Response,
    fetch,
    Promise,
    caches: { open: async () => cache, keys: async () => [], delete: async () => true },
  })
  const install = async () => {
    let done: Promise<unknown> = Promise.resolve()
    events.install({
      waitUntil: (pending: Promise<unknown>) => {
        done = pending
      },
    })
    await done
  }
  return { events, added, addedAll, skipWaiting, install }
}

it("precaches the static JS/CSS chunks the shell pages reference during install", async () => {
  const { added, addedAll, install } = installHarness()
  await install()
  expect(addedAll[0]).toEqual([
    "/",
    "/app",
    "/manifest.webmanifest",
    "/icons/icon.svg",
    "/fonts/libertinus-math-letters.woff2",
    "/pwa-icon/192",
    "/pwa-icon/512",
  ])
  expect(added.sort()).toEqual(
    [
      "/_next/static/chunks/main-c3d4.js",
      "/_next/static/chunks/react-e5f6.js",
      "/_next/static/css/app-a1b2.css",
    ].sort(),
  )
})

it("activates immediately on first install but waits for SKIP_WAITING when a worker is already active", async () => {
  const first = installHarness()
  await first.install()
  expect(first.skipWaiting).toHaveBeenCalledOnce()

  const update = installHarness({ activeWorker: true })
  await update.install()
  expect(update.skipWaiting).not.toHaveBeenCalled()
  update.events.message({ data: { type: "SKIP_WAITING" } })
  expect(update.skipWaiting).toHaveBeenCalledOnce()
})
