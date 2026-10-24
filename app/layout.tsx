import type React from "react"
import type { Metadata, Viewport } from "next"
import { Fraunces, Geist, JetBrains_Mono } from "next/font/google"
import "./globals.css"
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

// Absolute URLs for social previews: Vercel's production URL, or SITE_URL anywhere else.
const siteUrl =
  process.env.SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:3000")

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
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

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8f5ee" },
    { media: "(prefers-color-scheme: dark)", color: "#1c1e24" },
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
          <TooltipProvider delayDuration={400}>
            {children}
            <Toaster position="bottom-center" />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
