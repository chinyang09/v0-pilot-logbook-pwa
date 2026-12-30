/**
 * Signing by link: a captain with no account checks a pilot's flights and
 * signs them (the owner, 30 Dec 2026). The shapes the two ends share.
 */

import type { FlightSignature, SignedFigures, SignerRole } from "@/types/entities/flight.types"
import type { RoleNames, SignChanges } from "./amend"

/** What opens a link besides the link itself: something the signer knows, or a code sent apart from it. */
export type CheckKind = "staff" | "code"

/** One flight as the signer is shown it: what the logbook holds, and nothing else of it. */
export interface SignEntry {
  id: string
  /** Of the figures shown. What is signed is this and no later edit. */
  digest: string
  date: string
  simulator: boolean
  flightNumber: string
  from: string
  to: string
  reg: string
  type: string
  out: string
  off: string
  on: string
  in: string
  block: string
  flightTime: string
  night: string
  pic: string
  sic: string
  others: string[]
  flying: boolean
  /** The seat the logbook's own pilot sat in: whose flying `flying` is. */
  seat: "pic" | "sic" | ""
  role: string
  /** The pilot's capacity and its hours, named by their own logbook rules: "PIC U/S", "4:52". */
  capacity: string
  capacityTime: string
  dayTakeoffs: number
  nightTakeoffs: number
  dayLandings: number
  nightLandings: number
  approaches: string[]
}

export type OpenAnswer =
  /** Past its date, taken back, replaced by a newer link, locked, or never one. */
  | { state: "closed"; why: "expired" | "cancelled" | "replaced" | "locked" | "unknown" }
  /** Asks for the staff number or the code. `left` once one was wrong. */
  | { state: "check"; kind: CheckKind; pilot: string; left?: number }
  | {
      state: "open"
      pilot: string
      signer: { name: string; role: SignerRole }
      entries: SignEntry[]
      /** Already signed on this link. */
      signed: number
      /** Signed with changes, and with the pilot to accept. */
      amended: number
      /** What the pilot's logbook calls the two seats a co-pilot logs. */
      roles: RoleNames
      expiresAt: number
    }

/** What the page sends back. */
export interface SignSubmission {
  token: string
  check: string
  name: string
  licence: string
  signature: FlightSignature | null
  sign: { id: string; digest: string; changes?: SignChanges }[]
  notes: { id: string; text: string }[]
}

export type SubmitAnswer =
  | { state: "done"; signed: number; amended: number; returned: number }
  /** The pilot corrected a flight while it was being read: look again. */
  | { state: "changed" }
  | { state: "invalid"; reason: string }
  | Extract<OpenAnswer, { state: "closed" | "check" }>

/**
 * Flights signed WITH changes, kept off the logbook until the pilot accepts
 * them: one drawing for the lot, and each flight as it was shown.
 */
export interface Amendment {
  at: number
  signature: FlightSignature
  flights: { flightId: string; entry: Omit<SignEntry, "digest">; base: SignedFigures; changes: SignChanges }[]
}

/** A link as the pilot who sent it sees it. */
export interface SignRequest {
  id: string
  signer: { personId: string; name: string; role: SignerRole }
  flightIds: string[]
  signedIds: string[]
  notes: { flightId: string; text: string; at: number }[]
  amended: Amendment[]
  roles: RoleNames
  createdAt: number
  expiresAt: number
  openedAt: number | null
  signedAt: number | null
  state: "waiting" | "opened" | "signed" | "expired" | "locked" | "cancelled"
}

export interface NewSignRequest {
  request: SignRequest
  /** Given once: only its hash is kept. */
  token: string
  check: { kind: CheckKind; value: string }
  /** Flights left off: signed, locked, not flown, or not on the server yet. */
  left: number
}
