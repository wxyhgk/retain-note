import * as React from "react"
import { AnimatePresence, motion } from "motion/react"
import { Collapsible as CollapsiblePrimitive } from "radix-ui"

import { OpenContext, OUT, SETTLE, useOpenState } from "@retainnote/ui/motion"

/**
 * shadcn/ui's Collapsible (Radix): a head that opens and shuts what is under it. The head is the trigger (its
 * `aria-expanded`, `aria-controls` and `data-state` set by Radix); what is under it is there only while open, growing
 * to its height as it opens and shrinking away as it shuts (motion: ui/motion.tsx), then gone from the page. What is
 * open when first drawn (a row scrolled back into a long conversation) is there at once.
 */
function Collapsible({
  open,
  defaultOpen,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof CollapsiblePrimitive.Root>) {
  const [shown, change] = useOpenState(open, defaultOpen, onOpenChange)
  return (
    <OpenContext value={shown}>
      <CollapsiblePrimitive.Root data-slot="collapsible" open={shown} onOpenChange={change} {...props} />
    </OpenContext>
  )
}

function CollapsibleTrigger({
  ...props
}: React.ComponentProps<typeof CollapsiblePrimitive.CollapsibleTrigger>) {
  return (
    <CollapsiblePrimitive.CollapsibleTrigger
      data-slot="collapsible-trigger"
      {...props}
    />
  )
}

/** Clipped while it grows or shrinks (its own scrolling, if it has one, back once it is still). */
const clip = (element: HTMLElement | null, on: boolean) => {
  if (element) element.style.overflow = on ? "hidden" : ""
}

function CollapsibleContent({
  children,
  ...props
}: React.ComponentProps<typeof CollapsiblePrimitive.CollapsibleContent>) {
  const open = React.useContext(OpenContext)
  const node = React.useRef<HTMLDivElement>(null)
  return (
    <AnimatePresence initial={false}>
      {open && (
        <CollapsiblePrimitive.CollapsibleContent forceMount asChild data-slot="collapsible-content" {...props}>
          <motion.div
            ref={node}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1, transition: { height: SETTLE, opacity: { duration: 0.18 } } }}
            exit={{ height: 0, opacity: 0, transition: OUT }}
            onAnimationStart={() => clip(node.current, true)}
            onAnimationComplete={() => clip(node.current, false)}
          >
            {children}
          </motion.div>
        </CollapsiblePrimitive.CollapsibleContent>
      )}
    </AnimatePresence>
  )
}

export { Collapsible, CollapsibleTrigger, CollapsibleContent }
