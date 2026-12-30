/**
 * Client-side submission helpers
 *
 * What a pilot adds by hand (an aeroplane, an airport) goes to the server for
 * enrichment and to the shared pool, which is how their other devices come to
 * know it. Nothing waits on it: the local record is there already.
 *
 * What cannot go now (no signal, a server that does not answer) waits in an
 * OUTBOX on this device and goes at the next launch or reconnection
 * (`flushSubmissions`). It used to be dropped, so an aeroplane typed in the air
 * was never looked up and never reached the iPad (27 Dec 2026).
 *
 * When enriched data comes back, reconciliation runs automatically
 * to update affected flights (canonical registration, typecode, night time, etc.).
 */

import { getUserSession } from "@/lib/db"
import { reconcileFlightsForAircraft } from "@/lib/reconciliation/aircraft-reconciliation"
import { reconcileFlightsForAirport } from "@/lib/reconciliation/airport-reconciliation"
import { syncService } from "@/lib/sync"
import { withTimeout } from "@/lib/lookup/client"
import { addWaiting, dropWaiting, readWaiting, type AircraftSubmission, type AirportSubmission, type Submission } from "./outbox"

const TIMEOUT_MS = 20_000

/** Submit a custom aircraft: enrichment updates the flights that name it. */
export const submitAircraftToServer = (params: AircraftSubmission) => submit({ kind: "aircraft", params })

/** Submit a custom airport: enrichment updates the flights that use it. */
export const submitAirportToServer = (params: AirportSubmission) => submit({ kind: "airport", params })

async function submit(item: Submission): Promise<void> {
  const session = await getUserSession().catch(() => null)
  if (!session) return
  addWaiting(session.userId, item)
  if (await send(item)) dropWaiting(session.userId, item)
}

let flushing = false

/** Everything still waiting, one at a time; the first that cannot go leaves the rest for the next try. */
export async function flushSubmissions(userId: string): Promise<void> {
  if (flushing) return
  flushing = true
  try {
    for (const item of readWaiting(userId)) {
      if (!(await send(item))) return
      dropWaiting(userId, item)
    }
  } finally {
    flushing = false
  }
}

/** True when the server has it, or will never take it (a 4xx on its contents). */
async function send({ kind, params }: Submission): Promise<boolean> {
  try {
    const res = await fetch(`/api/submissions/${kind}`, {
      method: "POST",
      // Authenticated by the HttpOnly session cookie, which the browser
      // attaches to this same-origin request on its own. No bearer token is
      // stored client-side to send — see `saveUserSession`.
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
      signal: withTimeout(undefined, TIMEOUT_MS),
    })
    if (!res.ok) {
      console.warn(`[Submissions] ${kind} submission failed:`, res.status)
      return res.status === 400
    }
    const { data } = await res.json()
    if (data?.status !== "enriched" || !data.enrichedData) return true
    const { registration, typecode, latitude, longitude, timezone, iata } = data.enrichedData
    const updated =
      kind === "aircraft"
        ? await reconcileFlightsForAircraft(params.registration, { registration, typecode })
        : await reconcileFlightsForAirport(params.icao, { latitude, longitude, timezone, iata })
    if (updated > 0) syncService.notifyDataChange()
    return true
  } catch {
    // No signal, or no answer: it waits.
    return false
  }
}
