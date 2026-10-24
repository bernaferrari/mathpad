"use client"

import dynamic from "next/dynamic"

// The notebook lives in localStorage, so render it on the client only.
const MathPadApp = dynamic(() => import("@/components/app/mathpad-app").then((m) => m.MathPadApp), {
  ssr: false,
  loading: () => <div className="h-dvh bg-background" />,
})

export default function Home() {
  return <MathPadApp />
}
