"use client";

/**
 * A roster duty, added or edited by hand, in the DETAIL panel.
 *
 * The roster is otherwise import-only, which meant a standby the company
 * phoned through — or one the report got wrong — could not be recorded at all.
 * Flights need no equivalent: the logbook has always taken a new entry.
 *
 * Tapping a duty opens it beside the month on a tablet and as the full-screen
 * detail overlay on a phone, the way a flight opens in the logbook. It used to
 * be a sheet over the whole content region, which covered the roster it was
 * chosen from.
 *
 * The form holds a DRAFT (`useDraft`): only what the pilot has changed, over
 * the live record, so a pull landing while it is open moves every field they
 * have not touched.
 */

import { useMemo, useState } from "react";
import { ChevronRight, Trash2 } from "lucide-react";

import { DateRow } from "@/components/ui/date-row";
import { DetailFormPanel } from "@/components/ui/detail-form-panel";
import { FormSection } from "@/components/ui/form-section";
import { TimeRow } from "@/components/ui/time-row";
import { SettingsRow, SelectRow, ToggleRow } from "@/components/ui/settings-row";
import { SwipeableCard } from "@/components/swipeable-card";
import { useDraft } from "@/hooks/use-draft";
import { refreshAllData, useFlights } from "@/hooks/data";
import { usePreferences } from "@/components/providers/preferences-provider";
import { useCheckTimes } from "@/hooks/use-check-times";
import { addScheduleEntry, deleteFlight, deleteScheduleEntry, restoreFlight, restoreScheduleEntry, updateScheduleEntry } from "@/lib/db";
import type { DutyType, ScheduleEntry } from "@/types/entities/roster.types";
import { cn } from "@/lib/utils";
import { HOME_CLOCK } from "@/lib/utils/home-clock";
import { isValidHHMM } from "@/lib/utils/time";
import { formatDay, formatDayRange, formatLocalYMD, parseYMDLocal } from "@/lib/utils/date";
import { shownHours, storedHours } from "@/lib/utils/shown-time";
import { stationLocal } from "@/lib/utils/station-local";
import { dutiesOnDays, homeDayOf, knownCodes, utcDateFor, type KnownCode } from "@/lib/utils/roster/stand-down";
import { showUndoToast } from "@/lib/utils/undo-toast";
import { isOpenDay } from "@/lib/utils/roster/days-off";
import { MAX_PERIOD_DAYS, daysBetween, planDutyPeriod } from "@/lib/utils/duty-period";

/**
 * The kinds a pilot can enter by hand.
 *
 * `flight` is deliberately absent: flights live in the logbook and nowhere
 * else, and a flight in the roster would be a parallel record needing
 * reconciliation — which is what made the old roster heavy.
 */
const DUTY_TYPES: { value: DutyType; label: string }[] = [
  { value: "standby", label: "Standby" },
  { value: "backup", label: "Backup" },
  { value: "training", label: "Training" },
  { value: "ground", label: "Ground Duty" },
  { value: "positioning", label: "Positioning" },
  { value: "leave", label: "Leave" },
  { value: "off", label: "Day Off" },
];

/** A code as the company writes one of this kind, for a pilot whose roster has none yet. */
const CODE_EXAMPLE: Partial<Record<DutyType, string>> = { standby: "SBYC", backup: "BKUP", training: "EBT1", ground: "GND", positioning: "POS", leave: "ALL", off: "LOFF" };

/** Kinds that may have no hours yet: an Available Day, a course still to be timed. */
const HOURS_OPTIONAL = new Set<DutyType>(["ground", "training"]);

/** Kinds that occupy a window of the day rather than the whole of it. */
const HAS_WINDOW = new Set<DutyType>([
  "standby",
  "training",
  "ground",
  "positioning",
]);

/** The calendar date `n` days after `ymd`. */
const addDays = (ymd: string, n: number) => {
  const d = parseYMDLocal(ymd);
  d.setDate(d.getDate() + n);
  return d;
};

/** Kinds the pilot is not at work on: what is rostered on those days comes off. */
const NOT_WORKING = new Set<DutyType>(["leave", "off"]);

interface DutyFields {
  from: string;
  to: string;
  dutyType: DutyType;
  dutyCode: string;
  description: string;
  start: string;
  end: string;
}

/** The form's fields, its days and hours on the pilot's own clock (`shownHours`). */
function fieldsOf(entries: readonly ScheduleEntry[], defaultDate: string | undefined, zulu: boolean): DutyFields {
  const first = entries[0];
  const day = first?.date ?? defaultDate ?? homeDayOf(Date.now());
  return {
    dutyType: first?.dutyType ?? "standby",
    dutyCode: first?.dutyCode ?? "",
    description: first?.dutyDescription ?? "",
    ...shownHours({ from: day, to: entries[entries.length - 1]?.date ?? day, start: first?.reportTime ?? "", end: first?.debriefTime ?? "" }, zulu || (!!first && !HAS_WINDOW.has(first.dutyType))),
  };
}

/**
 * A duty, or a PERIOD of one — "LOFF 12–15 Nov" — from the first day to the
 * last. The roster stores a day per entry (see `lib/utils/duty-period.ts` for
 * why), and a run of the same whole-day duty is one card; this edits it as
 * the card shows it: From and To move its ends, the fields change every day
 * of it, and its DAYS are listed under it — tap one to change only that day,
 * swipe one to remove only that day.
 *
 * `entries` empty is a NEW duty from `defaultDate` (To may run it over
 * several days at once — a week of leave entered in one go). Key the panel on
 * the period's first id (or the day, for a new one), so a different duty
 * starts a fresh draft.
 */
export function DutyDetailPanel({
  entries,
  all,
  defaultDate,
  onSaved,
  onCancelNew,
  onOpenDay,
  onRemoveDay,
}: {
  /** The period being edited, in date order: its days, one, or none (new). */
  entries: readonly ScheduleEntry[];
  /** Every live roster duty, so a period grown into its neighbour adopts it. */
  all: readonly ScheduleEntry[];
  /** A new duty's date (YYYY-MM-DD) — the day it was added from. */
  defaultDate?: string;
  /** After a save, with the id of the entry on the period's first day. */
  onSaved: (firstId: string) => Promise<unknown> | void;
  /** New only: close the empty form. */
  onCancelNew?: () => void;
  /** Open ONE day of the period on its own. */
  onOpenDay?: (entry: ScheduleEntry) => void;
  /** Remove ONE day of the period (soft, with an Undo). */
  onRemoveDay?: (entry: ScheduleEntry) => void;
}) {
  const isNew = entries.length === 0;
  const { display } = usePreferences().preferences;
  const zulu = display.useZuluTime;
  const base = useMemo(() => fieldsOf(entries, defaultDate, zulu), [entries, defaultDate, zulu]);
  const { values, set, reset, dirty } = useDraft(base);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { from, to, dutyType, dutyCode, description, start, end } = values;
  const wantsWindow = HAS_WINDOW.has(dutyType);
  // As it is stored, in UTC: what everything below the form works from.
  const utc = useMemo(() => storedHours({ from, to, start, end }, zulu || !wantsWindow), [from, to, start, end, zulu, wantsWindow]);
  const dayCount = daysBetween(from, to).length;

  // The company's own codes for this kind of duty, off the roster held.
  const codes = useMemo(() => (isNew || dutyType !== base.dutyType ? knownCodes(all, dutyType) : []), [isNew, base.dutyType, all, dutyType]);
  const takeCode = (c: KnownCode) => {
    set("dutyCode", c.code);
    set("description", c.description);
    if (!wantsWindow || !c.start || !c.end) return;
    // The code's hours are the company's local ones ("0600L"): the day chosen
    // stays the day AT HOME, and From goes to the UTC date of that start.
    const homeDay = isValidHHMM(start) && from ? homeDayOf(Date.parse(`${utc.from}T${utc.start}:00Z`)) : from;
    const first = homeDay ? utcDateFor(homeDay, c.start) : "";
    const hours = shownHours({ from: first, to: first && formatLocalYMD(addDays(first, dayCount - 1)), start: c.start, end: c.end }, zulu);
    if (homeDay && to >= from) {
      set("from", hours.from);
      set("to", hours.to);
    }
    set("start", hours.start);
    set("end", hours.end);
  };
  // What the window is on the clock at home, with its day, where the form is in another.
  const atHome = (time: string, nextDay: boolean) =>
    utc.from && isValidHHMM(time)
      ? (stationLocal(Date.parse(`${utc.from}T${time}:00Z`) + (nextDay ? 86_400_000 : 0), { offsetHours: 8, code: "WSSS", home: true }, display) ?? undefined)
      : undefined;

  // Leave or a day off is INSTEAD of what was rostered then, and any duty
  // instead of a Backup or an Available Day: said, each with its switch, and
  // taken off as it is saved.
  const { flights } = useFlights();
  const timesOn = useCheckTimes();
  const moved = isNew || from !== base.from || to !== base.to || dutyType !== base.dutyType;
  const rostered = useMemo(
    () => {
      if (!moved || !from || !to) return [];
      const others = all.filter((e) => !entries.some((own) => own.id === e.id));
      if (NOT_WORKING.has(dutyType)) return dutiesOnDays(flights, others, from, to, timesOn);
      if (dutyType === "backup") return [];
      const at = (day: string) => (wantsWindow && isValidHHMM(utc.start) ? homeDayOf(Date.parse(`${day}T${utc.start}:00Z`)) : day);
      return dutiesOnDays([], others.filter(isOpenDay), at(utc.from), at(utc.to), timesOn);
    },
    [dutyType, wantsWindow, utc, moved, flights, all, entries, from, to, timesOn],
  );
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());

  // Why Save is unavailable, said out loud. The rows' placeholders ("SBYC",
  // "06:00", "18:00") read as filled-in values, so an unavailable Save with
  // no reason looked like the form was broken.
  const missing: string[] = [];
  if (!from) missing.push("a first day");
  if (!to || (from && to < from)) missing.push("a last day on or after the first");
  else if (dayCount > MAX_PERIOD_DAYS) missing.push(`a period of at most ${MAX_PERIOD_DAYS} days`);
  if (!dutyCode.trim()) missing.push("a code");
  if (wantsWindow && !(HOURS_OPTIONAL.has(dutyType) && !start && !end)) {
    if (!isValidHHMM(start)) missing.push("a start time");
    if (!isValidHHMM(end)) missing.push("an end time");
    else if (isValidHHMM(start) && start === end) missing.push("an end time different from the start");
  }
  const blockedReason = missing.length
    ? `Needs ${missing.length > 1 ? missing.slice(0, -1).join(", ") + " and " + missing[missing.length - 1] : missing[0]}`
    : null;

  /** `left`: the form has gone, and only what was typed is kept. */
  const save = async (left = false) => {
    if (blockedReason || saving) return;
    setSaving(true);
    setError(null);
    try {
      // Stored in UTC, the same frame the parser writes and everything
      // downstream reads, whatever clock the form is in.
      const fields = {
        dutyType,
        dutyCode: dutyCode.trim().toUpperCase(),
        dutyDescription: description.trim() || undefined,
        reportTime: wantsWindow && utc.start ? utc.start : undefined,
        debriefTime: wantsWindow && utc.end ? utc.end : undefined,
      };
      const plan = planDutyPeriod({ editing: entries, all, from: utc.from, to: utc.to, fields });
      let firstId = plan.firstId;
      for (const u of plan.updates) {
        if (!(await updateScheduleEntry(u.id, u.patch))) throw new Error("Duty not found");
      }
      for (const day of plan.creates) {
        const created = await addScheduleEntry({
          ...fields,
          date: day,
          timeReference: "UTC",
          sectors: [],
          crew: [],
          importedAt: Date.now(),
        });
        if (day === utc.from) firstId = created.id;
      }
      for (const id of plan.deletes) await deleteScheduleEntry(id);
      if (!firstId) throw new Error("Nothing saved");
      // The leave first: stopped between the two, nothing rostered is lost.
      const off = rostered.filter((d) => !kept.has(d.id));
      const flightIds = off.flatMap((d) => d.flightIds);
      const entryIds = off.flatMap((d) => d.entryIds);
      for (const id of flightIds) await deleteFlight(id);
      for (const id of entryIds) await deleteScheduleEntry(id);
      if (left) await refreshAllData();
      else await onSaved(firstId);
      reset();
      if (off.length > 0) {
        showUndoToast(`${off.map((d) => d.label).join(", ")} taken off`, async () => {
          for (const id of flightIds) await restoreFlight(id);
          for (const id of entryIds) await restoreScheduleEntry(id);
          await refreshAllData();
        });
      }
    } catch (err) {
      console.error("[Roster] Saving duty failed:", err);
      setError("Couldn't save this duty. Try again.");
      if (left) throw err;
    } finally {
      setSaving(false);
    }
  };

  const first = entries[0];
  const isPeriod = entries.length > 1;
  return (
    <DetailFormPanel
      title={isNew ? "New Duty" : first.dutyCode || "Duty"}
      description={isPeriod ? `${formatDayRange(base.from, base.to)} · ${entries.length} days` : undefined}
      dirty={isNew || dirty}
      canSave={!blockedReason}
      saving={saving}
      status={blockedReason}
      error={error}
      onSave={() => void save()}
      unsaved={dirty ? (isNew ? "New duty" : first.dutyCode || "Duty") : null}
      onKeep={() => save(true)}
      onCancel={() => {
        setError(null);
        if (isNew) onCancelNew?.();
        else reset();
      }}
    >
      <FormSection title="Duty">
        <DateRow
          label="From"
          value={from}
          onChange={(v) => {
            set("from", v);
            // A period cannot end before it starts: moving From past To takes To along.
            if (to < v) set("to", v);
          }}
          required
        />
        <DateRow
          label="To"
          value={to}
          onChange={(v) => set("to", v)}
          description={dayCount > 1 ? `${dayCount} days` : undefined}
          required
        />
        <SelectRow
          label="Type"
          value={dutyType}
          onValueChange={(v) => set("dutyType", v as DutyType)}
          options={DUTY_TYPES}
        />
        <SettingsRow
          label="Code"
          value={dutyCode}
          onChange={(v) => set("dutyCode", v)}
          placeholder={codes[0]?.code ?? CODE_EXAMPLE[dutyType]}
          uppercase
          required
        />
        {codes.length > 0 && (
          <div role="group" aria-label="Codes used on your roster" className="row-divider flex gap-1.5 overflow-x-auto px-4 py-2.5 scrollbar-hide">
            {codes.map((c) => (
              <button
                key={c.code}
                type="button"
                aria-pressed={dutyCode.trim().toUpperCase() === c.code}
                aria-label={c.description ? `${c.code}, ${c.description}` : c.code}
                onClick={() => takeCode(c)}
                className={cn(
                  "control-surface h-9 min-w-10 shrink-0 rounded-full px-3 text-[13px] font-medium text-foreground",
                  dutyCode.trim().toUpperCase() === c.code && "control-surface-primary font-semibold",
                )}
              >
                {c.code}
              </button>
            ))}
          </div>
        )}
        <SettingsRow
          label="Description"
          value={description}
          onChange={(v) => set("description", v)}
          placeholder={codes[0]?.description || "Optional"}
        />
      </FormSection>

      {rostered.length > 0 && (
        <FormSection title="Take Off the Roster">
          {rostered.map((d) => (
            <ToggleRow
              key={d.id}
              label={d.label}
              description={formatDay(d.day)}
              checked={!kept.has(d.id)}
              onCheckedChange={(on) =>
                setKept((prev) => {
                  const next = new Set(prev);
                  if (on) next.delete(d.id);
                  else next.add(d.id);
                  return next;
                })
              }
            />
          ))}
        </FormSection>
      )}

      {wantsWindow && (
        <FormSection title={`${dayCount > 1 ? "Window Each Day" : "Window"}${zulu ? " (UTC)" : ` (${HOME_CLOCK})`}`}>
          <TimeRow label="Start" value={start} onChange={(v) => set("start", v)} zone={zulu ? "UTC" : HOME_CLOCK} description={atHome(utc.start, false)} required={!HOURS_OPTIONAL.has(dutyType)} />
          <TimeRow
            label="End"
            value={end}
            onChange={(v) => set("end", v)}
            zone={zulu ? "UTC" : HOME_CLOCK}
            description={atHome(utc.end, isValidHHMM(utc.start) && utc.end <= utc.start)}
            required={!HOURS_OPTIONAL.has(dutyType)}
          />
        </FormSection>
      )}

      {isPeriod && (
        // Each day of the period, as the roster stores it: tap one to change
        // that day alone (13 Nov's LOFF turned into a standby), swipe one to
        // remove it. Either leaves the rest of the period as it is.
        <FormSection title="Days">
          {entries.map((entry) => (
            <SwipeableCard
              key={entry.id}
              id={`duty-day-${entry.id}`}
              variant="row"
              separated
              actions={
                onRemoveDay
                  ? [
                      {
                        ariaLabel: `Remove ${formatDay(entry.date)}`,
                        icon: <Trash2 className="h-4 w-4" />,
                        variant: "destructive",
                        onClick: () => onRemoveDay(entry),
                      },
                    ]
                  : []
              }
            >
              <button
                type="button"
                onClick={() => onOpenDay?.(entry)}
                className="flex w-full items-center gap-3 px-4 py-3.5 text-left"
              >
                <span className="min-w-0 flex-1 text-foreground">{formatDay(entry.date)}</span>
                <span className="text-muted-foreground">{entry.dutyCode}</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            </SwipeableCard>
          ))}
        </FormSection>
      )}
    </DetailFormPanel>
  );
}
