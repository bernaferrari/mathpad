import { index, language, examples } from "@/lib/agents/reference"
export const dynamic = "force-static"
export function GET() {
  return new Response([index, language, examples].join("\n\n"))
}
