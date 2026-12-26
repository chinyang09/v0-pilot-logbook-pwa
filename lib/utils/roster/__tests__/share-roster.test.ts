import { describe, expect, it } from "vitest"
import { rosterShareText, whereTo } from "../share-roster"
import type { FlightLog } from "@/types/entities/flight.types"
import type { ScheduleEntry } from "@/types/entities/roster.types"

const NAMES: Record<string, string> = { WMKP: "Penang", WIII: "Jakarta", VVTS: "Ho Chi Minh City", WSSS: "Singapore" }
const placeOf = (c: string) => NAMES[c] ?? c
const f = (o: Partial<FlightLog>) => ({ id: Math.random().toString(), entryType: "flight", outTime: "", inTime: "", picName: "Kao Wen Fei", ...o }) as FlightLog
const e = (o: Partial<ScheduleEntry>) => ({ id: Math.random().toString(), timeReference: "UTC", ...o }) as ScheduleEntry
const clock = (ms: number) => new Date(ms + 8 * 3600_000).toISOString().slice(11, 16)
const share = (flights: FlightLog[], entries: ScheduleEntry[], days = 7, now = "2026-12-24T17:00:00Z") =>
  rosterShareText({ flights, entries, nowMs: Date.parse(now), days, placeOf, timesOn: () => ({ report: 60, debrief: 30 }), clock, zoneName: "Singapore" })

describe("the roster for the people at home", () => {
  const flights = [
    f({ date: "2026-12-25", flightNumber: "TR424", departureIcao: "WSSS", arrivalIcao: "WMKP", scheduledOut: "22:00", scheduledIn: "23:35" }),
    f({ date: "2026-12-26", flightNumber: "TR425", departureIcao: "WMKP", arrivalIcao: "WSSS", scheduledOut: "00:15", scheduledIn: "01:50" }),
    f({ date: "2026-12-28", flightNumber: "TR274", departureIcao: "WSSS", arrivalIcao: "WIII", scheduledOut: "14:00", scheduledIn: "15:50" }),
    f({ date: "2026-12-30", flightNumber: "TR275", departureIcao: "WIII", arrivalIcao: "WSSS", scheduledOut: "15:00", scheduledIn: "16:55" }),
  ]
  const entries = [
    e({ date: "2026-12-25", dutyType: "off", dutyCode: "LOFF" }),
    e({ date: "2026-12-26", dutyType: "standby", dutyCode: "SBYC", reportTime: "22:00", debriefTime: "10:00" }),
  ]

  it("is on home's clock from home's today, the unknown days said to be so", () => {
    // 01:00 on the 25th in Singapore, still the 24th in UTC.
    expect(share(flights, entries)).toBe(
      [
        "My roster, 25 Dec – 31 Dec",
        "Singapore time",
        "",
        "Fri, 25 Dec · Off",
        "",
        "Sat, 26 Dec · Penang and back",
        "TR424, TR425 · report 05:00, back 09:50",
        "",
        "Sun, 27 Dec · On standby",
        "06:00–18:00",
        "",
        "Mon, 28 Dec · To Jakarta, staying over",
        "TR274 · report 21:00, lands 23:50",
        "",
        "Tue, 29 Dec · In Jakarta",
        "",
        "Wed, 30 Dec · Home from Jakarta",
        "TR275 · report 22:00, back 00:55 Thu",
        "",
        "Thu, 31 Dec · Home from 00:55",
      ].join("\n"),
    )
  })
  it("a report moved three hours on, past midnight UTC, moves the day and not the date", () => {
    expect(share([{ ...flights[0], reportTime: "00:00" }, flights[1]], [], 3)).toContain("Sat, 26 Dec · Penang and back\nTR424, TR425 · report 08:00, back 12:50")
  })
  it("a flight that lands away after midnight leaves that whole day away", () => {
    // The owner's Xi'an: in at 00:45 on Tuesday, out at 01:55 on Wednesday.
    const xian = [
      f({ date: "2026-12-28", flightNumber: "TR134", departureIcao: "WSSS", arrivalIcao: "ZLXY", scheduledOut: "11:15", scheduledIn: "16:45" }),
      f({ date: "2026-12-29", flightNumber: "TR135", departureIcao: "ZLXY", arrivalIcao: "WSSS", scheduledOut: "17:55", scheduledIn: "23:50" }),
    ]
    const text = share(xian, [], 4, "2026-12-27T17:00:00Z")
    expect(text).toContain("Tue, 29 Dec · In ZLXY")
    expect(text).toContain("Wed, 30 Dec · Home from ZLXY")
    expect(text).toContain("Thu, 31 Dec · Nothing rostered")
  })
  it("names nobody else, and makes one line of a run of days off", () => {
    const off = ["2026-12-25", "2026-12-26", "2026-12-27"].map((date) => e({ date, dutyType: "leave" }))
    const text = share(flights.slice(2), off, 3)
    expect(text).toContain("Fri, 25 Dec – Sun, 27 Dec · On leave")
    expect(share(flights, entries)).not.toContain("Kao")
  })
  it("on leave from a standby is on leave", () => {
    const text = share([], [
      e({ date: "2026-12-26", dutyType: "standby", dutyCode: "SBYC", reportTime: "22:00", debriefTime: "10:00" }),
      e({ date: "2026-12-27", dutyType: "leave", dutyCode: "PSL" }),
    ], 4)
    expect(text).toContain("Sun, 27 Dec · On leave")
    expect(text).not.toContain("standby")
  })

  it("a working day with nothing planned: an Available Day, and a Backup, which may change until it begins", () => {
    const text = share(
      [f({ date: "2026-12-28", flightNumber: "TR274", departureIcao: "WSSS", arrivalIcao: "WIII", scheduledOut: "02:00", scheduledIn: "03:50" })],
      [
        e({ date: "2026-12-25", dutyType: "backup", dutyCode: "BKUP", dutyDescription: "Backup" }),
        e({ date: "2026-12-26", dutyType: "backup", dutyCode: "BKUP", dutyDescription: "Backup" }),
        e({ date: "2026-12-27", dutyType: "ground", dutyCode: "ADAY", dutyDescription: "Available Day" }),
        e({ date: "2026-12-28", dutyType: "ground", dutyCode: "ADAY", dutyDescription: "Available Day" }),
      ],
      4,
    )
    expect(text).toContain("Fri, 25 Dec · Nothing planned\n\nSat, 26 Dec · Free, may change\n\nSun, 27 Dec · Nothing planned\n\nMon, 28 Dec · To Jakarta")
    expect(text.split("28 Dec")).toHaveLength(3)
  })

  it("a standby called out is the flight it became; a binned duty is not there", () => {
    const text = share(
      [f({ date: "2026-12-27", flightNumber: "TR1", departureIcao: "WSSS", arrivalIcao: "VVTS", scheduledOut: "03:00", scheduledIn: "05:00" })],
      [entries[1], e({ date: "2026-12-27", dutyType: "ground", dutyDescription: "Course", deletedAt: 1, reportTime: "01:00", debriefTime: "02:00" })],
      3,
    )
    expect(text).not.toContain("standby")
    expect(text).not.toContain("Course")
    expect(text).toContain("To Ho Chi Minh City")
  })
})

it("says where a duty goes", () => {
  const go = (...codes: string[]) => whereTo(codes.slice(1).map((to, i) => ({ from: codes[i], to })), placeOf)
  expect(go("WSSS", "WMKP", "WSSS", "WMKP", "WSSS")).toBe("Penang and back, twice")
  expect(go("WSSS", "WMKP", "WSSS", "WIII", "WSSS")).toBe("Penang, Jakarta and back")
  expect(go("WIII", "WMKP")).toBe("Jakarta to Penang")
  expect(go("WSSS", "WSSS")).toBe("A flight from home and back")
})
