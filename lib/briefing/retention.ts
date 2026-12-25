import { RETENTION_MS } from "@/lib/utils/retention"

/**
 * How long a briefing package is kept (the owner, 25 Dec 2026: "imagine
 * you're a pilot you have a better idea how far back you need things"). A
 * package is ~80KB on every device for ever, and after a few weeks a pilot
 * opens an old one for one reason: to prepare the same route again. So:
 *
 * - 90 days from the flight, or from the import where that is later (a PDF
 *   brought in to read back is not taken away at the next launch);
 * - the newest one on each route for good, however old: the starting point
 *   the next flight there is prepared from (`latestOnRoute`).
 *
 * The pilot's notes and flagged NOTAMs are records of their own and stay.
 * Judged on what this device holds: one behind on its sync only ever keeps
 * more, since the newest it holds is never older than what it deletes.
 */
export interface KeptBriefing {
  id: string
  date: string
  dep: string
  arr: string
  importedAt: number
}

export function expiredBriefings(rows: readonly KeptBriefing[], nowMs: number): string[] {
  const route = (r: KeptBriefing) => `${r.dep}-${r.arr}`.toUpperCase()
  const newest = new Map<string, KeptBriefing>()
  for (const r of rows) {
    const n = newest.get(route(r))
    if (!n || r.date > n.date || (r.date === n.date && r.importedAt > n.importedAt)) newest.set(route(r), r)
  }
  return rows
    .filter((r) => newest.get(route(r)) !== r && nowMs - Math.max(Date.parse(`${r.date}T00:00:00Z`) || nowMs, r.importedAt || 0) > RETENTION_MS)
    .map((r) => r.id)
}
