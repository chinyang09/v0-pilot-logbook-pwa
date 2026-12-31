/**
 * "Aircraft not landed" (the owner, 31 Dec 2026: "I will need a notification if
 * aircraft doesn't land about 45mins before our report time"). Pure: what to do
 * at an instant, and the words; `server.ts` asks and sends.
 *
 * 45 minutes, checked on 244 of the airline's own turns at Changi
 * (`dashboard/turn.ts`): it leaves the cabin ready at about the report. Of the
 * aeroplanes down 30 minutes or less before it, 9 in 10 left late; of those
 * down between 30 and 45, half, by a median of 9 minutes. So a pilot told at 45
 * has the time to plan by, and at 30 it is a delay.
 *
 * Away from home the aeroplane is DUE about when its next crew report (TR134
 * into Xi'an at 1645 for a report at 1655), so there it is said only once it is
 * ten minutes late as well.
 */

import { landingMsOf, standingOf, type AircraftMovement } from "@/lib/lookup/aircraft-whereabouts"
import { TAXI_IN_MIN } from "@/lib/lookup/taxi"
import { DELAY_SAID_MIN } from "@/lib/utils/dashboard/estimated-in"
import { minutesToHHMM } from "@/lib/utils/time"
import { isHome, turnAt } from "@/lib/utils/dashboard/turn"

const MIN = 60_000

export const ALERT_LEADS_MIN = [30, 45, 60, 75, 90] as const
/** Asked no longer than this past the scheduled OUT. */
export const WATCH_AFTER_STD_MS = 3 * 60 * MIN
/** A landing now expected this much later than was last said is said again. */
const LATER_BY_MS = 15 * MIN
/** Asked this many times with no answer before that is said: silence means it has landed. */
const TRIES_BEFORE_SAID = 3

export interface AlertState {
  /** What was last told: nothing yet, not landed, not known. "done" is watched no more. */
  said: "none" | "late" | "unknown" | "done"
  /** The landing that was told. */
  landMs?: number | null
  /** Asked in a row with no answer. */
  tries?: number
}

export interface InboundReading {
  movement: AircraftMovement
  standing: ReturnType<typeof standingOf>
}

export interface AlertQuestion {
  nowMs: number
  reportMs: number
  stdMs: number
  leadMin: number
  /** The leg's departure. */
  dep: { icao?: string; iata?: string }
  /** The aeroplane coming in; null where nothing says which or where. */
  inbound: InboundReading | null
}

const scheduledLandingMs = (m: AircraftMovement) => (m.scheduledArrival ? Date.parse(m.scheduledArrival) - TAXI_IN_MIN * MIN : null)

/** The instant by which it should be down. */
export function alertLineMs(q: Pick<AlertQuestion, "reportMs" | "leadMin" | "dep" | "inbound">): number {
  const line = q.reportMs - q.leadMin * MIN
  const due = q.inbound && !isHome(q.dep.icao) ? scheduledLandingMs(q.inbound.movement) : null
  return due === null ? line : Math.max(line, due + DELAY_SAID_MIN * MIN)
}

export type AlertStep = { tell: "late" | "landed" | "unknown" | null; next: AlertState }

/** What to tell now, and what is remembered of it. */
export function alertStep(q: AlertQuestion, was: AlertState): AlertStep {
  if (was.said === "done") return { tell: null, next: was }
  if (!q.inbound) {
    const tries = (was.tries ?? 0) + 1
    return was.said === "none" && tries >= TRIES_BEFORE_SAID ? { tell: "unknown", next: { said: "unknown", tries } } : { tell: null, next: { ...was, tries } }
  }
  const { movement: m, standing } = q.inbound
  const landMs = landingMsOf(m)
  if (m.status === "landed" && standing !== "away") return { tell: was.said === "none" ? null : "landed", next: { said: "done", landMs } }
  if (q.nowMs < alertLineMs(q)) return { tell: null, next: { ...was, tries: 0 } }
  const later = was.said === "late" && landMs !== null && was.landMs != null && landMs - was.landMs >= LATER_BY_MS
  return was.said !== "late" || later ? { tell: "late", next: { said: "late", landMs } } : { tell: null, next: { ...was, tries: 0 } }
}

export interface AlertWords {
  title: string
  body: string
}

/** The notification, in the pilot's own clock and codes. */
export function alertWords(
  tell: "late" | "landed" | "unknown",
  q: AlertQuestion & { flightNumber: string; registration?: string },
  clock: (ms: number) => string,
  code: (icao?: string, iata?: string) => string,
): AlertWords {
  if (tell === "unknown" || !q.inbound) return { title: `${q.flightNumber} · aircraft not found`, body: "Couldn't check whether it has landed." }
  const { movement: m, standing } = q.inbound
  const landMs = landingMsOf(m)
  const flight = m.flightNumber || q.registration || "It"
  if (standing === "away") {
    const at = code(m.destination?.icao, m.destination?.iata)
    return {
      title: `${q.flightNumber} · aircraft not here`,
      body: m.status === "landed" ? `${q.registration || "It"} is at ${at}.` : `${q.registration || "It"} is on ${flight} to ${at}.`,
    }
  }
  if (landMs === null) return { title: `${q.flightNumber} · aircraft not landed`, body: `${flight} has no landing time yet.` }
  const turn = turnAt(q.dep.icao)
  const outMs = landMs + turn.outMin * MIN
  const late = Math.round((outMs - q.stdMs) / MIN)
  const said = m.status === "landed" ? `${flight} landed ${clock(landMs)}` : m.status === "airborne" ? `${flight} lands about ${clock(landMs)}` : `${flight} has not left, lands about ${clock(landMs)}`
  const then = late >= DELAY_SAID_MIN ? `Out about ${clock(outMs)}, ${minutesToHHMM(late).replace(/^0(?=\d:)/, "")} late.` : `In time for ${clock(q.stdMs)}.`
  return { title: `${q.flightNumber} · aircraft ${m.status === "landed" ? "landed" : "not landed"}`, body: `${said}. Ready about ${clock(landMs + turn.readyMin * MIN)}. ${then}` }
}
