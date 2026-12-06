/**
 * The public origin of this deployment, for absolute social-preview URLs.
 *
 * Configured deployments (SITE_URL, or Vercel's production URL) publish
 * canonical absolute OG/Twitter image URLs while keeping pages statically
 * prerendered. Unconfigured builds omit absolute OG image URLs rather than
 * trusting the Host header (which breaks static prerendering and allows
 * cache-poisoned social metadata).
 */

/** The configured canonical origin, or null when self-hosted/unknown/malformed. */
export function configuredSiteUrl(env: Record<string, string | undefined> = process.env): string | null {
  const raw =
    env.SITE_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : null)
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.username || parsed.password) return null
    return parsed.origin
  } catch {
    return null
  }
}
