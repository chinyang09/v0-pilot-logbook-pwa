"use client"

/**
 * Pages a tile swipes between (the destinations, the weather's airports, the
 * duty's legs) — and the page each was left on.
 */

import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * The page a pager was left on, by a key — so a card opened from a tile
 * shows the page the tile was swiped to, and coming back to the page keeps
 * it. A key that changes (another duty) starts at `start`.
 */
const PAGES = new Map<string, number>()
const pageListeners = new Set<() => void>()
const subscribePages = (l: () => void) => {
  pageListeners.add(l)
  return () => pageListeners.delete(l)
}
/** The page a pager was left on, outside React (an action reading it at the tap). */
export function pageOf(key: string): number | undefined {
  return PAGES.get(key)
}
/**
 * The page, shared by every reader of a key: the flights card's body follows
 * the leg its header (the tile's face) is swiped to.
 */
export function useRememberedPage(key: string, start: number, count: number): [number, (i: number) => void] {
  const stored = React.useSyncExternalStore(
    subscribePages,
    () => PAGES.get(key),
    () => undefined,
  )
  const page = Math.max(0, Math.min(Math.max(0, count - 1), stored ?? start))
  const set = React.useCallback(
    (i: number) => {
      if (PAGES.get(key) === i) return
      PAGES.set(key, i)
      pageListeners.forEach((l) => l())
    },
    [key],
  )
  return [page, set]
}

/**
 * A pager's dots on their own — for a place apart from the pages (the
 * flights card's foot, the owner, Dec 2026: "pagination dot should be at
 * bottom of widget and card"). The dots themselves fly, not their row: a
 * full-width row centres them at the tile's width and at the card's, and its
 * copies crossfaded between two places.
 */
/** A dot and its gap in `PagerDots` — what the dots' row takes per page. */
const DOT_PITCH_PX = 11

export function PagerDots({
  count,
  page,
  morph,
  tone,
  onStep,
}: {
  count: number
  page: number
  morph?: string
  /** A page asking for a look, or for something to be done ("fail"). */
  tone?: (page: number) => boolean | "fail"
  /**
   * A tap on the dots' row moves to the next page, wrapping at the end
   * (design audit, Dec 2026): the dots were the only sign of a second page
   * and only a swipe reached it. The tap is the dots' alone — it never opens
   * the tile's card — and its target reaches past the 6px dots (`after:`).
   */
  onStep?: () => void
}) {
  if (count < 2) return null
  return (
    <span
      aria-hidden
      className={cn("flex gap-1", onStep && "pointer-events-auto relative cursor-pointer after:absolute after:-inset-x-3 after:-inset-y-2.5 after:content-['']")}
      data-morph={morph ? `${morph}-dots` : undefined}
      onClick={
        onStep
          ? (e) => {
              e.stopPropagation()
              e.preventDefault()
              onStep()
            }
          : undefined
      }
    >
      {Array.from({ length: count }, (_, i) => {
        const amber = tone?.(i)
        return (
          <span
            key={i}
            className={cn(
              "h-1.5 w-1.5 rounded-full transition-colors",
              amber === "fail" ? (i === page ? "bg-destructive" : "bg-destructive/60") : amber ? (i === page ? "bg-status-warning" : "bg-status-warning/60") : i === page ? "bg-foreground" : "bg-foreground/25",
            )}
          />
        )
      })}
    </span>
  )
}

/**
 * The window runs to the tile's (or the card's) own edge — it reaches across
 * the 12px padding round the content, and every page carries that padding
 * back as its own gutter. A swiped page then travels ACROSS the padding to
 * the border, as a native pager does, rather than vanishing UNDER it at the
 * content's edge (the owner, Dec 2026); and what a page draws a little
 * outside its text (the airport card's lit TAF periods) stays on that page.
 * Beside the flights tile's crew panel the right edge is the gap before the
 * panel's divider, which is the same 12px.
 */
const EDGE_BLEED = "-mx-3"
const EDGE_PAD = "px-3"

/**
 * Pages a tile can be SWIPED between (the owner: "allow the airport widget to
 * be swipable"), with a dot for each under them. A swipe is pointer events on
 * a transformed track, not a scroller — the tile is a button, and a scroller
 * inside one is not one every engine scrolls — and a swipe never opens the
 * card (its click is swallowed), nor starts the tile's long press. A vertical
 * move is left to the page. Controlled: `page` and `onPage`.
 */
export function Pager({
  count: items,
  page: itemPage,
  onPage: onItemPage,
  children,
  fill = false,
  morph,
  perPage = 1,
  stacked = false,
  dotTone,
  below,
  dots = true,
  foot,
  footLeft,
}: {
  /** What sits in the dots' row LEFT of them, as `foot` sits right (the airport tile's wind). Only with `foot` and `fill`. */
  footLeft?: (item: number) => React.ReactNode
  /**
   * What sits IN the dots' row, beside them, for the item on show (the
   * airport tile's QNH — the owner, Dec 2026: "QNH to sit inline with the dot
   * pagination", which gives its ring the corner it held). With one item there
   * are no dots, and the row is drawn for it alone. Only with `fill`.
   */
  foot?: (item: number) => React.ReactNode
  /** Draw the dots — a tile one short row tall has no room for them (a swipe still pages). */
  dots?: boolean
  /** What sits under the pages and over the dots, not swiped (the flights card's duty and its Open). */
  below?: React.ReactNode
  /**
   * An item whose dot is AMBER — the reason a tile's edge is amber, on a page
   * not on show (the owner: "make the amber border explain why"). In items.
   */
  dotTone?: (item: number) => "caution" | "fail" | undefined
  /**
   * Items side by side on a page (a WIDE tile — every leg of a short duty,
   * two airports): `count`, `page` and `onPage` are then in ITEMS, the page
   * on show the one holding `page`, and a swipe moves a whole page.
   */
  perPage?: number
  /** …or one under the other, on a tile taller than it is wide. Only with `fill`. */
  stacked?: boolean
  /** The shared morph's key for the dots — they fly between the tile and its card. */
  morph?: string
  count: number
  page: number
  onPage: (i: number) => void
  children: (i: number) => React.ReactNode
  /** Fill the tile: each page its full height, the dots at its foot. */
  fill?: boolean
}) {
  const per = Math.max(1, Math.floor(perPage))
  const count = Math.ceil(items / per)
  const page = Math.max(0, Math.min(count - 1, Math.floor(itemPage / per)))
  const onPage = (g: number) => onItemPage(Math.min(items - 1, g * per))
  const pageOf = (g: number) =>
    per === 1 ? (
      children(g)
    ) : (
      <div className={cn("flex min-w-0", stacked ? "flex-col gap-2" : "gap-3", fill ? "min-h-0 flex-1" : "items-start")}>
        {Array.from({ length: Math.min(per, items - g * per) }, (_, j) => (
          <div key={j} className={cn("flex min-w-0 flex-1 flex-col", stacked && "min-h-0", j > 0 && (stacked ? "border-t border-border/60 pt-2" : "border-l border-border/60 pl-3"))}>
            {children(g * per + j)}
          </div>
        ))}
        {/* The last page keeps its items at the others' width. */}
        {Array.from({ length: Math.max(0, per - (items - g * per)) }, (_, j) => (
          <div key={`pad-${j}`} aria-hidden className="min-w-0 flex-1" />
        ))}
      </div>
    )
  const track = React.useRef<HTMLDivElement>(null)
  const drag = React.useRef<{ x0: number; y0: number; dx: number; w: number; active: boolean } | null>(null)
  const swiped = React.useRef(false)
  // Outside a fill (the airport card) each page is as tall as itself: the
  // window takes the page on show's height, so a short page does not leave
  // the tallest one's height under it. Read in a ResizeObserver, never in a commit.
  const [height, setHeight] = React.useState<number | null>(null)
  React.useEffect(() => {
    if (fill || count < 2) return
    const el = track.current?.children[page] as HTMLElement | undefined
    if (!el) return
    // Taken at once, not eased: a height is not animated (a layout of the card
    // on every frame — lib/motion.ts). The page itself has already slid into
    // place on its transform.
    const ro = new ResizeObserver(([entry]) => {
      const h = entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height
      setHeight((prev) => (prev !== null && Math.abs(prev - h) < 0.5 ? prev : h))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [fill, count, page])
  const dotsOf = () => <PagerDots count={count} page={page} morph={morph} onStep={() => settle((page + 1) % count)} tone={
        dotTone
          ? (i) => {
              const tones = Array.from({ length: Math.min(per, items - i * per) }, (_, j) => dotTone(i * per + j))
              return tones.includes("fail") ? "fail" : tones.some(Boolean)
            }
          : undefined
      } />
  const footRow = (dotsNode: React.ReactNode) => {
    const right = fill && foot ? foot(Math.min(items - 1, page * per)) : null
    const left = fill && footLeft ? footLeft(Math.min(items - 1, page * per)) : null
    if (!right && !left) return dotsNode
    return (
      <div className={cn("grid grid-cols-[1fr_auto_1fr] items-end", EDGE_PAD, fill ? "pt-1.5" : "mt-1.5")}>
        <span className="flex min-w-0 justify-start">{left}</span>
        <span className="flex h-3 items-center justify-center">{dotsNode}</span>
        <span className="flex min-w-0 justify-end">{right}</span>
      </div>
    )
  }
  const footInPages = fill && !!foot && count >= 2 && !below
  if (count < 2)
    return fill ? (
      <div className="flex min-h-0 flex-1 flex-col">
        {pageOf(0)}
        {below}
        {foot && footRow(null)}
      </div>
    ) : (
      <>
        {pageOf(0)}
        {below}
      </>
    )
  const settle = (to: number) => {
    const el = track.current
    if (el) {
      el.style.transition = ""
      el.style.transform = `translateX(${-to * 100}%)`
    }
    onPage(to)
  }
  return (
    <div
      // CLIPPED, not hidden: `overflow: hidden` makes a scroll container, and a
      // sticky header inside a page (the airport card's) then sticks to nothing.
      className={cn("relative overflow-clip", fill && "flex min-h-0 flex-1 flex-col", EDGE_BLEED)}
      data-pager
      style={{ touchAction: "pan-y" }}
      onPointerDown={(e) => {
        swiped.current = false
        // A drag in the note being typed selects its words; it does not turn the page.
        if (e.target instanceof HTMLTextAreaElement && e.target === document.activeElement) return
        drag.current = { x0: e.clientX, y0: e.clientY, dx: 0, w: e.currentTarget.getBoundingClientRect().width, active: false }
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d) return
        const dx = e.clientX - d.x0
        const dy = e.clientY - d.y0
        if (!d.active) {
          if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
            d.active = true
            e.currentTarget.setPointerCapture(e.pointerId)
          } else if (Math.abs(dy) > 8) drag.current = null
          return
        }
        // Past the first or last page it gives a little, no more.
        const edge = (page === 0 && dx > 0) || (page === count - 1 && dx < 0)
        d.dx = edge ? dx / 4 : dx
        swiped.current = true
        const el = track.current
        if (el) {
          el.style.transition = "none"
          el.style.transform = `translateX(calc(${-page * 100}% + ${d.dx}px))`
        }
      }}
      onPointerUp={() => {
        const d = drag.current
        drag.current = null
        if (!d?.active) return
        const next = d.dx < -d.w * 0.18 ? page + 1 : d.dx > d.w * 0.18 ? page - 1 : page
        settle(Math.max(0, Math.min(count - 1, next)))
      }}
      onPointerCancel={() => {
        if (drag.current?.active) settle(page)
        drag.current = null
      }}
      onClickCapture={(e) => {
        if (!swiped.current) return
        swiped.current = false
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <div
        className={
          fill
            ? "flex min-h-0 flex-1 flex-col"
            : "overflow-clip"
        }
        style={!fill && height !== null ? { height } : undefined}
        // The window a page sits in — what it adds to the card's height now (`useFoldToFit`).
        data-pager-window
      >
        <div
          ref={track}
          className={cn("flex transition-transform duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)]", fill ? "min-h-0 flex-1" : "items-start")}
          style={{ transform: `translateX(${-page * 100}%)` }}
        >
          {Array.from({ length: count }, (_, i) => (
            // Every page stays READABLE to VoiceOver and TalkBack, named
            // "Page 2 of 2": they could not swipe to the second page, and it
            // was hidden from them (design audit, Dec 2026). Only the eye
            // needs one page at a time. The name is TEXT, not an `aria-label`:
            // a tile is a button, named from what is in it, and a
            // group, labelled or not, answered for its whole page — the tile was announced as
            // "Page 1 of 2, Page 2 of 2" and never the weather (Jan 2027).
            <div key={i} className={cn("relative w-full shrink-0", fill && "flex flex-col", EDGE_PAD)}>
              {count > 1 && <span className="sr-only">{`${i + 1} of ${count}: `}</span>}
              {pageOf(i)}
              {/* The page's own foot (the airport's QNH) swipes WITH it, in
                  the dots' row; the dots stay put over it (the owner, Dec
                  2026: "qnh also swipe together with widget page. But
                  pagination dot stays"). */}
              {footInPages && (
                <div className="flex h-3 shrink-0 items-center justify-between gap-2 pt-1.5 box-content">
                  {/* Nothing left of the dots (a narrow tile): the dots sit
                      at the row's START and the page's foot keeps clear of
                      them — centred, they ran into a 2 × 2's "Q1010". */}
                  <span className="flex min-w-0" style={footLeft ? undefined : { minWidth: count * DOT_PITCH_PX }}>{footLeft?.(Math.min(items - 1, i * per))}</span>
                  <span className="flex min-w-0 justify-end">{foot!(Math.min(items - 1, i * per))}</span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      {below && <div className={EDGE_PAD}>{below}</div>}
      {footInPages ? (
        <div
          aria-hidden
          className={cn("pointer-events-none absolute inset-x-0 bottom-0 flex h-3 items-center", footLeft ? "justify-center" : cn("justify-start", EDGE_PAD), !dots && "hidden")}
        >
          {dotsOf()}
        </div>
      ) : fill && foot ? footRow(dots ? dotsOf() : null) : (
        <div aria-hidden className={cn("flex justify-center", fill ? "pt-1.5" : "mt-1.5", !dots && "hidden")}>
          {dotsOf()}
        </div>
      )}
    </div>
  )
}

