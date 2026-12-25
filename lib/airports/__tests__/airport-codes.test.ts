import { describe, expect, it } from "vitest"
import { airportCodes, ICAO_CODES } from "../airport-codes"

const TABLE: Record<string, string> = { WSSS: "SIN", WMKP: "PEN", WIII: "CGK", WMKJ: "JHB" }
const asked: string[] = []
const iataOf = (icao: string) => {
  asked.push(icao)
  return TABLE[icao]
}
const iata = airportCodes("iata", iataOf)
const both = airportCodes("both", iataOf)

describe("an airport as Settings › Display › Airport Codes writes it", () => {
  it("one airport, one code or both", () => {
    expect(ICAO_CODES.code("WSSS", "SIN")).toBe("WSSS")
    expect(iata.code("WSSS")).toBe("SIN")
    expect(both.code("WSSS")).toBe("WSSS/SIN")
    expect(both.short("WSSS")).toBe("WSSS")
    // The code the record carries beats the table's: a code can have moved since.
    expect(iata.code("VOVZ", "VTZ")).toBe("VTZ")
    // None known: the one there is.
    expect(iata.code("ZZZZ")).toBe("ZZZZ")
    expect(ICAO_CODES.short("", "DPS")).toBe("DPS")
    expect(iata.code()).toBe("")
  })

  it("a route, one code each", () => {
    expect(iata.route("WSSS-WIII-WSSS")).toBe("SIN–CGK–SIN")
    expect(both.route("WSSS-WIII")).toBe("WSSS–WIII")
    expect(ICAO_CODES.route("WSSS-WIII")).toBe("WSSS–WIII")
  })

  it("a line the app wrote: its routes and the airports it is told of, nothing else", () => {
    expect(iata.text("Cancelled TR438 WSSS–WMKP, TR439")).toBe("Cancelled TR438 SIN–PEN, TR439")
    expect(iata.text("Covers WMKJ with 0:09 of holding first", ["WMKJ"])).toBe("Covers JHB with 0:09 of holding first")
    // A word that only looks like an airport is not one it was told of.
    expect(iata.text("WMKJ TAXI VIA WSSS", ["WMKJ"])).toBe("JHB TAXI VIA WSSS")
    expect(both.text("TR438 WSSS–WMKP")).toBe("TR438 WSSS–WMKP")
  })

  it("asks for no IATA while the pilot reads ICAO", () => {
    asked.length = 0
    const icao = airportCodes("icao", iataOf)
    icao.code("WSSS")
    icao.route("WSSS-WIII")
    icao.text("WSSS–WIII", ["WSSS"])
    expect(asked).toEqual([])
  })
})
