import type React from "react"
import { cn } from "@/lib/utils"

/**
 * A group of TILES under an optional caption — the one section layout of every
 * menu and form (the owner, 30 Dec 2026, off the Claude app's settings,
 * measured: rows 56px with 2px of the ground between them, 16px corners on the
 * group and 2px inside it, no border, no divider).
 *
 * Rows (SettingsRow / ToggleRow / MenuRow / anything carrying `row-divider`)
 * go directly inside; the gap under each is `.tile-group .row-divider` in
 * globals.css. What is not a row stands on the group's own surface.
 */
export function FormSection({
  title,
  action,
  children,
  className,
}: {
  title?: string
  /** One control at the caption's end (remove this section). */
  action?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section className={className} aria-label={title}>
      {title && (
        <div className="relative flex min-h-5 items-center justify-between px-4 pb-2">
          <h2 className="min-w-0 truncate text-[13px] font-medium text-muted-foreground">{title}</h2>
          {action}
        </div>
      )}
      <div className="tile-group">{children}</div>
    </section>
  )
}
