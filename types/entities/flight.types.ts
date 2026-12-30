/**
 * Flight-related type definitions
 */

/**
 * Signature data structures for capturing hand-drawn signatures
 * Stores vector data for resolution-independent rendering
 *
 * Vector-based signature system:
 * - Signatures are captured as normalized strokes (0-1 range)
 * - On save, strokes are normalized to their bounding box
 * - This preserves aspect ratio and allows re-centering
 * - Rendering uses uniform scaling (same factor for X and Y)
 */
export interface SignaturePoint {
  x: number           // X coordinate normalized to 0-1 (relative to signature bounds)
  y: number           // Y coordinate normalized to 0-1 (relative to signature bounds)
  pressure?: number   // Pressure if available (0-1), from touch devices
  timestamp?: number  // Milliseconds since stroke start (optional for backward compat)
}

export interface SignatureStroke {
  points: SignaturePoint[]
  startTime?: number   // Unix timestamp when stroke began (optional for backward compat)
}

/**
 * Bounding box of the signature in normalized coordinates
 * After normalization, all signatures occupy (0,0) → (1,1)
 */
export interface SignatureBounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export type SignerRole = "pic" | "sic" | "instructor" | "examiner" | "student" | "relief"

/** The flight's figures as they stood when it was signed (`lib/utils/signed-figures.ts`), by field. */
export type SignedFigures = Partial<Record<string, string | number | boolean | null>>

export interface FlightSignature {
  strokes: SignatureStroke[]
  /**
   * Original bounding box before normalization
   * Used to preserve aspect ratio information:
   * aspectRatio = (maxX - minX) / (maxY - minY)
   */
  bounds?: SignatureBounds
  /**
   * Original aspect ratio of the signature (width / height)
   * This is the key value for aspect-preserving rendering
   */
  aspectRatio?: number
  canvasWidth?: number   // Original canvas width (deprecated, kept for backward compat)
  canvasHeight?: number  // Original canvas height (deprecated, kept for backward compat)
  capturedAt: number     // Unix timestamp when signature was saved
  signerId?: string      // ID of the signer (crew member)
  signerRole?: SignerRole
  signerName?: string
  signerLicenseNumber?: string  // License number of the signer
  /** What was signed. Absent on a signature from before Dec 2026. */
  certified?: SignedFigures
  /** Signed by the signer on a link sent to them (`lib/signing/`): the link's id. */
  link?: string
}

export interface Approach {
  id: string
  type: "ILS" | "VOR" | "NDB" | "RNAV" | "LOC" | "LDA" | "SDF" | "GPS" | "VISUAL" | "OTHER"
  category: "precision" | "non-precision"
  runway?: string
  airport?: string
}

export interface AdditionalCrew {
  id?: string
  name: string
  /**
   * "Relief Pilot" is a third (or fourth) pilot on an augmented crew — the one
   * crew role that makes a flight multi-pilot by itself.
   */
  role: "Relief Pilot" | "Observer" | "Check Airman" | "Instructor" | "Examiner" | "Other"
  /** A company report put them on: a newer one that no longer lists them takes them off (`mergeReliefCrew`). */
  byReport?: true
}

/**
 * A member of the CABIN crew as the company's schedule lists them ("CL - 4021 -
 * Name"): the report's own role code, its crew id and the name. Carried on a
 * flight for the Flight Deck's crew list only — never a seat, a crew card or
 * a logbook entry (the owner, Nov 2026: "for logbook we only focus on flight
 * crew, no cabin crew").
 */
export interface CabinCrewMember {
  /** The report's code: "CL", "CC", "CIC" … */
  role: string
  crewId: string
  name: string
}

export type PilotRole = "PIC" | "SIC" | "PICUS" | "Dual" | "Instructor"

/**
 * What a logbook record is.
 * - `flight` — a sector the pilot operated; its hours are the logbook.
 * - `simulator` — a training-device session; its length is
 *   `simulatedInstrumentTime`, and it never reaches flight-hour totals.
 * - `positioning` — carried as a passenger to or from a duty (deadheading).
 *   Its OUT/IN are real and count as DUTY (CAAS Fifth Schedule para 8), but it
 *   is no flight time of any kind: no block, role, night, takeoff or landing,
 *   and not an operating sector.
 */
export type EntryType = "flight" | "simulator" | "positioning"

/** One use of the commander's discretion: why, and when it was recorded (epoch ms). */
export interface DiscretionNote {
  reason: string
  note?: string
  at: number
}

/** What the commander used for a duty: an FDP extended (para 13), the rest before it reduced (para 3(2)). */
export interface DutyDiscretion {
  fdp?: DiscretionNote
  rest?: DiscretionNote
}

export type SyncStatus = "synced" | "pending" | "error"

export interface ManualOverrides {
  nightTime?: boolean
  ifrTime?: boolean
  actualInstrumentTime?: boolean
  crossCountryTime?: boolean
  picTime?: boolean
  sicTime?: boolean
  picusTime?: boolean
  dayTakeoffs?: boolean
  dayLandings?: boolean
  nightTakeoffs?: boolean
  nightLandings?: boolean
  dualTime?: boolean
  instructorTime?: boolean
  simulatedInstrumentTime?: boolean
  multiPilotTime?: boolean
  soloTime?: boolean
}

export interface FlightLog {
  id: string
  userId?: string
  date: string
  flightNumber: string
  aircraftReg: string
  aircraftType: string
  departureIcao: string
  departureIata: string
  arrivalIcao: string
  arrivalIata: string
  // Timezone offsets in hours (e.g., 8 for UTC+8)
  departureTimezone: number
  arrivalTimezone: number
  // Times in HH:MM UTC format
  /**
   * When the crew member ACTUALLY reported for the duty period this sector
   * begins, UTC HH:MM. Only meaningful on a duty's first sector.
   *
   * Absent means the rostered report — scheduled OUT less the hour para 7(2)
   * allows for pre-flight checks. It is recorded only when the company moved
   * the report itself, which is the case para 10 of the Fifth Schedule
   * governs: told to stay at the place of rest because the inbound aircraft is
   * late, so the report slips while the scheduled departure may not.
   *
   * It is NOT derived from the actual OUT time. A late pushback with an
   * unchanged report is the ordinary case, and deriving from OUT there makes
   * the duty look shorter than it was.
   */
  reportTime?: string
  scheduledOut: string
  scheduledIn: string
  outTime: string
  offTime: string
  onTime: string
  inTime: string
  // Calculated times in HH:MM format
  blockTime: string
  flightTime: string
  nightTime: string
  dayTime: string
  // Crew
  picId: string
  picName: string
  sicId: string
  sicName: string
  additionalCrew: AdditionalCrew[]
  /** The cabin crew the schedule report lists — company-owned, shown on the Flight Deck, never logged. */
  cabinCrew?: CabinCrewMember[]
  // Flying duties
  pilotFlying: boolean
  pilotRole: PilotRole
  // Time logging - all in HH:MM format
  picTime: string
  sicTime: string
  picusTime: string
  dualTime: string
  instructorTime: string
  // Takeoffs and Landings
  dayTakeoffs: number
  dayLandings: number
  nightTakeoffs: number
  nightLandings: number
  autolands: number
  // Remarks
  remarks: string
  endorsements: string
  // Manual overrides
  manualOverrides: ManualOverrides
  // Instrument
  ifrTime: string
  actualInstrumentTime: string
  simulatedInstrumentTime: string
  crossCountryTime: string
  /** Flown as one of a multi-pilot crew — EASA's multi-pilot column, CAAS's multi-crew. */
  multiPilotTime: string
  /** Sole occupant of the aircraft. CAAS (SASP App. B Case L) also counts it in P1. */
  soloTime: string
  // Approaches
  approaches: Approach[]
  holds: number
  ipcIcc: boolean
  isLocked?: boolean
  // Signature (optional)
  // TODO: Add logic for when signature is required based on flight type/role (future enhancement)
  signature?: FlightSignature
  // Timestamps
  createdAt: number
  updatedAt?: number
  /**
   * In the recycle bin since (epoch ms). A deleted flight is kept for 90 days
   * (`lib/utils/retention.ts`) so it can be restored, then really deleted.
   *
   * Deleting is therefore an UPDATE, not a delete — which is what lets the bin
   * work across devices: the soft delete and a later restore both ride the
   * normal sync path, and only the final purge writes a tombstone. Nothing but
   * the bin should ever show a flight that has this set; read lists through
   * `getAllFlights()` (or filter with `isLiveFlight`) rather than the table.
   *
   * A restore writes `null`, NOT `undefined`. `/api/sync/bulk` applies an
   * update as a `$set` of the fields the payload carries, and `JSON.stringify`
   * drops undefined keys — so clearing the field by setting it undefined would
   * leave the server's value in place and the next pull would put the flight
   * straight back in the bin. `null` survives serialisation and clears it. Test
   * with `isLiveFlight` (or `== null`) rather than `=== undefined`.
   */
  deletedAt?: number | null
  // Sync metadata
  syncStatus: SyncStatus
  lastSyncedAt?: number
  // Sync engine: server-authored monotonic version used as the delta-pull cursor
  serverSeq?: number
  // Sync engine: authoring device id, used as a deterministic LWW tiebreaker
  deviceId?: string
  // Import provenance — used to gate older reports from regressing newer data.
  // `reportGeneratedAt` is the legacy single watermark (newest report of ANY
  // kind); the two per-source stamps below supersede it because a schedule and
  // a logbook report are independent streams: uploading a Jul-24 schedule after
  // a Jul-25 logbook must not look "stale", and vice versa.
  reportGeneratedAt?: number
  /** "Generated on" of the newest SCHEDULE report applied to this flight. */
  scheduleReportAt?: number
  /**
   * "Generated on" of the newest CREW LOGBOOK report applied to this flight —
   * i.e. when this flight was last tallied against the company's logbook.
   * Absent means never tallied.
   */
  logbookReportAt?: number
  importSource?: "logbook" | "schedule" | "cross_hydrated" | "manual"
  /**
   * The times flight tracking found once the flight had arrived
   * (`lib/utils/tracked-times.ts`), HELD BACK: they are not the flight's
   * OUT / OFF / ON / IN until the pilot confirms them (photo, Confirm, or
   * their own). The Flight Deck and the FDP use them for a flight with blank
   * times; the logbook does not. A flight written before Dec 2026 carries
   * them in its times as well, unconfirmed. Absent: nothing was tracked.
   */
  trackedTimes?: {
    at: number
    outTime?: string
    offTime?: string
    onTime?: string
    inTime?: string
    /** Which of those were ESTIMATES (a tracking page's gate times), not recorded. */
    estimated?: ("outTime" | "offTime" | "onTime" | "inTime")[]
    /** The UTC date of the tracked OUT. */
    date?: string
    /** When the pilot confirmed them — no more marks. */
    confirmedAt?: number
  }
  /**
   * The flight DIVERTED: where it was going. `arrivalIcao` is where it landed.
   * `onwardId` is the leg made to fly on to there (`lib/utils/diversion.ts`).
   * Absent or null: it landed where it was planned to.
   */
  diversion?: { icao: string; iata: string; timezone: number; at: number; onwardId?: string } | null
  /**
   * The commander's discretion used for the duty this flight belongs to
   * (`lib/utils/roster/discretion.ts`) — on the last operated sector for an
   * FDP, the first for a rest. Null or absent: none recorded.
   */
  discretion?: DutyDiscretion | null
  /**
   * When the user last made a call on this flight's day/night takeoff+landing
   * split, so a re-import doesn't keep raising the same question. Previously
   * recorded as a marker appended to `remarks`, which polluted a user-owned
   * field; the legacy marker is still honoured when reading.
   */
  toLdgDecidedAt?: number
  /**
   * What the user already decided about this flight's fields, so a re-uploaded
   * report doesn't ask the same question twice — and so a decision can still
   * be reversed on purpose later. Keyed by field name; see
   * `lib/utils/roster/import-decisions.ts` for the shape, the two directions
   * (declined / replaced) and the retention window.
   */
  importDecisions?: Record<
    string,
    { declined?: string; replaced?: string; at: number }
  >
  /**
   * What this record IS. Kept deliberately open-ended — "standby" and other
   * non-flying duties are the obvious next entries — but only flight and
   * simulator exist today.
   *
   * Absent on every row written before the field existed, so read it through
   * `getEntryType()` rather than directly: that falls back to the legacy
   * `isSimulator` flag. Writers must keep the two in sync (`setEntryType`).
   */
  entryType?: EntryType
  // Simulator sessions are logged as flight entries (no aircraftReg / airports)
  // so they count toward dashboard simulator-instrument totals. These optional
  // fields are non-indexed, so they need no Dexie migration.
  isSimulator?: boolean
  /** Stable per-date key for deduping sim sessions on re-import (e.g. "EBT1"). */
  simSessionCode?: string
}

export type FlightLogCreate = Omit<FlightLog, "id" | "createdAt" | "updatedAt" | "syncStatus">
