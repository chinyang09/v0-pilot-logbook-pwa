/** The nav's measures, shared by the bar, the pill and the sidebar, and which tab a path belongs to. */

import type React from "react"
import { TAB_CONFIG } from "@/components/nav-tab-config"
import { SIDEBAR_WIDTH_PX } from "@/lib/layout/panel-widths"
import type { NavTab } from "@/types/db/stores.types"

/** Where a tab goes. (A tab that became part of another page is folded — see normaliseNavTabs.) */
export function tabHref(key: NavTab): string | undefined {
  return TAB_CONFIG[key]?.href
}

const SIDEBAR_WIDTH = SIDEBAR_WIDTH_PX
export const SIDEBAR_MARGIN = 4 // distance from viewport edge when expanded
export const SIDEBAR_INNER_WIDTH = SIDEBAR_WIDTH - SIDEBAR_MARGIN * 2 // 191
export const PILL_HEIGHT = 44 // h-11
/**
 * The MOBILE bottom pill is bigger than the desktop one.
 *
 * They are not the same control at the same size: the desktop pill is a row of
 * text tabs in a dense header, the phone's is the app's primary navigation and
 * the only one, with an icon over a label and a thumb rather than a cursor
 * aiming at it. 60px holds a 56px tab with 2px of bar above and below —
 * raised from 52 on the owner's read on device (Nov 2026) that the bar was
 * cramped; at 56 an earlier round had read it as too big, when it was also
 * full-width.
 */
export const MOBILE_PILL_HEIGHT = 60
/**
 * The bottom bar is a STADIUM — half its own height, so its ends are
 * semicircular and it reads as one continuous capsule, the same rule the 44px
 * controls follow (`CONTROL_RADIUS`). It is only a separate constant because
 * the bar is a different height.
 *
 * A squarer corner was tried at 18 (about a third of the height, the
 * proportion the reference tab bars use) and rejected on the look: what makes
 * those read as squircles is CONTINUOUS CURVATURE, not a smaller radius, and
 * a circular arc at that radius just looks like a rounded rectangle. Drawing
 * the real thing needs `corner-shape`, and a corner shape one engine falls
 * back from would leave iOS and Android with different bars — the one thing
 * the one-look rule forbids. Between a rounded rect and a capsule, the
 * capsule.
 */
export const MOBILE_PILL_RADIUS = MOBILE_PILL_HEIGHT / 2
/**
 * The bottom bar's width: the screen less the panel gutter each side and
 * 12px more, never wider than 25rem. A phone gets a bar a little inside a
 * flight card's edges (the owner's report: edge to edge read as too big),
 * and an iPad in portrait stops at 400px rather than a slab across the screen.
 */
export const MOBILE_PILL_WIDTH = "min(calc(100% - 2 * var(--panel-gutter) - 1.5rem), 25rem)"
export const PILL_TOP = SIDEBAR_MARGIN // top offset — aligns pill center with header center

// Each geometry property animates over MORPH_DUR; the second group starts a
// LEAD ms in so the two overlap without running at once.
//
// ONE lead for both directions, so opening and closing are exact mirrors — the
// top pill and the bottom pill then perform the same motion as each other and
// as themselves in reverse:
//
//   closing  collapse the height (the top pill upward, the bottom pill
//            downward) → at ~80% collapsed — so the panel is still visibly a
//            panel — start sliding into position and resizing to the pill,
//            finishing the last fifth of the collapse on the way → settle.
//   opening  the same played backwards: move + resize first, then grow the
//            height back out.
//
// The lead is sized so the SECOND group starts while the first still has ~20%
// to run — the two overlap into one continuous motion instead of stalling
// between two steps. With MORPH_EASE, 80% of the travel is done at ~50% of the
// duration, hence LEAD ≈ 0.5 × DUR.
//
// ~400ms in total. At 375ms (190/185) the lead was near-FULL: the collapse was
// all but over before anything moved, and the morph read as two snaps back to
// back — fast, but not fluid. The same 400ms with the groups genuinely
// overlapping is fast AND fluid. A second was fluid but slow to sit through.
// (The leads used to differ too — 160 opening / 185 closing — which made the
// two directions feel like different animations. One lead, both ways.)
export const MORPH_DUR = 200
export const MORPH_LEAD = 100


/**
 * Kill the browser's long-press link menu on nav items — Android's "Open in new
 * tab / Copy link address" sheet, iOS's link preview. Neither is ever what a tap
 * on the nav meant, and on the pill the press-and-hold is the drag lens's own
 * gesture, so the menu interrupts it outright.
 *
 * This is the engine-independent half: both Chrome and modern Safari drive that
 * menu off a `contextmenu` event and both honour `preventDefault`. The
 * `-webkit-touch-callout: none` on `[data-nav-link]` in globals.css stays for
 * older WebKit, which suppresses the callout without firing the event at all —
 * a prefixed property that is simply inert elsewhere, not a platform branch.
 */
export const suppressLinkMenu = (e: React.MouseEvent) => e.preventDefault()

/**
 * The sidebar's open height, as a CSS length rather than a measurement.
 *
 * It used to be `window.innerHeight` minus the margins, re-measured on resize.
 * That is not the box a `position: fixed` element is laid out in once a
 * browser has chrome of its own: on iPad Safari in PORTRAIT the sidebar came
 * out taller than the visible page and overshot both ends, its top strip
 * clipped away. `100%` here resolves against the fixed element's own
 * containing block — the viewport, which is precisely the box a fixed element
 * is allowed to occupy (a browser keeps fixed content clear of its toolbars,
 * and an installed app has none). The panel is therefore exactly as tall as
 * the visible app on every surface, with no listener and nothing to fall out
 * of sync. Do not swap it for a viewport UNIT: `vh` is the large viewport in a
 * browser tab and would overshoot again, which is the bug this replaced.
 *
 * BOTH ends come off, not just the top. The desktop panel is top-anchored and
 * the mobile one bottom-anchored, and each has to end clear of the OTHER end
 * too: subtracting only the top left the desktop panel running into the home
 * indicator and put the mobile panel's top strip under the status bar. The
 * lower end is `--nav-bottom-offset` (globals.css) — the ONE "how far above
 * the physical bottom the nav rests" number shared with the bottom pill and
 * the scroll clearance, so the sidebar's lower edge, the pill, and a
 * scrolled-to-rest last row all land on the same line just above the home
 * indicator's bar.
 */
export const NAV_BOTTOM_OFFSET = `var(--nav-bottom-offset, ${SIDEBAR_MARGIN}px)`
export const EXPANDED_HEIGHT =
  `calc(100% - ${SIDEBAR_MARGIN}px - var(--top-inset, env(safe-area-inset-top, 0px))` +
  ` - ${NAV_BOTTOM_OFFSET} - var(--install-banner-height, 0px))`

export function activeTabIndex(tabs: readonly NavTab[], pathname: string): number {
  const own = tabs.findIndex((k) => {
    const href = TAB_CONFIG[k]?.href
    return !!href && (pathname === href || (href !== "/" && pathname.startsWith(href + "/")))
  })
  return own >= 0 ? own : tabs.findIndex((k) => TAB_CONFIG[k]?.isActive(pathname))
}
