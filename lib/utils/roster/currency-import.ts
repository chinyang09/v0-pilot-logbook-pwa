/**
 * What a schedule report may write onto a currency the pilot already keeps.
 *
 * The report lists every document with its expiry, and an import laid the
 * whole parsed row over the stored one: the warning and critical days went
 * back to 30 and 7, the name to the report's, and "Update From Schedule" —
 * which nothing read — back ON. So the switch did nothing, and a renewal
 * entered by hand went back to the old date at the next upload.
 *
 * | | |
 * |---|---|
 * | Update From Schedule off | nothing |
 * | on | the expiry (and where it came from); a blank name filled |
 * | a report OLDER than the newest one already read | nothing: its dates are old news |
 * | binned by the pilot | nothing: it stays in the bin |
 * | the pilot typed a LATER expiry | nothing: they have renewed it and the company's record is behind (Dec 2026: the next report put a renewed medical back to its old date) |
 *
 * And the import SAYS it (`documentChange`): a date that moved, a document
 * added, a renewal kept against the report.
 *
 * Pure: the row to write, or null.
 */

import type { Currency } from "@/types/entities/roster.types";

export type ImportedCurrency = Omit<Currency, "id" | "createdAt" | "syncStatus">;

/** The one row of `code` an import speaks to: a LIVE one first, else the pilot's binned one. */
export function currencyOfCode(rows: readonly Currency[], code: string): Currency | undefined {
  const mine = rows.filter((c) => c.code === code);
  return mine.find((c) => c.deletedAt == null) ?? mine[0];
}

/** The pilot's own date runs past the report's: renewed, and not on the company's record yet. */
function renewedByHand(existing: Currency, incoming: ImportedCurrency): boolean {
  return existing.lastUpdatedFrom === "manual" && existing.expiryDate > incoming.expiryDate;
}

/** What an import did about one document's expiry, for the pilot to read. */
export interface DocumentChange {
  name: string;
  /** The date that gave way: the one held before, or the report's where the pilot's was kept. Null for a document added. */
  from: string | null;
  to: string;
  kept?: boolean;
}

export function documentChange(
  existing: Currency | undefined,
  incoming: ImportedCurrency,
  reportIsOlder: boolean
): DocumentChange | null {
  if (!existing) return { name: incoming.description || incoming.code, from: null, to: incoming.expiryDate };
  const name = existing.description?.trim() || incoming.description || existing.code;
  const next = currencyFromReport(existing, incoming, reportIsOlder);
  if (next) return next.expiryDate === existing.expiryDate ? null : { name, from: existing.expiryDate, to: next.expiryDate };
  const speaks = existing.deletedAt == null && existing.autoUpdate !== false && !reportIsOlder;
  return speaks && renewedByHand(existing, incoming) ? { name, from: incoming.expiryDate, to: existing.expiryDate, kept: true } : null;
}

export function currencyFromReport(
  existing: Currency,
  incoming: ImportedCurrency,
  reportIsOlder: boolean
): Currency | null {
  if (existing.deletedAt != null || existing.autoUpdate === false || reportIsOlder) return null;
  if (renewedByHand(existing, incoming)) return null;
  const next: Currency = {
    ...existing,
    description: existing.description?.trim() ? existing.description : incoming.description,
    expiryDate: incoming.expiryDate,
  };
  if (next.expiryDate === existing.expiryDate && next.description === existing.description) return null;
  return { ...next, lastUpdatedFrom: incoming.lastUpdatedFrom };
}

/**
 * How long before it goes a document an import ADDS is warned about. Thirty
 * days is right for a check the company books; a passport is short long
 * before it expires — Singapore, and many places besides, ask for six months
 * left on arrival — so it is said a month before that (the audit, 25 Dec
 * 2026). Only for a new record: one the pilot already holds keeps its own.
 */
export function warningDaysFor(code: string, description: string): number {
  return /passp/i.test(`${code} ${description}`) ? 210 : 30
}
