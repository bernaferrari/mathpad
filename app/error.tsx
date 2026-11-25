"use client"

import { cn } from "@/lib/utils"

import Link from "next/link"
import { PaperMessage } from "@/components/landing/paper-message"
import { Button, buttonVariants } from "@/components/ui/button"

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <PaperMessage
      title="Something went wrong"
      line="MathPad =>"
      mistake={{ title: "That wasn’t supposed to happen", hint: "Try again — your notebooks are saved on this device" }}
    >
      <div className="mt-6 flex justify-center gap-3">
        <Button className="press" onClick={reset}>
          Try again
        </Button>
        <Link href="/" className={cn(buttonVariants({ variant: "outline", className: "press" }))}>
          Home
        </Link>
      </div>
    </PaperMessage>
  )
}
