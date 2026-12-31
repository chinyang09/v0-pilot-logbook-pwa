import { describe, expect, it } from "vitest"
import type { AircraftMovement } from "@/lib/lookup/aircraft-whereabouts"
import { alertLineMs, alertStep, alertWords, type AlertQuestion, type AlertState } from "@/lib/alerts/inbound-alert"

const at = (hhmm: string) => Date.parse(`2026-12-31T${hhmm}:00Z`)
const iso = (hhmm: string) => new Date(at(hhmm)).toISOString()
const SIN = { icao: "WSSS", iata: "SIN", name: "" }

/** TR119 as it stood on 31 Dec 26: due 0635, off 32 late, down 0651, for TR982 at 0800. */
const tr119 = (over: Partial<AircraftMovement> = {}): AircraftMovement => ({
  flightNumber: "TR119",
  origin: { icao: "ZJHK", iata: "HAK", name: "" },
  destination: SIN,
  scheduledDeparture: iso("02:50"),
  scheduledArrival: iso("06:35"),
  actualDeparture: iso("03:22"),
  actualArrival: null,
  estimatedArrival: iso("06:52"),
  status: "airborne",
  arrival: iso("06:52"),
  ...over,
})
const down = tr119({ status: "landed", actualArrival: iso("06:51"), arrival: iso("06:51") })
const q = (now: string, movement: AircraftMovement | null, over: Partial<AlertQuestion> = {}): AlertQuestion => ({
  nowMs: at(now),
  reportMs: at("07:00"),
  stdMs: at("08:00"),
  leadMin: 45,
  dep: SIN,
  inbound: movement && { movement, standing: "ours" },
  ...over,
})
const none: AlertState = { said: "none" }
const clock = (ms: number) => `${new Date(ms).toISOString().slice(11, 16).replace(":", "")}Z`
const code = (icao?: string) => icao ?? ""
const words = (tell: "late" | "landed" | "unknown", x: AlertQuestion) => alertWords(tell, { ...x, flightNumber: "TR982", registration: "9V-TRU" }, clock, code)

describe("aircraft not landed", () => {
  it("says so 45 minutes before the report, once, and when it is down", () => {
    expect(alertStep(q("06:10", tr119()), none).tell).toBeNull()
    const told = alertStep(q("06:15", tr119()), none)
    expect(told.tell).toBe("late")
    expect(words("late", q("06:15", tr119()))).toEqual({ title: "TR982 · aircraft not landed", body: "TR119 lands about 0652Z. Ready about 0737Z. Out about 0817Z, 0:17 late." })
    expect(alertStep(q("06:20", tr119()), told.next).tell).toBeNull()
    const landed = alertStep(q("06:55", down), told.next)
    expect(landed.tell).toBe("landed")
    expect(words("landed", q("06:55", down)).body).toBe("TR119 landed 0651Z. Ready about 0736Z. Out about 0816Z, 0:16 late.")
    expect(alertStep(q("07:00", down), landed.next).tell).toBeNull()
  })

  it("says nothing of one that is down in time", () => {
    const early = tr119({ status: "landed", actualArrival: iso("06:05"), arrival: iso("06:05") })
    expect(alertStep(q("06:15", early), none)).toEqual({ tell: null, next: { said: "done", landMs: at("06:05") } })
  })

  it("says it again only when it is a quarter of an hour later still", () => {
    const told: AlertState = { said: "late", landMs: at("06:52") }
    expect(alertStep(q("06:30", tr119({ estimatedArrival: iso("07:00") })), told).tell).toBeNull()
    expect(alertStep(q("06:30", tr119({ estimatedArrival: iso("07:10") })), told)).toMatchObject({ tell: "late", next: { landMs: at("07:10") } })
  })

  it("does not take no answer for a landing: said after three", () => {
    let s = none
    const tells = [0, 1, 2, 3].map(() => {
      const step = alertStep(q("06:15", null), s)
      s = step.next
      return step.tell
    })
    expect(tells).toEqual([null, null, "unknown", null])
    expect(alertStep(q("06:35", tr119()), s).tell).toBe("late")
    expect(alertStep(q("06:55", down), s).tell).toBe("landed")
  })

  it("waits, away from home, until it is late: it is due about when the crew report", () => {
    const tr134 = tr119({ flightNumber: "TR134", destination: { icao: "ZLXY", iata: "XIY", name: "" }, scheduledArrival: iso("06:50") })
    const away = q("06:15", tr134, { dep: { icao: "ZLXY", iata: "XIY" } })
    expect(alertLineMs(away)).toBe(at("06:54"))
    expect(alertStep(away, none).tell).toBeNull()
    expect(alertStep({ ...away, nowMs: at("06:55") }, none).tell).toBe("late")
  })

  it("says where it is when it is not on its way here", () => {
    const x = q("06:15", tr119({ status: "landed", destination: { icao: "WMSA", iata: "SZB", name: "" }, actualArrival: iso("05:06"), arrival: iso("05:06") }))
    const elsewhere = { ...x, inbound: { ...x.inbound!, standing: "away" as const } }
    expect(alertStep(elsewhere, none).tell).toBe("late")
    expect(words("late", elsewhere)).toEqual({ title: "TR982 · aircraft not here", body: "9V-TRU is at WMSA." })
  })

  it("says so where the schedule can still be made, and where it has not left", () => {
    const x = q("06:15", tr119({ estimatedArrival: iso("06:25") }))
    expect(words("late", x).body).toBe("TR119 lands about 0625Z. Ready about 0710Z. In time for 0800Z.")
    const parked = tr119({ status: "scheduled", actualDeparture: null, estimatedArrival: null, arrival: iso("08:35") })
    expect(words("late", q("06:15", parked)).body).toBe("TR119 has not left, lands about 0829Z. Ready about 0914Z. Out about 0954Z, 1:54 late.")
  })
})
