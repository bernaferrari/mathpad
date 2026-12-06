import { cn } from "@/lib/utils"
import { renderPreview, type StaticSource } from "./demo-preview"
import { LiveNotebook } from "./live-notebook"

/**
 * A notebook on the landing page: rendered on the server with the editor's
 * own typesetting, then the real editor takes over in place. Drag a number,
 * retype a line, open an answer — it all works here.
 */
export function StaticNotebook({
  className,
  label,
  ...notebook
}: StaticSource & { className?: string; label: string }) {
  return (
    <div className={cn("np-sheet rounded-xl px-5 py-3.5 shadow-(--elevation-paper) sm:px-6", className)}>
      <LiveNotebook
        label={label}
        source={notebook.source}
        previews={{ ".": renderPreview(notebook, "."), ",": renderPreview(notebook, ",") }}
        openWork={notebook.work ? Object.keys(notebook.work).map(Number) : undefined}
      />
    </div>
  )
}
