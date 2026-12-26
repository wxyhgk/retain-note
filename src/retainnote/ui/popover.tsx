import * as React from "react"
import { cn, uiLayer } from "@retainnote/lib/utils"
import { AnimatePresence, motion } from "motion/react"
import { Popover as PopoverPrimitive } from "radix-ui"

import { OpenContext, POP, useOpenState } from "@retainnote/ui/motion"

/** shadcn/ui's Popover (Radix), its content springing in and out with motion (ui/motion.tsx). */
function Popover({
  open,
  defaultOpen,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  const [shown, change] = useOpenState(open, defaultOpen, onOpenChange)
  return (
    <OpenContext value={shown}>
      <PopoverPrimitive.Root data-slot="popover" open={shown} onOpenChange={change} {...props} />
    </OpenContext>
  )
}

function PopoverTrigger({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

/**
 * A menu's corner (10) and shadow, its ring the edge (no border), as design.css has them. `bare`: none of that look
 * (its width, padding, corner, shadow), the caller's class alone.
 */
function PopoverContent({
  className,
  align = "center",
  sideOffset = 4,
  bare = false,
  children,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content> & { bare?: boolean }) {
  const open = React.useContext(OpenContext)
  return (
    <AnimatePresence>
      {open && (
        <PopoverPrimitive.Portal forceMount container={uiLayer()}>
          <PopoverPrimitive.Content
            forceMount
            asChild
            data-slot="popover-content"
            data-bare={bare || undefined}
            align={align}
            sideOffset={sideOffset}
            className={cn(
              "origin-(--radix-popover-content-transform-origin)",
              !bare && "z-50 w-72 rounded-(--retainnote-radius-pop) bg-popover p-4 text-popover-foreground shadow-(--retainnote-shadow-pop) outline-hidden",
              className
            )}
            {...props}
          >
            <motion.div {...POP}>{children}</motion.div>
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      )}
    </AnimatePresence>
  )
}

function PopoverAnchor({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
  return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />
}

function PopoverHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="popover-header"
      className={cn("flex flex-col gap-1 text-(length:--retainnote-fs-ui)", className)}
      {...props}
    />
  )
}

function PopoverTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return (
    <div
      data-slot="popover-title"
      className={cn("font-medium", className)}
      {...props}
    />
  )
}

function PopoverDescription({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="popover-description"
      className={cn("text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverAnchor,
  PopoverHeader,
  PopoverTitle,
  PopoverDescription,
}
