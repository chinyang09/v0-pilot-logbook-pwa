/**
 * Whose report it is. Both company reports name one crew member, each in its
 * own way, and neither is read into another pilot's logbook:
 *
 * | | |
 * |---|---|
 * | schedule | `9766 Lim Chin Yang SIN-FO-32N` (base, rank, type) |
 * | crew logbook | `9766 Lim Chin Yang (SIN-318-FO)` over each page's rows (base, type, rank) |
 *
 * The crew logbook was thought to name nobody (27 Dec 2026): a colleague's went
 * in as this pilot's own hours, unasked, and a new pilot's was refused.
 */

export interface ReportSubject {
  crewId: string
  name: string
  base: string
  role: string
  aircraftType: string
}

const SCHEDULE = /^(\d+)\s+(.+?)\s+([A-Z]{3})-(\w+)-(\w+)/
const LOGBOOK = /^"?(\d+)\s+(.+?)\s+\(([A-Z]{3})-(\w+)-(\w+)\)/

/** Every crew member the rows name, once each, in the order they come. */
export function reportSubjects(rows: ReadonlyArray<{ raw: string }>): ReportSubject[] {
  const found = new Map<string, ReportSubject>()
  for (const { raw } of rows) {
    const own = LOGBOOK.exec(raw)
    const m = own ?? SCHEDULE.exec(raw)
    if (!m || found.has(m[1])) continue
    const [role, aircraftType] = own ? [m[5], m[4]] : [m[4], m[5]]
    found.set(m[1], { crewId: m[1], name: m[2].trim(), base: m[3], role, aircraftType })
  }
  return [...found.values()]
}

/**
 * Why a report is not this pilot's, or null. Only when BOTH ids are known and
 * differ: an id missing on either side is an unknown, not a mismatch.
 */
export function notYours(subject: Pick<ReportSubject, "crewId" | "name"> | undefined, myCrewId: string | null | undefined): string | null {
  const theirs = (subject?.crewId ?? "").trim()
  const mine = (myCrewId ?? "").trim()
  if (!theirs || !mine || theirs === mine) return null
  return `This report belongs to crew ${theirs}${subject?.name ? ` (${subject.name})` : ""}, but you are ${mine}. Nothing was imported.`
}
