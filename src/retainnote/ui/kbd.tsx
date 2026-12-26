import { cn } from "@retainnote/lib/utils"

function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-xs bg-(image:--retainnote-key) px-1 shadow-(--retainnote-cap-edge) font-sans text-(length:--retainnote-fs-caption) font-medium text-muted-foreground select-none",
        "[&_svg:not([class*='size-'])]:size-3",
        "[[data-slot=tooltip-content]_&]:bg-none [[data-slot=tooltip-content]_&]:bg-(--on-accent)/15 [[data-slot=tooltip-content]_&]:shadow-none [[data-slot=tooltip-content]_&]:text-inherit dark:[[data-slot=tooltip-content]_&]:bg-(--retainnote-selected)",
        className
      )}
      {...props}
    />
  )
}

function KbdGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <kbd
      data-slot="kbd-group"
      className={cn("inline-flex items-center gap-1", className)}
      {...props}
    />
  )
}

export { Kbd, KbdGroup }
