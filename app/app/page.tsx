import type { Metadata } from "next"
import { AppLoader } from "@/components/app/app-loader"

export const metadata: Metadata = {
  title: "Notebook · MathPad",
}

export default function NotebookPage() {
  return <AppLoader />
}
