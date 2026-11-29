import type React from "react"
import type { Metadata, Viewport } from "next"
import { headers } from "next/headers"
import { Fraunces, Geist, JetBrains_Mono } from "next/font/google"
import "./globals.css"
import { OfflineRegistration } from "@/components/offline-registration"
import { configuredSiteUrl, requestOrigin } from "@/lib/site-origin"
import { ThemeProvider } from "@/components/theme-provider"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"

const geist = Geist({ subsets: ["latin"], variable: "--font-geist" })
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains" })
const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  axes: ["SOFT", "opsz"],
})

const description =
  "A math notebook for students. Write math like on paper, end a line with => and see the answer. Units, graphs, statistics — private, no account."

const shared: Metadata = {
  title: "MathPad — math that shows its work",
  description,
  keywords: ["math notebook", "calculator", "students", "homework", "units", "graphing"],
  appleWebApp: { capable: true, statusBarStyle: "default", title: "MathPad" },
  icons: { icon: "/icons/icon.svg", apple: "/pwa-icon/apple" },
  openGraph: {
    title: "MathPad — math that shows its work",
    description,
    type: "website",
  },
  twitter: { card: "summary_large_image", title: "MathPad", description },
}

const socialImage = { url: "/opengraph-image", width: 1200, height: 630, alt: "MathPad — a math notebook that shows its work" }

/**
 * Absolute social-preview URLs need a real origin. A configured deployment
 * (SITE_URL / Vercel) is static, so the pages stay prerendered. Self-hosted
 * builds derive the origin per request from the Host header — no invented
 * domain, and one build works behind any hostname. When the authority is
 * missing or malformed the absolute images are simply omitted.
 */
export async function generateMetadata(): Promise<Metadata> {
  // headers() is only awaited when nothing is configured, so configured
  // deployments keep their prerendered static metadata.
  let origin = configuredSiteUrl()
  if (!origin) {
    const h = await headers()
    origin = requestOrigin(h.get("host"), h.get("x-forwarded-proto"))
  }
  if (!origin) return shared
  return {
    ...shared,
    metadataBase: new URL(origin),
    openGraph: { ...(shared.openGraph as object), images: [socialImage] },
    twitter: { card: "summary_large_image", title: "MathPad", description, images: [socialImage.url] },
  }
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f1ea" },
    { media: "(prefers-color-scheme: dark)", color: "#15171d" },
  ],
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geist.variable} ${jetbrains.variable} ${fraunces.variable}`}
    >
      <body className="font-sans">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <TooltipProvider delay={400}>
            {children}
            <OfflineRegistration />
            <Toaster position="bottom-center" />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
