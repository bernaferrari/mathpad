import Link from "next/link"
import {
  Radical,
  Activity,
  ArrowRight,
  BookOpen,
  Calculator,
  FlaskConical,
  Keyboard,
  LineChart,
  Link2,
  Printer,
  Ruler,
  ShieldCheck,
  Sigma,
  SpellCheck,
  Workflow,
} from "lucide-react"
import { Logo } from "@/components/app/logo"
import { LiveDemo } from "@/components/landing/live-demo"
import { Answer, Arrow, Line, Mistake, Num, Paper, Var, Work } from "@/components/landing/paper"
import { ThemeToggle } from "@/components/landing/theme-toggle"
import { Button } from "@/components/ui/button"
import { site } from "@/lib/site"
import { TEMPLATES } from "@/lib/notebook/templates"

const FEATURES = [
  { icon: Radical, title: "Reads like the textbook", body: "Type a / b and see a real fraction, x^2 a superscript, sqrt a radical. Click a line to edit the plain text." },
  { icon: Ruler, title: "Units that check themselves", body: "5 km in miles, 100 km / 2 hr, 68 F in C. Mixing km and kg is caught, not computed." },
  { icon: LineChart, title: "Graph what you define", body: "Write f(x) = x^2 − 3 and it’s on the graph. Drag to pan, scroll to zoom." },
  { icon: Sigma, title: "Statistics built in", body: "mean, median, stdev, sum on any list — perfect for lab data and grades." },
  { icon: Calculator, title: "Solve, step by step", body: "solve(\"2x + 3 = 11\") shows the algebra: subtract 3, divide by 2. Quadratics too." },
  { icon: Workflow, title: "Diagrams that follow your math", body: "Mermaid flowcharts, pies and timelines. Put ${rent} in a chart, drag the number, watch it redraw." },
  { icon: SpellCheck, title: "Typos fixed in one click", body: "“sped” isn’t defined — did you mean speed? One tap rewrites the line." },
  { icon: Activity, title: "A graph on every function", body: "Write f(x) = x² − 4 and a tiny graph of its shape appears right on the line." },
  { icon: Printer, title: "Print with the work", body: "⌘P prints every answer with its steps unfolded. Ready to hand in." },
  { icon: Link2, title: "Share as a link", body: "The whole notebook lives inside the link. Your friend gets their own copy." },
  { icon: Keyboard, title: "Phones, and offline", body: "A math key row puts =>, ^ and brackets one tap away. Once loaded, it works on the bus, in class, anywhere." },
  { icon: ShieldCheck, title: "Photos, backups, privacy", body: "Snap your handwritten work into a notebook. Back up everything to one file. Nothing is uploaded." },
]

export default function LandingPage() {
  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-30 border-b border-transparent bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/70">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-5">
          <Link href="/" aria-label="MathPad home">
            <Logo />
          </Link>
          <nav className="ml-6 hidden gap-1 text-sm text-muted-foreground md:flex">
            <a href="#how" className="rounded-md px-3 py-2 hover:text-foreground">How it works</a>
            <a href="#features" className="rounded-md px-3 py-2 hover:text-foreground">Features</a>
            <a href="#subjects" className="rounded-md px-3 py-2 hover:text-foreground">Subjects</a>
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
            <Button asChild className="press">
              <Link href={site.appPath}>Open MathPad</Link>
            </Button>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="np-sheet-fade relative overflow-hidden">
          {/* Top-aligned: the demo grows when its work unfolds; the headline must not jump. */}
          <div className="mx-auto grid max-w-6xl items-start gap-12 px-5 pb-20 pt-14 lg:grid-cols-[1.05fr_1fr] lg:pt-20">
            <div className="lg:pt-16">
              <p className="mb-5 inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-sm text-muted-foreground">
                <span className="size-1.5 rounded-full bg-[color:var(--highlight-ink)]" />
                Free · no account · open source
              </p>
              <h1 className="font-display text-5xl font-semibold leading-[1.05] tracking-tight sm:text-6xl">
                Math that <span className="highlight-stroke">shows its work</span>.
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
                Write math the way you would on paper. End a line with{" "}
                <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[0.9em] text-foreground">=&gt;</code>{" "}
                and the answer appears. Click it, and MathPad shows every step — so you understand it, not
                just copy it.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Button asChild size="lg" className="press h-12 px-6 text-base">
                  <Link href={site.appPath}>
                    Start writing
                    <ArrowRight className="size-4" />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline" className="press h-12 px-6 text-base">
                  <a href="#how">See how it works</a>
                </Button>
              </div>
            </div>
            <div>
              <LiveDemo />
            </div>
          </div>
        </section>

        {/* How it works — the three rules */}
        <section id="how" className="border-t bg-card/40 py-24">
          <div className="mx-auto max-w-6xl px-5">
            <SectionHeading
              kicker="How it works"
              title="Three rules, borrowed from good teachers"
              body="MathPad is inspired by Calca, the text-file calculator. Calca is built for people who already know the math. MathPad is built for people learning it."
            />
            <div className="mt-14 grid gap-6 lg:grid-cols-3">
              <Rule n="1" title="Paper first" body="No cells, no setup. Name things, use them, end a line with => when you want the answer.">
                <Paper>
                  <Line><Var>speed</Var> = <Num>12</Num></Line>
                  <Line><Var>time</Var> = <Num>3</Num></Line>
                  <Line><Var>distance</Var> = <Var>speed</Var> * <Var>time</Var> <Arrow /><Answer>36</Answer></Line>
                </Paper>
              </Rule>
              <Rule n="2" title="Answers show their work" body="Click any answer: the formula, the numbers plugged in, the result. Check it against your own paper.">
                <Paper>
                  <Line><Var>r</Var> = <Num>5</Num></Line>
                  <Line><Var>area</Var> = pi * <Var>r</Var>^2 <Arrow /><Answer>78.5398</Answer></Line>
                  <Work label="area" steps={["π × r^2", "π × 5^2", "78.5398"]} />
                </Paper>
              </Rule>
              <Rule n="3" title="Never confidently wrong" body="If MathPad isn’t sure, it says so — kindly, with a hint. Units are checked, not guessed.">
                <Paper>
                  <Line><Num>5</Num> km + <Num>3</Num> kg <Arrow /></Line>
                  <Mistake title="Can't add km and kg" hint="They measure different things" />
                  <Line />
                  <Line><Var>mass</Var> = <Num>4</Num></Line>
                  <Line><Var>force</Var> = <Var>mass</Var> * accel <Arrow /></Line>
                  <Mistake title="“accel” isn’t defined yet" hint="Give it a value on a line above" />
                </Paper>
              </Rule>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="py-24">
          <div className="mx-auto max-w-6xl px-5">
            <SectionHeading
              kicker="Everything a math class needs"
              title="Small tool, surprisingly deep"
              body="From the first algebra worksheet to the physics lab report."
            />
            <ul className="mt-14 grid gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map(({ icon: Icon, title, body }) => (
                <li key={title} className="bg-card p-6">
                  <Icon className="size-5 text-primary" />
                  <h3 className="mt-4 font-semibold">{title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Subjects */}
        <section id="subjects" className="border-t bg-card/40 py-24">
          <div className="mx-auto max-w-6xl px-5">
            <SectionHeading
              kicker="Start from a notebook"
              title="Pick a subject, change the numbers"
              body="Each starter opens as your own notebook. Nothing to install."
            />
            <ul className="mt-14 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {TEMPLATES.filter((t) => t.id !== "welcome").map((t) => (
                <li key={t.id}>
                  <Link
                    href={`${site.appPath}#template=${t.id}`}
                    className="press group flex h-full flex-col rounded-xl border bg-card p-5 hover:border-primary/40"
                  >
                    <span className="text-2xl" aria-hidden>{t.emoji}</span>
                    <span className="mt-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">{t.subject}</span>
                    <span className="font-semibold">{t.title}</span>
                    <span className="mt-1 text-sm text-muted-foreground">{t.description}</span>
                    <span className="mt-auto flex items-center gap-1 pt-4 text-sm font-medium text-primary">
                      Open
                      <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </Link>
                </li>
              ))}
              <li>
                <Link
                  href={`${site.appPath}#new`}
                  className="press group flex h-full flex-col rounded-xl border border-dashed bg-transparent p-5 hover:border-primary/40 hover:bg-card"
                >
                  <span className="text-2xl" aria-hidden>✏️</span>
                  <span className="mt-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">Anything</span>
                  <span className="font-semibold">Blank page</span>
                  <span className="mt-1 text-sm text-muted-foreground">Your homework, your lab, your budget</span>
                  <span className="mt-auto flex items-center gap-1 pt-4 text-sm font-medium text-primary">
                    Start writing
                    <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </Link>
              </li>
            </ul>
          </div>
        </section>

        {/* Final CTA */}
        <section className="py-24">
          <div className="np-sheet mx-auto max-w-4xl rounded-3xl border px-6 py-16 text-center sm:px-12">
            <BookOpen className="mx-auto size-8 text-primary" />
            <h2 className="mt-5 font-display text-4xl font-semibold tracking-tight sm:text-5xl">
              Your next homework, <span className="highlight-stroke">explained</span>.
            </h2>
            <p className="mx-auto mt-4 max-w-lg text-muted-foreground">
              Free for every student, everywhere. No sign-up — your notebooks stay on your device.
            </p>
            <Button asChild size="lg" className="press mt-8 h-12 px-7 text-base">
              <Link href={site.appPath}>
                Open MathPad
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 py-8 text-sm text-muted-foreground sm:flex-row">
          <div className="flex items-center gap-3">
            <Logo />
            <span>Open source under the MIT license.</span>
          </div>
          <div className="flex items-center gap-5">
            <span className="flex items-center gap-1.5">
              <FlaskConical className="size-4" /> Inspired by Calca
            </span>
            <a href="https://pele.run" className="hover:text-foreground">
              Diagrams by Pele
            </a>
            {site.repoUrl && (
              <a href={site.repoUrl} className="hover:text-foreground">
                Source code
              </a>
            )}
          </div>
        </div>
      </footer>
    </div>
  )
}

function SectionHeading({ kicker, title, body }: { kicker: string; title: string; body: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-sm font-semibold uppercase tracking-wider text-primary">{kicker}</p>
      <h2 className="mt-3 font-display text-4xl font-semibold tracking-tight sm:text-[2.75rem] sm:leading-tight">{title}</h2>
      <p className="mt-4 text-lg text-muted-foreground">{body}</p>
    </div>
  )
}

function Rule({ n, title, body, children }: { n: string; title: string; body: string; children: React.ReactNode }) {
  return (
    <article className="flex flex-col rounded-2xl border bg-card p-6">
      <span className="grid size-8 place-items-center rounded-full bg-primary font-display font-semibold text-primary-foreground">{n}</span>
      <h3 className="mt-4 font-display text-2xl font-semibold">{title}</h3>
      <p className="mt-2 text-muted-foreground">{body}</p>
      <div className="mt-6 flex-1">{children}</div>
    </article>
  )
}
