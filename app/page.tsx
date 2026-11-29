import Link from "next/link"
import { ArrowRight, Calculator, Copy, Download, FileCode2, LineChart, Plus, Printer, Sigma } from "lucide-react"
import { Logo } from "@/components/app/logo"
import { LiveDemo } from "@/components/landing/live-demo"
import { renderPreview, renderPreviews, templateExcerpt } from "@/components/landing/demo-preview"
import { StaticNotebook } from "@/components/landing/static-notebook"
import { ThemeToggle } from "@/components/landing/theme-toggle"
import { buttonVariants } from "@/components/ui/button"
import { TEMPLATES } from "@/lib/notebook/templates"
import { site } from "@/lib/site"
import { cn } from "@/lib/utils"

const MORE_FEATURES = [
  {
    icon: Calculator,
    title: "Step-by-step algebra",
    body: "Solve linear and quadratic equations exactly, and unfold the steps that lead to each solution.",
  },
  {
    icon: LineChart,
    title: "Graphs and diagrams",
    body: "Plot the functions you define. Put notebook values in Mermaid charts and watch them follow your edits.",
  },
  {
    icon: Sigma,
    title: "Statistics for lists and CSVs",
    body: "Mean, median and standard deviation on a list, or drop in a CSV of real lab data.",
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
        {/* Hero: the claim, then the app itself */}
        <section className="np-sheet-fade relative overflow-hidden">
          <div className="mx-auto max-w-6xl px-5 pb-16 pt-12 sm:pb-24 sm:pt-20">
            <div className="grid items-end gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:gap-16">
              <h1 className="text-balance font-display text-[clamp(2.75rem,7vw,5.25rem)] font-semibold leading-[0.98] tracking-[-0.025em] text-foreground">
                Math that <span className="highlight-stroke">shows its work</span>.
              </h1>
              <div className="min-w-0 lg:pb-2">
                <p className="max-w-[42ch] text-pretty text-[17px] leading-relaxed text-muted-foreground sm:text-lg">
                  A notebook where calculations live next to your notes.{" "}
                  <span className="whitespace-nowrap">
                    Type{" "}
                    <code className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[0.88em] text-foreground">=&gt;</code>{" "}
                    for the answer,
                  </span>{" "}
                  then open it to see every step.
                </p>
                <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
                  <Link
                    href={site.appPath}
                    className={cn(buttonVariants({ size: "lg", className: "press h-12 pl-5 pr-4 text-[15px]" }))}
                  >
                    Start writing
                    <ArrowRight className="size-4" aria-hidden />
                  </Link>
                  <span className="text-[13px] text-muted-foreground">Free · No account · Works offline</span>
                </div>
              </div>
            </div>

            <div className="mt-12 sm:mt-16">
              <LiveDemo previews={renderPreviews()} />
            </div>
          </div>
        </section>

        {/* How it works: every snippet is a live notebook */}
        <section id="how" className="scroll-mt-16 border-t border-border/70 py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-5">
            <div className="max-w-2xl">
              <p className="font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">How it works</p>
              <h2 className="mt-2.5 text-balance font-display text-[clamp(2rem,4vw,3rem)] font-semibold leading-[1.06] tracking-[-0.02em]">
                Your work, <Muted>line by line.</Muted>
              </h2>
              <p className="mt-3 max-w-[54ch] text-pretty text-base leading-relaxed text-muted-foreground">
                Every example on this page is a real notebook. Click into one and change it.
              </p>
            </div>

            <ol className="mt-12 divide-y divide-border/70 border-t border-border/70">
              <WalkthroughRow
                step="01"
                title="Write a calculation"
                body={"Name a value with\u00a0=. End a line with\u00a0=> (or press ⌘/Ctrl\u00a0Enter) and the answer appears beside it."}
                tryIt="Change 12 to 15."
              >
                <StaticNotebook
                  label="Write a calculation"
                  source={"speed = 12\ntime = 3\ndistance = speed * time =>"}
                  answers={{ 2: "36" }}
                />
              </WalkthroughRow>

              <WalkthroughRow
                step="02"
                title="Open the working"
                body="Click an answer to unfold the formula with your values substituted in, ready to copy into homework."
                tryIt="Click 78.5398 to fold it, then change r."
              >
                <StaticNotebook
                  label="Open the working"
                  source={"r = 5\narea = pi * r^2 =>"}
                  answers={{ 1: "78.5398" }}
                  work={{ 1: { label: "area", steps: ["π × r^2", "π × 5^2", "25 × π", "78.5398"], approximate: true } }}
                />
              </WalkthroughRow>

              <WalkthroughRow
                step="03"
                title="Change anything"
                body="Drag a number sideways, or retype it. Every answer that depends on it follows."
                tryIt="Drag the 7 left and right."
              >
                <StaticNotebook
                  label="Change anything"
                  source={"r = 7\narea = pi * r^2 =>\nfence = 2 * pi * r =>"}
                  answers={{ 1: "153.938", 2: "43.9823" }}
                />
              </WalkthroughRow>
            </ol>
          </div>
        </section>

        {/* Features: one claim, one real piece of the app */}
        <section id="features" className="scroll-mt-16 border-t border-border/70 bg-card/55 py-16 sm:py-24">
          <div className="mx-auto max-w-6xl space-y-16 px-5 sm:space-y-24">
            <FeatureRow
              title={<>Type a word, <Muted>get the math.</Muted></>}
              body={<>Autocomplete works like search. Type <b className="font-semibold text-foreground">root</b>, <b className="font-semibold text-foreground">integral</b> or <b className="font-semibold text-foreground">average</b> and pick what you meant. Names you define come first.</>}
            >
              <SuggestMock />
            </FeatureRow>

            <FeatureRow
              title={<><Muted>Units that</Muted> check themselves.</>}
              body="Convert kilometres to miles or °F to °C, divide minutes by kilometres for a pace, and get a plain explanation when two quantities don’t mix."
            >
              <StaticNotebook
                label="Units"
                source={"run = 5 km\nrun in miles =>\npace = 26 min / run =>\n68 F in C =>\n5 km + 3 kg =>"}
                answers={{
                  1: "3.1069 miles",
                  2: "5.2 min/km",
                  3: "20 °C",
                  4: { error: "Can’t add km and kg", hint: "They measure different things" },
                }}
              />
            </FeatureRow>

            <FeatureRow
              title={<>Copy it <Muted>anywhere.</Muted></>}
              body="Copy a calculation with its answers, paste a line or the whole notebook as LaTeX, download Markdown, or print with every step shown."
            >
              <ExportMock />
            </FeatureRow>

            <ul className="grid gap-x-10 gap-y-8 border-t border-border/70 pt-10 sm:grid-cols-3">
              {MORE_FEATURES.map(({ icon: Icon, title, body }) => (
                <li key={title}>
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

        {/* Starter notebooks: each card shows its own formulas */}
        <section id="subjects" className="scroll-mt-16 border-t border-border/70 py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-5">
            <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
              <h2 className="text-balance font-display text-[clamp(2rem,4vw,3rem)] font-semibold leading-[1.06] tracking-[-0.02em]">
                Start from <Muted>a real notebook.</Muted>
              </h2>
              <p className="max-w-[38ch] text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">
                Each one opens as your own copy. Change any number and watch it work.
              </p>
            </div>

            <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {TEMPLATES.filter((t) => t.id !== "welcome").map((t) => (
                <li key={t.id} className="min-w-0">
                  <Link
                    href={`${site.appPath}#template=${t.id}`}
                    className="press group flex h-full flex-col overflow-hidden rounded-xl bg-paper shadow-(--elevation-subtle) transition-shadow hover:shadow-(--elevation-subtle-hover)"
                  >
                    <div aria-hidden className="np-sheet pointer-events-none relative h-[7.25rem] overflow-hidden border-b border-border/60 px-4 pt-3">
                      <div className="np-editor [mask-image:linear-gradient(to_right,black_82%,transparent)]">
                        <div className="np-paper np-compact np-card-excerpt">
                          {templateExcerpt(t.text).map((line, i) => (
                            <p key={i} className={line.className} dangerouslySetInnerHTML={{ __html: line.html }} />
                          ))}
                        </div>
                      </div>
                      <div className="absolute inset-x-0 bottom-0 h-8 bg-linear-to-t from-paper to-transparent" />
                    </div>
                    <div className="flex flex-1 flex-col p-4">
                      <span className="flex items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
                        {t.subject}
                        <ArrowRight
                          aria-hidden
                          className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-foreground"
                        />
                      </span>
                      <span className="mt-1.5 font-semibold text-foreground">{t.title}</span>
                      <span className="mt-0.5 text-pretty text-sm leading-relaxed text-muted-foreground">{t.description}</span>
                    </div>
                  </Link>
                </li>
              ))}
              <li>
                <Link
                  href={`${site.appPath}#new`}
                  className="press group flex h-full min-h-48 flex-col justify-between rounded-xl border border-dashed border-border p-4 transition-colors hover:border-foreground/30 hover:bg-paper/70"
                >
                  <span className="grid size-10 place-items-center rounded-lg bg-secondary text-muted-foreground transition-colors group-hover:text-foreground">
                    <Plus aria-hidden className="size-5" />
                  </span>
                  <span>
                    <span className="block font-semibold text-foreground">Blank page</span>
                    <span className="mt-0.5 block text-pretty text-sm leading-relaxed text-muted-foreground">
                      Your own notes and calculations, from the first line.
                    </span>
                  </span>
                </Link>
              </li>
            </ul>
          </div>
        </section>

        {/* Closing */}
        <section className="border-t border-border/70 bg-card/55 py-20 sm:py-28">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 lg:grid-cols-[1.1fr_0.9fr]">
            <div className="min-w-0">
            <h2 className="max-w-[16ch] text-balance font-display text-[clamp(2.5rem,6vw,4.5rem)] font-semibold leading-[1] tracking-[-0.025em]">
              Got math to do? <Muted>Open a page.</Muted>
            </h2>
            <div className="mt-8 flex flex-wrap items-center gap-x-8 gap-y-4">
              <Link
                href={site.appPath}
                className={cn(buttonVariants({ size: "lg", className: "press h-12 shrink-0 pl-5 pr-4 text-[15px]" }))}
              >
                Start writing
                <ArrowRight className="size-4" aria-hidden />
              </Link>
              <p className="max-w-[52ch] text-pretty text-sm leading-relaxed text-muted-foreground">
                No account. Notebooks and photos stay in this browser. Everything needed to work offline downloads automatically on your first visit. Back them up to a file any time.
              </p>
            </div>
            </div>
            <div className="min-w-0">
              <StaticNotebook
                label="Your first line"
                source={"Your turn: change anything.\nhours = 3\nrate = 18.50\npay = hours * rate =>"}
                answers={{ 3: "55.5" }}
              />
              <p className="mt-3 px-1 text-[13px] text-muted-foreground">This one’s live too. Press ⌘/Ctrl Enter on a new line for its answer.</p>
            </div>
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
  tryIt,
  children,
}: {
  step: string
  title: string
  body: string
  tryIt: string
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
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[color:var(--highlight)]/60 px-2.5 py-1 text-[12.5px] font-medium text-[color:var(--highlight-ink)]">
          Try it · {tryIt}
        </p>
      </div>
      <div className="min-w-0">{children}</div>
    </li>
  )
}

function Muted({ children }: { children: React.ReactNode }) {
  return <span className="text-muted-foreground">{children}</span>
}

function FeatureRow({ title, body, children }: { title: React.ReactNode; body: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid items-center gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
      <div className="min-w-0">
        <h2 className="text-balance font-display text-[clamp(2rem,4vw,3rem)] font-semibold leading-[1.06] tracking-[-0.02em] text-foreground">
          {title}
        </h2>
        <p className="mt-4 max-w-[46ch] text-pretty text-base leading-relaxed text-muted-foreground">{body}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

const SUGGESTIONS = [
  { glyph: "√x", label: "sqrt", detail: "Square root", category: "Roots", key: "1" },
  { glyph: "∛x", label: "cbrt", detail: "Cube root", category: "Roots", key: "2" },
  { glyph: "ⁿ√x", label: "nthroot", detail: "n-th root: nthroot(x, n)", category: "Roots", key: "3" },
]

/** The editor’s autocomplete, drawn as it looks after typing “root”. */
function SuggestMock() {
  return (
    <div aria-hidden className="mx-auto w-full max-w-[430px] select-none">
      <div className="np-sheet rounded-xl px-5 py-3 text-[17.9px] leading-8 text-[color:var(--ink)] shadow-(--elevation-paper) [font-family:'STIX_Two_Math','Cambria_Math','Latin_Modern_Math',math,serif]">
        <span className="text-[color:var(--var-ink)]">side</span> = root<span className="ml-px inline-block h-5 w-px translate-y-1 animate-pulse bg-[color:var(--var-ink)]" />
      </div>
      <div className="ml-14 mt-2 overflow-hidden rounded-xl bg-popover text-popover-foreground shadow-(--elevation-popover)">
        <ul className="p-1">
          {SUGGESTIONS.map((s, i) => (
            <li key={s.label} className={i === 0 ? "flex items-center gap-2.5 rounded-lg bg-accent px-2 py-1.5" : "flex items-center gap-2.5 rounded-lg px-2 py-1.5"}>
              <span className={i === 0 ? "flex h-6 min-w-8 items-center justify-center rounded-md bg-background/90 px-1 font-serif text-[12.5px] text-[color:var(--fn-ink)] shadow-xs" : "flex h-6 min-w-8 items-center justify-center rounded-md bg-muted/80 px-1 font-serif text-[12.5px] text-[color:var(--fn-ink)]"}>
                {s.glyph}
              </span>
              <span className="font-mono text-[13.5px]">{s.label}<span className="opacity-50">()</span></span>
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted-foreground">{s.detail}</span>
              <span className="hidden text-[10.5px] text-muted-foreground sm:inline">{s.category}</span>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between gap-3 border-t bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <span className="font-mono">sqrt(81) <span className="opacity-60">→</span> <span className="font-semibold text-foreground">9</span></span>
          <span>↵ insert · esc close</span>
        </div>
      </div>
    </div>
  )
}

/** The Export menu, as it opens in the app. */
function ExportMock() {
  const items = [
    { icon: Copy, label: "Copy with answers" },
    { icon: Sigma, label: "Copy notebook as LaTeX", active: true },
    { icon: FileCode2, label: "Download as LaTeX (.tex)" },
    { icon: Printer, label: "Print with work shown" },
  ]
  const lines = renderPreview({ source: "r = 5\narea = pi * r^2 =>", answers: { 1: "78.5398" } }, ".")
  return (
    <div aria-hidden className="mx-auto w-full max-w-[540px] select-none">
      {/* The notebook, with its Export menu open */}
      <div className="relative rounded-xl bg-card shadow-(--elevation-paper)">
        <div className="flex h-11 items-center gap-2 border-b border-border/70 px-4">
          <span className="flex-1 text-[13px] font-semibold text-foreground">Circle area</span>
          <span className="grid size-7 place-items-center rounded-md bg-accent text-foreground">
            <Download className="size-3.5" />
          </span>
        </div>
        <div className="np-sheet rounded-b-xl px-5 pb-16 pt-3">
          <div className="np-editor">
            <div className="np-paper np-compact">
              {lines.map((line, i) => (
                <p key={i} className={line.className} dangerouslySetInnerHTML={{ __html: line.html }} />
              ))}
            </div>
          </div>
        </div>
        <div className="relative z-10 mx-auto -mt-12 mb-3 w-56 overflow-hidden sm:absolute sm:right-2 sm:top-10 sm:m-0 rounded-xl bg-popover p-1 text-[13px] text-popover-foreground shadow-(--elevation-popover)">
          {items.map(({ icon: Icon, label, active }) => (
            <div key={label} className={cn("flex items-center gap-2 rounded-md px-2 py-1.5", active && "bg-accent")}>
              <Icon className="size-4 text-muted-foreground" />
              {label}
            </div>
          ))}
        </div>
      </div>
      {/* …and where it lands */}
      <div className="relative mx-4 -mt-px rounded-b-xl border border-t-0 border-border bg-secondary/60 px-4 pb-3 pt-2.5">
        <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground">Pasted into main.tex</span>
        <pre className="mt-1 overflow-x-auto font-mono text-[12.5px] leading-6 text-foreground">
          <span className="text-[color:var(--fn-ink)]">{"\\mathrm"}</span>{"{area} = "}
          <span className="text-[color:var(--fn-ink)]">{"\\pi"}</span>{" "}
          <span className="text-[color:var(--fn-ink)]">{"\\times"}</span>{" r^{2} = 78.5398"}
        </pre>
      </div>
    </div>
  )
}
