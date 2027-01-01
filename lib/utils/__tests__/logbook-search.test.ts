import { describe, expect, it } from "vitest"
import { findEntries, flightSearchFields, matchesTerms, prepareTerm, searchMinutes, squashFields } from "../logbook-search"
import type { FlightLog } from "@/types/entities/flight.types"

const flight = {
  id: "f1",
  date: "2026-11-07",
  flightNumber: "TR0288",
  aircraftReg: "9V-NCA",
  aircraftType: "A20N",
  departureIcao: "WSSS",
  arrivalIcao: "WICA",
  departureIata: "SIN",
  arrivalIata: "KNO",
  picName: "Tan Wei Ming",
  sicName: "Self",
  remarks: "Gusty crosswind",
  additionalCrew: [{ name: "Lee Ah Kow", role: "Relief Pilot" }],
} as unknown as FlightLog

const fields = flightSearchFields(flight)
const finds = (...terms: string[]) => matchesTerms(fields, terms.map(prepareTerm))

describe("logbook search", () => {
  it("ignores case, spacing and dashes in a registration", () => {
    expect(finds("9vnca")).toBe(true)
    expect(finds("9V NCA")).toBe(true)
    expect(finds("9v-nca")).toBe(true)
    expect(finds("NCA")).toBe(true)
  })

  it("matches a flight number however it is written", () => {
    expect(finds("TR288")).toBe(true)
    expect(finds("tr 288")).toBe(true)
    expect(finds("TR0288")).toBe(true)
    expect(finds("288")).toBe(true)
    expect(finds("289")).toBe(false)
  })

  it("matches a route as one term, in either code", () => {
    expect(finds("WSSS-WICA")).toBe(true)
    expect(finds("wsss wica")).toBe(true)
    expect(finds("SIN-KNO")).toBe(true)
    expect(finds("WICA-WSSS")).toBe(true) // both airports appear, in any order
    expect(finds("WSSS-VTBS")).toBe(false)
  })

  it("matches dates the way a pilot writes them", () => {
    expect(finds("7 Nov")).toBe(true)
    expect(finds("07 nov 26")).toBe(true)
    expect(finds("2026-11-07")).toBe(true)
    expect(finds("nov 2026")).toBe(true)
    expect(finds("8 Nov")).toBe(false)
  })

  it("finds crew by any part of a name, in any order", () => {
    expect(finds("wei ming")).toBe(true)
    expect(finds("ming tan")).toBe(true)
    expect(finds("ah kow")).toBe(true)
  })

  it("ANDs chips together", () => {
    expect(finds("288", "wsss")).toBe(true)
    expect(finds("288", "vtbs")).toBe(false)
  })

  it("searches remarks and the type", () => {
    expect(finds("crosswind")).toBe(true)
    expect(finds("a20n")).toBe(true)
  })

  it("ignores a term with nothing searchable in it", () => {
    expect(finds("-")).toBe(true)
  })

  it("squashes duty fields the same way", () => {
    const duty = squashFields(["SBY-1", "Home Standby", "standby", "2026-11-20"])
    expect(matchesTerms(duty, [prepareTerm("sby1")])).toBe(true)
    expect(matchesTerms(duty, [prepareTerm("home standby")])).toBe(true)
  })
})

describe("asked the way a pilot asks", () => {
  const flown = {
    ...flight,
    outTime: "01:00",
    inTime: "02:25",
    blockTime: "01:25",
    pilotFlying: true,
    pilotRole: "PICUS",
    picId: "c1",
    picName: "Muhammad Amirul Hafi",
    departureIcao: "WSSS",
    arrivalIcao: "WADD",
    approaches: [{ id: "a", type: "ILS", category: "precision", runway: "20R" }],
    remarks: "[TO/LDG decision recorded] 2026-06-16",
  } as unknown as FlightLog
  const known = {
    placesOf: (icao: string) => (icao === "WADD" ? ["Ngurah Rai (Bali)", "Denpasar-Bali Island", "Bali", "Indonesia"] : ["Singapore Changi", "Singapore", null, "Singapore"]),
    cardNameOf: (id: string | undefined) => (id === "c1" ? "Muhammad Amirul Hafizuddin" : null),
  }
  const f = flightSearchFields(flown, known)
  const finds = (t: string) => matchesTerms(f, [prepareTerm(t)])

  it("by place, but not by three letters inside one", () => {
    for (const t of ["Bali", "indonesia", "denpasar", "bali nca", "Bali Nov 2026"]) expect(finds(t), t).toBe(true)
    expect(finds("ali")).toBe(false)
    expect(finds("Kuala Lumpur")).toBe(false)
  })

  it("by approach and runway", () => {
    for (const t of ["ILS", "ils 20R", "ILS 20R WADD"]) expect(finds(t), t).toBe(true)
    for (const t of ["RNP", "ILS 20", "ILS 02L"]) expect(finds(t), t).toBe(false)
  })

  it("by what is still to do, and who flew it", () => {
    expect(finds("unsigned")).toBe(true)
    expect(finds("signed")).toBe(false)
    expect(finds("PF")).toBe(true)
    expect(finds("PM")).toBe(false)
    expect(finds("unsigned PICUS")).toBe(true)
    // A flight still to fly is neither signed nor waiting to be.
    const ahead = flightSearchFields({ ...flown, outTime: "", inTime: "", blockTime: "00:00" } as FlightLog)
    expect(matchesTerms(ahead, [prepareTerm("unsigned")])).toBe(false)
  })

  it("a past sector with no times, by \"not logged\"", () => {
    const gap = flightSearchFields({ ...flown, outTime: "", inTime: "", blockTime: "00:00" } as FlightLog, { todayUtc: "2027-06-01" })
    for (const t of ["not logged", "unlogged"]) expect(matchesTerms(gap, [prepareTerm(t)]), t).toBe(true)
    expect(finds("not logged")).toBe(false)
  })

  it("by a crew card's name, where the flight's is cut short", () => {
    expect(finds("Muhammad Amirul Hafizuddin")).toBe(true)
  })

  it("not by the app's own bookkeeping", () => {
    expect(finds("decision recorded")).toBe(false)
  })

  it("and what they come to", () => {
    const ahead = { ...flown, outTime: "", inTime: "", blockTime: "00:00" } as FlightLog
    const sim = { entryType: "simulator", simulatedInstrumentTime: "04:00" } as unknown as FlightLog
    expect(searchMinutes([flown, flown, ahead, sim])).toBe(170)
    expect(searchMinutes([sim, sim])).toBe(480)
    expect(searchMinutes([ahead])).toBe(0)
  })
})

describe("what a search finds", () => {
  const entry = (o: Partial<FlightLog>) => ({ ...flight, additionalCrew: [], remarks: "", ...o }) as FlightLog
  const list = [
    entry({ id: "ng", picName: "Ng", date: "2026-11-07" }),
    entry({ id: "teng", picName: "Teng Wai Mun", date: "2026-11-27", flightNumber: "TR2880" }),
    entry({ id: "tham", picName: "Tham Meiting", date: "2026-10-17" }),
  ]
  const index = list.map((f) => flightSearchFields(f))
  const ids = (t: string) => findEntries(list, index, [prepareTerm(t)]).map((f) => f.id)

  it("the ones that ARE it, before the ones that contain it", () => {
    expect(ids("Ng")).toEqual(["ng"])
    expect(ids("288")).toEqual(["ng", "tham"])
    expect(ids("eng")).toEqual(["teng"])
    expect(ids("TR28")).toEqual(["ng", "teng", "tham"])
  })

  it("a day of the month is that day, not one that ends in it", () => {
    expect(ids("7 Nov")).toEqual(["ng"])
    expect(ids("07 Nov 26")).toEqual(["ng"])
    expect(ids("17 Nov")).toEqual([])
    expect(ids("Nov 2026")).toEqual(["ng", "teng"])
  })
})
