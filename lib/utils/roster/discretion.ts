/**
 * The COMMANDER'S DISCRETION (the owner, 24 Dec 2026: "Yes we need it").
 *
 * On the day, in circumstances nobody foresaw, the pilot-in-command may extend
 * a flight duty period past its maximum by up to 3 hours (Fifth Schedule para
 * 13), and reduce a rest before one by up to 2 (para 3(2)). The app knew the
 * figures and could only say "over": a duty four minutes past its maximum that
 * the commander had extended read as a breach for ever.
 *
 * It is a fact about the DUTY, recorded on one of its flights — the last one
 * operated for an FDP, the first for a rest — and read by whoever judges the
 * duty: recorded and inside its cap it is amber and says so; past the cap, or
 * on a duty still to be flown, it is still a breach. A schedule has none.
 *
 * Not a logbook figure: no hour, count or signature turns on it, which is why
 * it may be recorded on a signed flight — by the pilot, never by an import.
 */

import type { DiscretionNote, DutyDiscretion, FlightLog } from "@/types/entities/flight.types"
import { getEntryType } from "@/lib/utils/entry-type"
import { formatDay } from "@/lib/utils/date"
import { PIC_FDP_DISCRETION_MIN, PIC_REST_DISCRETION_MIN } from "@/lib/utils/roster/regulation-definitions"
import { scheduledOutMs } from "@/lib/utils/flight-day"
import { ICAO_CODES, type AirportCodes } from "@/lib/airports/airport-codes"

export type DiscretionKind = keyof DutyDiscretion

/** Why, as the report asks. The list is the usual ones, not the regulation's. */
export const DISCRETION_REASONS = [
  "Late inbound aircraft",
  "ATC or slot delay",
  "Weather",
  "Technical",
  "Medical or passengers",
  "Crew",
  "Other",
] as const

export const DISCRETION_CAP: Record<DiscretionKind, number> = { fdp: PIC_FDP_DISCRETION_MIN, rest: PIC_REST_DISCRETION_MIN }

/** What was recorded for a duty, off its flights; undefined where nothing was. */
export function discretionOf(flights: readonly Pick<FlightLog, "discretion">[]): DutyDiscretion | undefined {
  let fdp: DiscretionNote | undefined
  let rest: DiscretionNote | undefined
  for (const f of flights) {
    fdp ??= f.discretion?.fdp
    rest ??= f.discretion?.rest
  }
  return fdp || rest ? { ...(fdp ? { fdp } : {}), ...(rest ? { rest } : {}) } : undefined
}

/** Two duties made one: whatever either carried. */
export function mergeDiscretion(a: DutyDiscretion | undefined, b: DutyDiscretion | undefined): DutyDiscretion | undefined {
  return a && b ? { ...b, ...a } : (a ?? b)
}

/** Recorded, and inside what the commander may use: a duty extended, not one in breach. */
export function isCovered(note: DiscretionNote | undefined, overMin: number, kind: DiscretionKind): boolean {
  return !!note && overMin > 0 && overMin <= DISCRETION_CAP[kind]
}

const at = (f: FlightLog) => scheduledOutMs(f) ?? Date.parse(`${f.date}T${f.outTime || "12:00"}:00Z`)

/** The duty's flights in the order flown. */
export function inOrder(flights: readonly FlightLog[]): FlightLog[] {
  return [...flights].sort((a, b) => at(a) - at(b))
}

/** The flight that carries it: the one that does already, else the last operated (FDP) or the first (rest). */
export function discretionHolder(flights: readonly FlightLog[], kind: DiscretionKind): FlightLog | null {
  const held = flights.find((f) => f.discretion?.[kind])
  if (held) return held
  const legs = inOrder(flights)
  if (kind === "rest") return legs[0] ?? null
  const operated = legs.filter((f) => getEntryType(f) === "flight")
  return operated[operated.length - 1] ?? null
}

/** The flight's `discretion` with one kind set, or taken away; null when nothing is left. */
export function withDiscretion(flight: Pick<FlightLog, "discretion">, kind: DiscretionKind, note: DiscretionNote | null): DutyDiscretion | null {
  const next: DutyDiscretion = { ...(flight.discretion ?? {}) }
  if (note) next[kind] = note
  else delete next[kind]
  return next.fdp || next.rest ? next : null
}

/**
 * The report as text, for the company's own form or a message. No names: the
 * crew are other people's, as when a flight is shared.
 */
export function discretionReport(
  kind: DiscretionKind,
  flights: readonly FlightLog[],
  figures: { actualMin: number; limitMin: number; startMs: number | null; endMs: number | null },
  note: Pick<DiscretionNote, "reason" | "note">,
  codes: AirportCodes = ICAO_CODES,
): string {
  const span = (m: number) => `${Math.floor(Math.max(0, m) / 60)}:${String(Math.max(0, Math.round(m)) % 60).padStart(2, "0")}`
  const z = (ms: number) => `${new Date(ms).toISOString().slice(11, 16)}Z`
  const legs = inOrder(flights).filter((f) => getEntryType(f) !== "simulator")
  const over = kind === "fdp" ? figures.actualMin - figures.limitMin : figures.limitMin - figures.actualMin
  const first = legs[0]
  return [
    `Commander's discretion · ${kind === "fdp" ? "FDP extended" : "Rest reduced"}`,
    first ? formatDay(first.date) : "",
    ...legs.map((f) => {
      const t = f.outTime && f.inTime ? `out ${f.outTime}Z in ${f.inTime}Z` : `scheduled ${f.scheduledOut || "--:--"}–${f.scheduledIn || "--:--"}Z`
      return [f.flightNumber || "Flight", `${codes.short(f.departureIcao, f.departureIata) || "—"}–${codes.short(f.arrivalIcao, f.arrivalIata) || "—"}`, f.aircraftReg, t].filter(Boolean).join(" · ")
    }),
    kind === "fdp"
      ? `FDP ${span(figures.actualMin)}, maximum ${span(figures.limitMin)}`
      : `Rest ${span(figures.actualMin)}, minimum ${span(figures.limitMin)}`,
    over > 0 ? `${kind === "fdp" ? "Extended" : "Reduced"} by ${span(over)}` : "",
    figures.startMs !== null ? `${kind === "fdp" ? "Report" : "Rest from"} ${z(figures.startMs)}${figures.endMs !== null ? ` · ${kind === "fdp" ? "last on blocks" : "report"} ${z(figures.endMs)}` : ""}` : "",
    `Reason: ${note.reason}${note.note ? ` — ${note.note}` : ""}`,
  ]
    .filter(Boolean)
    .join("\n")
}
