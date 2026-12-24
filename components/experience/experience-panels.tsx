"use client"

/**
 * What an Experience row opens, in the detail panel: one TYPE in full, the PIC
 * under supervision nobody has signed for, or an entry of hours from before
 * this logbook.
 */

import { useMemo, useState } from "react"
import { ChevronRight, PenLine, Trash2 } from "lucide-react"
import { ActionRow, ActionStack } from "@/components/ui/action-row"
import { DateRow } from "@/components/ui/date-row"
import { DetailFormPanel, ReadingPanel } from "@/components/ui/detail-form-panel"
import { FormSection } from "@/components/ui/form-section"
import { SettingsRow } from "@/components/ui/settings-row"
import { usePreferences } from "@/components/providers/preferences-provider"
import { SignatureDialog } from "@/components/signature-dialog"
import { useCrewHistory, useFlights, usePersonnel } from "@/hooks/data"
import { useDraft } from "@/hooks/use-draft"
import { signFlights, unsignFlights, updatePersonnel } from "@/lib/db"
import { showToast, showUndoToast } from "@/lib/utils/undo-toast"
import { getAirportDisplayCode } from "@/lib/utils/airport-display"
import { EXIT_MS } from "@/lib/motion"
import { formatDay, formatDayRange } from "@/lib/utils/date"
import { COUNT_FIELDS, HOUR_FIELDS, parseHours, type BroughtForward, type CountField, type Experience, type HourField, type TypeExperience, type UnsignedGroup } from "@/lib/utils/experience"
import { TIME_CATEGORIES, categoryLabel, timeCategory, type LogbookAuthority } from "@/lib/utils/logbook-rules"
import { normalizeAircraftType } from "@/lib/utils/parsers/shared/aircraft-type-map"
import { formatMinutesDisplay } from "@/lib/utils/time"
import { PlainRow } from "./figures"

const COUNT_LABEL: Record<CountField, string> = {
  sectors: "Sectors",
  dayTakeoffs: "Day Takeoffs",
  nightTakeoffs: "Night Takeoffs",
  dayLandings: "Day Landings",
  nightLandings: "Night Landings",
  autolands: "Autolands",
}

export function TypePanel({ type }: { type: TypeExperience }) {
  const { preferences } = usePreferences()
  const { authority } = preferences.logging
  const hours = (min: number) => formatMinutesDisplay(min, preferences.display.timeFormat)
  const held = TIME_CATEGORIES.filter((c) => type.hours[c.field] > 0)
  return (
    <ReadingPanel title={type.type} description={type.last ? `Last flown ${formatDay(type.last)}` : undefined}>
      <FormSection title="Hours">
        <PlainRow label="Total" value={hours(type.hours.block)} />
        <PlainRow label="Last 12 Months" value={hours(type.recentBlock)} />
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

/**
 * PIC under supervision with no captain's signature on it, by the captain who
 * would give it — most hours first — with the next flight rostered together:
 * that is when it can be asked for. The captain signs the whole list at once
 * (24 Dec 2026: 137 sectors, each to be opened and signed on its own, is a
 * backlog nobody clears), or a sector opens the flight, where it is signed alone.
 */
export function UnsignedPanel({ experience, onOpenFlight }: { experience: Experience; onOpenFlight: (id: string) => void }) {
  const { preferences } = usePreferences()
  const history = useCrewHistory()
  const [signing, setSigning] = useState<UnsignedGroup | null>(null)
  const hours = (min: number) => formatMinutesDisplay(min, preferences.display.timeFormat)
  const { groups, unsigned } = experience.supervised
  const name = categoryLabel(timeCategory("picusTime"), preferences.logging.authority).label
  const code = (icao: string, iata: string) => getAirportDisplayCode(icao, iata, preferences.display.airportIdentifier) || "—"
  return (
    <ReadingPanel title={`${name} Not Signed`} description={unsigned > 0 ? `${hours(unsigned)} in all. A captain can sign their whole list at once.` : "Every sector is signed."}>
      {groups.map((g) => {
        const next = g.picId ? history.get(g.picId)?.next : null
        const open = signable(g)
        return (
          <FormSection key={g.picId || g.picName || "none"} title={g.picName || "No PIC Named"} action={<span className="ml-3 shrink-0 text-xs font-semibold tabular-nums text-foreground">{hours(g.minutes)}</span>}>
            {next && (
              <p className="row-divider px-4 py-2.5 text-sm text-muted-foreground">
                Next together {formatDay(next.date)}
                {next.flightNumber && ` · ${next.flightNumber}`}
              </p>
            )}
            {g.flights.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onOpenFlight(f.id)}
                className="row-divider flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left text-sm transition-colors active:bg-secondary/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              >
                <span className="w-[4.75rem] shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">{formatDay(f.date, { weekday: false })}</span>
                <span className="shrink-0 font-medium text-foreground">{f.flightNumber || "—"}</span>
                <span className="min-w-0 flex-1 truncate text-foreground/80">
                  {code(f.departureIcao, f.departureIata)}–{code(f.arrivalIcao, f.arrivalIata)}
                </span>
                <span className="shrink-0 tabular-nums text-foreground">{formatMinutesDisplay(minutesOf(f.picusTime), preferences.display.timeFormat)}</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            ))}
            {/* One is signed on the flight; a set, here. */}
            {g.picName && open.length > 1 && (
              <div className="p-3">
                <ActionRow label={`Sign ${open.length} Sectors`} icon={<PenLine aria-hidden />} onClick={() => setSigning(g)} />
              </div>
            )}
          </FormSection>
        )
      })}
      {signing && <SignSet key={signing.picId || signing.picName} group={signing} name={name} onClose={() => setSigning(null)} />}
    </ReadingPanel>
  )
}

/** The sectors of a captain's list one signature may go on: nothing signed already (by the co-pilot, say) or locked. */
const signable = (g: UnsignedGroup) => g.flights.filter((f) => !f.signature && !f.isLocked)

/** The captain signs their list: the same screen a flight is signed on, saying what it covers. */
function SignSet({ group, name, onClose }: { group: UnsignedGroup; name: string; onClose: () => void }) {
  const { preferences } = usePreferences()
  const { personnel } = usePersonnel()
  const { refresh } = useFlights()
  // The list as it stood when it was opened: what the captain was shown is what is signed.
  const [flights] = useState(() => signable(group))
  const [open, setOpen] = useState(true)
  const hours = formatMinutesDisplay(flights.reduce((n, f) => n + minutesOf(f.picusTime), 0), preferences.display.timeFormat)
  const id = group.picId || group.picName
  const crew = useMemo(
    () => [{ id, name: group.picName, role: "pic" as const, licenseNumber: personnel.find((p) => p.id === group.picId)?.licenceNumber }],
    [id, group, personnel],
  )
  const ids = flights.map((f) => f.id)
  return (
    <SignatureDialog
      open={open}
      onClose={() => {
        setOpen(false)
        // Unmounted once its exit has played.
        window.setTimeout(onClose, EXIT_MS)
      }}
      title={`Sign ${flights.length} Sectors`}
      covers={`${formatDayRange(flights[flights.length - 1].date, flights[0].date)} · ${hours} ${name}`}
      flightCrew={crew}
      onClear={() => {}}
      onLicenseUpdate={(crewId, licenceNumber) => {
        if (group.picId) void updatePersonnel(crewId, { licenceNumber })
      }}
      onSave={(signature) => {
        void signFlights(ids, signature)
          .then(async (signed) => {
            await refresh()
            showUndoToast(`${signed.length} sectors signed by ${group.picName}`, async () => {
              await unsignFlights(signed, signature)
              await refresh()
            })
          })
          .catch((err) => {
            console.error("[Experience] Signing a set failed:", err)
            void refresh()
            showToast("Not every sector was signed. Try again.")
          })
      }}
    />
  )
}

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
      description="Flown before your first entry in this logbook."
      dirty={!entry || dirty}
      canSave={!blocked}
      saving={saving}
      status={blocked}
      error={error}
      onSave={() => void save()}
      onCancel={() => (entry ? reset() : onCancelNew())}
    >
      <FormSection title="Which Hours">
        <SettingsRow label="Aircraft Type" value={values.type} onChange={(v) => set("type", v)} placeholder="All Types" uppercase maxLength={8} />
        <DateRow label="Up To" value={values.until} onChange={(v) => set("until", v)} placeholder="Not Set" clearable />
        {twice > 0 && (
          <p className="px-4 py-3 text-sm text-status-warning" role="status">
            {twice} {twice === 1 ? "sector" : "sectors"} in this logbook {twice === 1 ? "is" : "are"} dated on or before then, and would count twice.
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
