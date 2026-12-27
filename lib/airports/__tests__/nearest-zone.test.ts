import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { nearestZone } from "../nearest-zone"

const rows = Object.values(
  JSON.parse(readFileSync(join(process.cwd(), "public/airports.min.json"), "utf8")) as Record<string, { icao: string; lat: number; lon: number; tz: string }>,
)

const at = (lat: number, lon: number, without = "") => {
  const near = nearestZone({ lat, lon })
  for (const a of rows) if (a.icao !== without) near.add({ latitude: a.lat, longitude: a.lon, tz: a.tz })
  return near.zone()
}

describe("the timezone at a position, off the airports on the device", () => {
  it("is right for an airport the device has never heard of", () => {
    for (const [icao, zone] of [["ZLXY", "Asia/Shanghai"], ["WSSS", "Asia/Singapore"], ["VVTS", "Asia/Ho_Chi_Minh"], ["VOCB", "Asia/Kolkata"], ["YPPH", "Australia/Perth"]]) {
      const a = rows.find((r) => r.icao === icao)!
      expect([icao, at(a.lat, a.lon, icao)]).toEqual([icao, zone])
    }
  })

  it("reads across the date line, and says nothing in mid-ocean", () => {
    // Taveuni, a degree east of the line, with Fiji's others to the west of it.
    expect(at(-16.7, -179.9)).toBe("Pacific/Fiji")
    expect(at(-45, -120)).toBeNull()
  })
})
