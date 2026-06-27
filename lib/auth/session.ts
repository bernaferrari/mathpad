import { cookies } from "next/headers"

const COOKIE = "mathpad_uid"
const DEV_USER = "dev-local"

/**
 * Resolve acting user for server actions.
 * - Dev: MATHPAD_ALLOW_ANON=1 (non-production) → dev-local or cookie
 * - Production without session cookie: throws (local-first client still works)
 */
export async function requireUserId(): Promise<string> {
  const allowAnon = process.env.MATHPAD_ALLOW_ANON === "1"
  const isProd = process.env.NODE_ENV === "production"

  const jar = await cookies()
  const cookieUid = jar.get(COOKIE)?.value

  if (cookieUid) return cookieUid

  if (allowAnon && !isProd) return DEV_USER

  if (allowAnon && isProd) {
    // Explicit opt-in only — still not multi-tenant safe without real auth
    return DEV_USER
  }

  throw new Error(
    "Unauthorized: configure session cookie or MATHPAD_ALLOW_ANON=1 for local dev remote sync",
  )
}

export async function tryUserId(): Promise<string | null> {
  try {
    return await requireUserId()
  } catch {
    return null
  }
}
