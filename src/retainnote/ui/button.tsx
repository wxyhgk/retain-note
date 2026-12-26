import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@retainnote/lib/utils"
import { Slot } from "radix-ui"

/**
 * shadcn/ui's Button, on design.css's scale: a control's tight corner (4), the interface's size (14; 12 for the
 * smallest), controls 24/28/32 high. The main one is a key cut from the logo's own tile (lit lip, dark foot), an outlined
 * one a plate of the ground; both go in when pressed (their light gone, a shade along the top). The rest are flat: the
 * ink's fills for hover (-hover) and press (-pressed). Only colours, its ring and opacity move, quickly (-fast), not `all` (as
 * codeg's and Open Vetta's: a size or a padding that changes is there at once).
 */
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-sm text-(length:--retainnote-fs-body) font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow,opacity] duration-(--retainnote-dur-fast) ease-(--retainnote-ease) outline-none focus-visible:shadow-[0_0_0_2px_var(--surface),0_0_0_4px_var(--retainnote-focus)] disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-(--retainnote-icon-md)",
  {
    variants: {
      variant: {
        default: "bg-(image:--retainnote-key) text-primary-foreground shadow-(--retainnote-key-edge) hover:brightness-110 dark:hover:brightness-95 active:shadow-(--retainnote-key-down) active:brightness-95",
        destructive:
          "bg-destructive text-(--retainnote-on-danger) hover:bg-destructive/90 active:bg-destructive/85 focus-visible:ring-destructive/30 dark:bg-destructive/60 dark:focus-visible:ring-destructive/40",
        outline:
          "border border-input bg-(image:--retainnote-plate) shadow-(--retainnote-plate-edge) hover:bg-(--retainnote-hover) hover:text-accent-foreground active:bg-(--retainnote-pressed) active:shadow-(--retainnote-plate-down) aria-expanded:shadow-(--retainnote-plate-down)",
        secondary:
          "bg-accent text-secondary-foreground hover:bg-(--retainnote-pressed) active:bg-(--retainnote-pressed)",
        ghost:
          "hover:bg-(--retainnote-hover) hover:text-accent-foreground active:bg-(--retainnote-pressed) aria-expanded:bg-accent data-menu-open:bg-accent",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-7 px-2",
        xs: "h-6 gap-1 px-2 text-(length:--retainnote-fs-caption) [&_svg:not([class*='size-'])]:size-3",
        sm: "h-6 gap-1.5 px-1.5",
        lg: "h-8 px-3",
        icon: "size-8",
        "icon-xs": "size-6 [&_svg:not([class*='size-'])]:size-(--retainnote-icon-sm)",
        "icon-sm": "size-7",
        "icon-lg": "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
