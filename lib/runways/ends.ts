import type { RunwayGeo } from "@/lib/runways/parse"

/** Shorter than this is not a runway an airliner lands on — unless the airport has no longer one. */
const LONG_ENOUGH_FT = 5000

/** The strips too short to have been flown to left out, where the airport has a longer one. */
function flownTo<T extends { lengthFt: number | null }>(all: readonly T[]): readonly T[] {
  const long = all.filter((r) => (r.lengthFt ?? 0) >= LONG_ENOUGH_FT)
  return long.length ? long : all
}

/** The runways an airport HAS (`settle.ts`), longest first: the one list every page reads. */
export function airportRunways(geometry: readonly RunwayGeo[] | null | undefined): { id: string; lengthFt: number | null }[] {
  return flownTo(geometry ?? [])
    .map((r) => ({ id: r.id, lengthFt: r.lengthFt }))
    .sort((a, b) => (b.lengthFt ?? 0) - (a.lengthFt ?? 0))
}

/**
 * An airport's runways as a pilot picks one: each END by its name, in order —
 * 02C 02L 02R 20C 20L 20R. A strip too short to have been flown to is left
 * out where the airport has a longer one.
 */
export function runwayEnds(runways: readonly RunwayGeo[] | null | undefined): string[] {
  const ends = flownTo(runways ?? []).flatMap((r) => r.ends.flatMap((e) => (e?.ident ? [e.ident.toUpperCase()] : [])))
  return [...new Set(ends)].sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b))
}
