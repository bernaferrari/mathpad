import Link from "next/link"
import type { ReactNode } from "react"
import { Logo } from "@/components/app/logo"
import { Answer, Arrow, Line, Mistake, Paper } from "@/components/landing/paper"

/** A full-page message written as a tiny notebook (404, errors). */
export function PaperMessage({
  title,
  line,
  mistake,
  answer,
  children,
}: {
  title: string
  line: string
  mistake?: { title: string; hint: string }
  answer?: string
  children: ReactNode
}) {
  return (
    <main className="np-sheet-fade relative grid min-h-dvh place-items-center px-5">
      <div className="w-full max-w-md text-center">
        <Link href="/" aria-label="MathPad home" className="inline-block">
          <Logo />
        </Link>
        <Paper className="mt-8 text-left">
          <Line>
            {line} <Arrow />
            {answer && <Answer>{answer}</Answer>}
          </Line>
          {mistake && <Mistake title={mistake.title} hint={mistake.hint} />}
        </Paper>
        <h1 className="mt-8 font-display text-3xl font-semibold tracking-tight">{title}</h1>
        <div className="mt-3 text-muted-foreground">{children}</div>
      </div>
    </main>
  )
}
