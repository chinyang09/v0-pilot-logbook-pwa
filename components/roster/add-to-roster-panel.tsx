"use client"

/**
 * The duty just checked, onto the roster — Add to Roster in the Legality Check.
 *
 * A standby or ground duty needs nothing more than its code, and the company's
 * own for those hours is already in. A flight duty needs its sectors: a flight
 * number and where it goes. Crewing says no more than that on the phone, so
 * the times between the report and the last IN are spread as a first guess,
 * and Look Up Times reads the published ones.
 *
 * The check is read again on the times as they stand here, because a schedule
 * that brings the pilot back an hour later may not be the duty that was legal.
 */

import { useMemo, useState } from "react"
import { Search } from "lucide-react"
import { ActionRow, ActionStack } from "@/components/ui/action-row"
import { AirportField } from "@/components/airport-field"
import { LegalityAnswer, type AnswerWords } from "@/components/roster/legality-answer"
import { DetailFormPanel } from "@/components/ui/detail-form-panel"
import { FormSection } from "@/components/ui/form-section"
import { ReadOnlyRow, SettingsRow } from "@/components/ui/settings-row"
import { TimeRow } from "@/components/ui/time-row"
import { useScheduleEntries } from "@/hooks/data"
import { useAirlineCode } from "@/hooks/use-airline-code"
import { lookup } from "@/lib/lookup/client"
import { normalizeFlightNumber } from "@/lib/lookup/flight-suggest"
import { addToRoster } from "@/lib/utils/add-to-roster"
import { formatDay } from "@/lib/utils/date"
import { withAirlinePrefix } from "@/lib/utils/flight-seed"
import {
  askedOf,
  chained,
  clockFrom,
  entryOf,
  guessSectors,
  replacedBy,
  returnNumber,
  sectorsBlocked,
  usualCode,
  type AcceptedSector,
} from "@/lib/utils/roster/accepted-duty"
import { DEFAULT_HOME_BASE, isOpenDay } from "@/lib/utils/roster/days-off"
import { homeDayOf } from "@/lib/utils/roster/stand-down"
import type { CheckTimesOn } from "@/lib/utils/roster/duty-times"
import { buildDutyTimeline } from "@/lib/utils/roster/duty-timeline"
import { dutyName } from "@/lib/utils/roster/duty-timeline"
import { checkLegality, type AskedDuty } from "@/lib/utils/roster/legality-check"
import { hhmmToMinutes } from "@/lib/utils/time"
import { showUndoToast } from "@/lib/utils/undo-toast"
import type { FlightLog } from "@/types/entities/flight.types"
import type { Currency, DutyPeriod } from "@/types/entities/roster.types"
import { useAirportCode } from "@/hooks/use-airport-code"

const HOME = DEFAULT_HOME_BASE[0]
/** Where the last duty ended, by ICAO; home where the row says nothing usable. */
const icaoOr = (code: string | undefined) => (code && /^[A-Z]{4}$/.test(code) ? code : HOME)
const KIND = { flight: "Flight Duty", standby: "Standby", ground: "Ground Duty" } as const

export function AddToRosterPanel({
  asked,
  dutyPeriods,
  held,
  flightsById,
  currencies,
  timesOn,
  zone,
  offsetMs,
  words,
  onCancel,
  onAdded,
}: {
  asked: readonly AskedDuty[]
  dutyPeriods: DutyPeriod[]
  held?: ReadonlySet<string>
  flightsById: ReadonlyMap<string, FlightLog>
  currencies: readonly Currency[]
  timesOn: CheckTimesOn
  /** The clock the check was asked in. */
  zone: "SGT" | "UTC"
  offsetMs: number
  words: AnswerWords
  onCancel: () => void
  onAdded: () => void
}) {
  const { short } = useAirportCode()
  const { scheduleEntries } = useScheduleEntries()
  const airline = useAirlineCode()
  const [now] = useState(() => Date.now())
  const before = useMemo(() => buildDutyTimeline(dutyPeriods, flightsById), [dutyPeriods, flightsById])

  /* ── The sectors of each flight duty ─────────────────────────────────── */
  const [sectors, setSectors] = useState<Record<string, AcceptedSector[]>>(() =>
    Object.fromEntries(
      asked
        .filter((a) => a.kind === "flight")
        .map((a) => {
          // Where the duty before it ended: a layover leaves from there.
          const last = before.filter((b) => b.startMs < a.reportMs && b.id !== a.insteadOf && b.sectors.length > 0).at(-1)
          return [a.id, guessSectors(a, icaoOr(last?.sectors.at(-1)?.to), HOME, timesOn)]
        }),
    ),
  )
  const change = (id: string, at: number, patch: Partial<AcceptedSector>) =>
    setSectors((all) => ({ ...all, [id]: chained(all[id].map((s, i) => (i === at ? { ...s, ...patch } : s))) }))
  const setNumber = (id: string, at: number, value: string) =>
    setSectors((all) => {
      const was = all[id]
      // The way back is numbered off the way out, until the pilot numbers it.
      const follows = at % 2 === 0 && was[at + 1] && was[at + 1].flightNumber === returnNumber(was[at].flightNumber)
      return { ...all, [id]: was.map((s, i) => (i === at ? { ...s, flightNumber: value } : follows && i === at + 1 ? { ...s, flightNumber: returnNumber(value) } : s)) }
    })

  /* ── The published times ─────────────────────────────────────────────── */
  const [looking, setLooking] = useState(false)
  const [found, setFound] = useState<string | null>(null)
  const numbered = Object.values(sectors).some((list) => list.some((s) => normalizeFlightNumber(s.flightNumber).length >= 1))
  const lookUp = async () => {
    setLooking(true)
    setFound(null)
    const missed: string[] = []
    let failed = false
    let usual = false
    for (const [id, list] of Object.entries(sectors)) {
      const next = [...list]
      for (let i = 0; i < next.length; i++) {
        const s = next[i]
        if (!s.flightNumber.trim()) continue
        const number = normalizeFlightNumber(withAirlinePrefix(s.flightNumber, airline))
        const day = new Date(s.outMs).toISOString()
        const answer = await lookup.flightSuggest(number, day.slice(0, 10), day.slice(11, 16))
        if (!answer.ok) {
          if (answer.status !== 404) failed = true
          missed.push(number)
          continue
        }
        const a = answer.data
        const [out, inn] = [Date.parse(a.scheduledDeparture ?? ""), Date.parse(a.scheduledArrival ?? "")]
        const timed = Number.isFinite(out) && Number.isFinite(inn) && inn > out
        if (a.basis === "usual") usual = true
        next[i] = {
          ...s,
          flightNumber: number,
          from: i === 0 && a.origin?.icao ? a.origin.icao : s.from,
          to: a.destination?.icao || s.to,
          ...(timed ? { outMs: out, inMs: inn, times: a.basis === "usual" ? ("usual" as const) : ("schedule" as const) } : {}),
        }
      }
      setSectors((all) => ({ ...all, [id]: chained(next) }))
    }
    setLooking(false)
    setFound(
      missed.length > 0
        ? `${missed.join(", ")} ${failed ? "couldn't be looked up. Check the connection." : missed.length > 1 ? "aren't on the schedule." : "isn't on the schedule."}`
        : usual
          ? "Not published yet · usual times"
          : null,
    )
  }

  /* ── The codes of the others ─────────────────────────────────────────── */
  const [codes, setCodes] = useState<Record<string, { code?: string; description?: string }>>({})
  const codeOf = (a: AskedDuty) => {
    const usual = usualCode(scheduleEntries, a.kind === "standby" ? "standby" : "ground", a.reportMs, a.endMs)
    return { code: codes[a.id]?.code ?? usual.code, description: codes[a.id]?.description ?? usual.description }
  }

  /* ── The check, on the duty as it stands here ────────────────────────── */
  const asIs = useMemo(() => asked.map((a) => askedOf(a, sectors[a.id] ?? [])), [asked, sectors])
  const result = useMemo(
    () => checkLegality({ duties: dutyPeriods, asked: asIs, flightsById, currencies, timesOn, held }),
    [dutyPeriods, asIs, flightsById, currencies, timesOn, held],
  )
  const leaving = before.filter((b) => asked.some((a) => a.insteadOf === b.id))
  // A Backup or an Available Day it falls on: the free day is what became this.
  const openDays = scheduleEntries.filter((e) => isOpenDay(e) && asIs.some((a) => homeDayOf(a.reportMs) <= e.date && homeDayOf(a.endMs) >= e.date))

  /* ── Writing it ──────────────────────────────────────────────────────── */
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const blocked = Object.values(sectors).map(sectorsBlocked).find(Boolean) ?? null
  const save = async () => {
    if (blocked || saving) return
    setSaving(true)
    setError(null)
    try {
      const replaced = replacedBy(asked, dutyPeriods)
      const done = await addToRoster({
        flights: asked
          .filter((a) => a.kind === "flight")
          .map((a) => ({ reportMs: a.reportMs, sectors: sectors[a.id].map((s) => ({ ...s, flightNumber: withAirlinePrefix(s.flightNumber.trim().toUpperCase(), airline) })) })),
        entries: asked
          .filter((a) => a.kind !== "flight")
          .map((a) => {
            const { code, description } = codeOf(a)
            return entryOf(a, code, description, now)
          }),
        replaced: { ...replaced, entryIds: [...new Set([...replaced.entryIds, ...openDays.map((e) => e.id)])] },
        timesOn,
      })
      if (!done) {
        setError("The duty it replaces has been flown, signed or locked.")
        setSaving(false)
        return
      }
      const first = asked[0]
      const what = asked.length > 1 ? `${asked.length} duties` : KIND[first.kind]
      showUndoToast(`${what} added · ${words.day(first.reportMs)}`, done.undo)
      onAdded()
    } catch (err) {
      console.error("[Roster] adding failed:", err)
      setError("Couldn't add it. Try again.")
      setSaving(false)
    }
  }

  const clockIn = (ms: number) => new Date(ms + offsetMs).toISOString().slice(11, 16)
  const timed = (s: AcceptedSector, i: number, list: readonly AcceptedSector[], which: "outMs" | "inMs") => {
    if (s.times === "usual") return "Usual time"
    // The first OUT and the last IN are what crewing gave.
    const given = (which === "outMs" && i === 0) || (which === "inMs" && i === list.length - 1)
    return s.times === "guess" && !given ? "A first guess" : undefined
  }

  return (
    <DetailFormPanel
      title="Add to Roster"
      // Said at the top too: the answer is under the form.
      description={`${asked.length > 1 ? `${asked.length} duties` : `${KIND[asked[0].kind]} · ${words.day(asked[0].reportMs)}`}${result.legal ? "" : " · Not Legal"}`}
      dirty
      canSave={!blocked && !looking}
      saving={saving}
      status={blocked}
      error={error}
      saveLabel="Add"
      onSave={() => void save()}
      onCancel={onCancel}
    >
      {asked.map((a, n) => {
        const name = asked.length > 1 ? `${KIND[a.kind]} ${n + 1}` : KIND[a.kind]
        if (a.kind !== "flight") {
          const { code, description } = codeOf(a)
          const set = (patch: { code?: string; description?: string }) => setCodes((all) => ({ ...all, [a.id]: { ...all[a.id], ...patch } }))
          return (
            <FormSection key={a.id} title={`${name} · ${words.day(a.reportMs)}`}>
              <ReadOnlyRow label="Hours" value={`${words.clock(a.reportMs)}–${words.clock(a.endMs)}${words.sameDay(a.reportMs, a.endMs) ? "" : ` ${words.day(a.endMs)}`}`} />
              <SettingsRow label="Code" value={code} onChange={(v) => set({ code: v })} uppercase maxLength={8} placeholder={a.kind === "standby" ? "SBY" : "GND"} />
              <SettingsRow label="Description" value={description} onChange={(v) => set({ description: v })} placeholder="Optional" />
            </FormSection>
          )
        }
        const list = sectors[a.id]
        return list.map((s, i) => (
          <FormSection key={`${a.id}-${i}`} title={`${asked.length > 1 ? `Duty ${n + 1} · ` : ""}Sector ${i + 1} · ${words.day(s.outMs)}`}>
            <SettingsRow label="Flight #" value={s.flightNumber} onChange={(v) => setNumber(a.id, i, v)} uppercase maxLength={8} placeholder={airline ? `${airline}…` : "Optional"} />
            {i === 0 ? <AirportField label="From" icao={s.from} onChange={(from) => change(a.id, i, { from })} /> : <ReadOnlyRow label="From" value={short(s.from)} />}
            <AirportField label="To" icao={s.to} onChange={(to) => change(a.id, i, { to })} />
            <TimeRow
              label="Out"
              description={timed(s, i, list, "outMs")}
              value={clockIn(s.outMs)}
              shown={words.clock(s.outMs)}
              zone={zone}
              onChange={(t) => {
                if (!t) return
                const outMs = clockFrom(i === 0 ? a.reportMs : list[i - 1].inMs, hhmmToMinutes(t), offsetMs)
                change(a.id, i, { outMs, inMs: clockFrom(outMs + 60_000, hhmmToMinutes(clockIn(s.inMs)), offsetMs), times: "pilot" })
              }}
            />
            <TimeRow
              label="In"
              description={timed(s, i, list, "inMs")}
              value={clockIn(s.inMs)}
              shown={words.clock(s.inMs)}
              zone={zone}
              onChange={(t) => t && change(a.id, i, { inMs: clockFrom(s.outMs + 60_000, hhmmToMinutes(t), offsetMs), times: "pilot" })}
            />
          </FormSection>
        ))
      })}

      {Object.keys(sectors).length > 0 && (
        <ActionStack>
          <ActionRow label={looking ? "Looking Up…" : "Look Up Times"} icon={<Search aria-hidden />} disabled={!numbered || looking} onClick={() => void lookUp()} />
          {found && (
            <p role="status" className="px-1 text-xs text-muted-foreground">
              {found}
            </p>
          )}
        </ActionStack>
      )}

      {leaving.length + openDays.length > 0 && (
        <FormSection title="Goes to the Bin">
          {leaving.map((b) => (
            <ReadOnlyRow key={b.id} label={dutyName(b)} value={words.day(b.startMs)} />
          ))}
          {openDays.map((e) => (
            <ReadOnlyRow key={e.id} label={e.dutyCode || "Duty"} value={formatDay(e.date)} />
          ))}
        </FormSection>
      )}

      <LegalityAnswer result={result} {...words} />
    </DetailFormPanel>
  )
}
