"use client"

/**
 * The company's crew logbook beside the pilot's own (`logbook-compare.ts`): what
 * each comes to, and the flights the two tell differently, each opening its own.
 * The day and night ones go to crew records as a message, to be put right there.
 */

import { useFlightDay } from "@/hooks/use-flight-day"
import { Fragment, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import useSWR from "swr"
import { ChevronRight, Share2 } from "lucide-react"
import { FormSection } from "@/components/ui/form-section"
import { FoldRow, ReadOnlyRow } from "@/components/ui/settings-row"
import { ActionRow } from "@/components/ui/action-row"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useAirportCode } from "@/hooks/use-airport-code"
import { useDBReady } from "@/hooks/data/use-db"
import { setNextPageTransition } from "@/lib/layout/page-transition"
import { cn } from "@/lib/utils"
import { zoneOf } from "@/lib/utils/home-clock"
import { formatDay, formatDayAt } from "@/lib/utils/date"
import { compareWithCompany, correctionsText, differenceText, type FlightDifference } from "@/lib/utils/roster/logbook-compare"
import { getLastLogbookRead } from "@/lib/utils/roster/report-tracking"
import { shareText } from "@/lib/utils/share-flight"
import { formatMinutesDisplay } from "@/lib/utils/time"
import { formatInstant } from "@/lib/utils/tz-format"
import { flightInstantMs } from "@/lib/airports/code-changes"
import { showToast } from "@/lib/utils/undo-toast"
import type { FlightLog } from "@/types/entities/flight.types"

const flightsOf = (n: number) => `${n} ${n === 1 ? "flight" : "flights"}`

export function CompanyLogbook({ flights }: { flights: readonly FlightLog[] }) {
  const { isReady } = useDBReady()
  const { data: read } = useSWR(isReady ? "idb:logbook-read" : null, getLastLogbookRead)
  const { display } = usePreferences().preferences
  const codes = useAirportCode()
  const dayOf = useFlightDay()
  const router = useRouter()
  const [open, setOpen] = useState<string | null>(null)
  const compared = useMemo(() => (read ? compareWithCompany(read, flights) : null), [read, flights])
  if (!read || !compared) return null

  const { company, mine } = compared.totals
  const short = (icao: string | undefined, iata: string) => codes.short(icao, iata)
  const route = (d: FlightDifference) => `${short(d.company.depIcao, d.company.dep)}–${short(d.company.arrIcao, d.company.arr)}`
  const clock = (date: string, hhmm: string, out?: string) => formatInstant(flightInstantMs(date, hhmm, out) ?? 0, display)
  const go = (id: string) => {
    setNextPageTransition("push")
    router.push(`/logbook?selected=${id}`, { scroll: false })
  }
  const share = async () => {
    const done = await shareText(correctionsText(compared.dayNight, route, (d) => formatDay(d, { weekday: false })))
    if (done === "copied") showToast("Corrections copied")
    else if (done === "failed") showToast("Couldn't share the corrections")
  }
  const figures: [string, string, string][] = [
    ["Block", formatMinutesDisplay(company.blockMinutes, display.timeFormat), formatMinutesDisplay(mine.blockMinutes, display.timeFormat)],
    ["Takeoffs, Day / Night", `${company.dayTakeoffs} / ${company.nightTakeoffs}`, `${mine.dayTakeoffs} / ${mine.nightTakeoffs}`],
    ["Landings, Day / Night", `${company.dayLandings} / ${company.nightLandings}`, `${mine.dayLandings} / ${mine.nightLandings}`],
  ]
  const lists: [string, FlightDifference[]][] = [
    ["Day or Night Differs", compared.dayNight],
    ["Pilot Flying Differs", compared.flew],
    ["Times Differ", compared.times],
  ]
  const alone: [string, { key: string; date: string; label: string; id?: string }[]][] = [
    ["Not in Your Logbook", compared.onlyCompany.map((c) => ({ key: `${c.date}${c.out}`, date: dayOf({ date: c.date, outTime: c.out }), label: `${short(c.depIcao, c.dep)}–${short(c.arrIcao, c.arr)} ${clock(c.date, c.out)}` }))],
    ["Not in the Company's", compared.onlyMine.map((f) => ({ key: f.id, id: f.id, date: dayOf(f), label: `${f.flightNumber} ${short(f.departureIcao, f.departureIata)}–${short(f.arrivalIcao, f.arrivalIata)}`.trim() }))],
  ]
  const same = [...lists, ...alone].every(([, l]) => l.length === 0)
  const row = "flex w-full items-center gap-3 px-4 py-2.5 text-left"

  return (
    <FormSection title="Company Logbook">
      {read.generatedAt !== null && <ReadOnlyRow label="Report Generated" value={`${formatDayAt(read.generatedAt, zoneOf(display.useZuluTime))} ${formatInstant(read.generatedAt, display)}`} />}
      <table className="row-divider w-full text-sm tabular-nums">
        <thead>
          <tr className="text-[13px] text-muted-foreground">
            <th className="py-2 pl-4 text-left font-medium">{flightsOf(company.flights)}</th>
            <th className="px-2 py-2 text-right font-medium">Company</th>
            <th className="py-2 pr-4 text-right font-medium">Yours</th>
          </tr>
        </thead>
        <tbody>
          {figures.map(([label, theirs, ours]) => (
            <tr key={label}>
              <td className="pb-2.5 pl-4 text-foreground">{label}</td>
              <td className="whitespace-nowrap px-2 pb-2.5 text-right text-muted-foreground">{theirs}</td>
              <td className="whitespace-nowrap pb-2.5 pr-4 text-right">{ours}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {same && <ReadOnlyRow label="Differences" value="None" />}
      {lists.map(([label, list]) =>
        list.length === 0 ? null : (
          <Fragment key={label}>
            <FoldRow label={label} held={flightsOf(list.length)} open={open === label} onToggle={() => setOpen(open === label ? null : label)} />
            {open === label && (
              <>
                {list === compared.dayNight && (
                  <div className="row-divider p-3">
                    <ActionRow label="Share for Crew Records" icon={<Share2 aria-hidden />} onClick={() => void share()} />
                  </div>
                )}
                <ul className="row-divider">
                  {list.map((d) => (
                    <li key={d.flight.id} className="row-divider">
                      <button type="button" onClick={() => go(d.flight.id)} className={cn(row, "transition-colors hover:bg-secondary/50 active:bg-secondary/50")}>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm">
                            {d.flight.flightNumber} {route(d)} <span className="text-muted-foreground">{formatDay(dayOf(d.flight), { weekday: false })}</span>
                          </span>
                          {differenceText(d, clock).map((line) => (
                            <span key={line} className="block text-xs tabular-nums text-muted-foreground">{line}</span>
                          ))}
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Fragment>
        ),
      )}
      {alone.map(([label, list]) =>
        list.length === 0 ? null : (
          <Fragment key={label}>
            <FoldRow label={label} held={flightsOf(list.length)} open={open === label} onToggle={() => setOpen(open === label ? null : label)} />
            {open === label && (
              <ul className="row-divider">
                {list.map((f) => (
                  <li key={f.key} className="row-divider">
                    {f.id ? (
                      <button type="button" onClick={() => go(f.id!)} className={cn(row, "text-sm transition-colors hover:bg-secondary/50 active:bg-secondary/50")}>
                        <span className="min-w-0 flex-1 truncate">{f.label}</span>
                        <span className="shrink-0 text-muted-foreground">{formatDay(f.date, { weekday: false })}</span>
                      </button>
                    ) : (
                      <div className={cn(row, "text-sm")}>
                        <span className="min-w-0 flex-1 truncate">{f.label}</span>
                        <span className="shrink-0 text-muted-foreground">{formatDay(f.date, { weekday: false })}</span>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Fragment>
        ),
      )}
    </FormSection>
  )
}
