import type React from "react"
import type { Metadata, Viewport } from "next"
import { Geist, Geist_Mono } from "next/font/google"
import { Analytics } from "@vercel/analytics/next"
import "./globals.css"

const _geist = Geist({ subsets: ["latin"] })
const _geistMono = Geist_Mono({ subsets: ["latin"] })

export const metadata: Metadata = {
  title: "MathPad - Smart Calculator for Students",
  description:
    "A free, powerful calculator that understands natural math. Variables, units, statistics, graphing, and more. Made for students worldwide.",
  keywords: ["calculator", "math", "students", "education", "graphing", "statistics", "unit conversion"],
  authors: [{ name: "MathPad" }],
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "MathPad",
  },
  openGraph: {
    title: "MathPad - Smart Calculator for Students",
    description: "Write math naturally. Get instant results. Free forever.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "MathPad - Smart Calculator for Students",
    description: "Write math naturally. Get instant results. Free forever.",
  },
  generator: 'v0.app'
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
        <Analytics />
      </body>
    </html>
  )
}
