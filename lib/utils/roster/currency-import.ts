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

export function currencyFromReport(
  existing: Currency,
  incoming: ImportedCurrency,
  reportIsOlder: boolean
): Currency | null {
  if (existing.deletedAt != null || existing.autoUpdate === false || reportIsOlder) return null;
  const next: Currency = {
    ...existing,
    description: existing.description?.trim() ? existing.description : incoming.description,
    expiryDate: incoming.expiryDate,
  };
  if (next.expiryDate === existing.expiryDate && next.description === existing.description) return null;
  return { ...next, lastUpdatedFrom: incoming.lastUpdatedFrom };
}
