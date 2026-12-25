"use client"

/**
 * The flight dashboard's WIDGET — a tile that reads at a glance and opens into
 * what is behind it.
 *
 * | Where | A tap |
 * |---|---|
 * | a phone (no panel beside the page) | the tile LIFTS into a card over the page (`WidgetSheet`) — the flight card's context preview, the same card and the same circles under it |
 * | a tablet / desktop | the same card opens in the DETAIL panel beside the page (`w:<id>`), the tile ringed |
 *
 * The expanded card IS the tile: its face stays at the top, as it was, and
 * what the tile had no room for is laid out under a hairline — figures in a
 * grid, short rows, chips — never sections or a disclosure. What can be done
 * sits in the card's title bar (a re-check as an icon, the section it
 * summarises as a capsule) — not circles under the card (the owner: "don't
 * have to fully copy the flight card").
 *
 * The card GROWS OUT OF the tile: one surface runs from the tile's box to the
 * card's, revealing a card laid out once at its final size (`WidgetSheet`).
 * A card scaled down onto the tile (the round before) read as a thumbnail
 * growing, not as the tile opening.
 */

import * as React from "react"
import { usePathname } from "next/navigation"
import { createPortal } from "react-dom"
import { motion } from "framer-motion"
import { EXIT_MS, PANEL_EASE, PANEL_EASE_CSS } from "@/lib/motion"
import { useBackDismiss } from "@/hooks/use-back-dismiss"
import { useDialogFocus } from "@/hooks/use-dialog-focus"
import { setMenuOpen } from "@/lib/utils/menu-lock"
import { runSharedMorph } from "./shared-morph"
import { beginArrangeFrom } from "./bento"
import { setArranging, type DashboardTile } from "@/hooks/use-dashboard-layout"
import { ChevronRight, Minimize2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { usePhotoInputs } from "@/components/photo-inputs"
import { warmOCR } from "@/lib/ocr/ocr-service"
import { useSyncState } from "@/components/sync-status"
import { onPushShift, PUSH_MS } from "@/hooks/use-push-shift"
import { layoutRectOf } from "@/lib/utils/layout-rect"

/** Every tile the deck can show (`DASHBOARD_TILES`). */
export type WidgetId = DashboardTile

export interface WidgetAnchor {
  left: number
  top: number
  width: number
  height: number
}

// No overshoot, either way (the owner: the travelling contents "wobble before
// settling"). A bounce on the surface carried everything on it past its
// place and back, and the shared copies, on a spring of their own, overshot
// again on top of it. One eased curve, the same for the surface and the
// copies, lands them together and still.
// The motion rules (lib/motion.ts): the panel curve, ~280ms growing (the
// top of the panel range — it grows across most of the screen), the exit
// shutting. It was 400 / 320ms.
const EASE = PANEL_EASE
const OPEN = { type: "tween" as const, duration: 0.28, ease: EASE }
const CLOSE = { type: "tween" as const, duration: EXIT_MS / 1000, ease: EASE }
/** An open card taking a new place (the grid read again): at once, no travel. */
const REPLACE = { duration: 0 }
const SCRIM = "bg-black/45 dark:bg-black/75"
const LIFT_SHADOW = "0px 25px 50px -12px rgba(0,0,0,0.45)"
const NO_SHADOW = "0px 0px 0px 0px rgba(0,0,0,0)"
const MARGIN = 12
/** How long a tile is held before it is picked up to arrange. */
const LONG_PRESS_MS = 450
/** The widest a lifted card goes — a tablet in a phone-sized window stays a card. */
const CARD_MAX_PX = 480
/** A card in the grid's place on a wide grid keeps a readable width, over its tile. */
const REGION_MAX_PX = 720
/** How long the card rides its page as it comes or goes: the longest of the
 *  route's slides (globals.css `--nav-axis-ms`, 240ms) with a frame to spare. */
const RIDE_MS = 280
type RideMode = "in" | "out" | "move"

/** The card in the grid's place: as tall as the grid's visible part, as wide up to `REGION_MAX_PX`, over its tile. */
function regionRestOf(region: WidgetAnchor, anchor: WidgetAnchor): WidgetAnchor {
  const width = Math.min(region.width, REGION_MAX_PX)
  return {
    left: Math.min(region.left + region.width - width, Math.max(region.left, anchor.left + anchor.width / 2 - width / 2)),
    top: region.top,
    width,
    height: region.height,
  }
}
/** The veil over the grid: its box a hair wider, on down to the screen's foot. */
function veilOf(region: WidgetAnchor, vh: number): WidgetAnchor {
  return { left: region.left - 2, top: region.top, width: region.width + 4, height: Math.max(region.height, vh - region.top) }
}
/**
 * What of the grid the card COVERS: a card filling the grid (a phone) covers
 * it as its solid veil does, to the screen's foot; a capped one (a wide grid,
 * the tiles beside it veiled at 75%) only its own box.
 */
function coverOf(region: WidgetAnchor, anchor: WidgetAnchor, vh: number): WidgetAnchor {
  return region.width <= REGION_MAX_PX ? veilOf(region, vh) : regionRestOf(region, anchor)
}

/** A flagged card's edge: its section's worst state, so the card says it at a glance. */
const TONE_BORDER = {
  fail: "border-destructive ring-1 ring-inset ring-destructive/35",
  caution: "border-status-warning ring-1 ring-inset ring-status-warning/35",
} as const

/**
 * The tile: the face, as a button. `open` rings it while its card is in the
 * panel beside. `controls` sit over its top-right corner, OUTSIDE the button
 * (a button inside a button is not one a keyboard or a screen reader can
 * use) — the flight tile's duty stepper.
 */
export function Widget({
  id,
  label,
  open = false,
  hidden = false,
  tone = null,
  controls,
  controlsClassName = "right-1.5 top-1.5",
  onOpen,
  className,
  children,
}: {
  id: WidgetId
  label: string
  open?: boolean
  /** Its card is up: the tile has become the card. */
  hidden?: boolean
  tone?: "fail" | "caution" | "ok" | "unknown" | null
  controls?: React.ReactNode
  /** Where the controls sit over the tile. */
  controlsClassName?: string
  onOpen: (id: WidgetId, anchor: WidgetAnchor) => void
  className?: string
  children: React.ReactNode
}) {
  const ref = React.useRef<HTMLButtonElement>(null)
  // A long press picks the tile up to ARRANGE (the owner: "long hold to
  // activate sort, similar to how Android and Apple do it"): held still for
  // LONG_PRESS_MS, the grid goes into Arrange with this tile in hand, and
  // the same finger carries it. A move, a swipe between pages or a lift
  // first is an ordinary tap or scroll. A mouse's right-click or a
  // keyboard's context-menu key does the same, without the pick-up.
  const press = React.useRef<{ x: number; y: number; timer: number } | null>(null)
  const longPressed = React.useRef(false)
  const cancelPress = () => {
    if (press.current) window.clearTimeout(press.current.timer)
    press.current = null
  }
  React.useEffect(() => cancelPress, [])
  return (
    <div className={cn("relative flex min-w-0", hidden && "invisible", className)}>
      <button
        ref={ref}
        type="button"
        data-widget={id}
        aria-label={`${label}, more. Hold to arrange the tiles.`}
        aria-current={open || undefined}
        onPointerDown={(e) => {
          longPressed.current = false
          if (e.button !== 0) return
          cancelPress()
          const { clientX: x, clientY: y } = e
          press.current = {
            x,
            y,
            timer: window.setTimeout(() => {
              press.current = null
              longPressed.current = true
              beginArrangeFrom(id, x, y)
            }, LONG_PRESS_MS),
          }
        }}
        onPointerMove={(e) => {
          const p = press.current
          if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8) cancelPress()
        }}
        onPointerUp={cancelPress}
        onPointerCancel={cancelPress}
        onContextMenu={(e) => {
          e.preventDefault()
          cancelPress()
          if (e.nativeEvent instanceof PointerEvent && e.nativeEvent.pointerType === "touch") return
          setArranging(true)
        }}
        onClick={() => {
          if (longPressed.current) {
            longPressed.current = false
            return
          }
          const r = ref.current?.getBoundingClientRect()
          if (r) onOpen(id, { left: r.left, top: r.top, width: r.width, height: r.height })
        }}
        className={cn(
          "relative flex min-w-0 flex-1 flex-col justify-start overflow-hidden rounded-2xl border border-border bg-card p-3 text-left",
          "transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          (tone === "fail" || tone === "caution") && TONE_BORDER[tone],
          open && "ring-2 ring-inset ring-foreground/25",
        )}
      >
        {children}
      </button>
      {controls && <div className={cn("absolute", controlsClassName)}>{controls}</div>}
    </div>
  )
}

/**
 * True inside a CARD. Every card has the same shell (the owner, Nov 2026:
 * "the cards don't follow a uniform shell — some have a header, some
 * don't"; then "header: Duty, Flight and Crew, Currency, Airport and
 * Weather, Limits"): the section's NAME as a title bar with a hairline under
 * it (and what the card can do, on its right), then what it holds. A face's own label is an
 * eyebrow under the bar — or, where it is the section's name, the bar itself.
 */
export const CardShellContext = React.createContext(false)

/** The card's title bar: the section's name. */
export const CARD_TITLE_BAR = "-mx-3 mb-3 border-b border-border/70 px-3 pb-2.5"

/**
 * A tile's small heading, with what it says at a glance on the right. `title`:
 * it IS the section's name ("Limits") — in a card the title bar says it, and
 * the label flies there; otherwise it is an eyebrow ("Next · Wed, 25 Nov").
 */
export function WidgetLabel({ children, right, title = false }: { children: React.ReactNode; right?: React.ReactNode; title?: boolean }) {
  const inCard = React.useContext(CardShellContext)
  if (inCard && title) return null
  return (
    <div className="@container mb-1 flex items-center justify-between gap-2">
      <span
        // In a card, the app's own section caption (`FormSection`'s header);
        // on a tile, a size smaller, where every pixel of a face counts —
        // and in a narrow tile tracked tighter, so "CURRENCY" beside its
        // "+2" is not cut to "CURREN…" on a 360px phone's 2 × 2 (Dec 2026 audit).
        className={cn(
          "truncate font-medium uppercase text-muted-foreground",
          inCard ? "text-[11px] tracking-wide" : "text-[11px] tracking-[0.12em] @max-[6.5rem]:tracking-[0.02em]",
        )}
        data-morph={title ? "label" : "eyebrow"}
      >
        {children}
      </span>
      {right}
    </div>
  )
}

/**
 * The bar every card opens with — the section's name (`WIDGET_TITLE`), and
 * on its right what the card can DO (the owner, Dec 2026: "move the
 * navigations to the top of the card, with the header section"): a re-check
 * as an icon (`stay` — the weather, the gates), the section it summarises as
 * a capsule with a chevron, then Collapse. All of them on the action surface,
 * as every other thing a pilot presses in the app. A footer line under the
 * card took a row of the card's height for one or two words.
 */
function CardTitle({
  title,
  flush = false,
  actions = [],
  onCollapse,
}: {
  title: string
  flush?: boolean
  actions?: WidgetAction[]
  onCollapse?: () => void
}) {
  // Offline as the sync knows it — airplane mode, or the phone "online" with
  // nothing behind it — a re-check that asks the network cannot succeed, so
  // it is greyed and says why (the audit, 21 Dec 2026).
  const offline = useSyncState().status === "offline"
  const bar = actions.length > 0 || onCollapse
  return (
    <div className={cn(CARD_TITLE_BAR, flush && "mb-0", bar && "flex items-center gap-1.5 pb-2")}>
      <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-tight tracking-tight text-foreground">
        <span data-morph="label">{title}</span>
      </h2>
      {actions.map((a) =>
        a.stay ? (
          <React.Fragment key={a.id}>
          {/* Where it stands ("Checked 06:02Z", "Updating…"), beside the re-check. */}
          {(a.note || (a.online && offline)) && (
            <span className="min-w-0 shrink truncate text-[11px] tabular-nums text-muted-foreground max-[350px]:sr-only" role="status" aria-live="polite" suppressHydrationWarning>
              {a.online && offline ? [a.note, "Offline"].filter(Boolean).join(" · ") : a.note}
            </span>
          )}
          <button
            type="button"
            onClick={a.run}
            aria-label={a.online && offline ? `${a.label} (needs a connection)` : a.label}
            title={a.label}
            aria-busy={a.busy || undefined}
            disabled={a.online && offline}
            className="control-surface -my-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-foreground disabled:opacity-40"
          >
            {a.icon}
          </button>
          </React.Fragment>
        ) : a.onPhoto ? (
          <PhotoAction key={a.id} action={a} onPhoto={a.onPhoto} />
        ) : (
          <button
            key={a.id}
            type="button"
            onClick={a.run}
            aria-label={a.short ? a.label : undefined}
            className={cn(
              "control-surface -my-1 flex h-8 shrink-0 items-center gap-0.5 rounded-full pl-3 pr-2 text-[13px] font-medium",
              a.primary ? "control-surface-primary" : "text-foreground",
            )}
          >
            {a.icon && <span className="mr-1 flex">{a.icon}</span>}
            {a.short ?? a.label}
            <ChevronRight className={cn("h-3.5 w-3.5", a.primary ? "opacity-70" : "text-muted-foreground")} aria-hidden />
          </button>
        ),
      )}
      {onCollapse && (
        <button
          type="button"
          onClick={onCollapse}
          aria-label={`Collapse ${title}`}
          className="control-surface -my-1 -mr-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground"
        >
          <Minimize2 className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}

/**
 * A title-bar capsule that IS the camera: a label for a hidden capture input
 * (`usePhotoInputs`), so the tap opens the camera itself.
 */
function PhotoAction({ action: a, onPhoto }: { action: WidgetAction; onPhoto: (file: File) => void }) {
  const { cameraId, inputs, keyOpens } = usePhotoInputs(onPhoto)
  return (
    <>
      {inputs}
      <label
        htmlFor={cameraId}
        role="button"
        tabIndex={0}
        aria-label={a.label}
        onPointerDown={() => warmOCR()}
        onKeyDown={keyOpens(cameraId)}
        className={cn(
          "control-surface -my-1 flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[13px] font-medium min-[390px]:pr-3",
          a.primary ? "control-surface-primary" : "text-foreground",
        )}
      >
        {a.icon && <span className="flex">{a.icon}</span>}
        {/* The camera says it alone where the card's own name needs the room. */}
        <span className="hidden min-[390px]:inline">{a.short ?? a.label}</span>
      </label>
    </>
  )
}

/** What a widget can DO — in the card's title bar. */
export interface WidgetAction {
  id: string
  /** Said on the capsule — or, for a re-check (`stay`), its accessible name. */
  label: string
  icon?: React.ReactNode
  /** Runs once the card has closed (its history entry gone). */
  run: () => void
  /** Keeps the card open: a re-check, drawn as its icon alone. */
  stay?: boolean
  /** A re-check's status, said beside its icon ("Checked 06:02Z"). */
  note?: string
  busy?: boolean
  /** It asks the network, so it is greyed while offline. */
  online?: boolean
  /** The card's main offer (the photo of a leg to log): the primary fill. */
  primary?: boolean
  /** Said on the capsule in place of `label`, which stays its accessible name (a short word beside an icon). */
  short?: string
  /**
   * The capsule opens the CAMERA, as the tap's own action (only a tap may, on
   * iOS), and the photo goes here — `run` is not called.
   */
  onPhoto?: (file: File) => void
}

/**
 * Every card's shell — the card that grows out of its tile, on a phone and a desktop alike:
 * the title bar (the section's name and what the card can do), then the
 * header and the body under it, then what stays at its foot (the dots).
 */
function CardShell({
  title,
  header,
  body,
  foot,
  actions,
  onCollapse,
}: {
  title?: string
  header: React.ReactNode | null
  body: React.ReactNode | null
  foot?: React.ReactNode
  actions?: WidgetAction[]
  onCollapse?: () => void
}) {
  // The title bar and the dots STAY; only what is between them scrolls
  // (the owner, Nov 2026: "card header and footer should not scroll together
  // with content").
  return (
    <CardShellContext.Provider value>
      {title && (
        <div className="shrink-0 px-3 pt-3">
          <CardTitle title={title} flush actions={actions} onCollapse={onCollapse} />
        </div>
      )}
      <div data-card-scroll className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain scrollbar-hide px-3 pb-3 pt-3">
        {header}
        {body && <div className={cn(header ? "mt-3" : undefined)}>{body}</div>}
      </div>
      {foot && <div className="flex shrink-0 justify-center pb-2 pt-1">{foot}</div>}
    </CardShellContext.Provider>
  )
}

/** What the sheet draws, given the way to close it first (an action runs as the close's follow-up). */
/**
 * True from the moment a card starts to close (back onto its tile, or away to
 * another page). A body with a selection of its own drops it then (the owner,
 * Nov 2026: "deselect currencies before collapsing so there is no jank") —
 * the shared morph copies what the card shows, and a selected currency's
 * year of lit, sweeping dots was copied twice and animated through the close.
 */
export const SheetClosingContext = React.createContext(false)

export interface SheetContent {
  /** What sits under the title bar before the body — the tile's face, or nothing. */
  header: React.ReactNode | null
  body: React.ReactNode | null
  actions: WidgetAction[]
  /** What stays at the card's foot, not scrolled (the flights card's dots). */
  foot?: React.ReactNode
}

/**
 * A widget lifted out of the page on a phone — it GROWS OUT OF its tile and
 * goes back into it (the owner, Nov 2026: the scaled card "doesn't look like
 * it expands from the widget").
 *
 * One SURFACE — the tile's own card, its border and corners — runs from the
 * tile's box to the card's box and back. What is on it is laid out ONCE at
 * its final size and anchored to the surface's top-left, so the growing
 * surface reveals it rather than stretching it:
 *
 * | the tile | its card | on the surface |
 * |---|---|---|
 * | full width, the card keeps its face | the same width | the card itself from the first frame: its header IS the tile's face, in the same place — the tile simply opens downward |
 * | narrower, or a card led by its label | the full width | the tile's face (at the tile's width) fades into the card as the surface widens |
 *
 * The tile is hidden for the card's whole life — the surface covers it
 * exactly at both ends — so there is never a second copy and never a step.
 * Anything inside that goes somewhere closes the card first and runs as the
 * close's follow-up, so the card never stays over the page it led to.
 */
export function WidgetSheet({
  anchor,
  title,
  face,
  seamless,
  tone = null,
  render,
  onClose,
  suspended = false,
  under = false,
  region = null,
  active = true,
}: {
  anchor: WidgetAnchor
  title: string
  /** The tile's face, as the tile draws it — what the surface shows at the tile's size. */
  face: React.ReactNode
  /** The card's header is this face at this width: no crossfade, the tile just opens. */
  seamless: boolean
  tone?: "fail" | "caution" | "ok" | "unknown" | null
  /** The card's content, handed `dismiss(then?)` for anything that leaves it. */
  render: (dismiss: (then?: () => void, opts?: { overlay?: boolean }) => void) => SheetContent
  onClose: () => void
  /**
   * Set aside, NOT closed: a flight opened from the card is up over it (the
   * owner, Nov 2026: back from the flight, the card should "stay open without
   * contents moving"). The card stays mounted — its scroll, its leg page,
   * its place — hidden and out of reach, and is simply shown again when the
   * flight closes: no grow, no reflow. Its back-history entry stays under
   * the flight's, so Back closes the flight and then the card.
   */
  suspended?: boolean
  /**
   * A flight opened from the card SLIDES IN OVER it on a phone (the detail
   * overlay, z-55): the card is layered under it for the push, and for the
   * pop back, rather than over it.
   */
  under?: boolean
  /**
   * The GRID's box: the card takes the grid's place instead of floating over
   * the page (the owner, Dec 2026: "the card takes over the space of the grid.
   * And the timeline is still accessible"). No scrim over the timeline, no
   * focus trap — the timeline above keeps scrolling and every tile reads at
   * its pointer.
   */
  region?: WidgetAnchor | null
  /**
   * The page is on screen. Left — by a tab, the sidebar, or a link in the
   * card itself — the card is SET ASIDE as a flight sets it aside (hidden,
   * out of reach), and is there again, as it was, when the pilot comes back
   * (the owner, Dec 2026: "expanded card to stay expanded when navigated back
   * to flight deck"). It is portalled to the body, so the kept-alive page
   * hiding would not hide it (the round before: "expandable card stays opened
   * when navigating to another page").
   */
  active?: boolean
}) {
  // Away from the page, or under a flight: kept, hidden, out of reach.
  const aside = suspended || !active
  // The card RIDES ITS PAGE. It is portalled to the body (fixed), so on its
  // own it stands still while the page under it moves: the deck slides back
  // in from the left on a Back (`.page-pop-in`, a tenth of the screen over
  // 240ms), across on a tab (`.page-tab-in`), back out from under a flight
  // (`.behind-pop`), across on the sidebar's push (`usePushShift`). A card
  // that only faded in place (`.deck-card-back`, 90ms) over a page still
  // sliding read as the card arriving on its own, the timeline moving under
  // it, and — through the card at half strength — the tiles it covers
  // showing for a moment: the owner's "expanded card still flashes when
  // navigating back" (Dec 2026). Now, for as long as the page moves, each
  // frame puts the card where the grid is DRAWN (its layout box, read for the
  // card, plus every transform above it) at the page's own OPACITY (the
  // product of its ancestors'), so the card and the page are one picture.
  // The tiles under a card that fills the grid (a phone, a solid veil) are
  // hidden for the ride: nothing is meant to be seen there.
  const rootRef = React.useRef<HTMLDivElement>(null)
  // A card that MOUNTS away from its page has nothing to fade out of.
  const [startedActive] = React.useState(active)
  const regionRef = React.useRef(region)
  const followRef = React.useRef<() => void>(() => {})
  // `in`: the page arriving (its opacity only rises); `out`: leaving (only
  // falls, and the card stays at nothing when the ride ends — the page's own
  // classes come off as it is hidden, and read then the card would show at
  // full strength for a frame); `move`: the sidebar's push, position only.
  const rideRef = React.useRef<(ms: number, mode: RideMode) => void>(() => {})
  const releaseRef = React.useRef<() => void>(() => {})
  // Where the card covers the grid, on the screen's layout (`coverOf`).
  const anchorRef = React.useRef(anchor)
  React.useLayoutEffect(() => {
    anchorRef.current = anchor
  }, [anchor])
  const activeRef = React.useRef(active)
  React.useLayoutEffect(() => {
    activeRef.current = active
  }, [active])
  React.useLayoutEffect(() => {
    regionRef.current = region
    followRef.current()
  }, [region])
  React.useEffect(() => {
    let raf = 0
    let until = 0
    let deadline = 0
    let mode: RideMode | null = null
    let shown = 1
    let hiddenGrid: HTMLElement | null = null
    const gridEl = () => document.querySelector<HTMLElement>("[data-bento-scroll]")
    const offset = () => {
      const r = regionRef.current
      const grid = gridEl()
      if (!r || !grid) return 0
      const dx = grid.getBoundingClientRect().left - r.left
      return Math.abs(dx) < 0.5 ? 0 : dx
    }
    // The page's opacity as drawn: every ancestor's, multiplied. A page
    // hidden (visibility, inherited — read on the grid's parent, which is not
    // hidden here) is nothing.
    const pageOpacity = () => {
      const grid = gridEl()
      const from = grid?.parentElement
      if (!from) return 1
      if (getComputedStyle(from).visibility === "hidden") return 0
      let o = 1
      for (let n: HTMLElement | null = from; n && n !== document.body; n = n.parentElement) {
        o *= parseFloat(getComputedStyle(n).opacity) || 0
        if (o <= 0) return 0
      }
      return o
    }
    const opacityNow = () => {
      if (mode === "in") shown = Math.max(shown, pageOpacity())
      else if (mode === "out") shown = Math.min(shown, pageOpacity())
      return mode === "move" ? null : shown
    }
    const write = (dx: number, opacity: number | null) => {
      const el = rootRef.current
      if (!el) return
      el.style.translate = dx ? `${dx}px 0` : ""
      el.style.opacity = opacity === null || opacity >= 0.999 ? "" : String(opacity)
    }
    // The part of the grid UNDER the card is clipped away for the ride: the
    // card at the page's opacity over the page at its own let what it covers
    // show through it (at most a quarter, mid-fade). Only that part — on a
    // wide grid the tiles beside a capped card are meant to show, veiled.
    // In the grid's own coordinates, so the clip slides with it.
    const hideGrid = (hide: boolean) => {
      if (hide) {
        const g = gridEl()
        const r = regionRef.current
        const hole = r ? coverOf(r, anchorRef.current, window.innerHeight) : null
        if (!g || hiddenGrid || !hole) return
        const box = layoutRectOf(g)
        const x = hole.left - box.left
        const y = hole.top - box.top
        const W = Math.max(box.width, x + hole.width) + 4
        const H = Math.max(box.height, y + hole.height) + 4
        g.style.clipPath = `path(evenodd, "M-4 -4H${W}V${H}H-4Z M${x} ${y}h${hole.width}v${hole.height}h${-hole.width}Z")`
        hiddenGrid = g
      } else if (hiddenGrid) {
        hiddenGrid.style.clipPath = ""
        hiddenGrid = null
      }
    }
    const stop = () => {
      cancelAnimationFrame(raf)
      // Gone with its page: it stays at nothing (and is hidden, below). Gone
      // under a flight, it is shown again under it (the flight covers it, and
      // it is set aside once covered) — so a flight that never came cannot
      // leave it unseen.
      write(0, mode === "out" && !activeRef.current ? 0 : null)
      hideGrid(false)
      until = 0
      mode = null
    }
    followRef.current = () => {
      if (until) write(offset(), opacityNow())
    }
    const tick = () => {
      const now = performance.now()
      // A grid never read again (the page left mid-slide): give up at once.
      if (now > deadline) return stop()
      const dx = offset()
      write(dx, opacityNow())
      // Past the move, kept until the grid has been read at its new place.
      if (now < until || dx !== 0) raf = requestAnimationFrame(tick)
      else stop()
    }
    rideRef.current = (ms, next) => {
      cancelAnimationFrame(raf)
      // A push while the page comes or goes keeps the fade it is riding.
      if (next !== "move" || mode === null) {
        if (next !== mode) shown = next === "in" ? 0 : 1
        mode = next
      }
      if (next !== "move") hideGrid(true)
      until = Math.max(until, performance.now() + ms)
      deadline = until + 1500
      // The first frame is drawn before the page's own transition is read
      // (its classes land after this commit): an arrival starts from nothing.
      write(offset(), mode === "move" ? null : shown)
      raf = requestAnimationFrame(tick)
    }
    // Closing over a grid still hidden for the ride: the tiles come back.
    releaseRef.current = () => hideGrid(false)
    const off = onPushShift(() => rideRef.current(PUSH_MS + 50, "move"))
    return () => {
      off()
      cancelAnimationFrame(raf)
      write(0, null)
      hideGrid(false)
      followRef.current = () => {}
      rideRef.current = () => {}
      releaseRef.current = () => {}
    }
  }, [])
  // Back on the page, or out from under a flight: ride the page's arrival.
  // Leaving it: ride its departure, then the card is hidden.
  const shownNow = active && !suspended
  const [shownSeen, setShownSeen] = React.useState(shownNow)
  const [leftPage, setLeftPage] = React.useState(!active)
  if (shownSeen !== shownNow) {
    setShownSeen(shownNow)
    if (shownNow) setLeftPage(false)
  }
  const shownRef = React.useRef(shownNow)
  React.useLayoutEffect(() => {
    const was = shownRef.current
    shownRef.current = shownNow
    if (was === shownNow) return
    if (shownNow) {
      rideRef.current(RIDE_MS, "in")
    } else if (!active) {
      rideRef.current(RIDE_MS, "out")
      const id = window.setTimeout(() => setLeftPage(true), RIDE_MS)
      return () => window.clearTimeout(id)
    }
  }, [shownNow, active])
  // A flight opened from the card slides in OVER it on a phone, and the deck
  // under them slides away (`.behind-push`): the card goes with the deck
  // rather than standing still while the timeline leaves beside it.
  const underRef = React.useRef(under)
  React.useLayoutEffect(() => {
    const was = underRef.current
    underRef.current = under
    if (!was && under && active && !suspended) rideRef.current(RIDE_MS, "out")
  }, [under, active, suspended])
  const closeRef = React.useRef(onClose)
  React.useEffect(() => {
    closeRef.current = onClose
  }, [onClose])

  const dialogRef = React.useRef<HTMLDivElement>(null)
  // Focus goes in once the card has grown (`OPEN`), not in the middle of it.
  useDialogFocus(dialogRef, !aside && !region, undefined, OPEN.duration * 1000 + 60)
  const scrimPressRef = React.useRef(false)

  const cardRef = React.useRef<HTMLDivElement>(null)
  const [height, setHeight] = React.useState<number | null>(null)
  // The height it OPENED at: the card is centred on it, and stays put after.
  const [firstHeight, setFirstHeight] = React.useState<number | null>(null)
  React.useLayoutEffect(() => {
    const el = cardRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      const h = entry.borderBoxSize?.[0]?.blockSize ?? el.getBoundingClientRect().height
      setFirstHeight((prev) => prev ?? h)
      setHeight((prev) => (prev !== null && Math.abs(prev - h) < 0.5 ? prev : h))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Opened and come to rest. After that a NEW PLACE — the grid read again on
  // a return to the page, a resize, a scroll under it — is taken at once,
  // never travelled to: the card sliding into the place the grid now has
  // read as a bounce (the owner, Dec 2026: "still bounces but fits the
  // screen now. Not really the right behaviour"). A change of the card's own
  // height (a tab in it) still eases.
  const [settled, setSettled] = React.useState(false)
  const [placeSeen, setPlaceSeen] = React.useState({ region, anchor })
  const [heightSeen, setHeightSeen] = React.useState(height)
  const [replace, setReplace] = React.useState(false)
  if (heightSeen !== height) {
    setHeightSeen(height)
    setReplace(false)
  }
  if (placeSeen.region !== region || placeSeen.anchor !== anchor) {
    setPlaceSeen({ region, anchor })
    setReplace(settled)
  }

  const [closing, setClosing] = React.useState(false)
  // Closing because something in the card LEADS somewhere: the card fades
  // where it is while the next page appears under it, rather than shrinking
  // back onto a tile that is no longer on screen.
  const [leaving, setLeaving] = React.useState(false)
  const closingRef = React.useRef(false)
  // A card that LEADS somewhere stays where it is — the scrim under it, the
  // tile still hidden — until the route has actually changed, and only then
  // fades onto the page. It used to fade at once and close when the fade
  // ended, so a page that took longer to arrive showed the dashboard and the
  // tile for a moment between the card and the page (the owner's "flash"
  // going to Currencies; the FDP page happened to arrive in time).
  const pathname = usePathname()
  const [startPath] = React.useState(pathname)
  // What it led to is an overlay on THIS page (a flight, in the dashboard's
  // own detail panel): no route changes, so it has arrived once the overlay
  // is asked for. Waiting for a route held the card up for the 4-second
  // safety timer (the owner's report: "card stays visible for long").
  const [overlaid, setOverlaid] = React.useState(false)
  const arrived = pathname !== startPath || overlaid
  const fading = leaving && arrived
  const leavingRef = React.useRef(false)
  React.useEffect(() => {
    leavingRef.current = leaving
  }, [leaving])
  const finishClose = React.useCallback(() => {
    if (!closingRef.current) return
    // Still waiting for the page: the route change below closes it.
    if (leavingRef.current) return
    closingRef.current = false
    closeRef.current()
  }, [])
  React.useEffect(() => {
    if (!leaving || !arrived) return
    // The fade (200ms) runs from the route change; then the card goes.
    const t = window.setTimeout(() => {
      leavingRef.current = false
      finishClose()
    }, 240)
    return () => window.clearTimeout(t)
  }, [leaving, arrived, finishClose])
  const startClose = React.useCallback(() => {
    if (closingRef.current) return
    closingRef.current = true
    // Shrinking back onto its tile: the tiles hidden for a ride are needed.
    releaseRef.current()
    setClosing(true)
    window.setTimeout(finishClose, 650)
    // Never held for ever: a navigation that does not happen still closes it.
    window.setTimeout(() => {
      leavingRef.current = false
      finishClose()
    }, 4000)
  }, [finishClose])
  // Off the deck's route the marker is given up (it is buried under the page
  // navigated to) and pushed again when the deck is back — so Back closes the
  // card then, and Collapse never pops the page visited (`useBackDismiss`).
  // Under a flight it is kept: the flight's own entry sits on it.
  const requestClose = useBackDismiss(active, startClose)
  // The rows under the card take no taps — released while a flight is up
  // over it: its form is made of swipe rows too.
  // A region card leaves the timeline in reach: nothing under it is locked.
  const inRegion = region !== null
  React.useEffect(() => {
    if (aside || inRegion) return
    setMenuOpen(true)
    return () => setMenuOpen(false)
  }, [aside, inRegion])
  React.useEffect(() => {
    if (aside) return
    // Escape closes the card only when it is the card's: not one something
    // else already took, and not one pressed inside another layer over it —
    // a menu, a picker, the sidebar, or a field being typed in (a flight's
    // form beside the card on an iPad). Those listen on the window too, and
    // one press closed that layer AND the card under it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return
      const target = e.target instanceof Element ? e.target : null
      const layer = target?.closest('nav, [role="dialog"], [role="menu"], [role="listbox"], [aria-modal="true"], input, textarea, select, [contenteditable="true"]')
      if (layer && !dialogRef.current?.contains(layer)) return
      e.preventDefault()
      requestClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [requestClose, aside])
  // Shared elements fly between the tile's face and the card, on the open and
  // on a close back onto the tile (`runSharedMorph`).
  const faceRef = React.useRef<HTMLDivElement>(null)
  const flyRef = React.useRef<HTMLDivElement>(null)
  const measuredNow = height !== null
  React.useLayoutEffect(() => {
    if (!measuredNow || leaving) return
    const face = faceRef.current
    const card = cardRef.current
    const layer = flyRef.current
    if (!face || !card || !layer) return
    const run = runSharedMorph({
      face,
      card,
      layer,
      opening: !closing,
      move: closing ? CLOSE : OPEN,
      fade: closing ? { duration: 0.24, ease: EASE } : { duration: 0.26, ease: EASE },
    })
    return run.cancel
  }, [measuredNow, closing, leaving])

  const dismissCard = React.useCallback(
    (then?: () => void, opts?: { overlay?: boolean }) => {
      if (then) setLeaving(true)
      requestClose(
        then && opts?.overlay
          ? () => {
              then()
              setOverlaid(true)
            }
          : then,
      )
    },
    [requestClose],
  )

  // The card's content is built ONCE per render prop: the sheet's own state
  // (its measured height, closing, leaving) re-renders the surface, never the
  // card — that second pass of the whole body was most of a card's open at 4×
  // (Nov 2026). A context (`SheetClosingContext`) carries what the body needs.
  const content = React.useMemo(() => render(dismissCard), [render, dismissCard])
  const collapse = React.useCallback(() => requestClose(), [requestClose])
  const shell = React.useMemo(
    () => (
      <CardShell
        onCollapse={inRegion ? collapse : undefined}
        title={title}
        header={content.header}
        body={content.body}
        foot={content.foot}
        // An action that leads somewhere is already wrapped to close the
        // card first (`render`'s dismiss) — closing it again here swallowed
        // the navigation (the owner's report).
        actions={content.actions}
      />
    ),
    [title, content, inRegion, collapse],
  )
  if (typeof document === "undefined") return null

  const measured = height !== null
  const open = measured && !closing
  const vw = window.innerWidth
  const vh = window.innerHeight
  // In the grid's place: as tall as the grid, as wide (up to a readable
  // width, over its tile, inside the grid).
  const regionRest = region ? regionRestOf(region, anchor) : null
  // A full-width tile keeps its width; a narrow one opens to the width a
  // full-width tile has — and so does one WIDER than a card (a desktop's
  // full-width page), which narrows to it, centred.
  const fullWidth = Math.min(vw - MARGIN * 2, CARD_MAX_PX)
  const wide = anchor.width >= fullWidth - 24 && anchor.width <= fullWidth + 24
  const width = wide ? anchor.width : fullWidth
  const maxCard = vh - MARGIN * 2 - 24
  // The content's height, plus the surface's two border pixels.
  const restH = Math.min((height ?? anchor.height) + 2, maxCard)
  // Centred as it opens; after that its TOP stays where it landed and a
  // change of content grows or shrinks it downward (kept on screen). It
  // re-centred on every change of height — the limits card moved under the
  // finger on each tab (the owner's "flashes when tapped").
  const pinned = Math.max(MARGIN + 12, (vh - Math.min((firstHeight ?? anchor.height) + 2, maxCard)) / 2)
  const floating = {
    // Over its tile, kept on screen: a phone's tile opens across the screen,
    // a desktop's over itself rather than across the page from it.
    left: wide ? anchor.left : Math.min(vw - MARGIN - width, Math.max(MARGIN, anchor.left + anchor.width / 2 - width / 2)),
    top: Math.max(MARGIN + 12, Math.min(pinned, vh - MARGIN - restH)),
    width,
    height: restH,
  }
  const rest = regionRest ?? floating
  const onTile = { left: anchor.left, top: anchor.top, width: anchor.width, height: anchor.height }
  // A tile on the RIGHT grows leftward: what is on the surface hangs from its
  // RIGHT edge, so the card is revealed from where the tile was. Hung from the
  // left, the card's content started at the tile's left and ran past the
  // screen's right, sliding back in as the surface widened (the owner, Dec
  // 2026: "goes beyond the screen and then back into screen").
  // The veil over the grid: the grid's box a hair wider (a tile's edge is
  // anti-aliased past it) and on down to the screen's foot, under the nav —
  // the tiles below the grid's visible part peeked out between the card and
  // the bar, and round the bar's corners.
  const regionFills = region !== null && region.width <= REGION_MAX_PX
  const veil = region ? veilOf(region, vh) : undefined
  const fromRight = anchor.left - rest.left > rest.left + rest.width - (anchor.left + anchor.width) + 1
  const cardW = (regionRest ? regionRest.width : width) - 2
  const crossfade = !(seamless && wide)
  const t = closing ? CLOSE : OPEN
  // In the grid's place the card sits ON the page, like every card in the
  // app: a hairline and no shadow. Only a card floating over the page lifts.
  const lift = inRegion ? NO_SHADOW : LIFT_SHADOW
  const LEAVE = { duration: EXIT_MS / 1000, ease: EASE }

  return createPortal(
    // Leaving, it takes no taps: the page it led to is already under it.
    <div
      ref={rootRef}
      className={cn(
        "fixed inset-0",
        under ? "z-[54]" : inRegion ? "z-[90]" : "z-[210]",
        inRegion && "pointer-events-none",
        (leaving || aside) && "pointer-events-none",
        // Off the page: hidden once it has ridden the page away (above).
        (suspended || (!active && (!startedActive || leftPage))) && "invisible",
      )}
      inert={aside || undefined}
    >
      <motion.div
        className={cn(
          "absolute",
          // In the grid's place: a veil over the GRID only — the tiles a
          // capped card leaves beside it step back; the timeline stays lit.
          // Where the card fills the grid's width (a phone) nothing beside it
          // is meant to be read, so the veil is solid: at 75% the tiles'
          // red and amber edges showed through along the card's side.
          inRegion ? (regionFills ? "bg-background" : "bg-background/75") : cn("inset-0", SCRIM),
          inRegion && !leaving && "pointer-events-auto",
        )}
        style={veil}
        initial={{ opacity: 0 }}
        animate={{ opacity: open || (leaving && !arrived) ? 1 : 0 }}
        transition={{ duration: closing ? 0.24 : 0.26, ease: EASE }}
        onPointerDown={() => {
          scrimPressRef.current = true
        }}
        onClick={() => {
          if (scrimPressRef.current) requestClose()
          scrimPressRef.current = false
        }}
      />
      <div
        ref={dialogRef}
        role={inRegion ? "region" : "dialog"}
        aria-modal={inRegion ? undefined : "true"}
        aria-label={title}
        className="pointer-events-none absolute inset-0"
      >
        {/* The lift: a shadow at the card's resting box whose OPACITY arrives
            once the card is mostly there — a box-shadow animated with the
            surface was a blurred repaint on every frame. */}
        {lift !== NO_SHADOW && (
          <motion.div
            aria-hidden
            className="fixed rounded-2xl pointer-events-none"
            style={{ left: rest.left, top: rest.top, width: rest.width, height: rest.height, boxShadow: lift }}
            initial={{ opacity: 0 }}
            animate={{ opacity: open && !leaving ? 1 : 0 }}
            transition={open ? { duration: 0.16, delay: OPEN.duration * 0.6, ease: EASE } : { duration: 0.08, ease: EASE }}
          />
        )}
        {/* The surface: the tile's card, growing to the card's box. */}
        <motion.div
          className={cn(
            "fixed overflow-hidden rounded-2xl border bg-card",
            leaving ? "pointer-events-none" : "pointer-events-auto",
            // The tile's edge stays on the card (the owner, Dec 2026: a widget
            // with a warning border lost it when expanded).
            tone === "fail" || tone === "caution" ? TONE_BORDER[tone] : "border-border",
          )}
          initial={{ ...onTile, scale: 1 }}
          animate={
            leaving
              ? { ...rest, scale: fading ? 0.97 : 1 }
              : open
                ? { ...rest, scale: 1 }
                : { ...onTile, scale: 1 }
          }
          // Leaving fades on the compositor: the card goes where it is while
          // the next page comes up under it.
          style={fading ? { opacity: 0, transition: `opacity ${EXIT_MS}ms ${PANEL_EASE_CSS}` } : undefined}
          transition={leaving ? LEAVE : replace && !closing ? REPLACE : t}
          onAnimationComplete={() => {
            if (closingRef.current) finishClose()
            else if (open) setSettled(true)
          }}
        >
          {/* The tile's face at the tile's size, fading into the card. */}
          {crossfade && (
            <motion.div
              ref={faceRef}
              aria-hidden
              className={cn("pointer-events-none absolute top-0 flex flex-col p-3", fromRight ? "right-0" : "left-0")}
              style={{ width: anchor.width - 2, height: anchor.height - 2 }}
              initial={{ opacity: 1 }}
              // Leaving: the card stays as it is and the surface fades whole.
              animate={{ opacity: open || leaving ? 0 : 1 }}
              transition={open ? { duration: 0.14, ease: EASE } : { duration: 0.18, delay: 0.08, ease: EASE }}
            >
              {face}
            </motion.div>
          )}
          {/* The card, laid out once at its final width; the surface reveals it. */}
          <motion.div
            ref={cardRef}
            // In the grid's place it has a set size: a layout boundary, so a
            // card that follows the timeline lays out itself alone.
            className={cn("absolute top-0 flex flex-col overflow-hidden", fromRight ? "right-0" : "left-0", regionRest && "[contain:strict]")}
            style={regionRest ? { width: regionRest.width - 2, height: regionRest.height - 2 } : { width: width - 2, maxHeight: maxCard - 2 }}
            initial={{ opacity: crossfade ? 0 : 1 }}
            animate={{ opacity: crossfade ? (open || leaving ? 1 : 0) : 1 }}
            transition={open ? { duration: 0.2, delay: 0.06, ease: EASE } : { duration: 0.12, ease: EASE }}
          >
            <SheetClosingContext.Provider value={closing || leaving}>{shell}</SheetClosingContext.Provider>
          </motion.div>
          {/* The shared elements' copies, in flight. */}
          <div
            ref={flyRef}
            aria-hidden
            className={cn("pointer-events-none absolute inset-y-0", fromRight ? "right-0" : "left-0")}
            // The card's width, hung where the card hangs: the copies keep their places against both.
            style={{ width: cardW }}
          />
        </motion.div>
      </div>
    </div>,
    document.body,
  )
}
