/**
 * What a pilot keeps from the company's briefing packages, synced like every
 * other record (`lib/briefing/`; the owner, Nov 2026: "do away with my notes
 * taking app and prepare with my PWA").
 *
 * | collection | one record per | id (DERIVED, so two devices importing one PDF land on one record) |
 * |---|---|---|
 * | `briefings` | flight — the package as read (`Briefing`) | `brief:<flight digits>:<date>:<dep>` |
 * | `notams` | NOTAM, by what it SAYS where — whatever number it is issued under | `notam:<location>|<text hash>` |
 * | `briefingNotes` | route ("WSSS-WBGG"), airport ("WBGG"), aeroplane or type, flight — the pilot's own and the community's notes | `note:route:WSSS-WBGG`, `note:airport:WBGG`, `note:aircraft:9V-NCA`, `note:flight:<briefing id>` |
 */

import type { Briefing } from "@/lib/briefing/types"

interface Envelope {
  id: string
  userId?: string
  createdAt: number
  updatedAt?: number
  deletedAt?: number | null
  deviceId?: string
  serverSeq?: number
  syncStatus?: "pending" | "synced" | "error"
}

export interface BriefingRecord extends Envelope {
  /** As the app logs it ("TR438"). */
  flightNumber: string
  /** UTC date of departure. */
  date: string
  dep: string
  arr: string
  registration: string
  aircraftType: string
  ofpVersion: string
  /** When the company generated the package, UTC ms. */
  generatedAt: number | null
  importedAt: number
  fileName: string
  data: Briefing | null
}

export interface NotamRecord extends Envelope {
  key: string
  /** The number it was last seen under ("1A3541/26"). */
  notamId: string
  location: string
  locationName: string
  category: string
  section: string
  fromMs: number | null
  toMs: number | null
  toText: string
  schedule: string
  limits: string
  text: string
  /** The pilot marked it as one that matters — kept through its validity, and through a re-issue that says the same thing. */
  flagged: boolean
  /** The briefing it first came in with — "new" in that briefing, known after. */
  firstBriefingId: string
  firstSeenAt: number
  lastSeenAt: number
}

export interface ProcedureNote {
  /** What the OFP plans, in the pilot's shorthand ("DODSO 02: 1A 20: 1B"). */
  plan: string
  /** What colleagues report on the route ("25: 1A (DCT DUKIP)"). */
  sector: string
}

export interface FrequencyNote {
  fir: string
  wp: string
  freq: string
}

export type ProcedureRow = "taxiOut" | "sid" | "star" | "app" | "taxiIn"

/**
 * What a note is about. `aircraft` is a registration ("9V-NCA" — its defects,
 * which follow the aeroplane from sector to sector) or a type ("A21N" — its
 * warm-up rule); `flight` a briefing's id — the block and ZFW decided for it.
 */
export type BriefingNoteScope = "route" | "airport" | "aircraft" | "flight"

export interface BriefingNoteRecord extends Envelope {
  scope: BriefingNoteScope
  /** "WSSS-WBGG" for a route, "WBGG" for an airport. */
  ref: string
  /** A route's TAXI / SID / STAR / APP / TAXI rows. */
  procedures: Partial<Record<ProcedureRow, ProcedureNote>> | null
  /** A route's frequency changes, in the order they come. */
  frequencies: FrequencyNote[]
  /** An airport's company summary (the green box). */
  company: string
  /** An airport's pilot-community notes (the pink box). */
  community: string
  /** An aeroplane's defects, or a type's warm-up rule, in the pilot's words. */
  notes: string
  /** A flight's block and ZFW as the pilot settled them, kg; null = as the OFP plans. */
  blockKg?: number | null
  zfwKg?: number | null
}
