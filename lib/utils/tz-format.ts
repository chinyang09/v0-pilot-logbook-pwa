/**
 * Cached `Intl.DateTimeFormat` instances, keyed by (timezone × shape).
 *
 * Constructing one resolves locale and timezone data, and that is by far the
 * most expensive part of any timezone conversion in this app. Two hot paths
 * were paying it per call:
 *
 * - `getAirportTimeInfo` (airports store) builds a departure and an arrival
 *   offset PER SECTOR for the logbook parser and the roster executor;
 * - `normalizeTimeToUTC` (the schedule parser) resolves an offset per TIME
 *   TOKEN, so roughly six per row.
 *
 * A few hundred imported rows therefore constructed formatters in the
 * thousands. Measured on 800 lookups across 8 zones: 143ms → 8ms.
 *
 * ── Cache the FORMATTER, never the answer ─────────────────────────────────
 *
 * A formatter is stateless: the DST-dependent part is the instant you hand it,
 * and every caller still passes its own. Caching a resolved offset instead
 * would pin whatever DST was in force the first time a zone was seen, which is
 * wrong for a logbook spanning a transition and wrong for a report generated
 * on the other side of one.
 *
 * The key set is bounded by the airports a pilot actually flies to. An invalid
 * timezone throws out of the constructor and is deliberately NOT cached — the
 * caller's own `try` still sees it.
 */

import { HOME_ZONE } from "@/lib/utils/home-clock"

const formatters = new Map<string, Intl.DateTimeFormat>();

export function tzFormatter(
  timeZone: string,
  options: Omit<Intl.DateTimeFormatOptions, "timeZone">,
  /** Distinguishes shapes for the same zone. Must be stable per `options`. */
  shape: string,
): Intl.DateTimeFormat {
  const key = `${timeZone}|${shape}`;
  const cached = formatters.get(key);
  if (cached) return cached;
  const made = new Intl.DateTimeFormat("en-US", { timeZone, ...options });
  formatters.set(key, made);
  return made;
}

/**
 * The zone's offset name at a given instant, e.g. `GMT+8` (short) or
 * `GMT+08:00` (long). Empty string if the zone has no offset part.
 */
export function tzOffsetName(
  timeZone: string,
  style: "shortOffset" | "longOffset",
  at: Date,
): string {
  return (
    tzFormatter(timeZone, { timeZoneName: style }, style)
      .formatToParts(at)
      .find((p) => p.type === "timeZoneName")?.value || ""
  );
}


/**
 * An absolute instant as a clock reading, per the user's DISPLAY settings.
 *
 * The one place that joins the four preferences governing a point in time, so
 * every clock in the app can agree:
 *
 * | | setting |
 * |---|---|
 * | which zone | `useZuluTime` — UTC, or home base's (`home-clock.ts`; never the device's) |
 * | 12 or 24 hour | `timeFormat` |
 * | punctuation | `clockSeparator` — `02:30` vs `0230` |
 *
 * The separator preference applies only to the 24-hour forms. "0230 PM" is not
 * a thing anybody writes, and the four-figure form is a 24-hour convention.
 *
 * Zulu readings carry the `Z`, which is the whole point of asking for them, and
 * are 24-hour whatever the setting: "04:35 PM" has no Z and reads as local.
 */
export function formatInstant(
  atMs: number,
  display?: {
    useZuluTime?: boolean
    timeFormat?: "24h" | "24h-padded" | "12h"
    clockSeparator?: "colon" | "none"
  },
  /** An airport's own clock, where the time is said beside the airport. Else home base's. */
  localZone: string = HOME_ZONE,
): string {
  // One unreadable time in an answer is dashes, never a page that will not draw.
  if (!Number.isFinite(atMs)) return "--:--"
  const zulu = display?.useZuluTime ?? true
  const twelve = !zulu && display?.timeFormat === "12h"
  const zone = zulu ? "UTC" : localZone

  const shape = twelve ? "hm12" : "hm";
  const text = tzFormatter(
    zone,
    { hour: "2-digit", minute: "2-digit", hour12: twelve },
    shape,
  ).format(new Date(atMs));

  if (twelve) return text
  const bare =
    display?.clockSeparator === "none" ? text.replace(":", "") : text
  return zulu ? `${bare}Z` : bare
}

/**
 * A ZULU clock, wherever one is shown BESIDE the pilot's own clock or read off
 * a Zulu document (the timeline's second clock, an OFP's times): 24-hour with
 * its Z whatever the 12-hour setting — "11:38 AM", the 12-hour form, carries
 * no Z and read as a second local time beside "07:38 PM" (Dec 2026 audit).
 * The separator setting still applies ("1138Z").
 */
export function formatZulu(
  atMs: number,
  display?: { timeFormat?: "24h" | "24h-padded" | "12h"; clockSeparator?: "colon" | "none" },
): string {
  return formatInstant(atMs, { useZuluTime: true, timeFormat: "24h", clockSeparator: display?.clockSeparator })
}

/**
 * Hours east of UTC from an `Intl` long offset name — `GMT+05:30` → 5.5,
 * `GMT-03:30` → −3.5, `GMT` → 0. The MINUTES matter: reading only the hours
 * stored every Indian airport as UTC+5, half an hour out, which moves a
 * report time across a Table A band and puts a landing on the wrong side of
 * dusk in any local-time reading.
 */
export function offsetHoursFromName(name: string): number {
  const match = name.match(/([+-])(\d{1,2})(?::?(\d{2}))?/)
  if (!match) return 0
  const hours = Number(match[2]) + (match[3] ? Number(match[3]) / 60 : 0)
  return match[1] === "-" ? -hours : hours
}
