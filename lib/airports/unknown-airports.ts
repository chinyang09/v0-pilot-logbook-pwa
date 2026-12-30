import { userDb } from "@/lib/db/user-db"
import { referenceDb } from "@/lib/db/reference-db"
import { isLiveFlight } from "@/lib/db/stores/user/flights.store"
import { isAirportTableSeeded } from "@/lib/db/stores/reference/airports.store"
import { enrichAirportBatch } from "@/lib/utils/parsers/shared/airport-enricher"

const ASKED = "unknown_airports_asked"
const AGAIN_MS = 3_600_000

let running: Promise<string[]> | null = null

/**
 * Airports this logbook names that this device does not hold: one added by hand
 * on the phone reached the iPad on its flights and nowhere else, so there it had
 * no name, no clock and no night (27 Dec 2026). Asked for as an import asks (the
 * shared pool, then online), each at most once an hour.
 */
export function learnUnknownAirports(): Promise<string[]> {
  running ??= learn(Date.now()).finally(() => (running = null))
  return running
}

async function learn(now: number): Promise<string[]> {
  if (!isAirportTableSeeded() || !navigator.onLine) return []
  const codes = new Set<string>()
  await userDb.flights.each((f) => {
    if (!isLiveFlight(f)) return
    for (const c of [f.departureIcao, f.arrivalIcao]) if (/^[A-Z0-9]{4}$/.test(c ?? "")) codes.add(c)
  })
  const list = [...codes]
  const held = await referenceDb.airports.bulkGet(list)
  const asked = ((await referenceDb.getMetadata(ASKED)) as Record<string, number> | undefined) ?? {}
  const wanted = list.filter((c, i) => !held[i] && !(now - (asked[c] ?? 0) < AGAIN_MS))
  if (wanted.length === 0) return []
  const { enriched } = await enrichAirportBatch(wanted)
  await referenceDb.setMetadata(ASKED, {
    ...Object.fromEntries(Object.entries(asked).filter(([, at]) => now - at < AGAIN_MS)),
    ...Object.fromEntries(wanted.filter((c) => !enriched.has(c)).map((c) => [c, now])),
  })
  return [...enriched.keys()]
}
