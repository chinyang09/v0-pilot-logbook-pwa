/** When a full backup is due — PURE. The server's plan keeps none, and the file is the only copy with the signatures in it. */

export const BACKUP_DUE_MS = 90 * 24 * 60 * 60 * 1000
/** Fewer records than this are typed again faster than they are worried about. */
const WORTH_KEEPING = 20

export function backupDue(at: number | null | undefined, flights: number, now: number): boolean {
  return flights >= WORTH_KEEPING && (!at || now - at > BACKUP_DUE_MS)
}
