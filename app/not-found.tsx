import Link from "next/link"
import { PaperMessage } from "@/components/landing/paper-message"
import { Button } from "@/components/ui/button"

export default function NotFound() {
  return (
    <PaperMessage
      title="This page isn’t in the notebook"
      line="page =>"
      mistake={{ title: "“page” isn’t defined yet", hint: "The link may be mistyped or out of date" }}
    >
      <p>Your notebooks are safe — they live on your device.</p>
      <div className="mt-6 flex justify-center gap-3">
        <Button asChild className="press">
          <Link href="/app">Open MathPad</Link>
        </Button>
        <Button asChild variant="outline" className="press">
          <Link href="/">Home</Link>
        </Button>
      </div>
    </PaperMessage>
  )
}
