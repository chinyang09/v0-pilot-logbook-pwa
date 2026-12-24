"use client"

import { Plus, Trash2 } from "lucide-react"
import { usePreferences } from "@/components/providers/preferences-provider"
import { ActionRow, ActionStack } from "@/components/ui/action-row"
import { DateRow } from "@/components/ui/date-row"
import { ReadingPanel } from "@/components/ui/detail-form-panel"
import { FormSection } from "@/components/ui/form-section"
import { ReadOnlyRow, SelectRow } from "@/components/ui/settings-row"
import { TimeRow } from "@/components/ui/time-row"
import { formatDay } from "@/lib/utils/date"
import { hhmmToMinutes, minutesToHHMM } from "@/lib/utils/time"
import { changesOf, checkTimesOf, underRegulation, type CheckTimes } from "@/lib/utils/roster/duty-times"
import { warmUpRuleOf } from "@/lib/briefing/warm-up"
import { showToast, showUndoToast } from "@/lib/utils/undo-toast"
import { DEFAULT_FTL_LIMITS } from "@/types/entities/roster.types"
import type { DutyTimeChange } from "@/types/db/stores.types"

const dayText = (ymd: string) => formatDay(ymd, { weekday: false })
const nextDay = (ymd: string) => new Date(Date.parse(`${ymd}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

/** Report and debrief: lengths of time, off the app's own wheel. */
function TimesRows({ times, onChange }: { times: CheckTimes; onChange: (t: CheckTimes) => void }) {
  const under = underRegulation(times)
  return (
    <>
      <TimeRow label="Report" description="Before Scheduled Out" duration value={minutesToHHMM(times.report)} shown={`${times.report} min`} onChange={(v) => onChange({ ...times, report: hhmmToMinutes(v) })} />
      <TimeRow label="Debrief" description="After the last In" duration value={minutesToHHMM(times.debrief)} shown={`${times.debrief} min`} onChange={(v) => onChange({ ...times, debrief: hhmmToMinutes(v) })} />
      {under && (
        <p role="status" className="row-divider px-4 py-2.5 text-[13px] text-status-warning">
          {under}
        </p>
      )}
    </>
  )
}

const IDLE = ["none", "0", "1", "2", "3", "4", "5", "6", "7", "8", "10"] as const
type Idle = (typeof IDLE)[number]
const idleValue = (m: number | null): Idle => (m !== null && (IDLE as readonly string[]).includes(String(m)) ? (String(m) as Idle) : "none")
const idleOptions = IDLE.map((value) => ({ value, label: value === "none" ? "Not Set" : value === "0" ? "None" : `${value} min` }))

/**
 * What the pilot's COMPANY sets — when they report, how long the debrief runs,
 * how long to warm the engines — beside what the regulation does (the owner,
 * 24 Dec 2026: "adjustable through settings … it can change anytime or
 * between companies"). Report and debrief are DATED: a change applies from its
 * day, and the duties before it keep what was in force when they were flown.
 *
 * The regulation itself is said, not chosen: the FDP tables, the rest rules and
 * the limits are CAAS's, and a set of four hour limits under another name was
 * never another regulation.
 */
export function CompanyRulesSection() {
  const { preferences, updateDutyTimes } = usePreferences()
  const d = preferences.dutyTimeDefaults
  const changes = changesOf(d)
  const base = checkTimesOf({ ...d, changes: [] })("")
  const warm = warmUpRuleOf(d)
  const l = DEFAULT_FTL_LIMITS

  const write = (next: DutyTimeChange[]) => void updateDutyTimes({ changes: [...next].sort((a, b) => a.from.localeCompare(b.from)) })
  const replace = (from: string, c: DutyTimeChange) => write(changes.map((x) => (x.from === from ? c : x)))
  const add = () => {
    let from = new Date().toISOString().slice(0, 10)
    while (changes.some((c) => c.from === from)) from = nextDay(from)
    write([...changes, { from, ...checkTimesOf(d)(from) }])
  }
  const move = (c: DutyTimeChange, from: string) => {
    if (!from || from === c.from) return
    if (changes.some((x) => x.from === from)) return showToast(`${dayText(from)} already has a change`)
    replace(c.from, { ...c, from })
  }
  const remove = (c: DutyTimeChange) => {
    write(changes.filter((x) => x.from !== c.from))
    showUndoToast(`Change from ${dayText(c.from)} removed`, async () => write(changes))
  }

  return (
    <ReadingPanel title="Company Rules" description="What duties, FDP, rest and the brief are worked out by.">
      {[...changes].reverse().map((c) => (
        <FormSection
          key={c.from}
          title={`From ${dayText(c.from)}`}
          action={
            <button
              type="button"
              aria-label={`Remove the change from ${dayText(c.from)}`}
              onClick={() => remove(c)}
              className="relative -my-1 text-muted-foreground transition-colors after:absolute after:-inset-3 after:content-[''] hover:text-destructive"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          }
        >
          <DateRow label="From" value={c.from} onChange={(from) => move(c, from)} />
          <TimesRows times={checkTimesOf(d)(c.from)} onChange={(t) => replace(c.from, { ...c, ...t })} />
        </FormSection>
      ))}
      <FormSection title={changes.length ? `Before ${dayText(changes[0].from)}` : "Report and Debrief"}>
        <TimesRows times={base} onChange={(t) => void updateDutyTimes({ minutesBeforeOut: t.report, minutesAfterIn: t.debrief })} />
      </FormSection>
      <ActionStack>
        <ActionRow label="Add a Change" icon={<Plus />} onClick={add} />
        <p className="px-1 text-[13px] text-muted-foreground">For a new company or manual: duties before its date keep the old times.</p>
      </ActionStack>
      <FormSection title="Engine Warm-Up">
        <TimeRow
          label="Engines Off Over"
          description="Then the longer idle after start"
          duration
          value={minutesToHHMM(warm.afterMin)}
          shown={minutesToHHMM(warm.afterMin).replace(/^0/, "")}
          onChange={(v) => void updateDutyTimes({ warmUpAfterMin: hhmmToMinutes(v) || warm.afterMin })}
        />
        <SelectRow<Idle> label="Longer Idle" description={warm.longMin === null ? "Until set, the brief says to cater time" : undefined} value={idleValue(warm.longMin)} options={idleOptions} onValueChange={(v) => void updateDutyTimes({ warmUpLongMin: v === "none" ? null : Number(v) })} />
        <SelectRow<Idle> label="Shorter Idle" value={idleValue(warm.shortMin)} options={idleOptions} onValueChange={(v) => void updateDutyTimes({ warmUpShortMin: v === "none" ? null : Number(v) })} />
      </FormSection>
      <FormSection title="Regulation">
        <ReadOnlyRow label="FDP and Rest" value="CAAS · ANR-121" />
        <ReadOnlyRow label="Duty 14d" value={`${l.maxDuty14Days} hours`} />
        <ReadOnlyRow label="Duty 28d" value={`${l.maxDuty28Days} hours`} />
        <ReadOnlyRow label="Flight 28d" value={`${l.maxFlight28Days} hours`} />
        <ReadOnlyRow label="Flight 12m" value={`${l.maxFlight365Days} hours`} />
      </FormSection>
    </ReadingPanel>
  )
}
