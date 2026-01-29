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
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
    { media: "(prefers-color-scheme: dark)", color: "#1a1a2e" },
  ],
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="font-sans antialiased">
        {children}
        <Analytics />
      </body>
    </html>
  )
}
