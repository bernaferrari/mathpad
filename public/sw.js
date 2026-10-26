// MathPad offline support. Pages: network first, falling back to the cached
// shell. Static assets: cache first. Notebooks live in localStorage, so the
// app works fully offline once it has loaded once.
const CACHE = "mathpad-v2"
const SHELL = ["/", "/app", "/manifest.webmanifest", "/icons/icon.svg"]

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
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
      event.waitUntil(caches.open(CACHE).then((cache) => cache.put(key, copy)).catch(() => {}))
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
      cached(request).then((hit) => hit || network(event, request)),
    )
  }
})
