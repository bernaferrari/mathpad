import { readFileSync } from "node:fs"
import { join } from "node:path"
import { references } from "@/lib/agents/reference"
export const dynamicParams = false
export function generateStaticParams() {
  return [...references.keys(), "skill.md"].map((file) => ({ file }))
}
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params
  const text =
    file === "skill.md" ? readFileSync(join(process.cwd(), "skills/mathpad/SKILL.md"), "utf8") : references.get(file)
  if (!text) return new Response(null, { status: 404 })
  return new Response(text, {
    headers: { "Content-Type": (file.endsWith(".json") ? "application/json" : "text/markdown") + "; charset=utf-8" },
  })
}
