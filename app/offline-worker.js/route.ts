import { randomUUID } from "node:crypto"
import { readdir } from "node:fs/promises"
import { join, sep } from "node:path"

export const dynamic = "force-static"

/**
 * The real service worker, wrapped with the list of hashed assets this build
 * actually shipped. Discovering chunks from the HTML is not enough — the app
 * loads through a dynamic loader and a web worker — so the list comes from the
 * build output itself, evaluated once at build time. A fresh release id per
 * build keeps an awaiting installer from sharing a cache with the old worker.
 */
export async function GET() {
  const staticDir = join(process.cwd(), process.env.NEXT_DIST_DIR || ".next", "static")
  let files: string[] = []
  try {
    files = (await readdir(staticDir, { recursive: true })) as string[]
  } catch {
    files = []
  }
  const paths = files
    .map((file) => `/_next/static/${file.split(sep).join("/")}`)
    .filter((path) => /\.(?:js|css|woff2?)$/.test(path))
    .sort()
  if (!paths.some((path) => /\.(?:js|css)$/.test(path))) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("offline-worker: no JS/CSS found in the build output; the offline shell would be incomplete")
    }
  }
  const js = `self.MATHPAD_BUILD=${JSON.stringify(randomUUID())};self.MATHPAD_ASSETS=${JSON.stringify(paths)};importScripts('/sw.js');`
  return new Response(js, { headers: { "content-type": "text/javascript; charset=utf-8" } })
}
