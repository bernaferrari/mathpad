import Link from "next/link"
import { Logo } from "@/components/app/logo"

export const metadata = { title: "AI tools for MathPad" }
export default function Agents() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-10 text-foreground sm:py-16">
      <Link href="/" aria-label="MathPad home" className="inline-block">
        <Logo />
      </Link>
      <h1 className="mt-12 font-serif text-4xl tracking-tight sm:text-5xl">MathPad for AI assistants</h1>
      <p className="mt-5 text-lg leading-relaxed text-muted-foreground">
        Have an assistant check your math, explain a solution or make an{" "}
        <Link className="underline" href="/app">
          editable notebook
        </Link>
        . With a local checkout and dependencies installed, try this from the project folder.
      </p>
      <pre className="my-6 overflow-x-auto rounded-xl bg-muted p-5 text-sm">
        <code>{`pnpm mathpad explain 'solve("2x + 3 = 11")'
printf 'distance = 420 km\\ndistance / 6 hr =>\\n' | pnpm mathpad run - --json`}</code>
      </pre>
      <section className="space-y-4 leading-7">
        <h2 className="pt-5 text-2xl font-semibold">Connect a local MCP client</h2>
        <p>
          Run <code>pnpm build:agents</code> once. Replace the path below with the absolute path to your build. Start
          MathPad with <code>pnpm dev</code> to open local links, or set <code>MATHPAD_ORIGIN</code> to your site.
        </p>
        <pre className="overflow-x-auto rounded-xl bg-muted p-5 text-sm">
          <code>
            {JSON.stringify(
              { mcpServers: { mathpad: { command: "node", args: ["/absolute/path/to/mathpad/build/mcp/index.js"] } } },
              null,
              2,
            )}
          </code>
        </pre>
        <p>
          Ask the assistant to use <code>search_reference</code>, <code>evaluate</code>, <code>explain</code> or{" "}
          <code>create_notebook</code>. Anyone with a generated link can read all the source, including notes.
        </p>
        <h2 className="pt-5 text-2xl font-semibold">Remote and browser access</h2>
        <p>
          For a configured server, use Streamable HTTP at <code>/mcp</code> with the bearer token from your operator.
          This sends submitted calculations to the server. Neither MCP server can access saved notebooks.
        </p>
        <p>
          Browsers with WebMCP can ask to read the open notebook or insert lines. Review each browser prompt before
          allowing access. You can undo an insertion in the editor.
        </p>
        <h2 className="pt-5 text-2xl font-semibold">Reference files</h2>
        <ul className="divide-y divide-border">
          {Object.entries({
            "Agent instructions": "/docs/skill.md",
            "Language guide": "/docs/language.md",
            "Starter notebooks": "/docs/examples.md",
            Functions: "/docs/functions.json",
            Units: "/docs/units.json",
            "Short index": "/llms.txt",
            "Full guide": "/llms-full.txt",
          }).map(([label, path]) => (
            <li key={path}>
              <a className="flex flex-wrap justify-between gap-x-4 py-3 hover:underline" href={path}>
                {label}
                <span className="font-mono text-sm text-muted-foreground">{path}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </main>
  )
}
