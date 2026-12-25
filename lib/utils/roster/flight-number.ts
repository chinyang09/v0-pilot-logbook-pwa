/** When two flight numbers are the same flight. PURE, and light: the flight form reads it too. */

/**
 * The flight number's digits, with no leading zeros: a report or a hand entry
 * may write `TR0288` for `TR288`, and as different keys the two never matched
 * (a create beside the flight that was already there).
 */
export function normalizeFlightNumber(fn: string): string {
  // The digits, leading zeros dropped — and a return-to-ramp's R kept, so
  // "627R" is never the same leg as the "627" that followed it.
  const rtr = /\dR$/i.test(fn.trim()) ? "R" : "";
  return fn.replace(/\D/g, "").replace(/^0+(?=\d)/, "") + rtr;
}

/**
 * The same flight number — the digits agree, and the airline prefixes do not
 * contradict each other. Digits alone matched a logged `SQ288` (a sector
 * positioned on another carrier) to the report's `TR288` on the same day, as
 * the strongest tier. Only two IATA designators can contradict: an ICAO
 * callsign (`TGW288`) or a digits-only number says nothing about the carrier.
 */
export function sameFlightNumber(a: string, b: string): boolean {
  const digits = normalizeFlightNumber(a || "");
  if (!digits || digits !== normalizeFlightNumber(b || "")) return false;
  const prefix = (fn: string) => /^[A-Z]+/i.exec(fn.trim())?.[0].toUpperCase() ?? "";
  const pa = prefix(a);
  const pb = prefix(b);
  return !(pa.length === 2 && pb.length === 2 && pa !== pb);
}
