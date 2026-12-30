import { syncService } from "@/lib/sync/sync-service"

/** How long a lookup the pilot can do without is waited for. */
const WAIT_MS = 10_000
/** The same, once the app knows the server is out of reach. */
const WAIT_OFFLINE_MS = 3_000

/**
 * The time a pilot waits on a lookup before typing it in by hand. A phone on
 * hotel Wi-Fi can call itself online and get no answer from anything: each
 * step then ran to its own timeout, and an airport's fields were half a minute
 * away. One signal for the whole lookup, however many steps it takes.
 */
export function lookupPatience(): AbortSignal {
  return AbortSignal.timeout(syncService.getStatus() === "offline" ? WAIT_OFFLINE_MS : WAIT_MS)
}
