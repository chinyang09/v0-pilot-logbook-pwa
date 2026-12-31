/** The career's figures as plain text, for a form, an email or a note — the same figures under the same names. */

import { plural } from "@/lib/utils/string"
import { formatDay } from "@/lib/utils/date"
import { landingsOf, type Experience } from "@/lib/utils/experience"
import { TIME_CATEGORIES, categoryLabel, type LogbookAuthority } from "@/lib/utils/logbook-rules"
import { formatMinutesDisplay } from "@/lib/utils/time"

export function experienceText(e: Experience, today: string, authority: LogbookAuthority, format?: "24h" | "24h-padded" | "12h"): string {
  const h = (min: number) => formatMinutesDisplay(min, format)
  const lines = [
    `Flying experience to ${formatDay(today, { weekday: false })}`,
    `Total ${h(e.total.hours.block)}`,
    ...TIME_CATEGORIES.filter((c) => e.total.hours[c.field] > 0).map((c) => `${categoryLabel(c, authority).label} ${h(e.total.hours[c.field])}`),
    ...(e.total.hours.sim > 0 ? [`Simulator ${h(e.total.hours.sim)}`] : []),
    `Landings ${landingsOf(e.total.counts)}${e.total.counts.nightLandings ? ` (${e.total.counts.nightLandings} night)` : ""}`,
    ...(e.total.counts.autolands > 0 ? [`Autolands ${e.total.counts.autolands}`] : []),
    "",
    ...e.recent.map((w) => `Last ${w.label.toLowerCase()} ${h(w.block)}`),
  ]
  if (e.years.length) lines.push("", ...e.years.map((y) => `${y.span} ${h(y.block)}, ${plural(y.sectors, "sector")}`))
  if (e.types.length) lines.push("", ...e.types.map((t) => `${t.type} ${h(t.hours.block)}`))
  return lines.join("\n")
}
