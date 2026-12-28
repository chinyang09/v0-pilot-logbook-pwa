import { hasWholeLogbook } from "@/lib/db"
import { syncService } from "./sync-service"

/** How long an import waits for what other devices did. */
const WAIT_MS = 8_000

/**
 * What a report is compared with has to be the logbook as it stands. A device
 * still downloading it would add every flight not here yet a second time, so
 * the import is refused there; one that is merely behind (the iPad, after the
 * phone imported the same roster) catches up first, for a few seconds at most.
 */
export async function catchUpBeforeImport(): Promise<void> {
  if (syncService.getStatus() !== "offline") {
    await Promise.race([syncService.fullSync().catch(() => undefined), new Promise((r) => setTimeout(r, WAIT_MS))])
  }
  if (!(await hasWholeLogbook())) {
    throw new Error("Your logbook is still downloading to this device. Import once it is here, or flights you already have would be added again.")
  }
}
