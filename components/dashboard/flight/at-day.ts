"use client"

/**
 * The tiles read on the timeline POINTER's day — the currencies and the
 * logbook month — and nothing else.
 *
 * They follow the pointer as it scrolls, a day at a time (the owner, Dec 2026:
 * "it should be updating day to day"; "logbook widget to change according to
 * timeline as well"). Read on the page, the whole deck — every tile — was
 * re-rendered at each midnight a fling crossed, a frame in every few at a
 * phone's default scale. Here only the two tiles that show the day do.
 */

import * as React from "react"
import { useDeckPointerKey } from "@/hooks/use-deck-pointer"
import { currencySummary } from "@/lib/utils/dashboard/currency-summary"
import { dayNoon, displayDayKey } from "@/lib/utils/dashboard/currency-dots"
import { logbookMonth } from "@/lib/utils/dashboard/deck-widgets"
import type { FlightBrief } from "./model"

/** An instant's UTC day — the day a flight is keyed on. */
export const utcDayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/**
 * The model as at `day` (the display clock's, for the currencies) and
 * `utcDay` (a flight's, for the logbook) — each null where the pointer
 * follows now, and the model as it stands is returned for it: the currencies
 * judged against the chosen duty, the logbook month of the duty.
 */
export function briefAtDay(brief: FlightBrief, day: string | null, utcDay: string | null): FlightBrief {
  const src = brief.sources
  if (!src || (day === null && utcDay === null)) return brief
  let out = brief
  if (day !== null) {
    const today = displayDayKey(brief.now, src.zulu)
    const asOf = day === today ? null : dayNoon(day, src.zulu)
    out = {
      ...out,
      currency: currencySummary(src.currencies, brief.duty.atMs, asOf, brief.now, brief.duty.inMs),
      currencyAsOfMs: asOf ?? brief.now,
      currencyDay: asOf === null ? today : day,
    }
  }
  if (utcDay !== null) {
    const today = utcDayOf(brief.now)
    if (utcDay !== today) {
      out = { ...out, extras: { ...out.extras, logbook: logbookMonth(src.flights, Date.parse(`${utcDay}T12:00:00Z`), today, utcDay) } }
    }
  }
  return out
}

/** The model as at the pointer's day, live as it scrolls — one render per day crossed, in the caller alone. */
export function useBriefAtPointerDay(brief: FlightBrief): FlightBrief {
  const zulu = brief.sources?.zulu ?? true
  const dayKeyOf = React.useCallback((ms: number) => displayDayKey(ms, zulu), [zulu])
  const day = useDeckPointerKey(dayKeyOf)
  const utcDay = useDeckPointerKey(utcDayOf)
  return React.useMemo(() => briefAtDay(brief, day, utcDay), [brief, day, utcDay])
}
