"use client"

import type { ComponentProps, ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

type Props = ComponentProps<typeof Button> & {
  /** Tooltip text; also the accessible name. */
  label: string
  shortcut?: string
  children?: ReactNode
}

/** Icon-only button with a tooltip. Spreads props so it can sit inside menu triggers. */
export function IconButton({
  label,
  shortcut,
  className,
  children,
  variant = "ghost",
  size = "icon",
  ...props
}: Props) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button variant={variant} size={size} aria-label={label} className={cn("press", className)} {...props} />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent className="flex items-center gap-2">
        {label}
        {shortcut && <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}
