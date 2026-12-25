import * as React from "react"
import { cn } from "@retainnote/lib/utils"

/**
 * shadcn/ui's Input, on design.css's scale and Notion's look: a control's corner (6) and height (32), the interface's
 * size (14), a faint fill with the line that is the control (-strong: border-input) as its resting ring; focused,
 * Notion's blue ring inside and out. Words chosen in it as everywhere (design.css's ::selection).
 */
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-8 w-full min-w-0 rounded-sm border border-input bg-(--retainnote-fill) px-2.5 py-1 text-(length:--retainnote-fs-body) transition-[color,border-color,box-shadow,background-color] duration-(--retainnote-dur-fast) ease-(--retainnote-ease) outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-(length:--retainnote-fs-body) file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-(--retainnote-hover)",
        "focus-visible:border-transparent focus-visible:shadow-[inset_0_0_0_1px_var(--retainnote-focus),0_0_0_1px_var(--retainnote-focus)]",
        "aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
        className
      )}
      {...props}
    />
  )
}

export { Input }
