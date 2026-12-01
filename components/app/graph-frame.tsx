/**
 * The graph's frame, shared by the real graph and its loading state so the
 * swap from one to the other never changes size: loading the chunk, sampling
 * the first curve and drawing it all read as one calm stage.
 */
import { cn } from "@/lib/utils"

/** Plot area: a fixed aspect, wider once the container has room. */
export const PLOT_FRAME = "relative aspect-[4/3] w-full @md:aspect-[16/10]"
/** Toolbar row under the plot: one 44px button tall. */
export const TOOLBAR = "flex h-13 items-center justify-between gap-1 border-t border-border/60 px-1.5"

/** Faint grid that breathes while there is nothing to draw yet. */
export function PlotPlaceholder({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn("absolute inset-0 motion-safe:animate-pulse", className)}
      style={{
        backgroundImage:
          "linear-gradient(var(--grid) 1px, transparent 1px), linear-gradient(90deg, var(--grid) 1px, transparent 1px)",
        backgroundSize: "48px 48px",
        backgroundPosition: "center",
      }}
    />
  )
}

export function GraphSkeleton() {
  return (
    <div className="@container" role="status" aria-label="Loading graph">
      <div className="overflow-hidden rounded-xl bg-paper shadow-(--elevation-subtle)">
        <div className={PLOT_FRAME}>
          <PlotPlaceholder />
        </div>
        <div className={TOOLBAR} />
      </div>
    </div>
  )
}
