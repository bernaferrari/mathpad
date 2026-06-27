"use client";

import dynamic from "next/dynamic";
import { ErrorBoundary } from "@/components/error-boundary";

const CalcaEditor = dynamic(
  () => import("@/components/calca-editor").then((mod) => mod.CalcaEditor),
  {
    ssr: false,
    loading: () => (
      <div className="flex min-h-[50vh] items-center justify-center text-sm text-muted-foreground">
        Loading MathPad…
      </div>
    ),
  },
);

export default function Home() {
  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto max-w-[1400px] px-3 py-3 sm:px-4 sm:py-4">
        <ErrorBoundary>
          <CalcaEditor />
        </ErrorBoundary>
        <footer className="mt-6 pb-4 text-center text-[11px] text-muted-foreground">
          Live math on paper · Local-first ·{" "}
          <span className="opacity-80">End a line with =&gt; for results</span>
        </footer>
      </div>
    </main>
  );
}
