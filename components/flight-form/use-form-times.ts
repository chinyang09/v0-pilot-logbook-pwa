/** The form's times: the picker, NOW, tracking's times to confirm, and what each row says of its own. */
import { shownDay, dateOn } from "@/lib/utils/shown-time";
import { useCallback, useMemo } from "react";
import { userDb } from "@/lib/db/user-db";
import { formatDay, isWithinADayOfToday } from "@/lib/utils/date";
import { haptic } from "@/lib/utils/haptics";
import { useDayKey } from "@/hooks/use-day-key";
import { nextTimeField } from "@/lib/utils/time-entry";
import { flightFieldLabel } from "@/lib/utils/field-labels";
import { type FlightLog, isLiveFlight } from "@/lib/db";
import { isBlockFollowingField } from "@/lib/utils/flight-calculations";
import { useCheckTimes } from "@/hooks/use-check-times";
import { getCurrentTimeUTC, isValidHHMM, formatClockDisplay, minutesToHHMM, hhmmToMinutes } from "@/lib/utils/time";
import { dateForOut, dateForRetime } from "@/lib/utils/flight-day";
import { sectorStartMs, COMPLETE_EARLY_MS } from "@/lib/utils/flight-to-complete";
import { formatScheduledDuration } from "@/components/flight-card-body";
import { checkOooi, type OooiField } from "@/lib/utils/oooi-sequence";
import { showToast } from "@/lib/utils/undo-toast";
import type { EntryType } from "@/types/entities/flight.types";
import type { DisplayPreferences } from "@/types/db/stores.types";
import { rememberTimes, aheadInMs } from "@/lib/utils/retime";
import { trackedStateOf, confirmTrackedPatch, trackedGap } from "@/lib/utils/tracked-times";
import { PHOTO_ROW_DAYS } from "@/components/flight-form/options";
import { utcDay, SESSION_ROW_LABEL, TIME_ROW_LABEL } from "@/components/flight-form/time-rows";
import type { FormRecord } from "@/components/flight-form/use-form-record";
import { useFormPhoto } from "@/components/flight-form/use-form-photo";

export function useFormTimes(
  { formData, setFormData, formDataRef, updateField, markManualOverride, zulu }: FormRecord,
  {
    entryKind,
    photoRead,
    activeTimePicker,
    setActiveTimePicker,
    clockSeparator,
  }: {
    entryKind: EntryType;
    photoRead: ReturnType<typeof useFormPhoto>["photoRead"];
    activeTimePicker: string | null;
    setActiveTimePicker: (field: string | null) => void;
    clockSeparator: DisplayPreferences["clockSeparator"];
  },
) {
  // Handle time picker
  const handleTimeSelect = useCallback(
    (time: string, next?: string) => {
      if (activeTimePicker) {
        updateField(activeTimePicker as keyof FlightLog, time);
        // An OUT, or a new schedule, on the other side of midnight UTC takes
        // the flight's date with it — said, as NOW says it.
        const row = formDataRef.current as FlightLog;
        if (activeTimePicker === "scheduledOut" && time !== row.scheduledOut) rememberTimes(row);
        // Said where the day the pilot READS moved: 0750 to 0810 at home is
        // two UTC dates and one morning.
        const onDay = (day: string) => {
          if (!day || day === row.date) return;
          updateField("date", day);
          const now = shownDay({ date: day, outTime: activeTimePicker === "outTime" ? time : row.outTime, scheduledOut: activeTimePicker === "scheduledOut" ? time : row.scheduledOut }, zulu);
          if (now !== shownDay(row, zulu)) showToast(`Flight date is now ${formatDay(now)}`);
        };
        // The flight's first time: the date so far is the day the pilot chose.
        if ((activeTimePicker === "outTime" || activeTimePicker === "scheduledOut") && !row.outTime && !row.scheduledOut) onDay(dateOn(row.date, time, zulu));
        else if (activeTimePicker === "outTime") onDay(dateForOut(row, time));
        // A way back is never retimed to before its way out was in.
        else if (activeTimePicker === "scheduledOut")
          void userDb.flights
            .where("date")
            .between(utcDay(row.date, -1), utcDay(row.date, 1), true, true)
            .toArray()
            .then((near) => aheadInMs([row, ...near.filter((f) => f.id !== row.id && isLiveFlight(f))], row))
            .catch(() => null)
            .then((ahead) => {
              if (formDataRef.current.id === row.id) onDay(dateForRetime(row, time, ahead));
            });
        // An hour category entered by hand is the pilot's. Equal to the block
        // it simply follows the block (as USE does); any other figure is a
        // pin no recalculation touches (`categoryState`).
        if (isBlockFollowingField(activeTimePicker)) markManualOverride(activeTimePicker, true);
        // On to the next blank time, the sheet staying up; else the picker
        // closes itself.
        if (next) setActiveTimePicker(next);
      }
    },
    [activeTimePicker, updateField, formDataRef, zulu, markManualOverride, setActiveTimePicker]
  );

  // NOW stamps the clock as it reads this minute, so it belongs to a flight
  // happening today (a day either side, for a duty across midnight UTC). On
  // last June's flight it offered to write today's time into a blank OFF.
  const dayKey = useDayKey();
  const canStampNow = isWithinADayOfToday(formData.date, dayKey);

  const setNowTime = useCallback(
    (field: keyof FlightLog) => {
      const now = getCurrentTimeUTC();
      haptic("tap");
      updateField(field, now);
      if (field !== "outTime") return;
      // Off blocks NOW is off blocks today: the flight is keyed on that UTC
      // date (`nowStampPatch`, the Flight Deck's own rule), and a day that
      // moves under a tap is said, never silent.
      const today = new Date().toISOString().slice(0, 10);
      const row = formDataRef.current as FlightLog;
      if (row.date === today) return;
      updateField("date", today);
      const day = shownDay({ date: today, outTime: now }, zulu);
      if (row.date && day !== shownDay(row, zulu)) showToast(`Flight date is now ${formatDay(day)}`);
    },
    [formDataRef, updateField, zulu]
  );
  // The form knows where the flight is in its own sequence: the first of
  // OUT / OFF / ON / IN still blank is the one that happens next.
  // Only OUT and IN outside a flight flown: a passenger is not told when the
  // wheels left, and a simulator has none — the form pointed at Off next.
  const wheels = entryKind === "flight";
  const sim = entryKind === "simulator";
  const nextStamp = canStampNow
    ? (wheels ? (["outTime", "offTime", "onTime", "inTime"] as const) : (["outTime", "inTime"] as const)).find((k) => !formData[k]) ?? null
    : null;
  // Flight tracking's times, as they stand against the form's: held back
  // (shown muted in a blank row) or as written and never confirmed.
  const trackedFields = trackedStateOf(formData as FlightLog);
  const toConfirm = trackedFields.size > 0 && !formData.isLocked && !formData.signature;
  // Confirm: the tracked times into the blank rows, the tracking marked
  // confirmed — the times are then the flight's own, the marks gone (the
  // owner, 22 Dec 2026: there was no way to say "checked, correct").
  const confirmTracked = useCallback(() => {
    const patch = confirmTrackedPatch(formDataRef.current as FlightLog, Date.now());
    if (!patch) return;
    haptic("tap");
    setFormData((prev) => ({ ...prev, ...patch }));
  }, [formDataRef, setFormData]);
  // How the four times sit against each other: "+1" on a time on the next
  // UTC day, a warning on one out of order, a long block called out on the
  // Total Time row (`checkOooi`). Said, never enforced.
  const oooi = useMemo(
    () => checkOooi({ outTime: formData.outTime, offTime: formData.offTime, onTime: formData.onTime, inTime: formData.inTime }),
    [formData.outTime, formData.offTime, formData.onTime, formData.inTime]
  );
  // Scheduled In the day after Scheduled Out: "+1" the same way.
  const scheduled = useMemo(
    () => checkOooi({ outTime: formData.scheduledOut, inTime: formData.scheduledIn }),
    [formData.scheduledOut, formData.scheduledIn]
  );
  // A flight not flown yet has no block: its Total Time read "0:00" beside a
  // schedule, a zero-hour flight at a glance (the re-audit, 22 Dec 2026). It
  // says the scheduled span, muted, until Out and In are both in.
  const plannedSpan =
    (formData.blockTime || "00:00").replace(/^0(\d):/, "$1:") === "0:00" &&
    !(isValidHHMM(formData.outTime || "") && isValidHHMM(formData.inTime || "")) &&
    isValidHHMM(formData.scheduledOut || "") &&
    isValidHHMM(formData.scheduledIn || "")
      ? formatScheduledDuration(formData.scheduledOut!, formData.scheduledIn!)
      : null;
  // The photo row: on a FLIGHT (positioning is flown from the cabin, a
  // simulator holds no OOOI) that has begun — or is within the hour of it.
  // Next month's roster has nothing to photograph.
  const sectorStart = sectorStartMs(formData as FlightLog);
  // It STAYS once shown, whatever the times hold: it used to come and go with
  // them, so clearing Out slid it into Out's place under the finger, and the
  // lift of that swipe could land on "choose a photo" (the owner, 22 Dec
  // 2026). A positioning sector has no photo to take, but its tracked times
  // still want confirming: the row then carries Confirm alone.
  // Shown on a flight begun within the last fortnight and not signed or
  // locked — a rule of the clock and the record, never of the times on it.
  const sectorBegun = sectorStart === null || sectorStart <= Date.now() + COMPLETE_EARLY_MS;
  const sectorRecent = sectorStart === null || Date.now() - sectorStart <= PHOTO_ROW_DAYS * 86_400_000;
  const photoRowShown =
    (entryKind === "flight" && sectorBegun && sectorRecent && !formData.isLocked && !formData.signature) ||
    (entryKind === "positioning" && toConfirm);
  const timeNote = (field: OooiField): { text: string; warning?: boolean } | undefined => {
    if (oooi.outOfOrder?.field === field) return { text: oooi.outOfOrder.message, warning: true };
    // The check tracking gives (the owner, 22 Dec 2026: "basic audit of
    // timing in the event timing is totally wrong"): a time an hour or more
    // from the tracked one is said, never changed.
    const gap = trackedGap(formData as FlightLog, field);
    if (gap) return { text: `Tracked ${formatClockDisplay(gap.tracked, clockSeparator)} · ${Math.floor(gap.minutes / 60)}:${String(gap.minutes % 60).padStart(2, "0")} apart` };
    const read = photoRead?.values[field];
    if (read && photoRead?.unsure.includes(field) && formData[field] === read) return { text: "From photo · check" };
    return undefined;
  };

  const pickerNext = activeTimePicker ? nextTimeField(formData, activeTimePicker, wheels) : null;
  const pickerLabel = (field: string) => (sim ? SESSION_ROW_LABEL[field] : undefined) ?? TIME_ROW_LABEL[field] ?? flightFieldLabel(field);

  // The ROSTERED report — scheduled gate-out less the pilot's report time
  // (Settings › Duty Rules). Shown muted when nothing has been entered, because
  // it is the time actually in force, not a blank waiting to be filled. An
  // entered value only ever means the company MOVED the report (para 10); a
  // late pushback does not.
  const timesOn = useCheckTimes();
  const rosteredReport = useMemo(() => {
    const basis = formData.scheduledOut || formData.outTime;
    if (!isValidHHMM(basis || "")) return "";
    return minutesToHHMM((hhmmToMinutes(basis!) - timesOn(formData.date || "").report + 1440) % 1440);
  }, [formData.scheduledOut, formData.outTime, formData.date, timesOn]);

  return {
    canStampNow,
    setNowTime,
    handleTimeSelect,
    wheels,
    sim,
    nextStamp,
    trackedFields,
    toConfirm,
    confirmTracked,
    oooi,
    scheduled,
    plannedSpan,
    photoRowShown,
    timeNote,
    pickerNext,
    pickerLabel,
    rosteredReport,
  };
}
