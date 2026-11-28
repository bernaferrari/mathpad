// MathPad offline support. Pages: network first, falling back to the cached
// shell. Static assets: cache first. Notebooks live in localStorage, so the
// app works fully offline once it has loaded once.
const CACHE = "mathpad-v2"
const SHELL = ["/", "/app", "/manifest.webmanifest", "/icons/icon.svg"]
// Keep a bounded recent working set of hashed assets across deployments.
// Cache failures never block network responses or notebook saves.
const MAX_STATIC_ASSETS = 128
let writes = Promise.resolve()
let sequence = 0
const recent = new Map()

function touch(request) {
  const url = typeof request === "string" ? new URL(request, self.location.origin).href : request.url
  recent.delete(url)
  recent.set(url, ++sequence)
  if (recent.size > MAX_STATIC_ASSETS * 2) recent.delete(recent.keys().next().value)
}

function store(key, response, isStatic) {
  writes = writes.catch(() => {}).then(async () => {
    const cache = await caches.open(CACHE)
    await cache.put(key, response)
    if (isStatic) {
      touch(key)
      const assets = (await cache.keys()).filter(request => new URL(request.url).pathname.includes("/_next/static/"))
      assets.sort((a, b) => (recent.get(a.url) ?? 0) - (recent.get(b.url) ?? 0))
      for (const old of assets.slice(0, Math.max(0, assets.length - MAX_STATIC_ASSETS))) {
        await cache.delete(old)
        recent.delete(old.url)
      }
    }
  })
  return writes.catch(() => {})
}

// Discover the hashed JS/CSS the shell pages reference, so visiting only "/"
// still leaves everything "/app" needs to boot offline.
function discoverAssets(html) {
  const urls = new Set()
  const pattern = /["'](\/_next\/static\/[^"'\s<>]+\.(?:js|css))["']/g
  let match
  while ((match = pattern.exec(html))) urls.add(match[1])
  return [...urls]
}

async function precacheShell(cache) {
  await cache.addAll(SHELL)
  const assets = new Set()
  await Promise.allSettled(
    ["/", "/app"].map(async (path) => {
      const response = await fetch(path)
      if (!response.ok) return
      for (const url of discoverAssets(await response.text())) assets.add(url)
    }),
  )
  await Promise.allSettled([...assets].map((url) => cache.add(url)))
}

self.addEventListener("install", (event) => {
  // First-time visitors get offline support immediately. When an active worker
  // already controls the tabs, activating mid-session could swap the cached
  // assets out from under them, so wait for a message or a normal reload.
  const firstInstall = !self.registration || !self.registration.active
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => precacheShell(cache))
      .then(() => {
        if (firstInstall) return self.skipWaiting()
      }),
  )
})

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting()
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("mathpad-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

// Cache storage is optional. Its quota or permission failures must not hide a
// successful network response; writes still need to outlive the fetch handler.
function cached(key) {
  return caches.open(CACHE).then((cache) => cache.match(key)).catch(() => undefined)
}

function network(event, key) {
  return fetch(event.request).then((response) => {
    if (response.ok) {
      const copy = response.clone()
      event.waitUntil(store(key, copy, new URL(event.request.url).pathname.includes("/_next/static/")))
    }
    return response
  })
}

self.addEventListener("fetch", (event) => {
  const { request } = event
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return

  if (request.mode === "navigate") {
    // Cache each page by path (ignoring query/hash) so /app works offline.
    const key = new URL(request.url).pathname
    event.respondWith(
      network(event, key)
        .catch(async () => await cached(key) || await cached("/app") || Response.error()),
    )
    return
  }

  if (/\/_next\/static\/|\.(?:js|css|woff2?|svg|png|ico|json)$/.test(new URL(request.url).pathname)) {
    event.respondWith(
      cached(request).then((hit) => {
        if (!hit) return network(event, request)
        if (new URL(request.url).pathname.includes("/_next/static/")) touch(request)
        return hit
      }),
    )
  }
})
