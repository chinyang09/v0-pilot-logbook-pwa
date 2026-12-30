/** What a pilot added by hand that the server has not taken yet, per pilot, on this device. */

export interface AircraftSubmission {
  submissionId: string
  registration: string
  typecode?: string
  icao24?: string
  operator?: string
}

export interface AirportSubmission {
  submissionId: string
  icao: string
  name?: string
  iata?: string
  city?: string
  country?: string
  timezone?: string
  latitude?: number
  longitude?: number
  elevation?: number
}

export type Submission = { kind: "aircraft"; params: AircraftSubmission } | { kind: "airport"; params: AirportSubmission }

/** An import can submit a career's tails at once; the newest are kept. */
const MAX = 200
const KEY = (userId: string) => `ooo:submissions:${userId}`

const nameOf = (s: Submission) => `${s.kind}:${s.kind === "aircraft" ? s.params.registration : s.params.icao}`.toUpperCase()

export function readWaiting(userId: string): Submission[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY(userId)) ?? "[]") as unknown
    return Array.isArray(parsed) ? (parsed as Submission[]).filter((s) => s?.params && (s.kind === "aircraft" || s.kind === "airport")) : []
  } catch {
    return []
  }
}

function write(userId: string, items: Submission[]) {
  try {
    if (items.length) localStorage.setItem(KEY(userId), JSON.stringify(items.slice(-MAX)))
    else localStorage.removeItem(KEY(userId))
  } catch {
    // Storage refused (private mode): it is still sent when it can be, now.
  }
}

/** The same aeroplane or airport twice is the later one. */
export function addWaiting(userId: string, item: Submission): void {
  write(userId, [...readWaiting(userId).filter((s) => nameOf(s) !== nameOf(item)), item])
}

/** Taken off only as it was sent: one changed meanwhile still has to go. */
export function dropWaiting(userId: string, item: Submission): void {
  const sent = JSON.stringify(item)
  write(userId, readWaiting(userId).filter((s) => JSON.stringify(s) !== sent))
}
