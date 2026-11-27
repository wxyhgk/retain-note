import * as React from "react"
import { AnimatePresence, motion } from "motion/react"
import { Popover as PopoverPrimitive } from "radix-ui"

import { uiLayer } from "@retainnote/lib/utils"
import { POP } from "@retainnote/ui/motion"

/**
 * A card by an element that is not React's (a chip, a link in Markdown drawn as HTML): Radix Popover's, anchored to
 * that element (`virtualRef`), so that where it goes is Radix's (floating-ui): under it, or over it when there is no
 * room below, kept within the window, moved with it as what it is in scrolls, hidden once it is scrolled out of sight.
 * Shown while `anchor` is given; `onClose` when it is to go (Esc, a press elsewhere). The focus stays where it was.
 * Springing in and out with motion (ui/motion.tsx): going, it stays by the element it was by (the last one given).
 */
function AnchoredCard({
  anchor,
  onClose,
  children,
  ...props
}: {
  anchor: HTMLElement | null
  onClose(): void
} & Omit<React.ComponentProps<typeof PopoverPrimitive.Content>, "onOpenAutoFocus" | "onCloseAutoFocus">) {
  const ref = React.useRef<HTMLElement | null>(anchor)
  if (anchor) ref.current = anchor
  return (
    <PopoverPrimitive.Root open={anchor !== null} onOpenChange={(open) => !open && onClose()}>
      <PopoverPrimitive.Anchor virtualRef={ref as React.RefObject<HTMLElement>} />
      <AnimatePresence>
        {anchor && (
          <PopoverPrimitive.Portal forceMount container={uiLayer()}>
            <PopoverPrimitive.Content
              forceMount
              asChild
              data-slot="anchored-card"
              side="bottom"
              align="start"
              sideOffset={6}
              collisionPadding={8}
              hideWhenDetached
              onOpenAutoFocus={(event) => event.preventDefault()}
              onCloseAutoFocus={(event) => event.preventDefault()}
              style={{ transformOrigin: "var(--radix-popover-content-transform-origin)" }}
              {...props}
            >
              <motion.div {...POP}>{children}</motion.div>
            </PopoverPrimitive.Content>
          </PopoverPrimitive.Portal>
        )}
      </AnimatePresence>
    </PopoverPrimitive.Root>
  )
}

export { AnchoredCard }
