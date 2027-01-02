"use client"

/** The sidebar's list, with its strip (toggle and sync) floating over it. */

import { DrawerGlyph } from "@/components/ui/drawer-glyph"
import { useBackup } from "@/hooks/data/use-backup"
import { useDiscrepanciesAsking } from "@/hooks/data/use-flight-checks"
import { memo, useRef, useState } from "react"
import Link from "next/link"
import { type GlyphKey, playNavGlyph, NavGlyph } from "@/components/nav-glyph"
import { ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"
import { PAGE_PARENT, navSections } from "@/components/nav-sections"
import { useSyncState, describeSync, SyncBadge, SyncStatus } from "@/components/sync-status"
import { PILL_HEIGHT, suppressLinkMenu } from "./geometry"
import { GravityIndicator } from "./gravity-indicator"

/*
 * Every nav navigation passes `scroll: false`. Next otherwise scrolls the new
 * segment into view after each route change — a `getBoundingClientRect` that
 * forces a full layout of all six kept-alive pages (~120ms of a tab switch at a
 * 4× CPU throttle) to scroll a document that cannot scroll: the shell is
 * clipped and every page owns its own scroller.
 */

/**
 * The sidebar button, carrying the sync state as a BADGE — the bar no longer
 * ends in a cloud (see `components/sync-status.tsx`). Its accessible name
 * says the state too, so a screen reader hears what the badge shows. The
 * words and the manual sync are in the sidebar it opens.
 */
export function SidebarToggle({ onClick, label, badge = true }: { onClick: () => void; label: string; badge?: boolean }) {
  const { status, pending } = useSyncState()
  const state = describeSync(status, pending)
  return (
    <button
      onClick={onClick}
      aria-label={state === "Synced" ? label : `${label} · ${state}`}
      // 32px drawn, 40px hit: the pill's height has no room for a bigger
      // circle, so the target grows on the pseudo-element instead.
      className="relative flex items-center justify-center h-8 w-8 rounded-full text-foreground flex-shrink-0 after:absolute after:-inset-1 after:content-['']"
    >
      <DrawerGlyph className="h-5 w-5" />
      {badge && <SyncBadge />}
    </button>
  )
}

/** Height of the floating toggle/sync strip the nav scrolls beneath. */
/* The band the drawer + sync icons float in. It is the PILL's height, so the
   two sets of icons land on the same line when the nav is a sidebar and when
   it is a pill — at 56 against a 44px pill the sidebar's sat visibly lower. */
export const SIDEBAR_HEADER_HEIGHT = PILL_HEIGHT

/**
 * The sidebar's floating top strip: the drawer toggle and the sync icon, over
 * a band that the list scrolls beneath.
 *
 * ONE definition for both morphs. These were two copies, and they drifted —
 * the mobile one spent a while laid out as an ordinary row, so the
 * scroll-under only worked on desktop.
 *
 * The band CAPTURES taps. It used to be `pointer-events-none` so only the two
 * controls were hit-testable, which meant a nav item dissolving underneath the
 * icons could still be tapped — you would aim at nothing and land on Airports.
 * The strip is a real surface now: the buttons work, the rest of the band
 * swallows the touch.
 */
export function SidebarTopStrip({ onToggle }: { onToggle: () => void }) {
  return (
    <div
      className="absolute inset-x-0 top-0 z-[2] flex items-center justify-between px-3 gap-1"
      style={{ height: SIDEBAR_HEADER_HEIGHT }}
      // Bare-area tap scrolls the nav list back to top, same as tapping the
      // main/detail headers. The strip captures taps anyway (see above), so
      // anything that isn't one of the two buttons is "bare" — including the
      // blur layer, which covers the band.
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button")) return
        e.currentTarget.parentElement
          ?.querySelector("nav")
          ?.scrollTo({ top: 0, behavior: "smooth" })
      }}
    >
      {/* The sync state in WORDS, and the manual sync — the bar shows it as a
          badge and an edge, and this is the room for what they mean. */}
      <SyncStatus className="relative -ml-1" />
      {/* No badge here: the words are right beside it. */}
      <SidebarToggle onClick={onToggle} label="Close sidebar" badge={false} />
    </div>
  )
}

// Memoised, with its items: its props are a route and two constants, and the
// morph re-renders the panel around it on every phase — eleven links each time.
export const SidebarNav = memo(function SidebarNav({
  pathname,
  className,
  topInset = 0,
}: {
  pathname: string
  className?: string
  /** Space reserved at the top for chrome floating over the list. */
  topInset?: number
}) {
  const navRef = useRef<HTMLElement>(null)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const toggleSection = (label: string) => {
    setCollapsed((prev) => ({ ...prev, [label]: !prev[label] }))
  }

  const isItemActive = (href: string) => {
    const at = PAGE_PARENT[pathname] ?? pathname
    if (href === "/") return at === "/"
    return at === href || at?.startsWith(href + "/")
  }

  // Rendered item order (matches DOM): dashboard, then each expanded section's
  // items. Drives the vertical gravity blob's target.
  const orderedHrefs = navSections.flatMap((s) =>
    s.heading && collapsed[s.label] ? [] : s.items.map((i) => i.href)
  )
  const activeIndex = orderedHrefs.findIndex((href) => isItemActive(href))

  /**
   * The dissolve as the list passes under the floating toggle/sync strip — the
   * same read as the main panel's header fade. A painted scrim can't be used
   * here: the panel is a raised surface, so the content is masked out rather
   * than covered up.
   *
   * A plain ramp across the whole inset, so an item travelling under the icons
   * stays READABLE while it fades. It used to hold at fully transparent for the
   * first third, which meant the band under the icons was simply blank — the
   * list appeared to stop at the icons rather than run beneath them.
   *
   * The blob is inside this scroller, so this one mask covers it too and it
   * dissolves under the strip along with its own row. It used to sit in a
   * separate overlay that needed the mask applying twice — and when it didn't,
   * the blob stayed solid in a band where its row had already vanished.
   */
  const chromeMask = topInset
    ? `linear-gradient(to bottom, transparent 0, black ${topInset}px)`
    : undefined
  const maskStyle = chromeMask
    ? { maskImage: chromeMask, WebkitMaskImage: chromeMask }
    : {}

  return (
    <div className={cn("relative min-h-0", className)}>
      <nav
        ref={navRef}
        aria-label="Sections"
        className="relative z-[1] h-full overflow-y-scroll overscroll-contain px-panel pb-4 scrollbar-hide"
        style={{
          WebkitOverflowScrolling: "touch",
          touchAction: "pan-y",
          paddingTop: topInset,
          ...maskStyle,
        }}
      >
      {/* The blob lives INSIDE the scroller, so it scrolls with the content on
          the compositor. It used to sit in a non-scrolling overlay translated
          by -scrollTop from a scroll listener, which is a main-thread response
          to a scroll that has already happened — hence the blob visibly
          trailing the items by a frame. Being inside means the nav's own mask
          covers it too, so it dissolves under the top strip along with its own
          row (which is why it no longer needs a separate masked layer). */}
      {/* ALWAYS instant in the sidebar. The spring is a pill-bar effect: the
          list is a scroller whose metrics re-measure as a route settles and as
          the panel finishes morphing, and every re-measure was another chance
          for the blob to re-fire and read as a double flash. A vertical list
          also gives the travel nothing to say — the blob just moves down a row.
          Do not put the animation back here to match the pill. */}
      <GravityIndicator
        containerRef={navRef}
        activeIndex={activeIndex}
        className="rounded-full"
        revision={orderedHrefs.join(",")}
        instant
      />

      {/* One pixel taller than the scroller so the list always has somewhere to
          go: a short nav would otherwise be inert to a drag, which reads as the
          panel being stuck rather than simply full. */}
      <div className="min-h-[calc(100%+1px)]">
      {navSections.map((section, index) => {
        const isCollapsed = section.heading && collapsed[section.label]
        return (
          // Sections without a heading (Dashboard, Logbook) sit together at
          // the top; a heading opens a group of its own.
          <div key={section.label} className={cn(section.heading && "mt-3", !section.heading && index > 0 && "mt-0.5")}>
            {section.heading && (
              <button
                onClick={() => toggleSection(section.label)}
                aria-expanded={!isCollapsed}
                className="grow-hit flex items-center justify-between gap-1.5 w-full pl-3 pr-1.5 mb-1 group cursor-pointer text-left"
              >
                {/* ONE line, like the rows under it: "Duty & Compliance" at
                    the old 12px wide-tracked caps wrapped onto two centred
                    lines in the 191px panel. */}
                <span className="min-w-0 truncate whitespace-nowrap text-[12px] font-medium text-[var(--on-surface-muted)]">
                  {section.label}
                </span>
                <ChevronDown
                  className={cn(
                    "h-4 w-4 shrink-0 text-[var(--on-surface-muted)] transition-transform duration-200",
                    isCollapsed && "-rotate-90"
                  )}
                />
              </button>
            )}
            {!isCollapsed &&
              section.items.map((item) => (
                <SidebarNavItem
                  key={item.href}
                  href={item.href}
                  glyph={item.glyph}
                  label={item.label}
                  isActive={isItemActive(item.href)}
                />
              ))}
          </div>
        )
      })}
      </div>
      </nav>
    </div>
  )
})

const SidebarNavItem = memo(function SidebarNavItem({
  href,
  glyph,
  label,
  isActive,
}: {
  href: string
  glyph: GlyphKey
  label: string
  isActive: boolean
}) {
  return (
    <Link
      href={href}
      scroll={false}
      // Warmed at idle instead — see prefetchNavRoutesWhenIdle.
      prefetch={false}
      data-grav-item
      data-nav-link
      draggable={false}
      onContextMenu={suppressLinkMenu}
      // The icon moves when the row is chosen, and on a mouse as it comes
      // over the row (lucide-animated's hover) — `playNavGlyph`.
      onClick={(e) => {
        if (!isActive) playNavGlyph(e.currentTarget)
      }}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") playNavGlyph(e.currentTarget)
      }}
      className={cn(
        "relative z-[1] flex min-h-10 items-center gap-3 px-3 py-2 rounded-full text-sm transition-[background-color,color,scale] duration-150",
        "active:scale-[0.98]",
        isActive
          ? "text-[var(--on-surface-active-fg)] font-medium"
          : "text-foreground hover:bg-[var(--on-surface-fill-soft)]"
      )}
    >
      {/* A flex box: on a text line the inline glyph sat on the baseline, 2–3px
          above its label. */}
      <span className={cn("flex shrink-0", isActive ? "text-[var(--on-surface-active-fg)]" : "text-foreground")}>
        <NavGlyph tab={glyph} outline className="h-5 w-5" />
      </span>
      {/* ONE line, always. The active weight is wider than the resting one,
          and a label that only just fitted broke onto a second line when its
          row was selected ("Recently deleted"), so the row grew under the
          gravity blob as it landed. */}
      <span className="min-w-0 truncate whitespace-nowrap">{label}</span>
      {href === "/discrepancies" && <DiscrepanciesCount />}
      {href === "/import" && <BackupDue />}
    </Link>
  )
})

/** What waits on the Discrepancies page, on its row: nothing where nothing does. */
const DiscrepanciesCount = memo(function DiscrepanciesCount() {
  const n = useDiscrepanciesAsking()
  if (n === 0) return null
  return (
    <span className="-ml-1.5 -mr-1.5 flex-1 shrink-0 text-right text-xs font-medium tabular-nums text-status-warning">
      {n}
      <span className="sr-only"> to check</span>
    </span>
  )
})

/** A full backup is due, on the row of the page that makes one. A dot: that label leaves no room for a figure. */
const BackupDue = memo(function BackupDue() {
  if (!useBackup().due) return null
  return (
    <span className="absolute right-2 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-status-warning">
      <span className="sr-only">Backup due</span>
    </span>
  )
})
