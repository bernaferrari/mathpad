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

self.addEventListener("fetch", (event) => {
  const { request } = event
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return

  if (request.mode === "navigate") {
    // Cache each page by path (ignoring query/hash) so /app works offline.
    const key = new URL(request.url).pathname
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone()
            caches.open(CACHE).then((c) => c.put(key, copy))
          }
          return res
        })
        .catch(() => caches.match(key).then((hit) => hit || caches.match("/app"))),
    )
    return
  }

  if (/\/_next\/static\/|\.(?:js|css|woff2?|svg|png|ico|json)$/.test(new URL(request.url).pathname)) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone()
              caches.open(CACHE).then((c) => c.put(request, copy))
            }
            return res
          }),
      ),
    )
  }
})
