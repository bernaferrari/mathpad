/**
 * The public origin of this deployment, for absolute social-preview URLs.
 *
 * Configured deployments (SITE_URL, or Vercel's production URL) are static and
 * keep prerendering. Self-hosted builds instead derive the origin per request
 * from the Host header — the same HTML never embeds a made-up domain, and one
 * build serves any domain it is deployed behind.
 */

/** The configured canonical origin, or null when self-hosted/unknown/malformed. */
export function configuredSiteUrl(env: Record<string, string | undefined> = process.env): string | null {
  const raw = env.SITE_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : null)
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.username || parsed.password) return null
    return parsed.origin
  } catch {
    return null
  }
}

const INVALID_HOST_CHARS = /[/\\@?#,\s]/

function isLoopback(hostname: string): boolean {
  return hostname === "localhost" || hostname.endsWith(".localhost") || hostname.startsWith("127.") || hostname === "[::1]"
}

/**
 * Origin for one request. `host` is the Host header (the only authority we
 * trust — never arbitrary forwarded hosts); `proto` is x-forwarded-proto,
 * honored only when it is exactly "http" or "https". Returns null when the
 * authority is missing or malformed, so callers omit absolute URLs rather
 * than publish a wrong one.
 */
export function requestOrigin(host: string | null | undefined, proto: string | null | undefined): string | null {
  // Controls are separators in disguise: a Host containing one is not one host.
  if (!host || INVALID_HOST_CHARS.test(host) || /[\x00-\x1f\x7f]/.test(host)) return null
  let tentative: URL
  try {
    tentative = new URL(`https://${host}`)
  } catch {
    return null
  }
  if (!tentative.hostname || tentative.username || tentative.password) return null
  const scheme = proto === "http" || proto === "https" ? proto : isLoopback(tentative.hostname) ? "http" : "https"
  // An explicit default port is legitimate — but the URL parser strips it, so
  // the exact-authority check compares against the normalized form.
  const defaultPort = scheme === "https" ? ":443" : ":80"
  const normalized = host.toLowerCase().endsWith(defaultPort) ? host.slice(0, -defaultPort.length) : host
  let url: URL
  try {
    url = new URL(`${scheme}://${host}`)
  } catch {
    return null
  }
  // The parse must reproduce the authority exactly: anything the URL parser
  // had to rewrite (trailing dots, mixed case oddities, empty host) is not a
  // host we vouch for. Credentials can never appear (the @ check above).
  if (url.host.toLowerCase() !== normalized.toLowerCase() || url.username || url.password) return null
  return url.origin
}
