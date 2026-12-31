import { describe, expect, it } from "vitest"

import { aircraftTypeResolver, engineResolver, ninetyDayRecency, type ReferenceTypeInfo } from "../dashboard-aggregate"
import { experienceOf } from "../experience"
import type { FlightLog } from "@/types/entities/flight.types"
import type { Aircraft } from "@/types/entities/aircraft.types"

/**
 * The dashboard's aircraft-attributed numbers — the SE/ME/Jet split and the
 * "Top types" list — are joins from a flight onto an aircraft record. Both of
 * the keys in that join used to be raw strings, and both are written by several
 * producers that don't agree on spelling, so the join missed and the totals
 * didn't reconcile against the flight ring beside them.
 */

function flight(over: Partial<FlightLog>): FlightLog {
  return {
    id: over.id ?? Math.random().toString(36).slice(2),
    date: "2026-08-10",
    outTime: "01:00",
    inTime: "03:00",
    blockTime: "02:00",
    flightTime: "02:00",
    ...over,
  } as FlightLog
}

function aircraft(over: Partial<Aircraft>): Aircraft {
  return {
    id: over.registration ?? "ac",
    registration: "",
    type: "",
    typeDesignator: "",
    model: "",
    category: "Airplane",
    engineType: "JET",
    isComplex: false,
    isHighPerformance: false,
    createdAt: 0,
    syncStatus: "synced",
    ...over,
  } as Aircraft
}

const RANGE = { fromIso: "2026-08-01", toIso: "2026-08-31" }

/** The Summary's figures for a period, as the page reads them. */
function summarise({ flights, aircraft, referenceTypes, fromIso, toIso }: { flights: FlightLog[]; aircraft: Aircraft[]; referenceTypes?: Map<string, ReferenceTypeInfo>; fromIso: string; toIso: string }) {
  const e = experienceOf(flights, [], toIso, aircraftTypeResolver(aircraft, referenceTypes), { engineOf: engineResolver(aircraft, referenceTypes), from: fromIso, to: toIso })
  return {
    block: e.period.hours.block,
    topTypes: e.types.map((t) => ({ type: t.type, minutes: t.periodBlock })),
    jet: e.engines.find((x) => x.engine === "jet")?.period ?? 0,
  }
}

describe("the Summary — aircraft join", () => {
  it("merges a carrier type code into its ICAO designator instead of listing both", () => {
    // The same physical fleet, recorded two ways: one aircraft record kept the
    // eCrew carrier code for the A320neo ("32N"), the other the ICAO designator
    // ("A20N"). Unnormalized these were two rows, so the type breakdown named a
    // "32N" the pilot has never logged and its hours went missing from A20N.
    const result = summarise({
      flights: [
        flight({ id: "a", aircraftReg: "9V-TNA" }),
        flight({ id: "b", aircraftReg: "9V-TNB" }),
      ],
      aircraft: [
        aircraft({ registration: "9V-TNA", type: "32N" }),
        aircraft({ registration: "9V-TNB", typeDesignator: "A20N" }),
      ],
      ...RANGE,
    })

    expect(result.topTypes).toEqual([{ type: "A20N", minutes: 240 }])
    expect(result.topTypes.map((t) => t.type)).not.toContain("32N")
  })

  it("leaves an unmapped type as its own row", () => {
    const result = summarise({
      flights: [flight({ aircraftReg: "9V-SKU" })],
      aircraft: [aircraft({ registration: "9V-SKU", typeDesignator: "A388" })],
      ...RANGE,
    })

    expect(result.topTypes).toEqual([{ type: "A388", minutes: 120 }])
  })

  it("matches a dashless flight registration to a dashed aircraft record", () => {
    // A LogTen migration or an OCR read stores "9VNCE"; the aircraft record
    // says "9V-NCE". An exact-string join missed, and the flight then counted
    // toward the flight ring while contributing nothing to the engine split —
    // which is why Jet read lower than the total flight hours beside it.
    const result = summarise({
      flights: [flight({ aircraftReg: "9VNCE" })],
      aircraft: [
        aircraft({ registration: "9V-NCE", typeDesignator: "A21N", engineType: "JET" }),
      ],
      ...RANGE,
    })

    expect(result.jet).toBe(120)
    expect(result.jet).toBe(result.block)
    expect(result.topTypes).toEqual([{ type: "A21N", minutes: 120 }])
  })

  it("attributes every flown minute to an engine class when the fleet resolves", () => {
    const result = summarise({
      flights: [
        flight({ id: "a", aircraftReg: "9V-TNA" }),
        flight({ id: "b", aircraftReg: "9vtnb" }),
        flight({ id: "c", aircraftReg: "9V TNA" }),
      ],
      aircraft: [
        aircraft({ registration: "9V-TNA", engineType: "JET" }),
        aircraft({ registration: "9V-TNB", engineType: "JET" }),
      ],
      ...RANGE,
    })

    expect(result.block).toBe(360)
    expect(result.jet).toBe(360)
  })

  it("types a tail from the reference database when the pilot never added it by hand", () => {
    // `userDb.aircraft` holds only aircraft the pilot created; the reference
    // database tags every registration the app has resolved. Without the second
    // lookup this flight counted toward the total and produced no type row,
    // so the breakdown came up short against the ring above it.
    const result = summarise({
      flights: [flight({ aircraftReg: "9V-TNC" })],
      aircraft: [],
      referenceTypes: new Map([
        ["9VTNC", { typecode: "A20N", shortDescription: "L2J" }],
      ]),
      ...RANGE,
    })

    expect(result.topTypes).toEqual([{ type: "A20N", minutes: 120 }])
    expect(result.jet).toBe(120)
  })

  it("prefers the pilot's own ICAO designator over the reference typecode", () => {
    const result = summarise({
      flights: [flight({ aircraftReg: "9V-TNC" })],
      aircraft: [aircraft({ registration: "9V-TNC", typeDesignator: "A21N" })],
      referenceTypes: new Map([["9VTNC", { typecode: "A20N" }]]),
      ...RANGE,
    })

    expect(result.topTypes).toEqual([{ type: "A21N", minutes: 120 }])
  })

  it("prefers the reference typecode over a loose free-text type", () => {
    // `type` and `flight.aircraftType` are free text that can still hold a
    // carrier code; the reference table is an ICAO designator by construction.
    const result = summarise({
      flights: [flight({ aircraftReg: "9V-TNC", aircraftType: "32N" })],
      aircraft: [aircraft({ registration: "9V-TNC", type: "320neo" })],
      referenceTypes: new Map([["9VTNC", { typecode: "A20N" }]]),
      ...RANGE,
    })

    expect(result.topTypes).toEqual([{ type: "A20N", minutes: 120 }])
  })
})

describe("the Summary — block time is the one clock", () => {
  // The hero ring, the day/night tiles and the per-flight list are all block
  // time (chocks-off to chocks-on), which is what an airline logbook records.
  // The aircraft breakdowns used to accumulate FLIGHT time (off→on, i.e. block
  // minus taxi), so the engine split read lower than the total directly above
  // it and the type rows could never sum to it.
  const taxiing = [
    flight({ id: "a", aircraftReg: "9V-TNA", blockTime: "02:00", flightTime: "01:40" }),
    flight({ id: "b", aircraftReg: "9V-TNA", blockTime: "03:00", flightTime: "02:30" }),
  ]
  const fleet = [aircraft({ registration: "9V-TNA", typeDesignator: "A20N", engineType: "JET" })]

  it("attributes type hours in block time, not flight time", () => {
    const result = summarise({ flights: taxiing, aircraft: fleet, ...RANGE })

    expect(result.block).toBe(300)
    expect(result.topTypes).toEqual([{ type: "A20N", minutes: 300 }])
  })

  it("attributes engine hours in block time", () => {
    const result = summarise({ flights: taxiing, aircraft: fleet, ...RANGE })

    expect(result.jet).toBe(300)
  })

  it("reconciles the type breakdown against the headline total", () => {
    // The whole complaint, stated as an invariant: with every tail resolved,
    // the type rows sum to exactly the number in the ring.
    const result = summarise({
      flights: [
        flight({ id: "a", aircraftReg: "9V-TNA", blockTime: "02:00", flightTime: "01:40" }),
        flight({ id: "b", aircraftReg: "9V-TNB", blockTime: "03:00", flightTime: "02:30" }),
        flight({ id: "c", aircraftReg: "9V-TNC", blockTime: "01:30", flightTime: "01:10" }),
      ],
      aircraft: [
        aircraft({ registration: "9V-TNA", typeDesignator: "A21N" }),
        aircraft({ registration: "9V-TNB", type: "32N" }),
      ],
      referenceTypes: new Map([["9VTNC", { typecode: "A320" }]]),
      ...RANGE,
    })

    const summed = result.topTypes.reduce((n, t) => n + t.minutes, 0)
    expect(summed).toBe(result.block)
    expect(result.topTypes.map((t) => t.type).sort()).toEqual(["A20N", "A21N", "A320"])
  })
})

describe("90-day recency", () => {
  const NOW = new Date("2026-08-13T00:00:00Z")

  function landing(date: string, count: number): FlightLog {
    return flight({
      id: `${date}-${count}`,
      date,
      dayTakeoffs: count,
      dayLandings: count,
    })
  }

  it("lapses 90 days after the flight supplying the THIRD event, not the newest", () => {
    // The newest flight is not what holds recency up — the third-newest is. A
    // pilot who flew three sectors in May and one yesterday is current until 90
    // days after MAY, and reading the lapse off the most recent flight would
    // promise them another three months they do not have.
    const result = ninetyDayRecency([
      landing("2026-08-12", 1), // 1st
      landing("2026-06-02", 1), // 2nd
      landing("2026-06-01", 1), // 3rd — the binding one
      landing("2026-05-20", 1), // surplus
    ], NOW)

    expect(result.current).toBe(true)
    expect(result.lapseIso).toBe("2026-08-30")
  })

  it("counts every event on a multi-sector day toward the three", () => {
    // One flight can carry several takeoffs. Counting flights rather than
    // events would call this pilot un-current with six landings in the window.
    const result = ninetyDayRecency([landing("2026-08-10", 3)], NOW)

    expect(result.takeoffs).toBe(3)
    expect(result.current).toBe(true)
    expect(result.lapseIso).toBe("2026-11-08")
  })

  it("reports no lapse date when recency is not met", () => {
    const result = ninetyDayRecency([landing("2026-08-10", 2)], NOW)

    expect(result.current).toBe(false)
    expect(result.lapseIso).toBeNull()
  })

  it("ignores events that have already aged out of the window", () => {
    const result = ninetyDayRecency([landing("2026-08-12", 1), landing("2026-01-01", 5)], NOW)

    expect(result.landings).toBe(1)
    expect(result.current).toBe(false)
  })

  it("drops a flight on the day its lapse falls — the window is 90 days, not 91", () => {
    // NOW is 2026-08-13; 2026-05-15 + 90 = 2026-08-13, the first day it no
    // longer counts.
    const result = ninetyDayRecency([landing("2026-05-15", 3), landing("2026-05-16", 0)], NOW)
    expect(result.landings).toBe(0)
    expect(result.current).toBe(false)
  })

  it("takes the EARLIER of the takeoff and landing lapses", () => {
    // A pilot can be current on landings longer than takeoffs (a sector flown
    // as PM lands but does not take off). Recency ends with whichever runs out
    // first, so reporting the later one would overstate it.
    const result = ninetyDayRecency([
      flight({ id: "n", date: "2026-08-12", dayTakeoffs: 1, dayLandings: 3 }),
      flight({ id: "o", date: "2026-06-15", dayTakeoffs: 2, dayLandings: 0 }),
    ], NOW)

    // Landings hit three on 08-12 → lapse 11-10. Takeoffs need 06-15 → 09-13.
    expect(result.lapseIso).toBe("2026-09-13")
  })
})
