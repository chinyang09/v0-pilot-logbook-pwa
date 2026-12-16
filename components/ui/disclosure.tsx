"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * A disclosure's body: open, it takes its height AT ONCE (a grid row,
 * 0fr → 1fr, so nothing is measured) and its content fades in on a small
 * shift (`.disclose-in`, the tap curve). It animated the grid's row height,
 * which laid out everything under it on every frame (lib/motion.ts: transform
 * and opacity only). The fade plays only when it OPENS, never on a mount
 * that is already open (a signed flight's signature).
 */
export function Disclosure({
  open,
  className,
  children,
  ...rest
}: { open: boolean } & React.HTMLAttributes<HTMLDivElement>) {
  const [shown, setShown] = React.useState(open)
  const [opened, setOpened] = React.useState(false)
  if (shown !== open) {
    setShown(open)
    if (open) setOpened(true)
  }
  return (
    <div className={cn("grid", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]", className)} {...rest}>
      <div className="min-h-0 overflow-hidden">
        <div className={open && opened ? "disclose-in" : undefined}>{children}</div>
      </div>
    </div>
  )
}
