/**
 * The two notifications that are about no flight: a document running out, and
 * a full backup that is due. Pure: what to say on a day; `server.ts` sends.
 *
 * Said at noon at home, on the day there is something new to say, once. Each
 * document is said as it comes inside its own warning (30 days; a passport
 * 210), at 30, at its last week (7) and the day after it has gone. One that had
 * lapsed before any of that was said is the pilot's own business: an old entry
 * nobody removed is not news.
 */

import type { Currency } from "@/types/entities/roster.types"
import { HOME_OFFSET_HOURS } from "@/lib/utils/home-clock"
import { backupDue } from "@/lib/backup/due"
import { daysLeftAt } from "@/lib/utils/dashboard/currency-summary"
import { formatDay, formatDayAt } from "@/lib/utils/date"
import type { AlertWords } from "./inbound-alert"

/** Home hours within which they are said: a round missed at noon is made up, and nobody is woken. */
const FROM_HOUR = 12
const TO_HOUR = 21
const MONTH_DAYS = 30

/** What was said: of each document its date and the last line it crossed; of the backup, the one it was about. */
export interface RemindersSaid {
  documents?: Record<string, string>
  backup?: string
}

/** Whether `nowMs` is in the hours they are said in. */
export function reminderHours(nowMs: number): boolean {
  const hour = new Date(nowMs + HOME_OFFSET_HOURS * 3_600_000).getUTCHours()
  return hour >= FROM_HOUR && hour < TO_HOUR
}

type Document = Pick<Currency, "id" | "code" | "description" | "expiryDate" | "warningDays" | "criticalDays">

/** The last line a document has crossed: a count of days, or "gone"; null outside its warning. */
function lineOf(c: Document, left: number): number | "gone" | null {
  if (left < 0) return "gone"
  const warning = c.warningDays ?? MONTH_DAYS
  const lines = [warning, ...(warning > MONTH_DAYS ? [MONTH_DAYS] : []), c.criticalDays ?? 7]
  const crossed = lines.filter((d) => left <= d)
  return crossed.length ? Math.min(...crossed) : null
}

const daysWords = (left: number) => (left < 0 ? "expired" : left === 0 ? "last valid day" : left === 1 ? "1 day left" : `${left} days left`)

/** What to say of the documents today, and what is remembered of it. */
export function documentReminder(documents: readonly Document[], nowMs: number, was: RemindersSaid["documents"] = {}): { words: AlertWords | null; said: Record<string, string> } {
  const said: Record<string, string> = {}
  const news: { name: string; left: number; expiryDate: string }[] = []
  for (const c of documents) {
    const left = daysLeftAt(c.expiryDate, nowMs)
    const line = left === null ? null : lineOf(c, left)
    if (left === null || line === null) continue
    const key = `${c.expiryDate}:${line}`
    said[c.id] = key
    if (was[c.id] === key) continue
    if (line === "gone" && !was[c.id]?.startsWith(`${c.expiryDate}:`)) continue
    news.push({ name: (c.description || c.code || "Currency").trim(), left, expiryDate: c.expiryDate })
  }
  news.sort((a, b) => a.left - b.left)
  const day = (ymd: string) => formatDay(ymd, { weekday: false })
  const [first] = news
  const words =
    news.length === 0
      ? null
      : news.length === 1
        ? { title: `${first.name} · ${daysWords(first.left)}`, body: first.left < 0 ? `Last valid ${day(first.expiryDate)}.` : `Valid until ${day(first.expiryDate)}.` }
        : { title: `${news.length} documents`, body: news.map((n) => `${n.name} · ${daysWords(n.left)}`).join("\n") }
  return { words, said }
}

/** That a full backup is due, said once for each one that has grown old (or for there being none). */
export function backupReminder(at: number | null, flights: number, nowMs: number, was?: string): { words: AlertWords | null; said?: string } {
  if (!backupDue(at, flights, nowMs)) return { words: null, said: was }
  const key = String(at ?? "none")
  if (was === key) return { words: null, said: was }
  return { words: { title: "Full backup due", body: at ? `Last saved ${formatDayAt(at, undefined, { weekday: false })}.` : "None on record yet." }, said: key }
}
