"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/utils/haptics"

export interface FastScrollItem {
  key: string
  label: string
}

interface FastScrollProps {
  items: FastScrollItem[]
  activeKey?: string
  onSelect: (key: string) => void
  onScrollStart?: () => void
  onScrollEnd?: () => void
  className?: string
  /** Extra classes for the rail itself (e.g. a slimmer padding). */
  railClassName?: string
  indicatorPosition?: "left" | "right"
  showIndicator?: boolean
  disabled?: boolean
}

/**
 * FastScroll - A touch-optimized index rail for quick navigation through lists
 *
 * Similar to iOS Contacts A-Z sidebar or Android fast scroll functionality.
 * Supports both mouse and touch interactions with haptic feedback on mobile.
 */
export function FastScroll({
  items,
  activeKey,
  onSelect,
  onScrollStart,
  onScrollEnd,
  className,
  railClassName,
  indicatorPosition = "right",
  showIndicator = true,
  disabled = false,
}: FastScrollProps) {
  const [isDragging, setIsDragging] = React.useState(false)
  const [hoveredKey, setHoveredKey] = React.useState<string | null>(null)
  const containerRef = React.useRef<HTMLDivElement>(null)
  const lastSelectedRef = React.useRef<string | null>(null)

  const currentKey = hoveredKey || activeKey

  // A tick per year passed — through `haptic()`, whose lengths a Pixel can feel
  // (a bare 5ms barely started the motor).
  const triggerHaptic = React.useCallback(() => haptic("tick"), [])

  /**
   * The rail's box, taken once per drag.
   *
   * `getItemFromPosition` ran on every raw move event and took a
   * `getBoundingClientRect` each time — a layout read per `touchmove`, during
   * the one gesture that is simultaneously driving `scrollToIndex` on a
   * virtualised list. The rail cannot move or resize while a finger is on it:
   * it is absolutely positioned against the viewport, and the drag calls
   * `preventDefault` so the page underneath does not scroll.
   */
  const railRectRef = React.useRef<DOMRect | null>(null)

  const getItemFromPosition = React.useCallback(
    (clientY: number): FastScrollItem | null => {
      if (!containerRef.current || items.length === 0) return null

      const container = containerRef.current
      const rect = railRectRef.current ?? container.getBoundingClientRect()
      const relativeY = clientY - rect.top
      const percentage = Math.max(0, Math.min(1, relativeY / rect.height))
      const index = Math.min(
        Math.floor(percentage * items.length),
        items.length - 1
      )

      return items[index] || null
    },
    [items]
  )

  const handleInteraction = React.useCallback(
    (clientY: number) => {
      if (disabled) return

      const item = getItemFromPosition(clientY)
      if (item) {
        setHoveredKey(item.key)

        // Only trigger selection and haptic if the item changed
        if (item.key !== lastSelectedRef.current) {
          lastSelectedRef.current = item.key
          triggerHaptic()
          onSelect(item.key)
        }
      }
    },
    [disabled, getItemFromPosition, onSelect, triggerHaptic]
  )

  const handleStart = React.useCallback(
    (clientY: number) => {
      if (disabled) return

      // Measured BEFORE the first hit-test, so every move in this drag —
      // including this one — reads the same cached box.
      railRectRef.current = containerRef.current?.getBoundingClientRect() ?? null
      setIsDragging(true)
      lastSelectedRef.current = null
      onScrollStart?.()
      handleInteraction(clientY)
    },
    [disabled, handleInteraction, onScrollStart]
  )

  const handleEnd = React.useCallback(() => {
    railRectRef.current = null
    if (isDragging) {
      setIsDragging(false)
      setHoveredKey(null)
      lastSelectedRef.current = null
      onScrollEnd?.()
    }
  }, [isDragging, onScrollEnd])

  // Mouse event handlers
  const handleMouseDown = React.useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      handleStart(e.clientY)
    },
    [handleStart]
  )

  const handleMouseMove = React.useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      if (isDragging) {
        handleInteraction(e.clientY)
      }
    },
    [isDragging, handleInteraction]
  )

  const handleMouseLeave = React.useCallback(() => {
    if (!isDragging) {
      setHoveredKey(null)
    }
  }, [isDragging])

  // Touch event handlers
  const handleTouchStart = React.useCallback(
    (e: React.TouchEvent) => {
      e.stopPropagation()
      if (e.touches.length === 1) {
        handleStart(e.touches[0].clientY)
      }
    },
    [handleStart]
  )

  const handleTouchMove = React.useCallback(
    (e: React.TouchEvent) => {
      e.stopPropagation()
      if (isDragging && e.touches.length === 1) {
        // Prevent page scrolling while using fast scroll
        e.preventDefault()
        handleInteraction(e.touches[0].clientY)
      }
    },
    [isDragging, handleInteraction]
  )

  const handleTouchEnd = React.useCallback(
    (e: React.TouchEvent) => {
      e.stopPropagation()
      handleEnd()
    },
    [handleEnd]
  )

  // Global mouse up listener for when mouse leaves the component while dragging
  React.useEffect(() => {
    const handleGlobalMouseUp = () => {
      handleEnd()
    }

    const handleGlobalMouseMove = (e: MouseEvent) => {
      if (isDragging) {
        handleInteraction(e.clientY)
      }
    }

    if (isDragging) {
      window.addEventListener("mouseup", handleGlobalMouseUp)
      window.addEventListener("mousemove", handleGlobalMouseMove)
    }

    return () => {
      window.removeEventListener("mouseup", handleGlobalMouseUp)
      window.removeEventListener("mousemove", handleGlobalMouseMove)
    }
  }, [isDragging, handleEnd, handleInteraction])

  // Calculate indicator position.
  // Anchor the bubble to the CENTRE of the item's hit-test bucket — `getItemFromPosition`
  // slices the rail into `items.length` equal bands, so `(index + 0.5) / length`
  // puts the bubble where the finger actually is (the old `index / (length - 1)`
  // fence-post drifted from the touch point near the ends). The 56px bubble is
  // then clamped inside the rail so it can't spill off the top/bottom edge.
  const indicatorStyle = React.useMemo(() => {
    if (!currentKey || items.length === 0) return {}

    const index = items.findIndex((i) => i.key === currentKey)
    if (index === -1) return {}

    const percentage = (index + 0.5) / items.length

    return {
      top: `clamp(0px, calc(${percentage * 100}% - 28px), calc(100% - 56px))`,
    }
  }, [currentKey, items])

  if (items.length === 0) return null

  return (
    <div
      className={cn(
        "relative flex items-center select-none",
        indicatorPosition === "left" ? "flex-row-reverse" : "flex-row",
        disabled && "opacity-50 pointer-events-none",
        className
      )}
      role="navigation"
      aria-label="Quick navigation"
    >
      {/* Current selection indicator bubble */}
      {showIndicator && currentKey && isDragging && (
        <div
          className={cn(
            "absolute flex items-center justify-center w-14 h-14",
            "rounded-full bg-primary text-primary-foreground",
            "text-2xl font-bold shadow-lg",
            "animate-in fade-in zoom-in-50 duration-150",
            "z-50",
            indicatorPosition === "left" ? "right-10" : "left-10"
          )}
          style={indicatorStyle}
          role="status"
          aria-live="polite"
        >
          {items.find((i) => i.key === currentKey)?.label}
        </div>
      )}

      {/* Index rail */}
      <div
        ref={containerRef}
        className={cn(
          "relative flex flex-col items-center",
          "py-2 px-1.5 rounded-full",
          "transition-colors duration-150 cursor-pointer touch-none",
          isDragging
            ? "bg-muted/80 shadow-inner"
            : "hover:bg-muted/40",
          railClassName
        )}
        onPointerDown={(e) => {
          e.stopPropagation()
          // Capture pointer to isolate fast scroll from adjacent resize handle
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerUp={(e) => { e.stopPropagation() }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={(e) => { e.stopPropagation(); handleEnd() }}
        onMouseLeave={handleMouseLeave}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        role="listbox"
        aria-label="Quick navigation index"
        tabIndex={disabled ? -1 : 0}
      >
        {items.map((item) => (
          <div
            key={item.key}
            className={cn(
              // At least a letter's width, wider for a year ("'26"), so a
              // label is never wider than its own box — bold and scaled up
              // while active, a fixed 20px let "'26" run off the screen.
              "flex items-center justify-center",
              "min-w-5 h-5 px-px text-xs font-medium whitespace-nowrap",
              "transition-[color,scale] duration-100",
              item.key === currentKey
                ? "text-primary scale-125 font-bold"
                : "text-muted-foreground hover:text-foreground"
            )}
            role="option"
            aria-selected={item.key === currentKey}
          >
            {item.label}
          </div>
        ))}
      </div>
    </div>
  )
}

// Generators for the index rail

/**
 * Generate items from a list of strings (first letter grouping)
 * Useful for alphabetical lists like airports, crew, etc.
 *
 * @param items - List of strings to generate alphabet items from
 * @param options - Configuration options
 * @param options.getKey - Function to extract the key from each item (default: identity)
 * @param options.numberPosition - Where to place # (numeric items): "start" or "end" (default: "start")
 */
/**
 * The rail's entry for the pinned sections at the very top of a list
 * (favourites, then recently used). Those rows are not alphabetical, so
 * without it the rail could reach every letter but not the one place a user
 * most often wants to get back to.
 */
export const FAST_SCROLL_TOP_KEY = "\u2605"

export function generateAlphabetItemsFromList(
  items: string[],
  options: {
    getKey?: (item: string) => string
    numberPosition?: "start" | "end"
    /** Prepend the ★ favourites/top entry. */
    withTop?: boolean
  } = {}
): FastScrollItem[] {
  const { getKey = (item) => item, numberPosition = "start", withTop = false } = options
  const letters = new Set<string>()

  items.forEach((item) => {
    const key = getKey(item)
    if (key && key.length > 0) {
      const firstChar = key[0].toUpperCase()
      if (/[A-Z]/.test(firstChar)) {
        letters.add(firstChar)
      } else {
        letters.add("#")
      }
    }
  })

  const sorted = Array.from(letters).sort((a, b) => {
    if (a === "#") return numberPosition === "start" ? -1 : 1
    if (b === "#") return numberPosition === "start" ? 1 : -1
    return a.localeCompare(b)
  })

  const rail = sorted.map((letter) => ({ key: letter, label: letter }))
  return withTop
    ? [{ key: FAST_SCROLL_TOP_KEY, label: FAST_SCROLL_TOP_KEY }, ...rail]
    : rail
}
