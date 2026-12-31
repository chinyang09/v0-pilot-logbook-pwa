import type { BottomNavTab, NavTab } from "@/types/db/stores.types"

/** The fewest and the most tabs a bar carries. */
export const MIN_NAV_TABS = 2
export const MAX_NAV_TABS = 4

/** Every tab the app knows; anything else stored (a newer build's tab) is dropped here. */
const KNOWN: ReadonlySet<string> = new Set<NavTab>([
  "dashboard",
  "summary",
  "logbook",
  "aircraft",
  "crew",
  "airports",
  "notes",
  "currencies",
  "settings",
  "fdp",
  "discrepancies",
  "bin",
  "import",
])

/** Tabs that are now part of another page: the roster is the logbook with its duties on, the account a row in Settings, a career's totals the Summary's own column. */
const FOLDED: Partial<Record<BottomNavTab, NavTab>> = {
  roster: "logbook",
  account: "settings",
  experience: "summary",
}

/** Who fills a slot when fewer than two tabs survive. */
const FILL: readonly NavTab[] = ["dashboard", "logbook", "aircraft", "crew"]

/** Who takes a folded tab's slot, so a bar chosen with one keeps its size. */
const FOLDED_SLOT: readonly NavTab[] = ["aircraft", "crew", "airports", "currencies", "settings", "dashboard", "logbook"]

/**
 * The pilot's chosen tabs as the bar draws them: TWO to FOUR, in their order,
 * none twice. A stored tab that is now part of another page becomes that page.
 * A bar is never left with fewer than two (one tab is not a choice between
 * places); past four the extras are dropped.
 */
export function normaliseNavTabs(tabs: readonly BottomNavTab[] | null | undefined): NavTab[] {
  const out: NavTab[] = []
  let gone = 0
  for (const tab of tabs ?? []) {
    const t = (FOLDED[tab] ?? tab) as NavTab
    if (KNOWN.has(t) && !out.includes(t)) out.push(t)
    else if (FOLDED[tab]) gone++
  }
  // The page it became is on the bar already: the slot goes to the first tab
  // not there, so the bar keeps its size.
  for (; gone > 0 && out.length < MAX_NAV_TABS; gone--) {
    const r = FOLDED_SLOT.find((t) => !out.includes(t))
    if (r) out.push(r)
  }
  for (const f of FILL) {
    if (out.length >= MIN_NAV_TABS) break
    if (!out.includes(f)) out.push(f)
  }
  return out.slice(0, MAX_NAV_TABS)
}
