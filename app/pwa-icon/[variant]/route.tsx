import { ImageResponse } from "next/og"
import { iconDataUri } from "@/lib/icon"

const VARIANTS = {
  "192": { size: 192, maskable: false },
  "512": { size: 512, maskable: false },
  "maskable-512": { size: 512, maskable: true },
  apple: { size: 180, maskable: true },
} as const

type Variant = keyof typeof VARIANTS

export const dynamic = "force-static"
export const dynamicParams = false

export function generateStaticParams() {
  return Object.keys(VARIANTS).map((variant) => ({ variant }))
}

export async function GET(_req: Request, { params }: { params: Promise<{ variant: string }> }) {
  const { variant } = await params
  if (!Object.hasOwn(VARIANTS, variant)) return new Response("Not found", { status: 404 })
  const spec = VARIANTS[variant as Variant]
  return new ImageResponse(
    <img src={iconDataUri({ maskable: spec.maskable })} width={spec.size} height={spec.size} alt="" />,
    { width: spec.size, height: spec.size },
  )
}
