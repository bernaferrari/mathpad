"use client"

import dynamic from "next/dynamic"

// Notebooks live in localStorage, so the app renders on the client only.
export const AppLoader = dynamic(() => import("./mathpad-app").then((m) => m.MathPadApp), {
  ssr: false,
  loading: () => <div className="h-dvh bg-background" />,
})
