import type { Metadata } from "next"
import { AppLoader } from "@/components/app/app-loader"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"

export const metadata: Metadata = {
  title: "Notebook · MathPad",
}

export default function NotebookPage() {
  return (
    <TooltipProvider delay={400}>
      <AppLoader />
      <Toaster position="bottom-center" />
    </TooltipProvider>
  )
}
