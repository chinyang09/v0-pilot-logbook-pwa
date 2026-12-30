import { afterEach, describe, expect, it } from "vitest"
import type { FlightLog } from "@/types/entities/flight.types"
import type { ScheduleEntry } from "@/types/entities/roster.types"
import { buildLogbookRows, rowCoversDate } from "../logbook-rows"
import { flightSearchFields, matchesTerms, prepareTerm } from "../logbook-search"
import { sortFlights } from "../flight-sort"
import { shownClock, shownDay, shownHours, storedHours } from "../shown-time"

const TZ = process.env.TZ
const at = (zone: string) => {
  process.env.TZ = zone
}
afterEach(() => {
  process.env.TZ = TZ
})

const local = { useZuluTime: false, clockSeparator: "none" as const }

describe("a stored time and its day, on the pilot's clock", () => {
  // TR982 of 30 Dec, off blocks 2235Z: 0635 on the 31st in Singapore.
  const early = { date: "2026-12-30", outTime: "22:35", inTime: "02:41" }

  it("is UTC on Zulu, wherever the phone is", () => {
    at("Asia/Singapore")
    expect(shownDay(early, true)).toBe("2026-12-30")
    expect(shownClock(early.date, early.outTime, { useZuluTime: true, clockSeparator: "none" })).toBe("2235Z")
  })

  it("moves the day with the time off Zulu, over New Year too", () => {
    at("Asia/Singapore")
    expect(shownDay(early, false)).toBe("2026-12-31")
    expect(shownClock(early.date, early.outTime, local)).toBe("0635")
    expect(shownClock(early.date, early.inTime, local, early.outTime)).toBe("1041")
    expect(shownDay({ date: "2026-12-31", scheduledOut: "23:55" }, false)).toBe("2027-01-01")
    at("America/New_York")
    expect(shownDay({ date: "2026-12-31", outTime: "02:10" }, false)).toBe("2026-12-30")
  })

  it("follows the 12-hour clock, and keeps the date where no time says otherwise", () => {
    at("Asia/Singapore")
    expect(shownClock(early.date, early.outTime, { useZuluTime: false, timeFormat: "12h" })).toBe("06:35 AM")
    expect(shownDay({ date: "2026-12-30" }, false)).toBe("2026-12-30")
    expect(shownDay({ date: "2026-12-30", outTime: "" , scheduledOut: "" }, false)).toBe("2026-12-30")
    expect(shownClock(early.date, "", local)).toBe("")
    expect(shownClock("", "07:05", local)).toBe("0705")
  })

  it("reads each end by its own side of a clock change", () => {
    at("Europe/London")
    // 25 Oct 2026: summer time ends at 0100Z.
    expect(shownClock("2026-10-24", "23:30", local)).toBe("0030")
    expect(shownClock("2026-10-24", "03:30", local, "23:30")).toBe("0330")
  })
})

describe("the logbook's rows by the day their cards show", () => {
  const flight = (id: string, date: string, out: string) => ({ id, date, outTime: out, departureIcao: "WSSS" }) as FlightLog
  const duty = (id: string, date: string, report?: string, dutyType = "standby") =>
    ({ id, date, reportTime: report, dutyType, dutyCode: id, sectors: [], crew: [], timeReference: "UTC", importedAt: 0 }) as unknown as ScheduleEntry
  const flights = sortFlights([flight("a", "2026-12-29", "22:30"), flight("b", "2026-12-30", "04:00"), flight("c", "2026-12-30", "22:35")])

  it("puts a duty where its day and time fall, never out of order with what is printed", () => {
    at("Asia/Singapore")
    const rows = buildLogbookRows(flights, [duty("SBY", "2026-12-30", "23:00"), duty("LOFF", "2026-12-30", undefined, "off")], false)
    expect(rows.map((r) => [r.key, r.date])).toEqual([
      ["duty:SBY", "2026-12-31"],
      ["c", "2026-12-31"],
      ["b", "2026-12-30"],
      ["a", "2026-12-30"],
      ["duty:LOFF", "2026-12-30"],
    ])
    const days = rows.map((r) => r.date)
    expect(days).toEqual([...days].sort().reverse())
    // The calendar's 31 Dec lands on it.
    expect(rows.find((r) => rowCoversDate(r, "2026-12-31"))?.key).toBe("duty:SBY")
  })

  it("is found by the day it shows", () => {
    at("Asia/Singapore")
    const fields = flightSearchFields(flights[0], { dayOf: (f) => shownDay(f, false) })
    expect(matchesTerms(fields, [prepareTerm("31 Dec")])).toBe(true)
    expect(matchesTerms(fields, [prepareTerm("30 Dec")])).toBe(false)
  })
})

describe("a duty edited on the pilot's own clock", () => {
  // The company's SBYC, 0600L to 1800L on the 30th.
  const kept = { from: "2026-12-29", to: "2026-12-29", start: "22:00", end: "10:00" }

  it("is edited as its card shows it, and stored as it was", () => {
    at("Asia/Singapore")
    const seen = shownHours(kept, false)
    expect(seen).toEqual({ from: "2026-12-30", to: "2026-12-30", start: "06:00", end: "18:00" })
    expect(storedHours(seen, false)).toEqual(kept)
    expect(shownHours(kept, true)).toBe(kept)
  })

  it("stores what is typed, past midnight and over several days", () => {
    at("Asia/Singapore")
    expect(storedHours({ from: "2027-01-01", to: "2027-01-03", start: "07:00", end: "19:00" }, false)).toEqual({ from: "2026-12-31", to: "2027-01-02", start: "23:00", end: "11:00" })
    expect(storedHours({ from: "2026-12-30", to: "2026-12-30", start: "20:00", end: "08:00" }, false)).toEqual({ from: "2026-12-30", to: "2026-12-30", start: "12:00", end: "00:00" })
  })

  it("leaves a day with no hours, or half typed, alone", () => {
    at("Asia/Singapore")
    const day = { from: "2026-12-30", to: "2026-12-31", start: "", end: "" }
    expect(shownHours(day, false)).toEqual(day)
    expect(storedHours(day, false)).toEqual(day)
    expect(storedHours({ ...day, start: "06:00" }, false)).toEqual({ from: "2026-12-29", to: "2026-12-30", start: "22:00", end: "" })
  })

  it("comes back the same in every zone, whatever the hours", () => {
    for (const zone of ["Asia/Singapore", "Asia/Kolkata", "America/New_York", "Pacific/Auckland", "UTC"]) {
      at(zone)
      for (const start of ["00:00", "05:30", "15:59", "16:00", "23:45"]) for (const end of ["00:15", "09:00", "23:59"]) {
        const h = { from: "2026-12-31", to: "2026-12-31", start, end }
        expect(storedHours(shownHours(h, false), false), `${zone} ${start}-${end}`).toEqual(h)
      }
    }
  })
})
