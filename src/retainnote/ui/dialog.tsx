import * as React from "react"
import { cn, uiLayer } from "@retainnote/lib/utils"
import { XIcon } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { Dialog as DialogPrimitive } from "radix-ui"

import { t } from "@blog/i18n/index.mjs"
import { Button } from "@retainnote/ui/button"
import { FADE, OpenContext, RISE, useOpenState } from "@retainnote/ui/motion"

/**
 * shadcn/ui's Dialog (Radix): its shade fading, itself rising in and out with motion (ui/motion.tsx). A dialog's corner
 * (16) and shadow (--retainnote-shadow-modal, its ring the edge: no border), as design.css has them.
 */
function Dialog({
  open,
  defaultOpen,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  const [shown, change] = useOpenState(open, defaultOpen, onOpenChange)
  return (
    <OpenContext value={shown}>
      <DialogPrimitive.Root data-slot="dialog" open={shown} onOpenChange={change} {...props} />
    </OpenContext>
  )
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  container,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" container={container ?? uiLayer()} {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay forceMount asChild data-slot="dialog-overlay" className={cn("fixed inset-0 z-50 bg-transparent", className)} {...props}>
      <motion.div {...FADE} />
    </DialogPrimitive.Overlay>
  )
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
}) {
  const open = React.useContext(OpenContext)
  return (
    <AnimatePresence>
      {open && (
        <DialogPortal forceMount data-slot="dialog-portal">
          <DialogOverlay />
          <DialogPrimitive.Content
            forceMount
            asChild
            data-slot="dialog-content"
            className={cn(
              "fixed top-[50%] left-[50%] z-50 grid w-full max-h-[calc(100dvh-2rem)] max-w-[calc(100%-2rem)] overflow-y-auto overscroll-contain translate-x-[-50%] translate-y-[-50%] gap-4 rounded-xl bg-popover p-6 shadow-(--retainnote-shadow-modal) outline-none sm:max-w-lg",
              className
            )}
            {...props}
          >
            <motion.div {...RISE}>
              {children}
              {showCloseButton && (
                <DialogPrimitive.Close
                  data-slot="dialog-close"
                  className="absolute top-4 right-4 z-10 grid size-7 bg-background place-items-center rounded-md text-muted-foreground outline-none transition-colors duration-(--retainnote-dur-fast) ease-(--retainnote-ease) hover:bg-(--retainnote-hover) hover:text-foreground active:bg-(--retainnote-pressed) focus-visible:ring-2 focus-visible:ring-ring/40 disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-(--retainnote-icon-md)"
                >
                  <XIcon />
                  <span className="sr-only">{t('关闭')}</span>
                </DialogPrimitive.Close>
              )}
            </motion.div>
          </DialogPrimitive.Content>
        </DialogPortal>
      )}
    </AnimatePresence>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2 text-start", className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">{t('关闭')}</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-(length:--retainnote-fs-heading) leading-snug font-semibold", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-(length:--retainnote-fs-body) leading-(--retainnote-lh-text) text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
