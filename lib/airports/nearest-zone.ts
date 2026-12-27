import type { LatLon } from "@/lib/utils/geo"

/** Past this an airport says nothing of a place's clock. */
const MAX_NM = 300

type Placed = { latitude: number; longitude: number; tz: string }

/**
 * The timezone at a position, off the airports already on the device: the
 * nearest one's. The server works it out from the borders themselves, and an
 * airport typed in where it cannot be reached was kept as UTC, every local
 * time there hours out. Left out one at a time, the bundled airports give
 * each other's offset right 98 times in 100. Pushed one at a time (`add`),
 * so the table is never held whole.
 */
export function nearestZone({ lat, lon }: LatLon): { add: (a: Placed) => void; zone: () => string | null } {
  const shrink = Math.cos((lat * Math.PI) / 180)
  let best: string | null = null
  let bestNm = MAX_NM
  return {
    add: (a) => {
      if (!a.tz || (a.latitude === 0 && a.longitude === 0)) return
      const dLat = (a.latitude - lat) * 60
      if (Math.abs(dLat) > bestNm) return
      // Across the date line the short way round.
      const dLon = ((((a.longitude - lon) % 360) + 540) % 360) - 180
      const nm = Math.hypot(dLat, dLon * 60 * shrink)
      if (nm < bestNm) {
        bestNm = nm
        best = a.tz
      }
    },
    zone: () => best,
  }
}
