/**
 * Recognising a simulator session in the logbook, for import dedup.
 *
 * Separate from the executor so the matching rules can be tested without a
 * database: they are the whole reason a re-imported report stopped growing an
 * EBT row per upload.
 */

import { isSimulatorEntry } from "@/lib/utils/entry-type";
import type { FlightLog } from "@/types/entities/flight.types";

/**
 * A simulator session, identified by what it IS rather than by a field that
 * older rows may not carry.
 *
 * Every re-import was creating another EBT row. Matching on
 * `date|simSessionCode` only recognises sims written by a build that stored
 * both, so any sim logged by an earlier build (or by hand) was invisible to
 * the check and got duplicated on every upload. A sim is now recognised
 * structurally — no airports and no registration — and matched on its date
 * and window, which every version has always written.
 */
export function looksLikeSimulator(flight: FlightLog): boolean {
  if (isSimulatorEntry(flight)) return true;
  // Legacy rows: a logbook entry with no route and no aircraft is a sim.
  return (
    !flight.departureIata &&
    !flight.arrivalIata &&
    !flight.aircraftReg &&
    Boolean(flight.date)
  );
}

/** UTC date shifted by whole days, as YYYY-MM-DD. */
export function shiftIsoDate(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Is `existing` the same session as the incoming one?
 *
 * Date tolerance is ±1 day: the same EBT is logged 13 May in the UTC logbook
 * and scheduled 14 May in the Local Base schedule. Beyond the date, EITHER a
 * matching session code OR a matching start time is enough — a legacy row has
 * no code, and a hand-typed one may have no exact time.
 */
export function isSameSimSession(
  existing: FlightLog,
  incoming: { date: string; code: string; outUtc?: string }
): boolean {
  const dateMatches =
    existing.date === incoming.date ||
    existing.date === shiftIsoDate(incoming.date, -1) ||
    existing.date === shiftIsoDate(incoming.date, 1);
  if (!dateMatches) return false;

  const existingCode = (existing.simSessionCode || "").toUpperCase();
  if (existingCode && incoming.code && existingCode === incoming.code) {
    return true;
  }
  if (incoming.outUtc && existing.outTime && existing.outTime === incoming.outUtc) {
    return true;
  }
  // Same day, one of the two carries no identifying detail at all — treat a
  // lone sim on that date as the same session rather than adding another.
  return !existingCode && !existing.outTime;
}

export interface SimPair<S> {
  session: S;
  /** The logged session it is — the earliest, the one most likely edited or signed. */
  keep: FlightLog | null;
  /** Further copies of the same one, left by an earlier build. */
  extras: FlightLog[];
}

/**
 * Which logged session each of a report's sessions is, decided for ALL of
 * them together. One at a time, EBT1 on the 10th claimed EBT2 on the 11th by
 * its start time (both 02:30Z, a day apart is allowed) and binned it as a
 * duplicate: two days' training at the same hour is the ordinary case.
 * So the CODES are paired first, across the whole report, and only what is
 * left on both sides is paired by its start time or for want of any detail.
 */
export function pairSimSessions<S extends { date: string; code: string; outUtc?: string }>(
  existing: readonly FlightLog[],
  sessions: readonly S[]
): SimPair<S>[] {
  const free = new Set(existing);
  const apart = (f: FlightLog, s: S) =>
    Math.abs(Date.parse(`${f.date}T00:00:00Z`) - Date.parse(`${s.date}T00:00:00Z`));
  const claim = (s: S, ok: (f: FlightLog) => boolean): SimPair<S> => {
    const found = [...free].filter(ok);
    // The nearest day decides which it is; copies are ones on that same day.
    const near = Math.min(...found.map((f) => apart(f, s)));
    const [keep = null, ...extras] = found
      .filter((f) => apart(f, s) === near)
      .sort((a, b) => a.createdAt - b.createdAt);
    for (const f of keep ? [keep, ...extras] : []) free.delete(f);
    return { session: s, keep, extras };
  };
  const codeOf = (f: FlightLog) => (f.simSessionCode || "").toUpperCase();
  const pairs = sessions.map((s) =>
    claim(s, (f) => !!s.code && codeOf(f) === s.code && isSameSimSession(f, s))
  );
  return pairs.map((pair) => {
    const { session: s } = pair;
    if (!pair.keep) return claim(s, (f) => isSameSimSession(f, s));
    // A copy with no code of its own, on the day already matched.
    const day = pair.keep.date;
    const more = [...free].filter((f) => !codeOf(f) && f.date === day && isSameSimSession(f, s));
    for (const f of more) free.delete(f);
    const [keep, ...extras] = [pair.keep, ...pair.extras, ...more].sort((a, b) => a.createdAt - b.createdAt);
    return { session: s, keep, extras };
  });
}
