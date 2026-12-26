/**
 * The panel widths, in ONE place.
 *
 * The panels resize FREELY (Dec 2026 — it was a two-position toggle), and
 * these are the floors and the switch points. What constrains them:
 *
 * - **A panel is a phone.** Both the main list and the detail pane must stay at
 *   least a phone wide (360px — the common Android/iPhone logical width), so a
 *   panel is always laying out the same component tree the mobile view does.
 *   That is why `SINGLE_MONTH` and `DETAIL_MIN` are the same number.
 * - **The wide main panel is two months.** 600px gives each month pane 300px,
 *   i.e. 7 columns of ~42px — smaller than the single month's ~48px cells, and
 *   about where iOS's own two-up month view sits.
 * - **iPad Air 5 landscape (1180 x 820) has to fit all three**, with the
 *   sidebar OPEN and pushing (that tier starts at 1120):
 *
 *       1180 − 199 (sidebar + margins) − 1 (divider) = 980 available
 *       600 (two months) + 360 (detail) = 960          → 20px spare
 *
 *   At the previous 620 that sum was exactly 980 — it fit with ZERO slack, so
 *   any rounding or a scrollbar took the dual-month toggle away on the owner's
 *   own device. The 20px is the whole reason for 600 over 620.
 *
 * Note the nav pill is NOT part of this budget. The header's action groups are
 * anchored to the VIEWPORT edges, not to the panels, so where the pill sits
 * relative to them does not change with the panel split.
 */

/** A panel's floor — a phone's width, one calendar month. */
export const SINGLE_MONTH_PX = 360
/** From this main-panel width the calendar shows two months side by side. */
export const DUAL_MONTH_PX = 600
/** The detail pane never goes below a phone width either. */
export const DETAIL_MIN_PX = 360
/** An EXPANDED detail's content is this wide at most, centred: past it a row's
 *  label and its value stand too far apart to be read as one line. */
export const WIDE_CONTENT_PX = 900
/** Below this the split makes no sense — one panel, mobile layout. */
export const SPLIT_MIN_PX = SINGLE_MONTH_PX + DETAIL_MIN_PX

/**
 * The widest ONE month's day grid gets in the split layout, one month or
 * two. The panels resize freely (Dec 2026) and the bar calendar's rows are
 * a fixed height, so a month FOLLOWS its panel's width — 7 days of ~42px in
 * a pane of a 600px pair, ~49px in a phone-wide single month — up to this,
 * ~60px a day, about as wide as a day is tall. Past it the grid stays this
 * wide and centres, rather than stretching days into wide flat strips (the
 * owner: a calendar resizing with its panel had "a skew in the shape").
 * A phone's calendar is uncapped: it has the width it has.
 */
export const MONTH_PANE_MAX_PX = 420

/**
 * From this main-panel width the logbook's calendar sits in a COLUMN BESIDE
 * its list, always open, one month, paging up and down (the owner's pick,
 * Dec 2026: "Calendar beside the list" — with the detail stowed, or the main
 * panel dragged wide). The column is 40% of the panel, 340–420px
 * (`SIDE_CALENDAR_COLUMN`), so the list beside it is never under a phone's
 * 360px: 760 − 340 = 420.
 */
export const SIDE_CALENDAR_PX = 760
/** The calendar column's width, as CSS (a percent of the logbook's panel). */
export const SIDE_CALENDAR_COLUMN = "clamp(340px, 40%, 420px)"

/**
 * The desktop sidebar's outer width — what it PUSHES the content across by.
 *
 * It is part of the budget above (1180 − 199 − 1 = 980 on iPad Air 5
 * landscape), so it lives here with the rest of them rather than being
 * re-declared per component. Anything that has to sit beside the sidebar —
 * the push spacer, the full-surface signature panel — measures from this.
 */
export const SIDEBAR_WIDTH_PX = 199
