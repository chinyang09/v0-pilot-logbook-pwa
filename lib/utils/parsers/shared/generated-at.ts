/**
 * Parse the "Generated on ..." footer that ecrew exports include in both
 * Crew Logbook Report and Personal Crew Schedule Report.
 *
 * Format observed:
 *   "Generated on  May 09, 2026 02:48"
 *   "Generated on  May 09, 2026 03:31"
 *
 * Note the double space after "on" — the regex tolerates any whitespace.
 *
 * Returns the INSTANT it was generated (epoch ms), or null if the footer is
 * absent or unparseable. The footer is in the company's own clock, Singapore,
 * whatever clock the report's flights are in (`report-clock.ts`).
 */

import { flightInstantMs } from "@/lib/airports/code-changes";
import { COMPANY_CLOCK_OFFSET_MIN } from "./report-clock";

const MONTH_MAP: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  sept: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

const FOOTER_RE =
  /Generated on\s+([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})\s+(\d{1,2}):(\d{2})/;

export function parseGeneratedAt(text: string): number | null {
  if (!text) return null;
  const match = text.match(FOOTER_RE);
  if (!match) return null;

  const [, monthName, day, year, hour, minute] = match;
  const monthIndex = MONTH_MAP[monthName.toLowerCase()];
  if (monthIndex === undefined) return null;

  const epoch = Date.UTC(
    parseInt(year, 10),
    monthIndex,
    parseInt(day, 10),
    parseInt(hour, 10),
    parseInt(minute, 10) - COMPANY_CLOCK_OFFSET_MIN
  );
  return Number.isFinite(epoch) ? epoch : null;
}

/**
 * Whether a row had not been FLOWN when the report was generated: on blocks
 * after it. The report prints a sector still ahead in the same columns as a
 * flown one, on its scheduled times. Judged to the minute: by the date alone,
 * the evening flight on a report taken that morning went into the logbook as
 * flown, on its schedule (25 Dec 2026). Date and times are UTC.
 */
export function isPlannedRow(
  date: string,
  outTime: string,
  inTime: string,
  generatedAtMs: number | null
): boolean {
  const at = generatedAtMs ?? Date.now();
  const out = flightInstantMs(date, outTime);
  if (out === null) return false;
  // No times at all: noon stands in for it, so only a later day is ahead.
  if (!outTime) return out - 12 * 3_600_000 > at;
  return Math.max(out, flightInstantMs(date, inTime || outTime, outTime) ?? out) > at;
}
