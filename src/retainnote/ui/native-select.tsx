import * as React from "react"
import { cn } from "@retainnote/lib/utils"
import { ChevronDownIcon } from "lucide-react"

function NativeSelect({
  className,
  size = "default",
  ...props
}: Omit<React.ComponentProps<"select">, "size"> & { size?: "sm" | "default" }) {
  return (
    <div
      className="group/native-select relative w-fit"
      data-slot="native-select-wrapper"
    >
      <select
        data-slot="native-select"
        data-size={size}
        className={cn(
          "peer h-8 w-full min-w-0 appearance-none rounded-sm border border-input bg-transparent px-2.5 py-1 pr-8 text-(length:--retainnote-fs-body) transition-[color,background-color,border-color,box-shadow] duration-(--retainnote-dur-fast) ease-(--retainnote-ease) outline-none placeholder:text-muted-foreground hover:bg-(--retainnote-hover) disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 data-[size=sm]:h-7 dark:bg-(--retainnote-hover) dark:hover:bg-(--retainnote-selected)",
          "focus-visible:border-transparent focus-visible:shadow-[inset_0_0_0_1px_var(--retainnote-focus),0_0_0_1px_var(--retainnote-focus)]",
          "aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
          className
        )}
        {...props}
      />
      <ChevronDownIcon
        className="pointer-events-none absolute top-1/2 right-2.5 size-(--retainnote-icon-sm) -translate-y-1/2 text-muted-foreground select-none peer-disabled:opacity-50"
        aria-hidden="true"
        data-slot="native-select-icon"
      />
    </div>
  )
}

function NativeSelectOption({
  className,
  ...props
}: React.ComponentProps<"option">) {
  return (
    <option
      data-slot="native-select-option"
      className={cn("bg-[Canvas] text-[CanvasText]", className)}
      {...props}
    />
  )
}

function NativeSelectOptGroup({
  className,
  ...props
}: React.ComponentProps<"optgroup">) {
  return (
    <optgroup
      data-slot="native-select-optgroup"
      className={cn("bg-[Canvas] text-[CanvasText]", className)}
      {...props}
    />
  )
}

export { NativeSelect, NativeSelectOptGroup, NativeSelectOption }
