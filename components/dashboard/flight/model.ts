/**
 * Everything the flight dashboard's widgets draw, built once per minute by
 * `FlightDashboard` — so a tile, its sheet and its detail panel read the same
 * answer and nothing queries twice.
 */

import type { FieldShut } from "@/lib/briefing/field-shut"
import type { BriefingNoteRecord } from "@/types/entities/briefing.types"
import type { LoggedType } from "@/lib/utils/dashboard/logged-type"
import type { AircraftName } from "@/hooks/data/use-aircraft-records"
import type { LimitDetail } from "@/lib/utils/dashboard/limit-detail"
import type { FlightLog } from "@/types/entities/flight.types"
import type { CurrencyWithStatus, DutyPeriod } from "@/types/entities/roster.types"
import type { Airport } from "@/types/entities/airport.types"
import type { DisplayPreferences } from "@/types/db/stores.types"
import type { PilotStatus } from "@/lib/utils/dashboard/pilot-status"
import type { DutyLookups } from "@/hooks/use-duty-lookups"
import type { DutyInfo } from "@/lib/utils/dashboard/duty-line"
import type { CrewMate, DestinationVisits } from "@/lib/utils/dashboard/flight-brief"
import type { LegTimes } from "@/lib/weather/brief"
import type { CurrencySummary } from "@/lib/utils/dashboard/currency-summary"
import type { WeatherState } from "./weather"
import type { RunwayGeo } from "@/lib/runways/parse"
import type { Fr24AirportDelays } from "@/lib/fr24/types"
import type { LogbookAuthority } from "@/lib/utils/logbook-rules"
import type { DutyInEstimate } from "@/lib/utils/dashboard/estimated-in"
import type { RestToNext } from "@/lib/utils/roster/duty-timeline"
import type { RollingIndex } from "@/lib/utils/roster/rolling-at"
import type { DaysOffAt, LegSun, LogbookMonth, OfpBrief, SunEvent } from "@/lib/utils/dashboard/deck-widgets"

export interface FlightBrief {
  status: PilotStatus
  now: number
  display?: DisplayPreferences
  /** The rules the pilot logs under — what a crew member's seat is called ("PIC", "P2"). */
  authority: LogbookAuthority
  /**
   * The duty the page is about: the one in progress, else the next — or a
   * later one the pilot stepped to (the owner, Nov 2026: a dashboard about the
   * duty chosen). Flights, gates, weather, crew and "last there" follow it;
   * the duty and rest card stays about NOW.
   */
  duty: {
    /** Report (or start), ms; null when nothing is rostered. */
    atMs: number | null
    /** Its last landing, as now expected. */
    inMs: number | null
    /** On it now. */
    current: boolean
    /** The duties the timeline can choose, in time order, past ones included. */
    choices: DutyChoice[]
    /** Steps from the default (in progress or next): 0 that one, above it later, below it already flown. */
    index: number
    /** The duty period behind it, where the pipeline has one. */
    period: DutyPeriod | null
    /** Its FDP against its Reg 14 maximum — null on the duty in progress (the duty card has it). */
    fdp: { planned: number; max: number } | null
    /** What this duty's last IN, as now expected, leaves of the rest before the one after it (`restToNext`): the default duty, or the one just flown. */
    restAfter: RestToNext | null
    /** Its logbook flights, in the order flown. */
    legs: FlightLog[]
    /** Each leg's times at each end. */
    times: LegTimes[]
    /** The same as they are now EXPECTED (`dutyEstimate`): what a forecast is read at. Never shown as a time. */
    expected: LegTimes[]
    /** Gates and the inbound aeroplane, once the duty is close enough to ask. */
    lookups: DutyLookups | null
    info: DutyInfo | null
    lookupsLoading: boolean
    refreshLookups: () => void
    /**
     * Where the duty is actually heading — its last on-blocks from what the
     * logbook recorded and the sources say now (`estimateDutyIn`).
     */
    estimate: DutyInEstimate | null
    /** The duty in progress has a leg that should be down with no IN (`unloggedLegIndex`): log it, or rest cannot start. */
    unlogged: FlightLog | null
    /** When this device last heard from the others, where that was before that leg was due in: it may be logged there (`useUnheardSince`). */
    unheardMs: number | null
    /**
     * The chosen duty has NO FLYING in it — a STANDBY (the owner, Nov 2026: on
     * standby the flight tiles are not applicable), or a SIMULATOR day, with
     * its logged sessions — or a GROUND duty, with none and what it is
     * `about` — its window, and whether it is the one in progress.
     * The tiles about a flight step aside while it is set.
     */
    standby: { startMs: number; endMs: number; current: boolean; code: string; sessions: FlightLog[] | null; about?: string } | null
    /** Home dates of Backup days ahead: free, but the company may still use them. */
    heldDates?: ReadonlySet<string>
  }
  /** The four rolling limits in detail: headroom, what fills them, roll-off, the next duty's share (`limitDetails`). */
  limits: LimitDetail[]
  /** Every duty as the timeline draws it, for the rolling limits at any instant (`limitsAt`). */
  rolling: RollingIndex
  /**
   * What the tiles a pilot ADDS read (`deck-widgets.ts`) — each worked out only
   * while its tile is on the deck: null otherwise.
   */
  extras: {
    /** Each leg by day or night, and the sun at each airport of the duty from its start. */
    sun: { legs: LegSun[]; places: Array<{ icao: string; events: SunEvent[] }> } | null
    daysOff: DaysOffAt | null
    /** Each leg's OFP in brief, null where no briefing is imported. */
    ofp: (OfpBrief | null)[]
    logbook: LogbookMonth
  }
  /** The timeline's pointer once it has come to rest; null while it follows now. */
  pointerMs: number | null
  /**
   * What the tiles read on the POINTER's day are worked out from (`briefAtDay`):
   * the currencies and the logbook, and the clock the day is read on. Kept on
   * the model so only those two tiles re-render as the pointer crosses a day.
   */
  sources?: { currencies: readonly CurrencyWithStatus[]; flights: readonly FlightLog[]; zulu: boolean }
  /** The first day 90-day recency is NOT met, YYYY-MM-DD (null when it is not met now). */
  recencyLapseIso: string | null
  /**
   * The instant the currencies are judged at: a LATER duty's report (they are
   * forecast to it, as every other tile is), else now.
   */
  currencyAsOfMs: number
  /** That day, "YYYY-MM-DD", on the clock the pilot reads — the limits tile's day. */
  currencyDay: string
  crew: CrewMate[]
  /** Each leg's own crew, in the order flown — the flights tile shows the leg on its page. */
  legCrew: CrewMate[][]
  /** The Currencies page in brief: its documents, grouped as it groups them, judged against the chosen duty. */
  currency: CurrencySummary
  destinations: DestinationVisits[]
  /** The airports the duty touches, by ICAO, once read. */
  airports: Map<string, Airport>
  /** The aircraft database's record for each aeroplane the duty names, by `normalizeRegistration` — how it is spelled and typed everywhere. */
  fleet?: ReadonlyMap<string, AircraftName>
  /** Each leg's aeroplane TYPE as the logbook has it (`loggedTypeFor`), by leg — said where no registration is known. */
  loggedTypes?: (LoggedType | null)[]
  /** Each leg's imported briefing's aeroplane (the OFP's registration and type), by leg; null without one. */
  planned?: ({ registration: string; aircraftType: string; ofp: string } | null)[]
  /** Each leg's imported briefing's runways, SID and STAR, by leg; null without one. */
  plannedRoutes?: ({ depRunway: string; arrRunway: string; sid?: string; star?: string } | null)[]
  /** An end of the duty its briefing has shut at the time it is now expected there (`fieldsShut`), by airport. */
  shut?: ReadonlyMap<string, FieldShut & { flight: string }>
  /** The pilot's own route and airport notes for the duty, by record id (`noteId`). */
  notes?: ReadonlyMap<string, BriefingNoteRecord>
  /** How late each is running now, near the duty only; one not answered is left out. */
  delays: Record<string, Fr24AirportDelays>
  /** Runway geometry (thresholds, true headings) by ICAO — OurAirports; undefined while asked, null when it has none. */
  runways: Record<string, RunwayGeo[] | null>
  weather: WeatherState
  /** The airport the weather tile shows — where the duty goes next. */
  weatherStation: string | null
  /** An airport's code as the pilot reads them (Settings › Display). */
  code: (icao: string, iata?: string) => string
  /** One code, where both would not fit. */
  short: (icao?: string, iata?: string) => string
  /** A point in time as the app writes one. */
  clock: (ms: number) => string
  /** "Thu 19 Nov" — a day, short. */
  day: (ms: number) => string
}

/** One duty the dashboard can be about. */
export interface DutyChoice {
  atMs: number
  period: DutyPeriod | null
}
