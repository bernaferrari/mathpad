import { cookies } from "next/headers"
import { NextResponse } from "next/server"

/** Dev-only session cookie. Disabled in production unless MATHPAD_ALLOW_ANON=1 (discouraged). */
export async function POST() {
  if (
    process.env.NODE_ENV === "production" &&
    process.env.MATHPAD_ALLOW_ANON !== "1"
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  if (
    process.env.NODE_ENV !== "production" &&
    process.env.MATHPAD_ALLOW_ANON !== "1"
  ) {
    return NextResponse.json(
      { error: "Set MATHPAD_ALLOW_ANON=1 for dev login" },
      { status: 403 },
    )
  }
  const jar = await cookies()
  jar.set("mathpad_uid", "dev-local", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
  })
  return NextResponse.json({ ok: true, userId: "dev-local" })
}
