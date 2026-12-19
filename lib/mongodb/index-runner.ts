/**
 * Runs the server's index setup once per change to the index set (SERVER-ONLY).
 *
 * The setup used to run on every cold start, fire-and-forget, as one burst of
 * ~40 `createIndex` / `dropIndex` / `deleteMany` calls. The request that
 * started it would answer and the function would be suspended with those
 * connections half-open; on the next wake their timers fired minutes late
 * ("secureConnect timed out after 147374ms (connectTimeoutMS: 30000)") and
 * the sockets Atlas had closed meanwhile came back as "connection closed",
 * ECONNRESET and a cleared pool — every logged error from Nov 22 to Dec 18.
 *
 * Now a marker document records the index set that was last applied in full,
 * so a cold start costs one `findOne`; the steps run one at a time when the
 * set has changed (one connection, not a burst); and the marker is written
 * only when every step succeeded, so a failure is retried by a later cold
 * start. Kept free of Next.js imports so it can be tested on its own.
 */

/** The marker document, in the `meta` collection. */
export interface IndexMarker {
  _id: string
  signature: string
  appliedAt: Date
}

/** How the runner reads and writes the marker (a collection, or a stand-in). */
export interface MarkerStore {
  read(): Promise<{ signature?: unknown } | null>
  write(signature: string): Promise<unknown>
}

export interface IndexStep {
  /** Names the step in logs and in the signature. */
  label: string
  run: () => Promise<unknown>
}

export const INDEX_MARKER_COLLECTION = "meta"
export const INDEX_MARKER_ID = "indexes"

/**
 * The index set as one string. A step added, removed or renamed changes it on
 * its own; bump `revision` when a step's options change under the same label.
 */
export function indexSetSignature(revision: number, steps: readonly { label: string }[]): string {
  return `${revision}:${steps.map((s) => s.label).join("|")}`
}

export type IndexRunOutcome =
  | { status: "current" }
  | { status: "applied"; steps: number }
  | { status: "partial"; failed: string[] }
  | { status: "unchecked" }

export async function runIndexSteps(
  steps: readonly IndexStep[],
  signature: string,
  markers: MarkerStore,
  log: Pick<Console, "error"> = console,
): Promise<IndexRunOutcome> {
  try {
    const marker = await markers.read()
    if (marker?.signature === signature) return { status: "current" }
  } catch (err) {
    // Not knowing is no reason to start ~40 operations on a link that just failed.
    log.error("[Mongo] ensureIndexes(marker) failed:", err)
    return { status: "unchecked" }
  }

  const failed: string[] = []
  for (const step of steps) {
    try {
      await step.run()
    } catch (err) {
      failed.push(step.label)
      log.error(`[Mongo] ensureIndexes(${step.label}) failed:`, err)
    }
  }
  if (failed.length > 0) return { status: "partial", failed }

  try {
    await markers.write(signature)
  } catch (err) {
    // Every index is in place; the next cold start re-applies them as no-ops.
    log.error("[Mongo] ensureIndexes(marker write) failed:", err)
  }
  return { status: "applied", steps: steps.length }
}
