/**
 * The pilot's own words in a flight's remarks.
 *
 * Early builds kept their bookkeeping THERE: "[TO/LDG decision recorded]
 * 2026-06-16" after an import's question was answered, and "Draft from
 * schedule: TR517" on a flight a roster made. Both have fields of their own
 * now (`toLdgDecidedAt`, `scheduleReportAt`), but fifteen of the owner's
 * flights still carry them, two of them signed (the audit, 25 Dec 2026), and
 * remarks are printed in the logbook a licence authority reads.
 *
 * Read through this wherever remarks are SHOWN, printed or searched. Nothing
 * stored is changed: the reconciler still reads the marker, and a record the
 * captain signed stays as it was signed.
 */

const BOOKKEEPING = [/^\[TO\/LDG decision recorded\].*$/, /^Draft from schedule:.*$/]

export function pilotRemarks(remarks: string | null | undefined): string {
  if (!remarks) return ""
  const lines = remarks.split("\n")
  const own = lines.filter((line) => !BOOKKEEPING.some((r) => r.test(line.trim())))
  // Untouched when there is none, to the last space: a field shows this while it is typed in.
  return own.length === lines.length ? remarks : own.join("\n").trim()
}
