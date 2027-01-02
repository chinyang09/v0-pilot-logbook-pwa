/** Changing the entry's type, clearing a field, and the Undo each of them carries. */
import type React from "react";
import { useRef, useCallback } from "react";
import { mutate } from "swr";
import { CACHE_KEYS } from "@/hooks/data";
import { type FlightLog, updateFlight } from "@/lib/db";
import { recalculateStoredFlight } from "@/lib/utils/recalculate-stored-flight";
import { showUndoToast } from "@/lib/utils/undo-toast";
import {
  getEntryType,
  entryTypeFigures,
  hasLoggedFigures,
  ENTRY_TYPES,
  entryTypePatch,
  withoutSimulatorPins,
  positioningPatch,
} from "@/lib/utils/entry-type";
import type { EntryType } from "@/types/entities/flight.types";
import type { FormRecord } from "@/components/flight-form/use-form-record";

export function useFormEdits(
  { formDataRef, setFormData, manualOverrides, setManualOverrides, updateField, markManualOverride }: FormRecord,
  aliveRef: React.RefObject<boolean>,
) {
  /**
   * Switch this record between flight, simulator and positioning.
   *
   * The two carry their duration in different fields on purpose: a flight's is
   * `blockTime` (which feeds every flight-hour total), a simulator's is
   * `simulatedInstrumentTime` (which does not). Switching moves the duration
   * across rather than leaving it in the field the new type ignores, so a
   * mis-typed entry stops inflating flight hours the moment it is corrected.
   */
  const typeWasRef = useRef<{ id?: string; type: EntryType; figures: Partial<FlightLog>; pins: FlightLog["manualOverrides"] } | null>(null);
  const setEntryType = useCallback((type: EntryType) => {
    const prev = formDataRef.current;
    if (getEntryType(prev) === type) return;
    // Tapped back to what it was: its hours, landings and pilot flying come
    // back with it. One stray tap on the row under the title took a flown
    // sector's figures off, and tapping Flight again left it PM (Dec 2026).
    const was = typeWasRef.current;
    if (was && was.id === prev.id && was.type === type) {
      typeWasRef.current = null;
      setFormData({ ...prev, ...was.figures });
      setManualOverrides(was.pins);
      return;
    }
    const kept = { id: prev.id, type: getEntryType(prev), figures: entryTypeFigures(prev), pins: manualOverrides };
    typeWasRef.current = kept;
    if (hasLoggedFigures(prev)) {
      const now = ENTRY_TYPES.find((t) => t.value === type)?.label ?? type;
      showUndoToast(`Type changed to ${now}`, async () => {
        typeWasRef.current = null;
        if (aliveRef.current && formDataRef.current.id === kept.id) {
          setFormData((cur) => ({ ...cur, ...kept.figures }));
          setManualOverrides(kept.pins);
        } else if (kept.id) {
          await updateFlight(kept.id, { ...kept.figures, manualOverrides: kept.pins });
          await recalculateStoredFlight(kept.id);
          await mutate(CACHE_KEYS.flights);
        }
      });
    }
    const patch = entryTypePatch(type);
    // The overrides the save and every recalculation read are the
    // `manualOverrides` STATE, not the copy on the form data. Writing only
    // the copy discarded the switch's pins: a simulator turned into a flight
    // kept its 00:00 night pin, the very thing `withoutSimulatorPins` exists
    // to drop.
    const pins = (mine: FlightLog["manualOverrides"] | undefined): FlightLog["manualOverrides"] =>
      type === "simulator"
        ? { ...(mine ?? {}), simulatedInstrumentTime: true }
        : withoutSimulatorPins(mine ?? {}, prev.nightTime);
    let next: Partial<FlightLog>;
    if (type === "simulator") {
      const duration =
        prev.simulatedInstrumentTime && prev.simulatedInstrumentTime !== "00:00"
          ? prev.simulatedInstrumentTime
          : prev.blockTime || "00:00";
      next = {
        ...prev,
        ...patch,
        simulatedInstrumentTime: duration,
        blockTime: "00:00",
        flightTime: "00:00",
      };
    } else if (type === "positioning") {
      // Every hour goes: the pilot was carried, not flying. The OUT/IN stay —
      // they are the duty. A simulator's pins are dropped as for a flight.
      const carried = { ...prev, ...patch };
      next = { ...carried, ...positioningPatch(carried) };
    } else {
      // To a flight: from a simulator the duration moves across; from
      // positioning there is none, and the block is worked out from OUT/IN.
      const duration =
        prev.blockTime && prev.blockTime !== "00:00"
          ? prev.blockTime
          : getEntryType(prev) === "simulator"
            ? prev.simulatedInstrumentTime || "00:00"
            : "00:00";
      // A simulator pins its session time and its night time (00:00 — a sim
      // has no sky). Carried into a FLIGHT those pins hold night at zero for
      // good, because every recalculation respects a pin.
      next = { ...prev, ...patch, blockTime: duration, simulatedInstrumentTime: "00:00" };
    }
    setFormData(next);
    setManualOverrides(pins);
  }, [aliveRef, formDataRef, manualOverrides, setFormData, setManualOverrides]);

  // Clear a field
  const clearField = useCallback(
    (field: keyof FlightLog) => {
      if (
        field === "dayTakeoffs" ||
        field === "nightTakeoffs" ||
        field === "dayLandings" ||
        field === "nightLandings" ||
        field === "autolands" ||
        field === "holds"
      ) {
        updateField(field, 0);
      } else {
        updateField(field, "" as any);
      }
      if (field in (manualOverrides || {})) {
        markManualOverride(field as keyof FlightLog["manualOverrides"], false);
      }
    },
    [updateField, markManualOverride, manualOverrides]
  );

  // Every Clear says what went and gives it back: one tap took a time, a name
  // or a remark off with nothing said (Dec 2026). The flight's date goes back
  // with them — an OUT cleared moves it as it is saved.
  const withUndo = useCallback((label: string, fields: readonly (keyof FlightLog)[], clear: () => void) => {
    const was = formDataRef.current;
    const had = fields.some((k) => {
      const v = was[k];
      return Array.isArray(v) ? v.length > 0 : !!v && v !== "00:00";
    });
    const pins = fields.filter((k) => manualOverrides?.[k as keyof FlightLog["manualOverrides"]]);
    clear();
    if (!had) return;
    const id = was.id;
    const before: Partial<FlightLog> = Object.fromEntries([...fields, "date" as const].map((k) => [k, was[k]]));
    showUndoToast(`${label} cleared`, async () => {
      if (aliveRef.current && formDataRef.current.id === id) {
        setFormData((cur) => ({ ...cur, ...before }));
        for (const k of pins) markManualOverride(k as keyof FlightLog["manualOverrides"], true);
      } else if (id) {
        // Another flight, or none, is on screen: the form saved the blank as it left.
        await updateFlight(id, before);
        await recalculateStoredFlight(id);
        await mutate(CACHE_KEYS.flights);
      }
    });
  }, [aliveRef, formDataRef, manualOverrides, markManualOverride, setFormData]);

  return { setEntryType, clearField, withUndo };
}
