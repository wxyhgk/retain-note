import * as React from "react"
import { cn } from "@retainnote/lib/utils"
import { Switch as SwitchPrimitive } from "radix-ui"

/**
 * shadcn/ui's Switch: a pill 32 by 18 (24 by 14 small), whole pixels; off on the ink's strong line, on in Notion's blue. Its
 * knob slides at a shown thing's pace (-dur, settling), its ground changes quickly (-fast); only those move.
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
        "peer group/switch inline-flex shrink-0 items-center rounded-full border border-transparent transition-[background-color,box-shadow,opacity] duration-(--retainnote-dur-fast) ease-(--retainnote-ease) outline-none focus-visible:shadow-[0_0_0_2px_var(--surface),0_0_0_4px_var(--retainnote-focus)] disabled:cursor-not-allowed disabled:opacity-50 data-[size=default]:h-[18px] data-[size=default]:w-8 data-[size=sm]:h-3.5 data-[size=sm]:w-6 data-[state=checked]:bg-(--retainnote-task-check) data-[state=unchecked]:bg-(--retainnote-line-strong) dark:data-[state=unchecked]:bg-(--retainnote-pressed)",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "pointer-events-none block rounded-full bg-background ring-0 transition-transform duration-(--retainnote-dur) ease-(--retainnote-ease-out) group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-3 data-[state=checked]:translate-x-[calc(100%-2px)] data-[state=checked]:bg-(--retainnote-paper) data-[state=unchecked]:translate-x-0 dark:data-[state=unchecked]:bg-foreground"
        )}
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
