import * as React from "react"
import { cn } from "@retainnote/lib/utils"

/**
 * shadcn/ui's Input, on design.css's scale: a control's corner (8) and height (32), the interface's size (13), the line
 * that is the control (-strong: border-input), no shadow; focused, its line darker and a faint ring of the ink (as
 * Notion's, not shadcn's half-gray 3px). Words chosen in it as everywhere (design.css's ::selection).
 */
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-8 w-full min-w-0 rounded-md border border-input bg-transparent px-2.5 py-1 text-(length:--retainnote-fs-ui) transition-[color,border-color,box-shadow] duration-(--retainnote-dur-fast) ease-(--retainnote-ease) outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-(length:--retainnote-fs-ui) file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-(--retainnote-hover)",
        "focus-visible:border-ring/70 focus-visible:ring-[3px] focus-visible:ring-ring/15",
        "aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
        className
      )}
      {...props}
    />
  )
}

export { Input }
