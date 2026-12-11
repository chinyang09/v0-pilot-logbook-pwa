import type React from "react"
import { cn } from "@/lib/utils"

/**
 * A raised, FLAT surface — the nav bar and sidebar, the calendar panel, the
 * login card. Solid `--on-surface` with a hairline and a contact shadow; no
 * `backdrop-filter`, no rim, no press bloom.
 *
 * It replaced the liquid-glass container (the owner, Dec 2026: "total removal
 * of glass component"). Two elements, as the glass had: the outer box is what
 * a caller sizes and positions, the inner one carries the face, clips its
 * content to `cornerRadius` and takes the pointer.
 */
export function Surface({
  children,
  className,
  contentClassName,
  cornerRadius = 24,
  style,
}: {
  children: React.ReactNode
  className?: string
  contentClassName?: string
  cornerRadius?: number
  style?: React.CSSProperties
}) {
  return (
    <div
      className={cn("Surface", className)}
      style={{ "--corner-radius": `${cornerRadius}px`, ...style } as React.CSSProperties}
    >
      <div className={cn("SurfaceContent", contentClassName)}>{children}</div>
    </div>
  )
}
