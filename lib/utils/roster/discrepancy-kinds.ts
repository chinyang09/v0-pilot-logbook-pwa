import type { Discrepancy } from "@/types/entities/roster.types"

/**
 * Discrepancy types that are a standing pilot-vs-company COMPARISON, not a
 * note to act on. They are kept on the record whichever way the pilot decided
 * (a licence submission is checked against them), so they are never
 * "resolved" — counting them as open import notes made the dashboard's bell
 * read "18" over changes the pilot had already approved.
 */
export const COMPARISON_TYPES: ReadonlySet<string> = new Set(["pilot_flying_mismatch", "day_night_mismatch"])

export const isComparison = (d: Pick<Discrepancy, "type">): boolean => COMPARISON_TYPES.has(d.type as string)

/**
 * What the Discrepancies page holds, in a line — its row on Import & Export.
 * Only an open note asks for anything; a comparison is a record, not a task.
 * Counted by FLIGHT, as the page's own tabs count them.
 */
export function discrepancyLine(all: readonly Pick<Discrepancy, "type" | "resolved" | "holding" | "flightLogId" | "id">[], compared: boolean): { text: string; asks: boolean } {
  const flights = (held: boolean) => new Set(all.filter((d) => isComparison(d) && !d.resolved && (d.holding === "schedule") === held).map((d) => d.flightLogId ?? d.id)).size
  const notes = openImportNotes(all).length
  const yours = flights(false)
  const theirs = flights(true)
  const parts = [
    notes ? `${notes} ${notes === 1 ? "note" : "notes"} to look at` : "",
    yours ? `${yours} ${yours === 1 ? "flight differs" : "flights differ"}` : "",
    theirs ? `${theirs} accepted` : "",
  ].filter(Boolean)
  return { text: parts.length ? parts.join(" · ") : compared ? "Your entries match every report" : "Where a report differs from your logbook", asks: notes > 0 }
}

/** The import notes that still want the pilot: open, and not a comparison. */
export const openImportNotes = <T extends Pick<Discrepancy, "type" | "resolved">>(all: readonly T[]): T[] =>
  all.filter((d) => !d.resolved && !isComparison(d))
