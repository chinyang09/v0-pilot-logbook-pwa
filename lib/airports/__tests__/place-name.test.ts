import { describe, expect, it } from "vitest"
import airports from "../../../public/airports.min.json"
import { placeLine, placeName } from "../place-name"

const rows = new Map((Object.values(airports) as { icao: string; city: string; name: string }[]).map((a) => [a.icao, a]))
const place = (icao: string) => placeName(icao, rows.get(icao)?.city, rows.get(icao)?.name)

it("calls a place what a pilot calls it, off the bundled database", () => {
  expect(["ZLXY", "WADD", "RPLC", "VVPQ", "VTSM", "RPMD", "RPVM", "RCKH", "ROAH", "WAMM", "WIDD", "LGSR", "VVTS", "WMKP", "WSSS"].map(place)).toEqual([
    "Xi'an", "Bali", "Clark", "Phu Quoc", "Koh Samui", "Davao", "Cebu", "Kaohsiung", "Okinawa", "Manado", "Batam", "Santorini", "Ho Chi Minh City", "Penang", "Singapore",
  ])
})

it("answers the airport's name, then its code, where no city is known", () => {
  expect(placeName("XXXX", "", "Somewhere Field")).toBe("Somewhere Field")
  expect(placeName("XXXX")).toBe("XXXX")
})

describe("the line under an airport in a list", () => {
  it("names the place and the country, and neither twice nor blank", () => {
    expect(placeLine("WIMM", "Medan-Sumatra Island", "ID")).toBe("Medan, Indonesia")
    expect(placeLine("WSSS", "Singapore", "SG")).toBe("Singapore")
    // Some 2,900 of the bundled airports have no city: ", CH".
    expect(placeLine("LSZS", "", "CH")).toBe("Switzerland")
  })
})
