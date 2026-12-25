/**
 * The pilot's own notes as a message (the audit, 25 Dec 2026): sector info
 * comes FROM colleagues, and there was no way to pass it on but by typing it
 * again. The words are the pilot's, unchanged; an empty row is left out.
 */

import type { BriefingNoteRecord, ProcedureRow } from "@/types/entities/briefing.types"
import { ICAO_CODES, type AirportCodes } from "@/lib/airports/airport-codes"

const ROWS: [ProcedureRow, string][] = [
  ["taxiOut", "Taxi Out"],
  ["sid", "SID"],
  ["star", "STAR"],
  ["app", "Approach"],
  ["taxiIn", "Taxi In"],
]

/** Trailing spaces and blank edges off; the line breaks are the pilot's. */
const clean = (t: string | undefined) =>
  (t ?? "")
    .replace(/\u200b/g, "")
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .trim()

/** A route's procedures and frequencies; "" when there are none. */
export function routeNotesText(route: string, note: Pick<BriefingNoteRecord, "procedures" | "frequencies"> | null | undefined, codes: AirportCodes = ICAO_CODES): string {
  const blocks = ROWS.map(([row, label]) => {
    const p = note?.procedures?.[row]
    const text = [clean(p?.sector), clean(p?.plan)].filter(Boolean).join("\n")
    return text ? `${label}\n${text}` : ""
  }).filter(Boolean)
  const freqs = (note?.frequencies ?? []).filter((f) => f.freq.trim()).map((f) => [f.wp, f.fir, f.freq].map((s) => s.trim()).filter(Boolean).join(" "))
  if (freqs.length) blocks.push(`Frequencies\n${freqs.join("\n")}`)
  return blocks.length ? [codes.route(route), ...blocks].join("\n\n") : ""
}

/** An airport's two notes; "" when there are none. */
export function airportNotesText(icao: string, note: Pick<BriefingNoteRecord, "company" | "community"> | null | undefined, codes: AirportCodes = ICAO_CODES): string {
  const blocks = [
    ["Company", clean(note?.company)],
    ["Community", clean(note?.community)],
  ].filter(([, t]) => t)
  return blocks.length ? [codes.code(icao), ...blocks.map(([l, t]) => `${l}\n${t}`)].join("\n\n") : ""
}
