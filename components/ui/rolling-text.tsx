"use client"

/**
 * Text whose DIGITS roll when they change (the owner, Dec 2026, after a
 * scrub timeline: only the changed digits move). Each character keeps its
 * place; a digit is a slot that clips (`.digit-slot`), and on a change the
 * OLD digit rolls out while the NEW one rolls in — from below when the value
 * moved on, from above when it went back (`direction`). Everything else is
 * static, so a clock reading 14:05 → 14:06 moves one glyph.
 *
 * Use it with `tabular-nums` so the digits do not change width. Every
 * character, digit or not, sits on the slot's 1.2em line (`.digit-char`):
 * a letter on its container's line (`leading-none` on the timeline's label)
 * rode 0.1em above the digits — "Dec", "Z" and "SGT" higher than the figures
 * (the owner, Dec 2026).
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
  return (
    <span className={cn("inline-flex", className)} role="img" aria-label={text}>
      {Array.from(text).map((ch, i) =>
        ch >= "0" && ch <= "9" ? (
          <DigitSlot key={i} ch={ch} dir={direction} />
        ) : (
          <span key={i} aria-hidden className="digit-char">
            {ch}
          </span>
        ),
      )}
    </span>
  )
}

/**
 * One digit's slot. It follows its digit in state (set during render, the
 * documented way to follow a prop): the outgoing digit and the way it went are
 * kept with a count, so each change remounts both spans and runs their
 * animations once — and nothing rolls on the first paint.
 */
function DigitSlot({ ch, dir }: { ch: string; dir: "up" | "down" }) {
  const [s, setS] = React.useState({ cur: ch, prev: null as string | null, n: 0, dir })
  if (s.cur !== ch) setS({ cur: ch, prev: s.cur, n: s.n + 1, dir })
  return (
    <span aria-hidden className="digit-slot">
      {s.prev !== null && (
        <span key={`o${s.n}`} className="digit-out" data-dir={s.dir}>
          {s.prev}
        </span>
      )}
      <span key={`i${s.n}`} className={s.n ? "digit-in" : undefined} data-dir={s.dir}>
        {s.cur}
      </span>
    </span>
  )
}
