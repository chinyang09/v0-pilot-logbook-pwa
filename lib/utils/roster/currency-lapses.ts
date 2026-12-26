/**
 * The pilot's documents on the FDP page — a medical, a licence, an OPC — as
 * moments on the same time axis as the duties (the owner, Nov 2026: "FDP to
 * reflect currencies expiry as well").
 *
 * A currency's `expiryDate` is its LAST VALID DAY (`getCurrencyStatus`: it is
 * "expired" from the day after). The day is read at the home base (Singapore,
 * the clock the FDP page reads local nights in), so it lapses at 00:00 SGT the
 * day after. What a pilot needs from that, on a page about duties:
 *
 * | | finding |
 * |---|---|
 * | a duty with a sector still in the air at the lapse, or after it | a violation, on that duty — the first one only |
 * | otherwise, a lapse within its own warning window, ahead | a caution, on the lapse |
 *
 * Only a duty with an operated or positioning sector counts: a simulator
 * session or a ground duty may well be the renewal itself, and a standby only
 * becomes flying once called out.
 */

import type { Currency } from "@/types/entities/roster.types"
import { formatDay } from "@/lib/utils/date"
import type { DutyBlock } from "./duty-timeline"

const DAY = 86_400_000
const SGT_MS = 8 * 3_600_000

export interface CurrencyLapse {
  id: string
  /** "MEDICAL", "OPC 320" — what the pilot calls it. */
  name: string
  /** What fits on the chart's flag: the name, or its code where the name is long ("DG"). */
  short: string
  /** The last valid day, "YYYY-MM-DD". */
  expiryDate: string
  /** 00:00 SGT the day after — the first instant it is not valid. */
  lapseMs: number
}

export interface CurrencyFinding {
  key: string
  atMs: number
  severity: "violation" | "caution"
  text: string
  source: string
}

/** The most letters a lapse's flag holds beside "EXP" before it is cut. */
const FLAG_CHARS = 12

/** The first instant a currency is not valid, or null for a date it cannot read. */
export function lapseOf(expiryDate: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(expiryDate || "")
  if (!m) return null
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1) - SGT_MS
}

/** Every live currency's lapse, soonest first. */
export function currencyLapses(currencies: readonly Currency[]): CurrencyLapse[] {
  const out: CurrencyLapse[] = []
  for (const c of currencies) {
    if (c.deletedAt != null) continue
    const lapseMs = lapseOf(c.expiryDate)
    if (lapseMs === null) continue
    const name = (c.description || c.code || "Currency").trim()
    const code = (c.code || "").trim()
    // A code only where the name would be cut, and never the catch-all "CUSTOM".
    const short = name.length > FLAG_CHARS && code && code !== "CUSTOM" && code.length < name.length ? code : name
    out.push({ id: c.id, name, short, expiryDate: c.expiryDate, lapseMs })
  }
  return out.sort((a, b) => a.lapseMs - b.lapseMs)
}

/** The last valid day, short. The row's text already names the document. */
const dayOf = (ymd: string) => formatDay(ymd, { weekday: false, year: false })

/**
 * The first sector of a duty flown past a document's last instant, or null: one
 * that lands after midnight at home on the last valid day is flown on an
 * expired document from midnight on, though its duty began on a valid one (it
 * was judged by the duty's report, and only "expires" was said — Dec 2026).
 */
export function sectorPast(b: Pick<DutyBlock, "kind" | "startMs" | "sectors">, lapseMs: number): DutyBlock["sectors"][number] | null {
  if (b.kind !== "flight") return null
  return b.sectors.find((s) => !s.simulator && (b.startMs >= lapseMs || s.inMs > lapseMs)) ?? null
}

/**
 * What the documents mean for the duties drawn: a duty flown on an expired
 * one, or one about to expire. `nowMs` bounds both — a duty already flown on
 * a document that has since been renewed is not news.
 */
export function currencyFindings(
  currencies: readonly Currency[],
  blocks: readonly DutyBlock[],
  nowMs: number,
): CurrencyFinding[] {
  const ahead = blocks.filter((b) => b.endMs >= nowMs).sort((a, b) => a.startMs - b.startMs)
  const out: CurrencyFinding[] = []
  for (const c of currencies) {
    if (c.deletedAt != null) continue
    const lapseMs = lapseOf(c.expiryDate)
    if (lapseMs === null) continue
    const name = (c.description || c.code || "Currency").trim()
    const hit = ahead.find((b) => sectorPast(b, lapseMs))
    if (hit) {
      const sector = sectorPast(hit, lapseMs)!
      const what = sector.flightNumber || hit.route || "Duty"
      const lands = sector.outMs < lapseMs ? "lands after" : "after"
      out.push({ key: `cur-${c.id}`, atMs: hit.startMs, severity: "violation", text: `${what} ${lands} ${name} expires`, source: `Valid to ${dayOf(c.expiryDate)}` })
    } else if (lapseMs >= nowMs && lapseMs - nowMs <= Math.max(1, c.warningDays || 30) * DAY) {
      // Dated by the MIDDLE of its last valid day at home: at the lapse, 00:00
      // the day after, it read "1 Feb" over a Currencies page saying 31 Jan,
      // and a minute before it still did on a phone in Tokyo.
      out.push({ key: `cur-${c.id}`, atMs: lapseMs - DAY / 2, severity: "caution", text: `${name} expires`, source: "Last valid day" })
    }
  }
  return out
}
