"use client"

import dynamic from "next/dynamic"

// Notebooks live in localStorage, so the app renders on the client only.
export const AppLoader = dynamic(() => import("./mathpad-app").then((m) => m.MathPadApp), {
  ssr: false,
  loading: () => (
    <main className="grid h-dvh place-items-center bg-background">
      <p role="status" className="text-sm text-muted-foreground">
        Opening MathPad…
      </p>
    </main>
  ),
})
