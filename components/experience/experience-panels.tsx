"use client"

/**
 * What a row of the Summary opens, in the detail panel: one TYPE in full, the PIC
 * under supervision nobody has signed for, or an entry of hours from before
 * this logbook.
 */

import { useFlightDay } from "@/hooks/use-flight-day"
import { useMemo, useState } from "react"
import { ChevronRight, PenLine, Search, Send, Trash2, X } from "lucide-react"
import { ActionRow, ActionStack } from "@/components/ui/action-row"
import { DateRow } from "@/components/ui/date-row"
import { DetailFormPanel, ReadingPanel } from "@/components/ui/detail-form-panel"
import { FormSection } from "@/components/ui/form-section"
import { SettingsRow } from "@/components/ui/settings-row"
import { usePreferences } from "@/components/providers/preferences-provider"
import { SignSet, signable } from "./sign-set"
import { LinkStatus } from "@/components/signing/link-status"
import { SendToSign, type SendTo } from "@/components/signing/send-to-sign"
import { linkFor, useAmended, useSignRequests } from "@/hooks/data/use-sign-requests"
import { useCrewHistory, usePersonnel } from "@/hooks/data"
import { useDraft } from "@/hooks/use-draft"
import { findEntries, flightSearchFields, prepareTerm } from "@/lib/utils/logbook-search"
import { monthName } from "@/lib/utils/calendar-period"
import { getAirportDisplayCode } from "@/lib/utils/airport-display"
import { plural } from "@/lib/utils/string"
import { formatDay } from "@/lib/utils/date"
import { COUNT_FIELDS, HOUR_FIELDS, certifiedMinutes, parseHours, type BroughtForward, type CountField, type Experience, type HourField, type TypeExperience, type UnsignedGroup } from "@/lib/utils/experience"
import { TIME_CATEGORIES, categoryLabel, timeCategory, type LogbookAuthority } from "@/lib/utils/logbook-rules"
import { normalizeAircraftType } from "@/lib/utils/parsers/shared/aircraft-type-map"
import { formatMinutesDisplay } from "@/lib/utils/time"
import { FigureRow, FigureSection, PlainRow } from "./figures"

const COUNT_LABEL: Record<CountField, string> = {
  sectors: "Sectors",
  dayTakeoffs: "Day Takeoffs",
  nightTakeoffs: "Night Takeoffs",
  dayLandings: "Day Landings",
  nightLandings: "Night Landings",
  autolands: "Autolands",
}

export function TypePanel({ type, period }: { type: TypeExperience; /** The page's period, by name. */ period: string }) {
  const { preferences } = usePreferences()
  const { authority } = preferences.logging
  const hours = (min: number) => formatMinutesDisplay(min, preferences.display.timeFormat)
  const held = TIME_CATEGORIES.filter((c) => type.hours[c.field] > 0)
  return (
    <ReadingPanel title={type.type} description={type.last ? `Last flown ${formatDay(type.last)}` : undefined}>
      <FormSection title="Hours">
        <PlainRow label="Total" value={hours(type.hours.block)} />
        <PlainRow label={period} value={hours(type.periodBlock)} />
        {held.map((c) => (
          <PlainRow key={c.field} label={categoryLabel(c, authority).label} value={hours(type.hours[c.field])} />
        ))}
      </FormSection>
      <FormSection title="Takeoffs & Landings">
        {COUNT_FIELDS.filter((k) => k === "sectors" || type.counts[k] > 0).map((k) => (
          <PlainRow key={k} label={COUNT_LABEL[k]} value={String(type.counts[k])} />
        ))}
      </FormSection>
    </ReadingPanel>
  )
}

/** A calendar year, month by month; each makes the page that month, where its flights are. */
export function YearPanel({ year, onOpen }: { year: Experience["years"][number]; onOpen: (span: string) => void }) {
  const { preferences } = usePreferences()
  const hours = (min: number) => formatMinutesDisplay(min, preferences.display.timeFormat)
  return (
    <ReadingPanel title={year.span}>
      <FigureSection title="Months" columns={["Sectors", "Block"]} opens>
        {year.months.map((m) => (
          <FigureRow key={m.span} label={monthName(m.span)} period={String(m.sectors)} total={hours(m.block)} onOpen={() => onOpen(m.span)} />
        ))}
        <FigureRow label={`All of ${year.span}`} period={String(year.sectors)} total={hours(year.block)} onOpen={() => onOpen(year.span)} />
      </FigureSection>
    </ReadingPanel>
  )
}

/**
 * PIC under supervision with no captain's signature on it, by the captain who
 * would give it, whoever is flown with next first, then most hours: that is
 * when it can be asked for. The captain signs the whole list at once
 * (24 Dec 2026: 137 sectors, each to be opened and signed on its own, is a
 * backlog nobody clears), or a sector opens the flight, where it is signed alone.
 */
export function UnsignedPanel({ experience, onOpenFlight }: { experience: Experience; onOpenFlight: (id: string) => void }) {
  const { preferences } = usePreferences()
  const dayOf = useFlightDay()
  const history = useCrewHistory()
  const [signing, setSigning] = useState<UnsignedGroup | null>(null)
  const [sending, setSending] = useState<SendTo | null>(null)
  const links = useSignRequests(true)
  const amended = new Set(useAmended().map((a) => a.flight.id))
  const hours = (min: number) => formatMinutesDisplay(min, preferences.display.timeFormat)
  const { groups: byHours, unsigned } = experience.supervised
  // Whoever is flown with next comes first: that is who can be asked. The rest by hours.
  const groups = useMemo(() => {
    const at = (g: UnsignedGroup) => (g.picId && history.get(g.picId)?.next?.date) || "~"
    return byHours.toSorted((a, b) => at(a).localeCompare(at(b)) || b.minutes - a.minutes)
  }, [byHours, history])
  const count = groups.reduce((n, g) => n + g.flights.length, 0)
  // Found as in the logbook; what is signed or sent is then what was found.
  const [query, setQuery] = useState("")
  const { personnel } = usePersonnel()
  const fields = useMemo(() => {
    const nameOf = new Map(personnel.map((p) => [p.id, p.name]))
    return groups.map((g) => g.flights.map((f) => flightSearchFields(f, { dayOf, cardNameOf: (id) => (id && nameOf.get(id)) || null })))
  }, [groups, personnel, dayOf])
  const shown = useMemo(() => {
    if (!query.trim()) return groups
    const found = new Set(findEntries(groups.flatMap((g) => g.flights), fields.flat(), [prepareTerm(query)]))
    return groups.flatMap((g) => {
      const flights = g.flights.filter((f) => found.has(f))
      return flights.length ? [{ ...g, flights, minutes: flights.reduce((n, f) => n + minutesOf(f.picusTime) - certifiedMinutes(f), 0) }] : []
    })
  }, [groups, fields, query])
  const name = categoryLabel(timeCategory("picusTime"), preferences.logging.authority).label
  const code = (icao: string, iata: string) => getAirportDisplayCode(icao, iata, preferences.display.airportIdentifier) || "—"
  return (
    <ReadingPanel title={`${name} Not Signed`} description={unsigned > 0 ? `${plural(count, "sector")} · ${hours(unsigned)}` : "All signed"}>
      {count > SEARCH_FROM && (
        <FormSection>
          <label className="flex min-h-12 items-center gap-3 px-4">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Name, route or month"
              aria-label="Search the sectors not signed"
              enterKeyHint="search"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              className="h-12 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} aria-label="Clear" className="-mr-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground">
                <X className="h-4 w-4" aria-hidden />
              </button>
            )}
          </label>
        </FormSection>
      )}
      {shown.length === 0 && count > 0 && <p className="px-4 text-center text-sm text-muted-foreground">None found</p>}
      {shown.map((g) => {
        const next = g.picId ? history.get(g.picId)?.next : null
        const open = signable(g).filter((f) => !amended.has(f.id))
        const link = linkFor(links, open.map((f) => f.id))
        return (
          <FormSection key={g.picId || g.picName || "none"} title={g.picName || "No PIC Named"} action={<span className="ml-3 shrink-0 text-xs font-semibold tabular-nums text-foreground">{hours(g.minutes)}</span>}>
            {next && (
              <p className="row-divider px-4 py-2.5 text-sm text-muted-foreground">
                Next together {formatDay(dayOf(next))}
                {next.flightNumber && ` · ${next.flightNumber}`}
              </p>
            )}
            {g.flights.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onOpenFlight(f.id)}
                className="row-divider flex min-h-11 w-full items-center gap-2 px-4 max-[350px]:gap-1.5 max-[350px]:px-3 py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              >
                <span className="w-[4.75rem] max-[350px]:w-[4.5rem] shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">{formatDay(dayOf(f), { weekday: false })}</span>
                <span className="shrink-0 font-medium text-foreground">{f.flightNumber || "—"}</span>
                <span className="min-w-0 flex-1 truncate text-foreground/80">
                  {code(f.departureIcao, f.departureIata)}–{code(f.arrivalIcao, f.arrivalIata)}
                  {amended.has(f.id) && <span className="text-status-warning"> · to accept</span>}
                  {f.signature && <span className="text-status-warning"> · changed since signed</span>}
                </span>
                <span className="shrink-0 tabular-nums text-foreground">{formatMinutesDisplay(minutesOf(f.picusTime) - certifiedMinutes(f), preferences.display.timeFormat)}</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground max-[350px]:hidden" aria-hidden />
              </button>
            ))}
            {/* One is signed on the flight; a set, here. Or they are sent it. */}
            {g.picName && open.length > 0 && (
              <div className="p-3">
                {link && <LinkStatus request={link} className="px-1 pb-2" />}
                <div className="flex gap-2">
                  {open.length > 1 && <ActionRow label={`Sign ${open.length}`} icon={<PenLine aria-hidden />} onClick={() => setSigning(g)} />}
                  <ActionRow
                    label={link ? "Send Again" : "Send to Sign"}
                    icon={<Send aria-hidden />}
                    onClick={() => setSending({ flights: open, signer: { personId: g.picId, name: g.picName, role: "pic" } })}
                  />
                </div>
              </div>
            )}
          </FormSection>
        )
      })}
      {signing && <SignSet key={signing.picId || signing.picName} group={signing} name={name} onClose={() => setSigning(null)} />}
      <SendToSign to={sending} onClose={() => setSending(null)} />
    </ReadingPanel>
  )
}

/** A list longer than a screen or two is searched. */
const SEARCH_FROM = 12

const minutesOf = (hhmm: string | undefined) => parseHours(hhmm ?? "") ?? 0

type BeforeFields = { type: string; until: string } & Record<HourField, string> & Record<CountField, string>

function fieldsOf(entry: BroughtForward | null): BeforeFields {
  return {
    type: entry?.type ?? "",
    until: entry?.until ?? "",
    ...Object.fromEntries(HOUR_FIELDS.map((k) => [k, entry?.hours[k] ? formatMinutesDisplay(entry.hours[k]!) : ""])),
    ...Object.fromEntries(COUNT_FIELDS.map((k) => [k, entry?.counts[k] ? String(entry.counts[k]) : ""])),
  } as BeforeFields
}

/** The categories the pilot's rules keep, plus any this entry already holds. */
function offered(authority: LogbookAuthority, entry: BroughtForward | null): { key: HourField; label: string }[] {
  return TIME_CATEGORIES.filter((c) => c.recognisedBy.includes(authority) || !!entry?.hours[c.field]).map((c) => ({ key: c.field, label: categoryLabel(c, authority).label }))
}

/**
 * Hours from before this logbook, one entry a type — the carried-forward line
 * of a new paper logbook. Typed as they are written there: "3200:30", "3200.5".
 */
export function BeforePanel({
  entry,
  overlap,
  onSave,
  onCancelNew,
  onDelete,
}: {
  /** Null: a new one. */
  entry: BroughtForward | null
  /** Sectors of this logbook the entry's dates already cover. */
  overlap: (e: Pick<BroughtForward, "type" | "until">) => number
  onSave: (e: BroughtForward) => Promise<void>
  onCancelNew: () => void
  onDelete: (e: BroughtForward) => void
}) {
  const { authority } = usePreferences().preferences.logging
  const base = useMemo(() => fieldsOf(entry), [entry])
  const { values, set, reset, dirty } = useDraft(base)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const categories = offered(authority, entry)
  const block = parseHours(values.block)
  const unread = [{ key: "block" as HourField, label: "Total Time" }, ...categories, { key: "sim" as HourField, label: "Simulator" }].find((c) => parseHours(values[c.key]) === null)
  const over = block ? categories.find((c) => (parseHours(values[c.key]) ?? 0) > block) : undefined
  const blocked = unread
    ? `${unread.label}: write it as 3200:30 or 3200.5`
    : !block && !parseHours(values.sim)
      ? "Needs the total time"
      : over
        ? `${over.label} is more than the total time`
        : null
  const type = normalizeAircraftType(values.type.trim().toUpperCase())
  const twice = overlap({ type, until: values.until })

  const save = async () => {
    if (blocked || saving) return
    setSaving(true)
    setError(null)
    try {
      await onSave({
        id: entry?.id ?? crypto.randomUUID(),
        type,
        until: values.until,
        hours: Object.fromEntries(HOUR_FIELDS.flatMap((k) => (parseHours(values[k]) ? [[k, parseHours(values[k])]] : []))),
        counts: Object.fromEntries(COUNT_FIELDS.flatMap((k) => (Number(values[k]) > 0 ? [[k, Math.round(Number(values[k]))]] : []))),
      })
      reset()
    } catch (err) {
      console.error("[Experience] Saving hours failed:", err)
      setError("Couldn't save these hours. Try again.")
    } finally {
      setSaving(false)
    }
  }

  /** On leaving the field it reads as the app writes hours: "3200.5" becomes 3200:30. */
  const hourRow = (key: HourField, label: string, required = false) => (
    <SettingsRow
      key={key}
      label={label}
      required={required}
      description={parseHours(values[key]) === null ? "As 3200:30 or 3200.5" : key !== "sim" && block && (parseHours(values[key]) ?? 0) > block ? "More than the total time" : undefined}
      value={values[key]}
      onChange={(v) => set(key, v)}
      onBlur={() => {
        const min = parseHours(values[key])
        if (min !== null) set(key, min ? formatMinutesDisplay(min) : "")
      }}
      placeholder="0:00"
    />
  )

  return (
    <DetailFormPanel
      title={entry ? entry.type || "All Types" : "Hours Before"}
      dirty={!entry || dirty}
      canSave={!blocked}
      saving={saving}
      status={blocked}
      error={error}
      onSave={() => void save()}
      unsaved={dirty ? "Hours" : null}
      onKeep={save}
      onCancel={() => (entry ? reset() : onCancelNew())}
    >
      <FormSection title="Which Hours">
        <SettingsRow label="Aircraft Type" value={values.type} onChange={(v) => set("type", v)} placeholder="All Types" uppercase maxLength={8} />
        <DateRow label="Up To" value={values.until} onChange={(v) => set("until", v)} placeholder="Not Set" clearable />
        {twice > 0 && (
          <p className="px-4 py-3 text-sm text-status-warning" role="status">
            {twice} {twice === 1 ? "sector" : "sectors"} in this logbook {twice === 1 ? "is" : "are"} dated by then, and would count twice.
          </p>
        )}
      </FormSection>
      <FormSection title="Hours">
        {hourRow("block", "Total Time", true)}
        {categories.map((c) => hourRow(c.key, c.label))}
        {hourRow("sim", "Simulator")}
      </FormSection>
      <FormSection title="Takeoffs & Landings">
        {COUNT_FIELDS.map((k) => (
          <SettingsRow key={k} label={COUNT_LABEL[k]} value={values[k]} onChange={(v) => set(k, v.replace(/\D/g, ""))} inputMode="numeric" placeholder="0" />
        ))}
      </FormSection>
      {entry && (
        <ActionStack>
          <ActionRow label="Delete These Hours" destructive icon={<Trash2 aria-hidden />} onClick={() => onDelete(entry)} />
        </ActionStack>
      )}
    </DetailFormPanel>
  )
}
