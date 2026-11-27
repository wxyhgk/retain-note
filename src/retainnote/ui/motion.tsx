import * as React from "react"
export * from "@retainnote/ui/motion-tokens"

/**
 * Whether a Radix root (a pop-over's, a menu's, a dialog's…) is open, for its content to be there while it is and to
 * animate away when it is not (AnimatePresence): its `open` if it is told, else its own.
 */
export const OpenContext = React.createContext(false)

export function useOpenState(open: boolean | undefined, defaultOpen: boolean | undefined, onOpenChange: ((open: boolean) => void) | undefined): [boolean, (open: boolean) => void] {
  const [own, setOwn] = React.useState(defaultOpen ?? false)
  const shown = open ?? own
  const change = React.useCallback(
    (next: boolean) => {
      if (open === undefined) setOwn(next)
      onOpenChange?.(next)
    },
    [open, onOpenChange]
  )
  return [shown, change]
}
