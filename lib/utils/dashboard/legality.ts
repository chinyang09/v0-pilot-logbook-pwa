/**
 * "Am I legal to fly?" — as a list of requirements, not a verdict.
 *
 * A banner reading LEGAL is worth very little to a pilot. It cannot be checked,
 * it cannot be planned against, and on the day it flips to NOT LEGAL it does not
 * say which of half a dozen things went. So this module does not compute a
 * verdict and explain it afterwards: it computes the REQUIREMENTS, each with its
 * own state, and the verdict is nothing more than the worst one of them.
 *
 * **Two groups, because they are two different kinds of thing** and mixing them
 * is what made the first version unreadable at a glance:
 *
 * | Group | Question | Unit | Source |
 * |---|---|---|---|
 * | `currency` | am I qualified and recent | DAYS | the logbook (recency) + the currencies table |
 * | `limits` | how much have I used up | HOURS | CAAS Reg 12 / 107, `calculateCapacity` |
 *
 * Rest is deliberately NOT here. It is a property of the duty just flown, not a
 * standing qualification, so it belongs to the duty panel — see `duty-status.ts`
 * — and printing it in a currency grid put a countdown among a column of expiry
 * dates.
 *
 * Every requirement reduces to the same handful of fields so one cell shape
 * renders all of them and a new requirement is a new entry, not a new layout.
 *
 * Pure: no React, no Dexie, no clock of its own beyond the `now` handed in.
 */

import { describesMoreThanCode } from "@/lib/utils/string"
import { formatDay, formatDayAt } from "@/lib/utils/date"
import type { CurrencyWithStatus } from "@/types/entities/roster.types"
import type { NinetyDayCurrency } from "@/lib/utils/dashboard-aggregate"

export type RequirementState = "ok" | "caution" | "fail" | "unknown"

/**
 * `currency` is measured in days and EXPIRES; `limits` are measured in hours
 * and REFILL. That difference is why they are never sorted into one list.
 */
export type RequirementGroup = "currency" | "limits"

export interface Requirement {
  id: string
  group: RequirementGroup
  /** Two words at most — the cell is read in a grid, not a sentence. */
  label: string
  state: RequirementState
  /** The readout: "8d", "68 / 100h", "Expired". */
  value: string
  /** How full the requirement is, 0..1. `undefined` when nothing can be
   *  meaningfully metered (an unknown, or a fold row). */
  progress?: number
  /**
   * Days until this requirement stops being met. Set only for `currency` —
   * a rolling hours limit does not expire, it refills, which is exactly why it
   * must never win the "what runs out first" comparison.
   */
  daysUntil?: number
  /**
   * What an expanded cell reveals — label/value PAIRS, not sentences, so the
   * values line up in a column instead of sitting wherever the label's length
   * happens to leave them.
   */
  detail?: Array<{ label: string; value: string }>
  /** Where a deep link goes, for the cases a tap-to-expand cannot answer. */
  href: string
  /** Set only when not met or close to it; higher is more pressing. */
  urgency?: number
  /**
   * What to DO about it, when this requirement is the binding one — "2 landings
   * required", not "landings 1 / 3". Phrased here because this is where the
   * shortfall is actually in hand.
   */
  action?: string
}

export interface LegalityModel {
  /** The worst state across every requirement. */
  verdict: RequirementState
  requirements: Requirement[]
  /**
   * The one thing closest to stopping the pilot flying.
   *
   * When something is flagged this is the most pressing flagged requirement.
   * When nothing is, it is whichever CURRENCY expires soonest — not the fullest
   * rolling limit, which was the first version's answer and was simply wrong:
   * 604 of 1000 flight hours over twelve months is 41% "full" and roughly six
   * months of headroom, so calling it the tightest constraint on an otherwise
   * clear pilot named the least urgent thing on the page.
   */
  binding: Requirement | null
  counts: { ok: number; caution: number; fail: number; total: number }
}

const STATE_RANK: Record<RequirementState, number> = {
  ok: 0,
  unknown: 1,
  caution: 2,
  fail: 3,
}

function worst(states: RequirementState[]): RequirementState {
  return states.reduce<RequirementState>(
    (acc, s) => (STATE_RANK[s] > STATE_RANK[acc] ? s : acc),
    "ok",
  )
}

/** Fraction of a rolling limit at which the row starts warning. */
const LIMIT_CAUTION = 0.8

/** A currency is worth flagging before it lapses, not on the day. */
export const RECENCY_CAUTION_DAYS = 14

/** Takeoffs (and landings) required inside the 90-day window. */
const RECENCY_REQUIRED = 3

function hours(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0"
  // A rolling total is read against a two- or three-figure limit, so one
  // decimal is precision nobody uses and it costs the cell its width.
  return n >= 10 ? Math.round(n).toString() : n.toFixed(1)
}

/**
 * Hours LEFT, rounded DOWN: headroom is never overstated, and the limits
 * card's exact figure ("451:36", "451h") reads the same as the tile's.
 */
function hoursLeft(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0"
  return n >= 10 ? Math.floor(n).toString() : (Math.floor(n * 10) / 10).toFixed(1)
}

function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`)
  const b = Date.parse(`${toIso}T00:00:00Z`)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0
  return Math.round((b - a) / 86_400_000)
}

function toIsoDate(d: Date): string {
  return `${d.getUTCFullYear()}-${(d.getUTCMonth() + 1)
    .toString()
    .padStart(2, "0")}-${d.getUTCDate().toString().padStart(2, "0")}`
}

/** The four rolling limits. */
export interface CapacityInput {
  duty14Days: { used: number; limit: number; remaining: number }
  duty28Days: { used: number; limit: number; remaining: number }
  flight28Days: { used: number; limit: number; remaining: number }
  flight365Days: { used: number; limit: number; remaining: number }
}

export interface LegalityInput {
  recency: NinetyDayCurrency
  capacity: CapacityInput
  /** Rolling limits a future schedule is projected to breach, by limit name. */
  forecastBreaches?: string[]
  currencies: CurrencyWithStatus[]
  /**
   * Nothing in the logbook yet. Recency is then not ASSESSED rather than
   * failed: 0 / 3 on a fresh install is not a pilot who lapsed, it is an app
   * that has not been told anything, and it raised ACTION REQUIRED on the
   * first screen a new user ever sees.
   */
  logbookEmpty?: boolean
  /**
   * What could NOT be read or computed — the duty-limit pipeline threw, or the
   * logbook read failed. Each becomes an `unknown` requirement, which the
   * annunciator reads as a caution. Without it a failure looked exactly like a
   * legal pilot: no duty, no rest owed, no limits — "all clear" by default,
   * which is a number somebody might fly to.
   */
  unavailable?: Array<"duty" | "logbook" | "download">
  /**
   * Past sectors in the recency window still without OUT and IN
   * (`isUnloggedPast`), oldest first. Recency and the limits count only what
   * is LOGGED, so a flown sector missing its times can hold a pilot below 3/3
   * or under a limit they are really closer to. One caution cell, naming the
   * sector and opening it.
   */
  unlogged?: Array<{ id: string; date: string; label: string }>
  /** This device has not synced since they were due in: they may be logged on another, or not at all. */
  unloggedUnheard?: boolean
  now?: Date
}

/**
 * How many document cells are shown individually.
 *
 * A line pilot carries a dozen or more currencies, and a grid of twelve cells
 * that are all green is not information — it is why the panel would stop being
 * readable at a glance. The nearest few expiries are the ones that can change
 * state before the next look; the rest fold into one cell stating how many are
 * clear, which the reader can expand.
 */

export function buildLegalityModel({
  recency,
  capacity,
  forecastBreaches = [],
  currencies,
  logbookEmpty = false,
  unavailable = [],
  unlogged = [],
  unloggedUnheard = false,
  now = new Date(),
}: LegalityInput): LegalityModel {
  const requirements: Requirement[] = []
  const todayIso = toIsoDate(now)

  // ── Recency: ONE requirement, not two ───────────────────────────────────
  //
  // Takeoffs and landings were separate cells and they read as two unrelated
  // rows that happened to say the same thing — and, sorted by urgency, they did
  // not even sit next to each other. A pilot checks "am I recent" as one
  // question. The cell answers it with the binding half; expanding shows both.
  const toShort = Math.max(0, RECENCY_REQUIRED - recency.takeoffs)
  const ldgShort = Math.max(0, RECENCY_REQUIRED - recency.landings)
  const daysToLapse = recency.lapseIso ? daysBetween(todayIso, recency.lapseIso) : undefined
  // The lapse DATE outranks the counts. The counts are taken when the
  // aggregate runs; on a dashboard left open past the lapse they still read
  // 3 / 3, and this showed a lapsed pilot CAUTION "T/O + landing in -2d".
  // `lapseIso` is the first day NOT current, so 0 days to it is lapsed.
  const lapsedByDate = daysToLapse !== undefined && daysToLapse <= 0
  const recencyMet = toShort === 0 && ldgShort === 0 && !lapsedByDate
  const lapsingSoon =
    recencyMet && daysToLapse !== undefined && daysToLapse <= RECENCY_CAUTION_DAYS

  if (!logbookEmpty) requirements.push({
    id: "recency",
    group: "currency",
    label: "90-Day Recency",
    state: !recencyMet ? "fail" : lapsingSoon ? "caution" : "ok",
    value: lapsedByDate
      ? "Lapsed"
      : !recencyMet
      ? `${Math.min(recency.takeoffs, recency.landings)} / 3`
      : daysToLapse !== undefined
        ? `${daysToLapse}d`
        : "Current",
    progress: Math.min(1, Math.min(recency.takeoffs, recency.landings) / RECENCY_REQUIRED),
    daysUntil: recencyMet ? daysToLapse : 0,
    detail: [
      { label: "Takeoffs", value: `${recency.takeoffs} / ${RECENCY_REQUIRED}` },
      { label: "Landings", value: `${recency.landings} / ${RECENCY_REQUIRED}` },
      recency.lapseIso
        ? { label: "Lapses", value: formatExpiry(recency.lapseIso) }
        : { label: "Status", value: "Not met" },
    ],
    href: "/logbook",
    urgency: !recencyMet ? 900 : lapsingSoon ? 400 - Math.min(399, daysToLapse ?? 0) : undefined,
    action: lapsedByDate
      ? "Recency lapsed: 3 takeoffs and landings required"
      : !recencyMet
      ? shortfallAction(toShort, ldgShort)
      : lapsingSoon
        ? `T/O + landing in ${daysToLapse}d`
        : undefined,
  })

  // ── Inputs that could not be read ───────────────────────────────────────
  const UNREAD = {
    duty: { label: "Duty Limits", status: "Could not be computed", action: "Duty limits unavailable — check manually" },
    logbook: { label: "Logbook", status: "Could not be read", action: "Logbook could not be read — reload" },
    // Part of a logbook: every limit and recency under it is short.
    download: { label: "Logbook", status: "Still downloading", action: "Logbook still downloading — check manually" },
  } as const
  for (const what of unavailable) {
    const { label, status, action } = UNREAD[what]
    requirements.push({
      id: `unavailable-${what}`,
      group: "currency",
      label,
      state: "unknown",
      value: "—",
      detail: [{ label: "Status", value: status }],
      href: what === "duty" ? "/fdp" : "/logbook",
      urgency: 850,
      action,
    })
  }

  // ── Sectors the logbook is missing ──────────────────────────────────────
  // Not a currency of its own, but it decides whether the two above it can be
  // trusted: a caution, ranked under any failure and over an expiry that is
  // still valid. The remedy opens the (oldest) sector itself.
  if (unlogged.length > 0) {
    const first = unlogged[0]
    const one = unlogged.length === 1
    requirements.push({
      id: "unlogged",
      group: "currency",
      label: unloggedUnheard ? "Not Logged Here" : "Not Logged",
      state: "caution",
      value: one ? first.label : `${unlogged.length} sectors`,
      detail: unlogged.slice(0, 6).map((u) => ({ label: formatShortDay(u.date), value: u.label })),
      href: `/logbook?selected=${encodeURIComponent(first.id)}`,
      urgency: 500,
      action: `${one ? `Log ${first.label} (${formatShortDay(first.date)})` : `Log ${unlogged.length} sectors`}${unloggedUnheard ? " or sync" : ""}`,
    })
  }

  // ── Documents ───────────────────────────────────────────────────────────
  // Nearest expiry first. An EXPIRED document is a hard stop; one inside its own
  // critical/warning window is still valid, so it cautions rather than fails —
  // the distinction is the whole point of the two thresholds a currency carries.
  //
  // EVERY document is its own requirement. The rest used to fold into one
  // "7 more" cell after the nearest three, which the dashboard's currency card
  // then drew as if it were a document of its own (the owner's report).
  const sortedDocs = [...currencies].sort((a, b) => a.daysRemaining - b.daysRemaining)
  for (const doc of sortedDocs) {
    const state: RequirementState =
      doc.status === "expired"
        ? "fail"
        : doc.status === "critical" || doc.status === "warning"
          ? "caution"
          : "ok"
    requirements.push({
      id: `doc-${doc.id ?? doc.code}`,
      group: "currency",
      label: doc.code,
      state,
      // An expiry date is a VALID day — it lapses tomorrow. `daysRemaining 0`
      // is "expires today" (status critical, a caution), and printing
      // "Expired" beside "expires in 0d" contradicted itself.
      value: doc.daysRemaining < 0 ? "Expired" : doc.daysRemaining === 0 ? "Today" : `${doc.daysRemaining}d`,
      // Metered against its own warning window: a document is "filling up" only
      // once it enters the window its owner chose to be warned at. Against the
      // whole validity period every document sits near full for a year and the
      // meter says nothing.
      progress:
        doc.daysRemaining < 0
          ? 1
          : doc.warningDays > 0
            ? Math.max(0, 1 - doc.daysRemaining / doc.warningDays)
            : 0,
      daysUntil: doc.daysRemaining,
      detail: [
        // The description is only worth a line when it SAYS something the code
        // does not. "MEDIC / Medical" and "OPC320 / OPC 320" are the same word
        // twice, and the row label is already the code.
        ...(describesMoreThanCode(doc.description, doc.code)
          ? [{ label: "Name", value: doc.description }]
          : []),
        { label: "Expires", value: formatExpiry(doc.expiryDate) },
        ...(doc.issuedDate ? [{ label: "Issued", value: formatExpiry(doc.issuedDate) }] : []),
        ...(doc.issuingAuthority ? [{ label: "Authority", value: doc.issuingAuthority }] : []),
      ],
      href: "/currencies",
      urgency:
        state === "fail"
          ? 700
          : state === "caution"
            ? 300 - Math.min(299, Math.max(0, doc.daysRemaining))
            : undefined,
      action:
        state === "fail"
          ? `${doc.code} expired — renew`
          : state === "caution"
            ? doc.daysRemaining === 0
              ? `${doc.code} expires today`
              : `${doc.code} expires in ${doc.daysRemaining}d`
            : undefined,
    })
  }
  // ── Rolling limits ──────────────────────────────────────────────────────
  const limitRows = [
    { id: "duty-14", label: "Duty 14d", forecastName: "14-day duty", cap: capacity.duty14Days },
    { id: "duty-28", label: "Duty 28d", forecastName: "28-day duty", cap: capacity.duty28Days },
    { id: "flight-28", label: "Flight 28d", forecastName: "28-day flight", cap: capacity.flight28Days },
    { id: "flight-365", label: "Flight 12m", forecastName: "12-month flight", cap: capacity.flight365Days },
  ]
  for (const row of limitRows) {
    const { used, limit } = row.cap
    const fraction = limit > 0 ? used / limit : 0
    // Prefix match, because the same limit is named two ways upstream: the
    // capacity calculation calls it "14-day duty" and the forecast appends the
    // regulation it comes from ("14-day duty (Reg 12a)"). An exact match reads
    // every forecast breach as belonging to no row and silently drops it.
    const forecast = forecastBreaches.some((n) => n.startsWith(row.forecastName))
    const state: RequirementState =
      limit <= 0
        ? "unknown"
        : fraction >= 1
          ? "fail"
          : fraction >= LIMIT_CAUTION || forecast
            ? "caution"
            : "ok"
    requirements.push({
      id: row.id,
      group: "limits",
      label: row.label,
      state,
      value: `${hours(used)} / ${hours(limit)}h`,
      progress: fraction,
      detail: [
        { label: "Used", value: `${hours(used)}h` },
        { label: "Remaining", value: `${hoursLeft(Math.max(0, limit - used))}h` },
        ...(forecast
          ? [{ label: "Forecast", value: "Breach on current roster" }]
          : []),
      ],
      href: "/fdp",
      urgency:
        state === "fail"
          ? 800 + Math.round(fraction * 10)
          : state === "caution"
            ? Math.round(fraction * 300)
            : undefined,
      action:
        state === "fail"
          ? `${row.label} at limit`
          : state === "caution"
            ? `${hours(Math.max(0, limit - used))}h left on ${row.label}`
            : undefined,
    })
  }

  const counts = { ok: 0, caution: 0, fail: 0, total: requirements.length }
  for (const r of requirements) {
    if (r.state === "fail") counts.fail += 1
    else if (r.state === "caution") counts.caution += 1
    else counts.ok += 1
  }

  const flagged = requirements
    .filter((r) => r.urgency !== undefined)
    .sort((a, b) => (b.urgency ?? 0) - (a.urgency ?? 0))

  // Nothing flagged → whichever CURRENCY expires soonest. Rolling limits are
  // excluded by construction: they carry no `daysUntil` because they refill.
  const nearestExpiry = requirements
    .filter((r) => r.daysUntil !== undefined)
    .sort((a, b) => (a.daysUntil ?? 0) - (b.daysUntil ?? 0))[0]

  return {
    verdict: worst(requirements.map((r) => r.state)),
    requirements,
    binding: flagged[0] ?? nearestExpiry ?? requirements[0] ?? null,
    counts,
  }
}

/** "Tue, 12 Jan 27" — a date a pilot reads, not an ISO string. Read off the
 *  string: constructing a formatter per call was the single biggest line in
 *  the legality model's first build. */
function formatExpiry(iso: string): string {
  return formatDay(iso)
}

function shortfallAction(toShort: number, ldgShort: number): string {
  const parts: string[] = []
  if (toShort > 0) parts.push(`${toShort} takeoff${toShort === 1 ? "" : "s"}`)
  if (ldgShort > 0) parts.push(`${ldgShort} landing${ldgShort === 1 ? "" : "s"}`)
  return `${parts.join(" and ")} required`
}

/** "7 Nov" — a sector's day where the year is never in doubt. */
function formatShortDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number)
  return formatDayAt(Date.UTC(y, m - 1, d, 12), "UTC", { weekday: false, year: false })
}
