import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import type { Fr24Flight } from "@/lib/fr24/types"
import { lastIntoGate, nextFromGate } from "../gate-turn"

/** Changi's boards as they stood about 0540Z on 27 Dec 2026, an hour and a half after TR537 parked at D32. */
const raw = JSON.parse(readFileSync(path.join(__dirname, "fixtures/changi-boards-2026-12-27.json"), "utf8"))
const flight = (r: unknown[]) => {
  const [flightNumber, status, registration, typecode, o, d, scheduledDeparture, estimatedDeparture, actualDeparture, scheduledArrival, estimatedArrival, actualArrival] = r as string[]
  const end = (e: unknown) => ({ iata: (e as string[])[0], gate: (e as string[])[1] })
  return { flightNumber, status, registration, typecode, origin: end(o), destination: end(d), scheduledDeparture, estimatedDeparture, actualDeparture, scheduledArrival, estimatedArrival, actualArrival } as unknown as Fr24Flight
}
const departures: Fr24Flight[] = raw.departures.map(flight)
const arrivals: Fr24Flight[] = raw.arrivals.map(flight)
const at = (hhmm: string) => Date.parse(`2026-12-27T${hhmm}:00Z`)
const arrival = (n: string) => arrivals.find((f) => f.flightNumber === n)!
const after = (n: string, over: Partial<Parameters<typeof nextFromGate>[2]> = {}, deps = departures, arrs = arrivals) => {
  const f = arrival(n)
  const down = f.actualArrival ?? f.estimatedArrival ?? f.scheduledArrival!
  return nextFromGate(deps, arrs, { flightNumber: n, gate: f.destination!.gate, typecode: f.typecode, arriveMs: Date.parse(down), landed: !!f.actualArrival, ...over })?.flightNumber ?? null
}

describe("the flight next off the gate ours arrives at", () => {
  it("TR698 takes 9V-NCE after TR537, which no list said", () => {
    expect(after("TR537")).toBe("TR698")
  })

  it("names the flight that did go on the same aeroplane, wherever it has left", () => {
    // [in, out] of the ones the boards already carry a registration for.
    for (const [came, went] of [["TR431", "TR308"], ["TR641", "TR420"], ["TR427", "TR552"], ["TR451", "TR414"]]) {
      expect(after(came)).toBe(went)
      const out = departures.find((f) => f.flightNumber === went)!
      if (out.registration) expect(out.registration).toBe(arrival(came).registration)
    }
  })

  it("still in the air: named from its gate, but not on a turn too short to be one", () => {
    expect(after("TR281")).toBe("TR476")
    expect(after("TR537", { landed: false, arriveMs: at("05:20") })).toBeNull()
    // Parked there, it is ours whatever the turn.
    expect(after("TR537", { landed: true, arriveMs: at("05:20") })).toBe("TR698")
  })

  it("a day-ahead row writes the type as 32Q: the same aeroplane", () => {
    expect(after("TR537", { typecode: "32Q" })).toBe("TR698")
  })

  it("says nothing where there is doubt", () => {
    const with_ = (n: string, over: Partial<Fr24Flight>) => departures.map((f) => (f.flightNumber === n ? { ...f, ...over } : f))
    expect(after("TR537", { gate: "" })).toBeNull()
    expect(after("TR537", { gate: "Z99" })).toBeNull()
    expect(after("TR537", {}, with_("TR698", { typecode: "A320" }))).toBeNull()
    expect(after("TR537", {}, with_("TR698", { flightNumber: "SQ698" }))).toBeNull()
    expect(after("TR537", {}, with_("TR698", { status: "Cancelled" }))).toBeNull()
    expect(after("TR537", {}, with_("TR698", { scheduledDeparture: "2026-12-27T11:00:00Z", estimatedDeparture: null }))).toBeNull()
    // Another aeroplane onto D32 in between: the flight is that one's.
    const other = { ...arrival("TR431"), flightNumber: "TR999", destination: arrival("TR537").destination, actualArrival: "2026-12-27T04:50:00Z" }
    expect(after("TR537", {}, departures, [...arrivals, other])).toBeNull()
  })
})

describe("the aeroplane at the gate ours leaves from", () => {
  const into = (n: string, over: Partial<Parameters<typeof lastIntoGate>[1]> = {}) => {
    const f = departures.find((x) => x.flightNumber === n)!
    return lastIntoGate(arrivals, { flightNumber: n, gate: f.origin!.gate, typecode: f.typecode, departMs: Date.parse(f.scheduledDeparture!), ...over })
  }
  it("is the last one onto it", () => {
    expect(into("TR698")).toMatchObject({ flightNumber: "TR537", registration: "9V-NCE" })
    expect(into("TR308")).toMatchObject({ flightNumber: "TR431", registration: "9V-TRT" })
    expect(into("TR442")).toMatchObject({ flightNumber: "TR533", registration: "9V-NCJ" })
  })
  it("is not another type, another airline's, or one gone hours ago", () => {
    expect(into("TR698", { typecode: "A320" })).toBeNull()
    expect(into("TR698", { flightNumber: "SQ698" })).toBeNull()
    expect(into("TR698", { departMs: at("12:00") })).toBeNull()
    expect(into("TR698", { gate: "" })).toBeNull()
  })
})
