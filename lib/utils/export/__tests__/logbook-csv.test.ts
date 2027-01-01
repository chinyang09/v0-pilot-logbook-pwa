import { describe, expect, it } from "vitest"
import { csvCell, logbookCsv, logbookCsvName, logbookCsvRows } from "../logbook-csv"
import type { FlightLog } from "@/types/entities/flight.types"

const flight = (o: Partial<FlightLog>): FlightLog =>
  ({
    id: "x",
    date: "2026-12-01",
    flightNumber: "TR602",
    aircraftReg: "9V-NCA",
    aircraftType: "A20N",
    departureIcao: "WSSS",
    departureIata: "SIN",
    arrivalIcao: "WIII",
    arrivalIata: "CGK",
    outTime: "02:05",
    offTime: "02:15",
    onTime: "03:55",
    inTime: "04:00",
    blockTime: "01:55",
    flightTime: "01:40",
    nightTime: "00:00",
    picTime: "00:00",
    sicTime: "01:55",
    picusTime: "00:00",
    dualTime: "00:00",
    instructorTime: "00:00",
    multiPilotTime: "01:55",
    soloTime: "00:00",
    ifrTime: "01:55",
    actualInstrumentTime: "00:00",
    simulatedInstrumentTime: "00:00",
    crossCountryTime: "00:00",
    dayTakeoffs: 1,
    dayLandings: 1,
    nightTakeoffs: 0,
    nightLandings: 0,
    autolands: 0,
    holds: 0,
    approaches: [],
    pilotFlying: true,
    pilotRole: "SIC",
    picName: "Tan Wei Ming",
    sicName: "Self",
    additionalCrew: [],
    remarks: "",
    entryType: "flight",
    isSimulator: false,
    ...o,
  }) as FlightLog

describe("csvCell", () => {
  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell("a,b")).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell("two\nlines")).toBe('"two\nlines"')
  })
  it("keeps a formula as text, a number as a number", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)")
    expect(csvCell("@cmd")).toBe("'@cmd")
    expect(csvCell("-5")).toBe("-5")
    expect(csvCell(null)).toBe("")
    expect(csvCell(true)).toBe("Yes")
  })
})

describe("logbookCsvRows", () => {
  it("names the hours the way the pilot's rules name them", () => {
    const [caas] = logbookCsvRows([], "CAAS")
    const [faa] = logbookCsvRows([], "FAA")
    expect(caas).toContain("P1")
    expect(caas).toContain("P2")
    expect(faa).toContain("PIC")
    expect(faa).toContain("SIC")
  })
  it("runs oldest first and leaves binned entries out", () => {
    const rows = logbookCsvRows(
      [
        flight({ id: "b", date: "2026-12-03", flightNumber: "TR604" }),
        flight({ id: "a", date: "2026-12-01", flightNumber: "TR602" }),
        flight({ id: "z", date: "2026-12-02", flightNumber: "TR999", deletedAt: 5 }),
      ],
      "CAAS",
    )
    expect(rows.slice(1).map((r) => r[2])).toEqual(["TR602", "TR604"])
  })
  it("is the logbook, not the roster: a flight never flown is not an entry", () => {
    const rows = logbookCsvRows(
      [
        flight({ id: "ahead", flightNumber: "TR536", outTime: "", offTime: "", onTime: "", inTime: "", blockTime: "00:00" }),
        flight({ id: "open", flightNumber: "TR537", inTime: "", blockTime: "00:00" }),
        flight({ id: "paper", flightNumber: "TR1", outTime: "", offTime: "", onTime: "", inTime: "" }),
        flight({ id: "sim", flightNumber: "", entryType: "simulator", isSimulator: true, outTime: "", inTime: "", blockTime: "00:00", simulatedInstrumentTime: "04:00" }),
      ],
      "CAAS",
    )
    expect(rows.slice(1).map((r) => r[1] + r[2]).sort()).toEqual(["FlightTR1", "Simulator"])
  })
  it("writes the stored figures: a zero hour is blank, PF and the seat as named", () => {
    const [header, row] = logbookCsvRows([flight({})], "CAAS")
    const at = (name: string) => row[header.indexOf(name)]
    expect(at("Block")).toBe("01:55")
    expect(at("P2")).toBe("01:55")
    expect(at("P1")).toBe("")
    expect(at("Pilot Flying")).toBe("PF")
    expect(at("Role")).toBe("P2")
    expect(at("Out (UTC)")).toBe("02:05")
  })
  it("says where a diverted flight was going, beside where it landed", () => {
    const [header, row] = logbookCsvRows([flight({ arrivalIcao: "WMKK", diversion: { icao: "WSSS", iata: "SIN", timezone: 8, at: 1 } })], "CAAS")
    expect([row[header.indexOf("To")], row[header.indexOf("Planned To")]]).toEqual(["WMKK", "WSSS"])
  })

  it("a simulator carries no PF or role", () => {
    const [header, row] = logbookCsvRows([flight({ entryType: "simulator", isSimulator: true, blockTime: "00:00", simulatedInstrumentTime: "04:00" })], "CAAS")
    expect(row[header.indexOf("Entry")]).toBe("Simulator")
    expect(row[header.indexOf("Pilot Flying")]).toBe("")
    expect(row[header.indexOf("Block")]).toBe("")
  })

  it("names a session by its code, and says a signature is over other figures", () => {
    const cell = (o: Partial<FlightLog>, head: string) => {
      const [header, row] = logbookCsvRows([flight(o)], "CAAS")
      return row[header.indexOf(head)]
    }
    expect(cell({ entryType: "simulator", isSimulator: true, flightNumber: "", simSessionCode: "OPC" }, "Flight")).toBe("OPC")
    const signature = (outTime: string) => ({ strokes: [], capturedAt: 1, certified: { outTime, inTime: "04:00" } }) as never
    expect(cell({ signature: signature("02:05") }, "Signed")).toBe("Yes")
    expect(cell({ signature: signature("01:05") }, "Signed")).toBe("Yes, changed since")
  })
})

describe("logbookCsv", () => {
  it("starts with a BOM and ends each line in CRLF", () => {
    const csv = logbookCsv([flight({ remarks: "Wx, delayed" })], "CAAS")
    expect(csv.startsWith("﻿Date (UTC),")).toBe(true)
    expect(csv.split("\r\n")).toHaveLength(3)
    expect(csv).toContain('"Wx, delayed"')
  })
  it("names the file for the day", () => {
    expect(logbookCsvName(Date.UTC(2026, 11, 10, 5))).toBe("logbook-2026-12-10.csv")
  })
})
