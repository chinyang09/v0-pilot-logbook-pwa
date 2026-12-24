/**
 * The SID or STAR an OFP plans, as a pilot is told it. Where none is filed the
 * OFP prints "DCT" in its place (TR308 into Jakarta, TR699 into Changi), which
 * is no procedure's name: read as one it made any arrival NOTAM with "DCT" in
 * its words "DCT not available · planned", in red (the audit, 25 Dec 2026).
 */

type Planned = { name: string; waypoints: readonly { name: string }[] } | null | undefined

const NONE = /^DCT$/i

/** Its name, to match a NOTAM or a note against; undefined where none is filed. */
export const procedureNamed = (p: Planned): string | undefined => (p?.name && !NONE.test(p.name.trim()) ? p.name : undefined)

/** What to show: "ELALO1A", "No STAR"; with `where`, the fix it is flown direct from ("No STAR, from BUNIK"). Undefined where the OFP says nothing. */
export function procedureText(p: Planned, kind: "SID" | "STAR", where = false): string | undefined {
  if (!p?.name) return undefined
  if (procedureNamed(p)) return p.name
  const fix = where && kind === "STAR" ? p.waypoints[0]?.name : undefined
  return fix ? `No STAR, from ${fix}` : `No ${kind}`
}
