import * as React from "react"
import { cn, uiLayer } from "@retainnote/lib/utils"
import { Check, ChevronRight } from "@blog/icons/index.ts"
import { AnimatePresence, motion } from "motion/react"
import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui"

import { OpenContext, POP, useOpenState } from "@retainnote/ui/motion"

/**
 * shadcn/ui's DropdownMenu (Radix), its menus springing in and out with motion (ui/motion.tsx). On design.css's scale: a
 * menu's corner (8) and shadow (its ring the edge, no border), 4px in, so its rows' corners (4) are concentric; a piece
 * of the shell (white, or carbon in the dark: design.css's two grounds); rows 28
 * high (44 under a finger), the chosen one on the ink's fill (bg-accent). One that destroys is red once it is the chosen
 * one, as Notion's; at rest too where nothing hovers. A choice's tick, a switch, a key or a value are at a row's end; a
 * menu beside a row opens over its own edge where neither side has room (a phone). (Rows, corners and paddings: shell.css.)
 */
function DropdownMenu({
  open,
  defaultOpen,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Root>) {
  const [shown, change] = useOpenState(open, defaultOpen, onOpenChange)
  return (
    <OpenContext value={shown}>
      <DropdownMenuPrimitive.Root data-slot="dropdown-menu" open={shown} onOpenChange={change} {...props} />
    </OpenContext>
  )
}

function DropdownMenuPortal({
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Portal>) {
  return (
    <DropdownMenuPrimitive.Portal data-slot="dropdown-menu-portal" container={uiLayer()} {...props} />
  )
}

function DropdownMenuTrigger({
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Trigger>) {
  return (
    <DropdownMenuPrimitive.Trigger
      data-slot="dropdown-menu-trigger"
      {...props}
    />
  )
}

function DropdownMenuContent({
  className,
  sideOffset = 4,
  children,
  onCloseAutoFocus,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Content>) {
  const open = React.useContext(OpenContext)
  return (
    <AnimatePresence>
      {open && (
        <DropdownMenuPrimitive.Portal forceMount container={uiLayer()}>
          <DropdownMenuPrimitive.Content
            forceMount
            asChild
            data-slot="dropdown-menu-content"
            sideOffset={sideOffset}
            onCloseAutoFocus={(event) => {
              onCloseAutoFocus?.(event)
              // Gone only once it has faded: by then the author may be writing in the page. The keyboard stays there.
              const at = document.activeElement
              if (at && at !== document.body && !(event.target as Element).contains(at)) event.preventDefault()
            }}
            className={cn(
              "z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-[8rem] origin-(--radix-dropdown-menu-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-(--retainnote-radius-pop) bg-popover p-1 text-(length:--retainnote-fs-ui) text-popover-foreground shadow-(--retainnote-shadow-pop)",
              className
            )}
            {...props}
          >
            <motion.div {...POP}>{children}</motion.div>
          </DropdownMenuPrimitive.Content>
        </DropdownMenuPrimitive.Portal>
      )}
    </AnimatePresence>
  )
}

function DropdownMenuGroup({
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Group>) {
  return (
    <DropdownMenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />
  )
}

function DropdownMenuItem({
  className,
  inset,
  variant = "default",
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Item> & {
  inset?: boolean
  variant?: "default" | "destructive"
}) {
  return (
    <DropdownMenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-inset={inset}
      data-variant={variant}
      className={cn(
        "relative flex min-h-7 cursor-default items-center gap-2 rounded-sm px-2 py-1 text-(length:--retainnote-fs-ui) outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[inset]:pl-8 data-[variant=destructive]:focus:text-destructive pointer-coarse:data-[variant=destructive]:text-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground data-[variant=destructive]:focus:*:[svg]:text-destructive! pointer-coarse:data-[variant=destructive]:*:[svg]:text-destructive!",
        className
      )}
      {...props}
    />
  )
}

function DropdownMenuCheckboxItem({
  className,
  children,
  checked,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem>) {
  return (
    <DropdownMenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      className={cn(
        "relative flex min-h-7 cursor-default items-center gap-2 rounded-sm py-1 pr-8 pl-2 text-(length:--retainnote-fs-ui) outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      checked={checked}
      {...props}
    >
      <span className="pointer-events-none absolute right-2 flex size-(--retainnote-icon-md) items-center justify-center">
        <DropdownMenuPrimitive.ItemIndicator>
          <Check aria-hidden />
        </DropdownMenuPrimitive.ItemIndicator>
      </span>
      {children}
    </DropdownMenuPrimitive.CheckboxItem>
  )
}

/**
 * One turned on or off in place, its switch at its end (drawn as ui/switch.tsx's, small; the row is what is pressed).
 * Taking it leaves the menu open.
 */
function DropdownMenuSwitchItem({
  children,
  checked,
  onSelect,
  ...props
}: React.ComponentProps<typeof DropdownMenuItem> & { checked: boolean }) {
  const state = checked ? "checked" : "unchecked"
  return (
    <DropdownMenuItem
      role="menuitemcheckbox"
      aria-checked={checked}
      onSelect={(event) => {
        event.preventDefault()
        onSelect?.(event)
      }}
      {...props}
    >
      {children}
      <span
        aria-hidden
        data-slot="dropdown-menu-switch"
        data-state={state}
        className="group/switch ml-auto inline-flex h-4 w-7 flex-none items-center rounded-[calc(var(--retainnote-radius-sm)+1px)] border-2 border-transparent transition-[background-color] duration-(--retainnote-dur-fast) ease-(--retainnote-ease) data-[state=checked]:bg-(--retainnote-slot-on) data-[state=unchecked]:bg-(--retainnote-slot)"
      >
        <span className="block size-3 rounded-xs bg-(image:--retainnote-block-off) shadow-(--retainnote-block-edge) transition-transform duration-(--retainnote-dur) ease-(--retainnote-ease-out) group-data-[state=checked]/switch:translate-x-3 group-data-[state=checked]/switch:bg-(image:--retainnote-block)" />
      </span>
    </DropdownMenuItem>
  )
}

function DropdownMenuRadioGroup({
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.RadioGroup>) {
  return (
    <DropdownMenuPrimitive.RadioGroup
      data-slot="dropdown-menu-radio-group"
      {...props}
    />
  )
}

function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.RadioItem>) {
  return (
    <DropdownMenuPrimitive.RadioItem
      data-slot="dropdown-menu-radio-item"
      className={cn(
        "relative flex min-h-7 cursor-default items-center gap-2 rounded-sm py-1 pr-8 pl-2 text-(length:--retainnote-fs-ui) outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      <span className="pointer-events-none absolute right-2 flex size-(--retainnote-icon-md) items-center justify-center">
        <DropdownMenuPrimitive.ItemIndicator>
          <Check aria-hidden />
        </DropdownMenuPrimitive.ItemIndicator>
      </span>
      {children}
    </DropdownMenuPrimitive.RadioItem>
  )
}

function DropdownMenuLabel({
  className,
  inset,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Label> & {
  inset?: boolean
}) {
  return (
    <DropdownMenuPrimitive.Label
      data-slot="dropdown-menu-label"
      data-inset={inset}
      className={cn(
        "px-2 pt-1.5 pb-1 text-(length:--retainnote-fs-caption) font-medium text-muted-foreground data-[inset]:pl-8",
        className
      )}
      {...props}
    />
  )
}

function DropdownMenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Separator>) {
  return (
    <DropdownMenuPrimitive.Separator
      data-slot="dropdown-menu-separator"
      className={cn("mx-2 my-1 h-px bg-border", className)}
      {...props}
    />
  )
}

/** Gray words at a menu's foot (when a page was last edited), not an item. */
function DropdownMenuNote({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dropdown-menu-note"
      className={cn(
        "px-2 py-1 text-(length:--retainnote-fs-caption) leading-[18px] break-words text-muted-foreground select-none",
        className
      )}
      {...props}
    />
  )
}

function DropdownMenuShortcut({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="dropdown-menu-shortcut"
      className={cn(
        "ml-auto min-w-0 truncate text-(length:--retainnote-fs-caption) text-muted-foreground",
        className
      )}
      {...props}
    />
  )
}

function DropdownMenuSub({
  open,
  defaultOpen,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Sub>) {
  const [shown, change] = useOpenState(open, defaultOpen, onOpenChange)
  return (
    <OpenContext value={shown}>
      <DropdownMenuPrimitive.Sub data-slot="dropdown-menu-sub" open={shown} onOpenChange={change} {...props} />
    </OpenContext>
  )
}

function DropdownMenuSubTrigger({
  className,
  inset,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.SubTrigger> & {
  inset?: boolean
}) {
  return (
    <DropdownMenuPrimitive.SubTrigger
      data-slot="dropdown-menu-sub-trigger"
      data-inset={inset}
      className={cn(
        "flex min-h-7 cursor-default items-center gap-2 rounded-sm px-2 py-1 text-(length:--retainnote-fs-ui) outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[inset]:pl-8 data-[state=open]:bg-accent data-[state=open]:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground",
        className
      )}
      {...props}
    >
      {children}
      <ChevronRight aria-hidden className="ml-auto size-(--retainnote-icon-sm) text-muted-foreground [[data-slot=dropdown-menu-shortcut]+&]:ml-0" />
    </DropdownMenuPrimitive.SubTrigger>
  )
}

/** Room kept between a menu and the window's edge, and between a row and the menu beside it (px). */
const EDGE = 8
const BESIDE = 2

/**
 * The menu beside a row: right of it, left where the right has no room (Radix's), its first row level with it. With
 * room on neither side (a phone), over the menu it is of, on the side with more, as far as it must.
 */
function DropdownMenuSubContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.SubContent>) {
  const open = React.useContext(OpenContext)
  const [offset, setOffset] = React.useState(BESIDE)
  const fit = React.useCallback((menu: HTMLDivElement | null) => {
    const row = menu && document.getElementById(menu.getAttribute("aria-labelledby") ?? "")
    if (!row) return
    const box = row.getBoundingClientRect()
    const room = Math.max(window.innerWidth - box.right, box.left) - EDGE
    setOffset(Math.min(BESIDE, Math.floor(room - menu.offsetWidth)))
  }, [])
  return (
    <AnimatePresence>
      {open && (
        <DropdownMenuPrimitive.Portal forceMount container={uiLayer()}>
          <DropdownMenuPrimitive.SubContent
            forceMount
            asChild
            data-slot="dropdown-menu-sub-content"
            sideOffset={offset}
            alignOffset={-4}
            collisionPadding={EDGE}
            className={cn(
              "z-50 min-w-[8rem] origin-(--radix-dropdown-menu-content-transform-origin) overflow-hidden rounded-(--retainnote-radius-pop) bg-popover p-1 text-(length:--retainnote-fs-ui) text-popover-foreground shadow-(--retainnote-shadow-pop)",
              className
            )}
            {...props}
          >
            <motion.div ref={fit} {...POP}>{children}</motion.div>
          </DropdownMenuPrimitive.SubContent>
        </DropdownMenuPrimitive.Portal>
      )}
    </AnimatePresence>
  )
}

export {
  DropdownMenu,
  DropdownMenuPortal,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuSwitchItem,
  DropdownMenuNote,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
}
