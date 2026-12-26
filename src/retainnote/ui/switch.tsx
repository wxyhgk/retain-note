import * as React from "react"
import { cn } from "@retainnote/lib/utils"
import { Switch as SwitchPrimitive } from "radix-ui"

/**
 * shadcn/ui's Switch: a milled slot 30 by 18 (28 by 16 small) with a solid block in it, whole pixels. On, the slot is
 * carbon and the block, slid over, uncovers a lamp (--retainnote-lamp): told by its place and its ground too, not by the
 * green alone. The block slides at a shown thing's pace (-dur, settling), the rest changes quickly (-fast).
 */
function Switch({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & {
  size?: "sm" | "default"
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer group/switch inline-flex shrink-0 items-center relative rounded-[5px] border border-(--retainnote-line-strong) p-px shadow-(--retainnote-well-edge) transition-[background-color,border-color,box-shadow,opacity] duration-(--retainnote-dur-fast) ease-(--retainnote-ease) outline-none focus-visible:shadow-[0_0_0_2px_var(--surface),0_0_0_4px_var(--retainnote-focus)] disabled:cursor-not-allowed disabled:opacity-40 data-[size=default]:h-[18px] data-[size=default]:w-[30px] data-[size=sm]:h-4 data-[size=sm]:w-7 data-[state=checked]:bg-(--retainnote-slot-on) data-[state=unchecked]:bg-(--retainnote-slot)",
        "before:absolute before:left-[5px] before:h-1.5 before:w-[3px] before:rounded-[1px] before:bg-(image:--retainnote-lamp) before:opacity-0 before:transition-opacity before:duration-(--retainnote-dur-fast) data-[state=checked]:before:opacity-100",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "pointer-events-none relative block rounded-xs bg-(image:--retainnote-block-off) shadow-(--retainnote-block-edge) transition-transform duration-(--retainnote-dur) ease-(--retainnote-ease-out) group-data-[size=default]/switch:size-3.5 group-data-[size=sm]/switch:size-3 data-[state=checked]:translate-x-3 data-[state=checked]:bg-(image:--retainnote-block) data-[state=unchecked]:translate-x-0"
        )}
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
