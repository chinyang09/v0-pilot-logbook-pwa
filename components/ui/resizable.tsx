"use client"

import { ChevronLeft, ChevronRight } from "lucide-react"
import * as ResizablePrimitive from "react-resizable-panels"

import { cn } from "@/lib/utils"

const ResizablePanelGroup = ({
  className,
  ...props
}: React.ComponentProps<typeof ResizablePrimitive.PanelGroup>) => (
  <ResizablePrimitive.PanelGroup
    className={cn(
      "flex h-full w-full data-[panel-group-direction=vertical]:flex-col",
      className
    )}
    {...props}
  />
)

const ResizablePanel = ResizablePrimitive.Panel

/**
 * The divider between the main and detail panels.
 *
 * A DRAG handle: the panels resize freely (the owner, Dec 2026), each held at
 * a phone's width, and dragged past the detail's floor it stows the detail.
 * `toggle` adds a button on it that stows the detail or brings it back. The
 * LINE is drawn inside the panels, clear of the header band and the sheet's
 * corners (`.split-handle::before` in globals.css), not down the whole height.
 */
const ResizableHandle = ({
  withHandle,
  className,
  toggle,
  toggleLabel,
  toggleActive,
  toggleClassName,
  ...props
}: React.ComponentProps<typeof ResizablePrimitive.PanelResizeHandle> & {
  withHandle?: boolean
  /** A button on the divider: stows the detail panel or brings it back. */
  toggle?: () => void
  toggleLabel?: string
  /** True when the detail is STOWED (the chevron points to bring it back). */
  toggleActive?: boolean
  toggleClassName?: string
}) => (
  <ResizablePrimitive.PanelResizeHandle
    className={cn(
      "relative flex w-px items-center justify-center focus-visible:outline-none data-[panel-group-direction=vertical]:h-px data-[panel-group-direction=vertical]:w-full",
      className
    )}
    {...props}
  >
    {toggle && (
      <button
        type="button"
        onClick={toggle}
        // A tap, not the start of a drag.
        onPointerDown={(e) => e.stopPropagation()}
        aria-label={toggleLabel}
        // The pill is 20px wide — too narrow to hit with a finger on an iPad —
        // so the hit area extends 20px further, RIGHTWARDS only: the logbook's
        // year rail sits against the divider's left side at the same height,
        // and growing this to the left would take its taps.
        className={cn(
          "relative z-10 flex h-10 w-5 cursor-pointer items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-colors hover:text-foreground after:absolute after:-inset-y-1 after:left-0 after:-right-5 after:content-['']",
          toggleClassName,
        )}
      >
        {/* Stowed: ‹ brings the detail back in from the right; open: › stows it. */}
        {toggleActive ? (
          <ChevronLeft className="h-3.5 w-3.5" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5" />
        )}
      </button>
    )}
  </ResizablePrimitive.PanelResizeHandle>
)

export { ResizablePanelGroup, ResizablePanel, ResizableHandle }
