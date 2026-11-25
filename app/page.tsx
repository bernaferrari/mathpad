import Link from "next/link"
import { ArrowRight, Calculator, LineChart, Plus, Printer, Radical, Ruler, Sigma } from "lucide-react"
import { Logo } from "@/components/app/logo"
import { LiveDemo } from "@/components/landing/live-demo"
import { Answer, Arrow, Line, Mistake, Num, Paper, Var, Work } from "@/components/landing/paper"
import { ThemeToggle } from "@/components/landing/theme-toggle"
import { buttonVariants } from "@/components/ui/button"
import { TEMPLATES } from "@/lib/notebook/templates"
import { site } from "@/lib/site"
import { cn } from "@/lib/utils"

const FEATURES = [
  {
    icon: Radical,
    title: "Familiar math notation",
    body: "Type a / b for a fraction, x^2 for a power, or sqrt(x) for a square root. Select any line to edit what you typed.",
  },
  {
    icon: Calculator,
    title: "Step-by-step algebra",
    body: "Solve linear and quadratic equations and unfold the intermediate steps that lead to each solution.",
  },
  {
    icon: Ruler,
    title: "Unit conversions",
    body: "Convert 5 km to miles or 68 °F to Celsius. Get a clear hint if you try to add incompatible units.",
  },
  {
    icon: LineChart,
    title: "Live graphs and diagrams",
    body: "Plot functions you define. Reference notebook values inside Mermaid charts and watch them update as you edit.",
  },
  {
    icon: Sigma,
    title: "Statistics for lists and CSVs",
    body: "Compute mean, median, and standard deviation on lists, or drop in a CSV to work with real lab data.",
  },
  {
    icon: Printer,
    title: "Export to LaTeX, Markdown, or PDF",
    body: "Download a full .tex or .md document, print with every step unfolded, or copy a link so someone else gets their own copy.",
  },
]

export default function LandingPage() {
  return (
    <div className="min-h-dvh bg-background">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-paper focus:px-4 focus:py-3 focus:shadow-(--elevation-popover)"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-30 border-b border-border/60 bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4 sm:px-5">
          <Link href="/" aria-label="MathPad home" className="shrink-0 rounded-md">
            <Logo />
          </Link>
          <nav aria-label="Main navigation" className="ml-8 hidden gap-1 text-sm text-muted-foreground md:flex">
            <a href="#how" className="rounded-md px-3 py-2 transition-colors hover:text-foreground">How it works</a>
            <a href="#features" className="rounded-md px-3 py-2 transition-colors hover:text-foreground">Features</a>
            <a href="#subjects" className="rounded-md px-3 py-2 transition-colors hover:text-foreground">Subjects</a>
          </nav>
          <div className="ml-auto flex items-center gap-1 sm:gap-1.5">
            <ThemeToggle />
            <Link
              href={site.appPath}
              className={cn(buttonVariants({ className: "press min-h-11 px-3 sm:h-9 sm:min-h-0 sm:px-4" }))}
            >
              Open MathPad
            </Link>
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="scroll-mt-16">
        {/* Hero */}
        <section className="np-sheet-fade relative overflow-hidden">
          <div className="mx-auto grid max-w-6xl items-start gap-10 px-5 pb-16 pt-10 sm:gap-12 sm:pb-24 sm:pt-16 lg:grid-cols-[0.86fr_1.14fr] lg:items-center lg:gap-14 lg:py-20">
            <div className="min-w-0">
              <h1 className="text-balance font-display text-[clamp(2.5rem,5.8vw,4.25rem)] font-semibold leading-[1.04] tracking-[-0.02em] text-foreground">
                Math that <span className="highlight-stroke">shows its work</span>.
              </h1>
              <p className="mt-5 max-w-[44ch] text-pretty text-base leading-relaxed text-muted-foreground sm:mt-6 sm:text-lg">
                Write notes and calculations on the same page. End a line with{" "}
                <code className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[0.88em] text-foreground">=&gt;</code>{" "}
                for an answer you can open to see each step.
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3 sm:mt-9">
                <Link
                  href={site.appPath}
                  className={cn(buttonVariants({ size: "lg", className: "press h-12 pl-5 pr-4 text-[15px]" }))}
                >
                  Start writing
                  <ArrowRight className="size-4" aria-hidden />
                </Link>
                <a
                  href="#how"
                  className="inline-flex min-h-11 items-center text-sm font-medium text-foreground underline decoration-border decoration-[1.5px] underline-offset-[0.25em] transition-colors hover:decoration-foreground"
                >
                  See how it works
                </a>
              </div>
              <p className="mt-7 text-xs text-muted-foreground">
                Free and open source · Saves in your browser · Works offline
              </p>
            </div>

            <LiveDemo />
          </div>
        </section>

        {/* How it works — editorial walkthrough without nested boxes */}
        <section id="how" className="scroll-mt-16 border-t border-border/70 py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-5">
            <div className="max-w-2xl">
              <p className="font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">How it works</p>
              <h2 className="mt-2.5 text-balance font-display text-3xl font-semibold leading-[1.12] tracking-[-0.015em] sm:text-4xl">
                Your work, line by line
              </h2>
              <p className="mt-3 max-w-[54ch] text-pretty text-base leading-relaxed text-muted-foreground">
                Name values once and reuse them below. Change any number and every answer downstream updates with it.
              </p>
            </div>

            <ol className="mt-12 divide-y divide-border/70 border-t border-border/70">
              <WalkthroughRow
                step="01"
                title="Write a calculation"
                body="Assign a value with =. End any calculation with => to reveal its answer right beside the line."
              >
                <Paper>
                  <Line><Var>speed</Var> = <Num>12</Num></Line>
                  <Line><Var>time</Var> = <Num>3</Num></Line>
                  <Line><Var>distance</Var> = <Var>speed</Var> * <Var>time</Var> <Arrow /><Answer>36</Answer></Line>
                </Paper>
              </WalkthroughRow>

              <WalkthroughRow
                step="02"
                title="Open the working"
                body="Select any highlighted answer to unfold the formula with your actual values substituted in."
              >
                <Paper>
                  <Line><Var>r</Var> = <Num>5</Num></Line>
                  <Line><Var>area</Var> = pi * <Var>r</Var>^2 <Arrow /><Answer>78.5398</Answer></Line>
                  <Work label="area" steps={["π × r^2", "π × 5^2", "78.5398"]} />
                </Paper>
              </WalkthroughRow>

              <WalkthroughRow
                step="03"
                title="Catch mistakes early"
                body="MathPad checks units as you write, flags mismatches clearly, and offers one-click fixes for typos."
              >
                <Paper>
                  <Line><Num>5</Num> km + <Num>3</Num> kg <Arrow /></Line>
                  <Mistake title="Can't add km and kg" hint="They measure different things" />
                </Paper>
              </WalkthroughRow>
            </ol>
          </div>
        </section>

        {/* Features — quiet two-column typographic index */}
        <section id="features" className="scroll-mt-16 border-t border-border/70 bg-card/55 py-16 sm:py-24">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-4">
              <p className="font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">Features</p>
              <h2 className="mt-2.5 text-balance font-display text-3xl font-semibold leading-[1.12] tracking-[-0.015em] sm:text-4xl">
                Tools for math and lab work
              </h2>
              <p className="mt-3 max-w-[36ch] text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">
                Plain text when you type, real notation when you read, and exact arithmetic underneath.
              </p>
            </div>

            <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:col-span-8">
              {FEATURES.map(({ icon: Icon, title, body }) => (
                <li key={title} className="border-t border-border/70 pt-5">
                  <div className="flex items-center gap-2.5">
                    <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
                  </div>
                  <p className="mt-2 text-pretty text-sm leading-relaxed text-muted-foreground">{body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Starter notebooks */}
        <section id="subjects" className="scroll-mt-16 border-t border-border/70 py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-5">
            <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">Starter notebooks</p>
                <h2 className="mt-2.5 text-balance font-display text-3xl font-semibold leading-[1.12] tracking-[-0.015em] sm:text-4xl">
                  Pick a subject and try it
                </h2>
              </div>
              <p className="max-w-[38ch] text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">
                Each example opens as your own editable notebook. Change any number to explore.
              </p>
            </div>

            <ul className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {TEMPLATES.filter((t) => t.id !== "welcome").map((t) => (
                <li key={t.id}>
                  <Link
                    href={`${site.appPath}#template=${t.id}`}
                    className="press group flex h-full flex-col rounded-xl bg-paper p-5 shadow-(--elevation-subtle) transition-shadow hover:shadow-(--elevation-subtle-hover)"
                  >
                    <span className="flex items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
                      {t.subject}
                      <ArrowRight
                        aria-hidden
                        className="size-3.5 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-foreground"
                      />
                    </span>
                    <span className="mt-2.5 font-semibold text-foreground">{t.title}</span>
                    <span className="mt-1 text-pretty text-sm leading-relaxed text-muted-foreground">{t.description}</span>
                  </Link>
                </li>
              ))}
              <li>
                <Link
                  href={`${site.appPath}#new`}
                  className="press group flex h-full flex-col rounded-xl border border-dashed border-border bg-transparent p-5 transition-colors hover:border-foreground/30 hover:bg-paper/70"
                >
                  <span className="flex items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
                    New notebook
                    <Plus aria-hidden className="size-3.5 text-muted-foreground transition-colors group-hover:text-foreground" />
                  </span>
                  <span className="mt-2.5 font-semibold text-foreground">Blank page</span>
                  <span className="mt-1 text-pretty text-sm leading-relaxed text-muted-foreground">
                    Start fresh with your own notes or calculations.
                  </span>
                </Link>
              </li>
            </ul>
          </div>
        </section>

        {/* Closing privacy statement */}
        <section className="border-t border-border/70 bg-card/55 py-16 sm:py-20">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-5 sm:flex-row sm:items-center">
            <div className="min-w-0 max-w-xl">
              <h2 className="text-balance font-display text-2xl font-semibold tracking-[-0.015em] sm:text-3xl">
                Your notebooks stay with you
              </h2>
              <p className="mt-2.5 text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">
                No account required. MathPad saves notes and photos in this browser and works offline after your first visit. Download a backup any time.
              </p>
            </div>
            <Link
              href={site.appPath}
              className={cn(buttonVariants({ size: "lg", className: "press h-12 shrink-0 pl-5 pr-4 text-[15px]" }))}
            >
              Open MathPad
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-border/70">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 py-8 text-sm text-muted-foreground sm:flex-row">
          <div className="flex items-center gap-3">
            <Logo />
            <span className="text-xs">Open source under the MIT license.</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs">
            <span>Inspired by Calca</span>
            <a href="https://pele.run" className="transition-colors hover:text-foreground">
              Diagrams by Pele
            </a>
            {site.repoUrl && (
              <a href={site.repoUrl} className="transition-colors hover:text-foreground">
                Source code
              </a>
            )}
          </div>
        </div>
      </footer>
    </div>
  )
}

function WalkthroughRow({
  step,
  title,
  body,
  children,
}: {
  step: string
  title: string
  body: string
  children: React.ReactNode
}) {
  return (
    <li className="grid items-start gap-6 py-8 sm:py-10 lg:grid-cols-[0.82fr_1.18fr] lg:items-center lg:gap-12">
      <div className="min-w-0">
        <span className="font-mono text-xs text-muted-foreground">{step}</span>
        <h3 className="mt-1.5 font-display text-xl font-semibold tracking-[-0.01em] text-foreground sm:text-2xl">
          {title}
        </h3>
        <p className="mt-2 max-w-[40ch] text-pretty text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
          {body}
        </p>
      </div>
      <div className="min-w-0">{children}</div>
    </li>
  )
}
