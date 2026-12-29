/**
 * Which runway the wind favours, and what it gives on it — the airport
 * panel's picture (the owner, Nov 2026: "picture tells a thousand words").
 *
 * A runway end's heading is its TRUE heading where its thresholds are placed
 * (`lib/runways/parse.ts`) — the frame a METAR's wind is in, so the
 * components are exact. Without them the designator stands
 * in ("02L" points 020°): the MAGNETIC heading rounded to ten degrees, a few
 * degrees out in most places. Either way it is a glance at which way the wind
 * sits, never a performance figure.
 *
 * Pure, so it is tested without the page.
 */

export interface RunwayEnd {
  /** "02L" */
  ident: string
  /** Degrees true; from the designator where the thresholds are not placed. */
  headingDeg: number
}

export interface WindOnRunway {
  end: RunwayEnd
  /** Positive is a headwind, negative a tailwind, kt. */
  headKt: number
  /** Always positive, kt. */
  crossKt: number
  /** The side the crosswind comes FROM, seen down the runway. */
  crossFrom: "L" | "R" | null
}

/** Every end of the runway geometry, on its true heading (`lib/runways/parse.ts`). */
export function runwayEndsFromGeo(runways: readonly { ends: readonly ({ ident: string; headingDeg: number } | null)[] }[]): RunwayEnd[] {
  const out: RunwayEnd[] = []
  for (const r of runways) for (const e of r.ends) if (e && !out.some((o) => o.ident === e.ident)) out.push({ ident: e.ident, headingDeg: e.headingDeg })
  return out
}

/** The wind's head and cross components on one runway end. */
export function windOn(end: RunwayEnd, windDir: number, windKt: number): WindOnRunway {
  // The angle from the runway's heading to where the wind comes FROM.
  const diff = (((windDir - end.headingDeg) % 360) + 540) % 360 - 180
  const rad = (diff * Math.PI) / 180
  const head = Math.round(windKt * Math.cos(rad))
  const cross = Math.round(windKt * Math.sin(rad))
  return {
    end,
    headKt: head === 0 ? 0 : head,
    crossKt: Math.abs(cross),
    crossFrom: cross === 0 ? null : cross > 0 ? "R" : "L",
  }
}

/** Headings this close are the same direction to land in ("05L" beside "06R"). */
const PARALLEL_DEG = 10

/** The wind's runway, and how much of it the wind can say. */
export interface FavouredRunway extends WindOnRunway {
  /** What may be said: "06R" where there is one, "02" or "23/24" of parallels nothing tells apart. */
  ident: string
  /** Every runway it could be. */
  any: string[]
}

/**
 * The end the wind favours: the most headwind, then the least crosswind. Null
 * when there is nothing to choose with — no runways, or a calm or variable wind.
 * Between parallels the wind says nothing: the one the OFP plans, else their
 * direction alone. It was the first of them: 05L at Xi'an, shut by then, beside
 * a brief on 06R, and 23R the day after with no brief in (28 Dec 2026).
 */
export function favouredRunway(
  ends: readonly RunwayEnd[],
  windDir: number | null | undefined,
  windKt: number | undefined,
  planned: readonly string[] = [],
): FavouredRunway | null {
  if (ends.length === 0 || windDir === null || windDir === undefined || !windKt) return null
  let best: WindOnRunway | null = null
  for (const end of ends) {
    const w = windOn(end, windDir, windKt)
    if (!best || w.headKt > best.headKt || (w.headKt === best.headKt && w.crossKt < best.crossKt)) best = w
  }
  if (!best) return null
  const from = best.end.headingDeg
  const beside = ends.filter((e) => Math.abs(((e.headingDeg - from + 540) % 360) - 180) <= PARALLEL_DEG)
  const mine = planned.map((id) => beside.find((e) => e.ident === id)).find((e) => !!e)
  if (mine) return { ...windOn(mine, windDir, windKt), ident: mine.ident, any: [mine.ident] }
  const any = [...new Set(beside.map((e) => e.ident))]
  return { ...best, ident: any.length > 1 ? [...new Set(any.map((id) => id.slice(0, 2)))].sort().join("/") : best.end.ident, any }
}
