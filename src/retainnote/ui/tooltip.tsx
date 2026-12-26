import * as React from "react"
import { AnimatePresence, motion } from "motion/react"
import { Tooltip as TooltipPrimitive } from "radix-ui"

import { cn, uiLayer } from "@retainnote/lib/utils"
import { HINT, OpenContext, useOpenState } from "@retainnote/ui/motion"

/**
 * shadcn/ui's Tooltip (Radix): words for a button that is only an icon, shown a moment after the pointer rests on it
 * or it is focused by the keyboard, gone with Esc. Each with a provider of its own, as shadcn's is. Faded in
 * and out at once with motion (ui/motion-tokens.ts). Ink on the page, as Notion's and codeg's: the ink's ground and white words in the
 * light, a raised gray with its ring in the dark (not a white one: a light patch glares there); a row's corner (6), 12px.
 */
function TooltipProvider({
  delayDuration = 150,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  )
}

function Tooltip({
  open,
  defaultOpen,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  const [shown, change] = useOpenState(open, defaultOpen, onOpenChange)
  return (
    <TooltipProvider>
      <OpenContext value={shown}>
        <TooltipPrimitive.Root data-slot="tooltip" open={shown} onOpenChange={change} {...props} />
      </OpenContext>
    </TooltipProvider>
  )
}

function TooltipTrigger({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

function TooltipContent({
  className,
  sideOffset = 6,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  const open = React.useContext(OpenContext)
  return (
    <AnimatePresence>
      {open && (
        <TooltipPrimitive.Portal forceMount container={uiLayer()}>
          <TooltipPrimitive.Content
            forceMount
            asChild
            data-slot="tooltip-content"
            sideOffset={sideOffset}
            className={cn(
              "z-[70] w-fit max-w-[300px] origin-(--radix-tooltip-content-transform-origin) rounded-sm bg-foreground px-2 py-1 text-(length:--retainnote-fs-caption) leading-[18px] font-medium text-balance text-background dark:bg-popover dark:text-foreground dark:shadow-(--retainnote-shadow-pop)",
              className
            )}
            {...props}
          >
            <motion.div {...HINT}>{children}</motion.div>
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      )}
    </AnimatePresence>
  )
}

/** `children` (a button that is only an icon) with `label` shown as its tooltip. */
function Tip({ label, side, children }: { label: React.ReactNode; side?: React.ComponentProps<typeof TooltipPrimitive.Content>["side"]; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  )
}

export { Tip, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger }
