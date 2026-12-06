// MathPad offline support. Pages: network first, falling back to the cached
// shell. Static assets: cache first. Notebooks live in localStorage, so the
// app works fully offline once it has loaded once.
// Generated builds import this file after defining MATHPAD_BUILD/MATHPAD_ASSETS
// (see app/offline-worker.js). A visitor on the previous direct worker has
// neither and keeps the legacy discovery install below.
const CACHE = self.MATHPAD_BUILD ? `mathpad-shell-${self.MATHPAD_BUILD}` : "mathpad-v2"
const SHELL = [
  "/",
  "/app",
  "/manifest.webmanifest",
  "/icons/icon.svg",
  "/fonts/libertinus-math-letters.woff2",
  "/pwa-icon/192",
  "/pwa-icon/512",
]
// Hashed asset paths this build ships; they must survive runtime eviction.
const required = new Set(self.MATHPAD_ASSETS || [])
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
  writes = writes
    .catch(() => {})
    .then(async () => {
      const cache = await caches.open(CACHE)
      await cache.put(key, response)
      if (isStatic) {
        touch(key)
        // Required hashed chunks are counted but never evicted: evicting one
        // would strand the offline shell. Everything else is LRU fair game,
        // down to the usual bound (or the required set itself, if larger).
        const limit = Math.max(MAX_STATIC_ASSETS, required.size)
        const assets = (await cache.keys()).filter((request) =>
          new URL(request.url).pathname.includes("/_next/static/"),
        )
        assets.sort((a, b) => (recent.get(a.url) ?? 0) - (recent.get(b.url) ?? 0))
        let excess = assets.length - limit
        for (const old of assets) {
          if (excess <= 0) break
          // Only the canonical precache keys are protected: entries whose URL
          // carries a query (e.g. runtime re-puts of worker requests) are
          // duplicates, and shielding them would grow the cache without bound.
          const oldUrl = new URL(old.url)
          if (!oldUrl.search && required.has(oldUrl.pathname)) continue
          await cache.delete(old)
          recent.delete(old.url)
          excess -= 1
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
  if (required.size) {
    // One atomic batch: a missing chunk rejects the install outright rather
    // than activating a worker whose offline shell is quietly incomplete.
    await cache.addAll([...SHELL, ...required])
    return
  }
  // Legacy path for the pre-generated worker: discover what the HTML references.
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
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith("mathpad-") && k !== CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  )
})

// Cache storage is optional. Its quota or permission failures must not hide a
// successful network response; writes still need to outlive the fetch handler.
function cached(key) {
  return caches
    .open(CACHE)
    .then((cache) => cache.match(key))
    .catch(() => undefined)
}

function network(event, key, allowCache = true) {
  return fetch(event.request).then((response) => {
    // Only cache complete 200 OK responses (206 Partial Content throws on cache.put).
    if (allowCache && response.status === 200) {
      const copy = response.clone()
      event.waitUntil(store(key, copy, new URL(event.request.url).pathname.includes("/_next/static/")))
    }
    return response
  })
}

// Turbopack worker entries carry their bootstrap config in the URL hash
// (#params=…), read from the worker's own location. Any response handed back
// through respondWith re-derives that location from response.url — for a cache
// entry the bare, fragmentless precache key — so the bootstrap config silently
// vanishes and the worker cannot start. Copying the body into a synthetic
// response leaves response.url empty, and the browser falls back to the
// original constructor URL with its fragment intact, online and offline.
function preservingFragment(request, response) {
  if (!new URL(request.url).hash.startsWith("#params=")) return response
  return response.arrayBuffer().then(
    (body) =>
      new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      }),
  )
}

self.addEventListener("fetch", (event) => {
  const { request } = event
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return

  if (request.mode === "navigate") {
    // Cache each page by path (ignoring query/hash) so /app works offline.
    // Never overwrite the active cache with newer deploy HTML when a newer
    // worker is waiting — that would create a split-brain between HTML and chunks.
    const key = new URL(request.url).pathname
    const allowCache = !(self.registration && self.registration.waiting)
    event.respondWith(
      network(event, key, allowCache)
        .then(async (response) => (response.status >= 500 ? (await cached(key)) || response : response))
        .catch(async () => (await cached(key)) || (await cached("/app")) || Response.error()),
    )
    return
  }

  const pathname = new URL(request.url).pathname
  if (/^\/pwa-icon\/|\/_next\/static\/|\.(?:js|css|woff2?|svg|png|ico|json|webmanifest)$/.test(pathname)) {
    event.respondWith(
      cached(request).then((hit) => {
        if (!hit) return network(event, request).then((res) => preservingFragment(request, res))
        if (pathname.includes("/_next/static/")) touch(request)
        return preservingFragment(request, hit)
      }),
    )
  }
})
