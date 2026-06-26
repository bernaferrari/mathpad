"use client";

import dynamic from 'next/dynamic'
import { ErrorBoundary } from '@/components/error-boundary'

const CalcaEditor = dynamic(() => import('@/components/calca-editor').then(mod => mod.CalcaEditor), {
  ssr: false,
})

export default function Home() {
  return (
    <main className="min-h-screen bg-background">
      <div className="container mx-auto py-6 px-4 max-w-7xl">
        {/* Minimal header */}
        <div className="mb-6 text-center space-y-2">
          <h1 className="text-3xl sm:text-4xl font-bold text-foreground tracking-tight">MathPad</h1>
          <p className="text-sm sm:text-base text-muted-foreground max-w-xl mx-auto">
            A smart calculator that thinks like you do. Write naturally, get instant results.
          </p>
        </div>

        <ErrorBoundary>
          <CalcaEditor />
        </ErrorBoundary>

        {/* Footer */}
        <footer className="mt-8 text-center text-xs text-muted-foreground">
          <p>Free and open source. Built for students everywhere.</p>
        </footer>
      </div>
    </main>
  )
}
