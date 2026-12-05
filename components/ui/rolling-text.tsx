"use client"

/**
 * Text whose DIGITS roll when they change (the owner, Dec 2026, after a
 * scrub timeline: only the changed digits move). Each character keeps its
 * place; a digit is a fixed-width slot that clips, and a new digit remounts
 * (its key is the digit) with a short roll in from below — or from above
 * when the value went back (`direction`). Everything else is static, so a
 * clock reading 14:05 → 14:06 moves one glyph.
 *
 * Use it with `tabular-nums` so the digits do not change width.
 */

import * as React from "react"
import { cn } from "@/lib/utils"

export function RollingText({
  text,
  direction,
  className,
}: {
  text: string
  /** Which way the value moved: "up" (on) or "down" (back). */
  direction: "up" | "down"
  className?: string
}) {
  // Nothing rolls on the first paint — only a change does. Counted in state
  // (set during render, the documented way to follow a prop), so a digit
  // knows at its mount whether it arrived by a change.
  const [seen, setSeen] = React.useState({ text, changes: 0 })
  if (seen.text !== text) setSeen({ text, changes: seen.changes + 1 })
  const roll = seen.changes > 0 ? (direction === "up" ? "digit-roll-up" : "digit-roll-down") : undefined
  return (
    <span className={cn("inline-flex", className)} aria-label={text}>
      {Array.from(text).map((ch, i) =>
        ch >= "0" && ch <= "9" ? (
          <span key={i} aria-hidden className="relative inline-block overflow-hidden">
            <Digit key={ch} ch={ch} roll={roll} />
          </span>
        ) : (
          <span key={i} aria-hidden className="whitespace-pre">
            {ch}
          </span>
        ),
      )}
    </span>
  )
}

/**
 * One digit. Its roll is fixed AT ITS MOUNT: a class that changed on a digit
 * already shown (the direction turning, the first change arriving) would
 * restart its animation, and every unchanged digit would roll too.
 */
function Digit({ ch, roll }: { ch: string; roll?: string }) {
  const [cls] = React.useState(roll)
  return <span className={cn("inline-block", cls)}>{ch}</span>
}
