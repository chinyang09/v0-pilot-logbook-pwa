/**
 * The IATA code of an ICAO one, answered at once from what has been read and
 * read from the device's own table when it has not (an alternate, an airport
 * under a NOTAM: nothing in the logbook carries theirs). Codes asked for in
 * one render are read together, by key; whoever shows them hears once.
 */

import { isAirportTableSeeded, onAirportSeedProgress, readAirportsByIcao } from "@/lib/db/stores/reference/airports.store"

/** "" — read, and it has none. */
const known = new Map<string, string>()
const wanted = new Set<string>()
const listeners = new Set<() => void>()
let version = 0
let reading = false

const changed = () => {
  version++
  listeners.forEach((l) => l())
}

async function read() {
  const codes = [...wanted]
  wanted.clear()
  reading = false
  const found = await readAirportsByIcao(codes).catch(() => null)
  if (!found) return
  let news = false
  const missing: string[] = []
  for (const c of codes) {
    const a = found.get(c)
    if (!a && !isAirportTableSeeded()) missing.push(c)
    else {
      known.set(c, a?.iata || "")
      news ||= !!a?.iata
    }
  }
  if (news) changed()
  // A new install is still writing its airports: asked again once it has.
  if (missing.length) {
    const off = onAirportSeedProgress((done) => {
      if (done < 1) return
      off()
      missing.forEach(ask)
    })
  }
}

function ask(icao: string) {
  wanted.add(icao)
  if (reading) return
  reading = true
  setTimeout(() => void read(), 0)
}

export function knownIata(icao: string): string | undefined {
  const hit = known.get(icao)
  if (hit === undefined && typeof indexedDB !== "undefined" && /^[A-Z]{4}$/.test(icao)) ask(icao)
  return hit || undefined
}

const learned = new WeakSet<object>()

/** The codes the logbook's own flights carry, without a read. */
export function learnIata(flights: readonly { departureIcao?: string; departureIata?: string; arrivalIcao?: string; arrivalIata?: string }[]) {
  if (learned.has(flights)) return
  learned.add(flights)
  for (const f of flights) {
    if (f.departureIcao && f.departureIata) known.set(f.departureIcao, f.departureIata)
    if (f.arrivalIcao && f.arrivalIata) known.set(f.arrivalIcao, f.arrivalIata)
  }
}

export const iataVersion = () => version
export function subscribeIata(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
