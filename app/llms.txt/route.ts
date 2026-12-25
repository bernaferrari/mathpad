import { index } from "@/lib/agents/reference"
export const dynamic = "force-static"
export function GET() {
  return new Response(index)
}
