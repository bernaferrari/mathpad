import type React from "react"
import type { Metadata, Viewport } from "next"
import { Geist, Geist_Mono } from "next/font/google"
import { Analytics } from "@vercel/analytics/next"
import "./globals.css"
import { Toaster } from "@/components/ui/sonner"

const _geist = Geist({ subsets: ["latin"] })
const _geistMono = Geist_Mono({ subsets: ["latin"] })

export const metadata: Metadata = {
  title: "MathPad — Live math on paper",
  description:
    "Calca-inspired notebook. Write variables and expressions, end a line with => for instant results. Local-first, private by default.",
  keywords: [
    "calculator",
    "math notebook",
    "calca",
    "live math",
    "students",
    "units",
    "graphing",
  ],
  authors: [{ name: "MathPad" }],
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "MathPad",
  },
  openGraph: {
    title: "MathPad — Live math on paper",
    description: "Type naturally. Get inline results. Scrub numbers. Export or keep it local.",
    type: "website",
    images: [{ url: "/og-mathpad.svg", width: 1200, height: 630, alt: "MathPad" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "MathPad — Live math on paper",
    description: "Type naturally. Get inline results. Scrub numbers. Export or keep it local.",
  },
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#8b5cf6",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="apple-touch-icon" sizes="180x180" href="/icons/icon.svg" />
        <link rel="icon" type="image/svg+xml" href="/icons/icon.svg" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
      </head>
      <body className="font-sans antialiased">
        {children}
        <Toaster richColors position="bottom-right" />
        <Analytics />
      </body>
    </html>
  )
}
