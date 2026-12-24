/**
 * What the clock says WHERE an instant happens, for a pilot whose own clock
 * says something else.
 *
 * A report reads "2150Z · Sat, 26 Dec" to a pilot on Zulu — and it is 0550 on
 * SUNDAY at Changi, the day after a day off printed on the 26th. On a layover
 * neither clock on the deck was the hotel's: Zulu, and home base beside it. An
 * alarm is set in local time, on the local day (the audit, 25 Dec 2026). So a
 * report says the station's clock and day under the pilot's own, and nothing
 * where the pilot's clock already is the station's. Pure.
 */

import { formatDayAt } from "@/lib/utils/date"
import { formatInstant } from "@/lib/utils/tz-format"

export interface StationClock {
  /** Hours east of UTC there, at that instant. */
  offsetHours: number
  /** As the pilot reads the airport ("ROAH"). */
  code: string
  /** Home base: said as its zone ("SGT"), as the timelines say it. */
  home: boolean
}

/** "0815 at ROAH · Sun, 24 Jan", "0550 SGT · Sun, 27 Dec"; null where the pilot's own clock reads that already. */
export function stationLocal(
  ms: number,
  at: StationClock,
  display: { useZuluTime?: boolean; timeFormat?: "24h" | "24h-padded" | "12h"; clockSeparator?: "colon" | "none" } | undefined,
  /** The device's own offset then, in hours. */
  deviceOffsetHours = -new Date(ms).getTimezoneOffset() / 60,
): string | null {
  const zulu = display?.useZuluTime ?? true
  if ((zulu ? 0 : deviceOffsetHours) === at.offsetHours) return null
  const there = ms + at.offsetHours * 3_600_000
  const clock = formatInstant(there, { ...display, useZuluTime: false }, "UTC")
  return `${clock} ${at.home ? "SGT" : `at ${at.code}`} · ${formatDayAt(there, "UTC", { year: false })}`
}
