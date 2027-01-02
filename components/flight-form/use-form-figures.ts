/** The form's worked-out figures, and laying them over it as what they come from changes. */
import { useMemo, useRef, useLayoutEffect, useEffect } from "react";
import type { FlightLog } from "@/lib/db";
import { asLogged } from "@/lib/utils/as-logged";
import { sameValue } from "@/lib/sync/changes";
import { inferPilotFlying, inferPilotRole, soloConflict } from "@/lib/utils/flight-evidence";
import { usePreferences } from "@/components/providers/preferences-provider";
import { getEntryType, gateSpan } from "@/lib/utils/entry-type";
import { requiresTwoPilots } from "@/lib/utils/crew-complement";
import { LOGGED_FIGURES } from "@/components/flight-form/flight-cache";
import type { FormRecord } from "@/components/flight-form/use-form-record";
import { figuresOf, withFigures } from "@/components/flight-form/figures";

export function useFormFigures(
  { liveFlight, resolvedFlight, cachedFlight, formData, setFormData, formDataRef, manualOverrides, depAirport, arrAirport, airportsPending }: FormRecord,
  preferences: ReturnType<typeof usePreferences>["preferences"],
  lowerStage: number,
) {
  // Calculate derived fields
  // A stored flight carries its own PF/PM and role; the evidence fallback only
  // covers a row written without them (`lib/utils/flight-evidence.ts`).
  const formPilotFlying = formData.pilotFlying ?? inferPilotFlying(formData);
  const formPilotRole = formData.pilotRole || inferPilotRole(formData);
  const entryKind = getEntryType(formData);
  // A session's length when OUT/IN are recorded — offered, never assumed.
  const sessionSpan = entryKind === "simulator" ? gateSpan(formData.outTime, formData.inTime) : "";
  const soloWarning = soloConflict({ ...formData, pilotRole: formPilotRole });
  const soloImpossible = requiresTwoPilots(formData.aircraftType);

  const lowerMounted = lowerStage >= 1;
  const calculatedFields = useMemo(() => {
    // Not before the sections under the first screen are mounted: the only
    // figures shown from it (night and day) are in them, and the per-minute
    // night calculation was ~9ms of a first open at a 4× throttle. It runs in
    // the render that mounts them, a beat later, and writes what differs then.
    if (!lowerMounted) return null;
    return figuresOf(
      {
        date: formData.date,
        outTime: formData.outTime,
        offTime: formData.offTime,
        onTime: formData.onTime,
        inTime: formData.inTime,
        departureIcao: formData.departureIcao,
        arrivalIcao: formData.arrivalIcao,
        flightNumber: formData.flightNumber,
        departureIata: formData.departureIata,
        arrivalIata: formData.arrivalIata,
        importSource: formData.importSource,
        aircraftType: formData.aircraftType,
        picName: formData.picName,
        sicName: formData.sicName,
        additionalCrew: formData.additionalCrew,
        nightTime: formData.nightTime,
        dayTakeoffs: formData.dayTakeoffs,
        dayLandings: formData.dayLandings,
        nightTakeoffs: formData.nightTakeoffs,
        nightLandings: formData.nightLandings,
        entryType: formData.entryType,
        isSimulator: formData.isSimulator,
      },
      { formPilotFlying, formPilotRole, depAirport, arrAirport, airportsPending, autoFill: preferences.autoFill },
    );
  }, [
    formData.date,
    formData.outTime,
    formData.offTime,
    formData.onTime,
    formData.inTime,
    formPilotFlying,
    formPilotRole,
    formData.departureIcao,
    formData.arrivalIcao,
    // A return to ramp is told by its number and its two ends.
    formData.flightNumber,
    formData.departureIata,
    formData.arrivalIata,
    formData.importSource,
    formData.aircraftType,
    formData.picName,
    formData.sicName,
    formData.additionalCrew,
    formData.nightTime,
    formData.dayTakeoffs,
    formData.dayLandings,
    formData.nightTakeoffs,
    formData.nightLandings,
    depAirport,
    arrAirport,
    airportsPending,
    formData.entryType,
    formData.isSimulator,
    preferences.autoFill,
    lowerMounted,
  ]);

  // The row the form stands on, for the effect below: it reads it, and runs on
  // the figures and the pins alone.
  const rowRef = useRef<Partial<FlightLog> | null>(null);
  useLayoutEffect(() => {
    rowRef.current = liveFlight ?? resolvedFlight ?? cachedFlight;
  });
  // A flight worked out with an airport not placed yet (a new phone still
  // writing them): finished once it is, and until the row has what came of it.
  const unfinishedRef = useRef<{ id: string; placed: boolean } | null>(null);

  // Update form with calculated values (respecting manual overrides).
  // Only update fields whose values actually changed — returning prev when nothing
  // changed lets React bail out of the re-render entirely (Object.is short-circuit).
  useEffect(() => {
    if (!calculatedFields) return;
    const form = formDataRef.current;
    const row = rowRef.current;
    const unfinished = unfinishedRef.current;
    if (unfinished && (unfinished.id !== form.id || (unfinished.placed && row && LOGGED_FIGURES.every((k) => sameValue(form[k], row[k]))))) unfinishedRef.current = null;
    // Nothing it is worked out from has changed: the figures are the ones logged.
    if (row && !unfinishedRef.current && asLogged(form, manualOverrides, row, calculatedFields.blockTime)) {
      setFormData((prev) => {
        const held = prev.id === row.id ? LOGGED_FIGURES.filter((k) => !sameValue(prev[k], row[k])) : [];
        return held.length === 0 ? prev : { ...prev, ...Object.fromEntries(held.map((k) => [k, row[k]])) };
      });
      return;
    }
    if (form.id && (!calculatedFields.placed || unfinishedRef.current)) unfinishedRef.current = { id: form.id, placed: calculatedFields.placed };
    setFormData((prev) => withFigures(prev, calculatedFields, manualOverrides));
  }, [calculatedFields, formDataRef, manualOverrides, setFormData]);

  return { formPilotFlying, formPilotRole, entryKind, sessionSpan, soloWarning, soloImpossible, lowerMounted, calculatedFields };
}
