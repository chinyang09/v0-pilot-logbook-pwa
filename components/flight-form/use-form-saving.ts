/** Saving: the auto-save as the pilot types, and the flush of what it has not written yet. */
import { useRef, useCallback, useEffect, useLayoutEffect } from "react";
import { mutate } from "swr";
import { CACHE_KEYS } from "@/hooks/data";
import { type FlightLog, getFlightById, isLiveFlight, updateFlight } from "@/lib/db";
import { settledBaseline, formPatch } from "@/lib/utils/form-patch";
import { recalculateStoredFlight } from "@/lib/utils/recalculate-stored-flight";
import { insertFlightSorted } from "@/lib/utils/flight-sort";
import { createEmptyFlightLog } from "@/lib/utils/flight-calculations";
import { showToast } from "@/lib/utils/undo-toast";
import { FORM_DERIVED_FIELDS, flightDataCache } from "@/components/flight-form/flight-cache";
import { NOT_SAVED } from "@/components/flight-form/options";
import type { FormRecord } from "@/components/flight-form/use-form-record";

export type AutoSave = ReturnType<typeof useAutoSave>;

export function useAutoSave(
  { resolvedFlight, formData, manualOverrides, baselineRef, baselineOverridesRef, prevLiveFlightRef }: FormRecord,
  flightIdProp: string | undefined,
) {
  // Track the last saved state to avoid unnecessary saves
  const lastSavedStateRef = useRef<string | null>(null);
  // The form as it stood when it last agreed with the database: what a save
  // diffs against, so only what the user changed is written.
  // (Declared above with formDataRef so the follow effect can reach it.)
  // Track which flight ID the baseline was captured for
  const baselineFlightIdRef = useRef<string | null>(null);

  /**
   * The ONE write path for this form — the debounced auto-save, the
   * navigate-away flush and the unmount flush all go through here.
   *
   * Two rules it enforces that a bare `updateFlight` does not:
   *
   * 1. The row must still be LIVE, re-read from Dexie at write time. Render-time
   *    state is not good enough for a flush that fires during teardown: the
   *    flight may have been deleted in the very commit that unmounted the form,
   *    and `updateEntity` bumps `updatedAt` and enqueues a push, so a stale save
   *    can last-write-wins over the deletion on another device.
   * 2. `deletedAt` never leaves this form. The form has no business setting bin
   *    state, and a record that carries an explicit `deletedAt: null` (a
   *    restored flight) would otherwise spread that null over a fresh delete
   *    stamp and resurrect the flight.
   */
  const persistFlight = useCallback(
    async (
      data: Partial<FlightLog>,
      overrides: FlightLog["manualOverrides"],
    ): Promise<FlightLog | false | "same"> => {
      if (!data?.id) return false;

      const stored = await getFlightById(data.id);
      if (!stored || !isLiveFlight(stored)) return false;

      // Only what changed since the baseline. With no baseline for THIS flight
      // yet (it was left in its first half-second) it is judged against the
      // stored row, and only an EDIT is written: the figures the form works
      // out on opening used to be, so flicking through flights on a tablet
      // restated their hours, signed ones included.
      const form = { ...data, manualOverrides: overrides };
      const held = baselineRef.current?.id === data.id ? baselineRef.current : null;
      const baseline = held
        ? { ...held, manualOverrides: baselineOverridesRef.current }
        : settledBaseline<FlightLog>(form, stored, FORM_DERIVED_FIELDS).baseline;
      const patch = formPatch<FlightLog>(form, baseline);
      const before = { row: baselineRef.current, overrides: baselineOverridesRef.current };
      baselineRef.current = { ...data };
      baselineOverridesRef.current = overrides;
      if (Object.keys(patch).length === 0) return "same";
      try {
        return (await updateFlight(data.id, patch)) ?? false;
      } catch (error) {
        // Not written, so not agreed: put back, or the next save would find
        // nothing to send and the edit was gone with no more said.
        baselineRef.current = before.row;
        baselineOverridesRef.current = before.overrides;
        throw error;
      }
    },
    [baselineOverridesRef, baselineRef]
  );

  /**
   * Put a saved flight into the logbook's cache IN PLACE.
   *
   * Auto-save runs every half-second of typing, and each save used to
   * revalidate the whole list — every flight read back out of IndexedDB,
   * re-sorted, then deep-compared against the cached copy by SWR — to reflect
   * one changed row (~150ms at a 4× CPU throttle on 1,200 flights, per save,
   * while the pilot is typing). `insertFlightSorted` drops the old copy by id
   * and places the new one, so an edit that moves the flight's date or time
   * still lands in the right place.
   */
  const refreshSavedFlight = useCallback((saved: FlightLog | false | "same") => {
    if (saved === false || saved === "same") return;
    if (!isLiveFlight(saved)) {
      mutate(CACHE_KEYS.flights);
      return;
    }
    mutate(
      CACHE_KEYS.flights,
      (prev: FlightLog[] | undefined) => (prev ? insertFlightSorted(prev, saved) : prev),
      { revalidate: false }
    );
  }, []);

  // Auto-save to IndexedDB, 500ms after the form stops changing.
  //
  // A TIMER, not a debounced copy of the form in state (`useDebounce`): that
  // state change re-rendered the whole form — ~300 fibers — half a second after
  // it opened and after every pause in typing, to hand this effect a value it
  // could read off its own closure. The timer is reset by every change, so when
  // it fires the closure IS the latest form.
  useEffect(() => {
    const effectiveId = resolvedFlight?.id || flightIdProp;
    // Only auto-save an existing flight. Guard on the live row too: auto-saving
    // a deleted flight would re-create it via updateFlight, and useLiveQuery
    // would then drive a render/re-save cycle (Error #185).
    const id = formData?.id;
    if (!id || !effectiveId || !resolvedFlight) return;

    const timer = setTimeout(async () => {
      const currentState = JSON.stringify({ ...formData, manualOverrides });

      // A new flight: its baseline is taken from the first SETTLED state —
      // after the form's own calculations have run — and nothing is saved,
      // unless the pilot has edited it already (`settledBaseline`).
      if (baselineFlightIdRef.current !== id) {
        baselineFlightIdRef.current = id;
        const row = prevLiveFlightRef.current?.id === id ? prevLiveFlightRef.current : resolvedFlight;
        const { baseline, edited } = settledBaseline<FlightLog>({ ...formData, manualOverrides }, row, FORM_DERIVED_FIELDS);
        baselineRef.current = baseline;
        baselineOverridesRef.current = baseline.manualOverrides;
        if (!edited) {
          lastSavedStateRef.current = currentState;
          return;
        }
      }

      if (lastSavedStateRef.current === currentState) return;

      try {
        const written = await persistFlight(formData, manualOverrides);
        if (!written) return;
        lastSavedStateRef.current = currentState;
        refreshSavedFlight(written);
      } catch (error) {
        console.error("Auto-save failed:", error);
        showToast(NOT_SAVED);
      }
    }, 500);
    return () => clearTimeout(timer);
    // Keyed on the form + flight identity. Depending on the full resolvedFlight
    // would restart the timer on every reactive DB write.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData, resolvedFlight?.id, flightIdProp, manualOverrides]);

  return { persistFlight, refreshSavedFlight, lastSavedStateRef, baselineFlightIdRef };
}

/** What is written as the form is left: another flight opened, the panel closed, the app put away. */
export function useFlushOnLeave(
  { resolvedFlight, formData, setFormData, manualOverrides, setManualOverrides, editingFlightInitializedRef, prevFlightIdRef, prevLiveFlightRef }: FormRecord,
  { persistFlight, refreshSavedFlight, lastSavedStateRef, baselineFlightIdRef }: AutoSave,
  { flightIdProp, lowerMounted, closePickers }: { flightIdProp: string | undefined; lowerMounted: boolean; closePickers: () => void },
) {
  // Force-save current form data before navigating away (bypasses debounce)
  // Skips save if nothing changed from last saved state to avoid sync queue bloat
  // Answers the flight's id when something was written.
  const forceSave = useCallback(async (): Promise<string | null> => {
    const effectiveId = resolvedFlight?.id || flightIdProp;
    if (!formData?.id || !effectiveId) return null;
    const currentState = JSON.stringify({ ...formData, manualOverrides });
    if (lastSavedStateRef.current === currentState) return null;
    try {
      const written = await persistFlight(formData, manualOverrides);
      if (!written) return null;
      lastSavedStateRef.current = currentState;
      // Refresh the list too. A forced save is the LAST write before the form
      // goes away, so if it doesn't update the cache nothing else will — the
      // logbook would keep showing pre-edit values until something refetched.
      refreshSavedFlight(written);
      return written === "same" ? null : written.id;
    } catch (error) {
      console.error("Force save failed:", error);
      showToast(NOT_SAVED);
      return null;
    }
  }, [resolvedFlight?.id, flightIdProp, formData, manualOverrides, lastSavedStateRef, persistFlight, refreshSavedFlight]);

  // The latest `forceSave`, held in a ref.
  //
  // The unmount flush below MUST have `[]` deps — that is what makes it fire on
  // unmount and not on every edit — and a `[]` effect closes over the FIRST
  // render's `forceSave`, which sees an empty form. The ref is what lets a
  // teardown reach the current data. Synced in an effect rather than during
  // render so this stays compiler-clean.
  const forceSaveRef = useRef(forceSave);
  useEffect(() => {
    forceSaveRef.current = forceSave;
  }, [forceSave]);

  const lowerMountedRef = useRef(lowerMounted);
  useEffect(() => {
    lowerMountedRef.current = lowerMounted;
  }, [lowerMounted]);
  const flushPendingEdit = useCallback(() => {
    // Before the first auto-save too: a form left within half a second of
    // opening may hold an edit (NOW, then Back). With none, `persistFlight`
    // finds only what the form worked out for itself, and writes nothing.
    // Left before it had worked anything out (its lower sections, and the hours
    // with them, mount a beat later), the row is worked out where it lies.
    const worked = lowerMountedRef.current;
    void forceSaveRef.current().then((id) => {
      if (id && !worked) return recalculateStoredFlight(id);
    });
  }, []);

  // Flush an edit that the 500ms auto-save debounce has not written yet.
  //
  // THIS IS DATA LOSS IF IT IS MISSING, and it was. Auto-save is debounced, and
  // the timer lives inside this component — so tapping a value and leaving
  // within 500ms destroyed the pending write along with the component. On the
  // desktop panel the form survives a flight switch (handled separately, via
  // the `flightIdProp` layout effect), but on a phone the detail panel is
  // conditionally rendered: `setSelectedId(null)` unmounts the form outright.
  //
  // That is the exact shape of "tap USE, tap back, repeat" across a batch of
  // flights: every flight left inside 500ms lost its edit and every one lingered
  // on kept it, so the damage looked random when it was purely a race against
  // the debounce.
  //
  // `forceSave` dedupes against `lastSavedStateRef`, so this is a no-op when the
  // debounce already won the race.
  useEffect(() => {
    return () => {
      flushPendingEdit();
    };
  }, [flushPendingEdit]);

  // The same flush for the app being backgrounded or killed rather than
  // navigated away from. An installed PWA can be swapped out or discarded at any
  // moment, and iOS does not reliably fire `beforeunload`/`unload` — `pagehide`
  // and the visibility transition to `hidden` are the two that can be counted
  // on, so both are wired and the dedupe makes the overlap free.
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden") flushPendingEdit();
    };
    window.addEventListener("pagehide", flushPendingEdit);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("pagehide", flushPendingEdit);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, [flushPendingEdit]);

  // Instant in-logbook flight switching. When the selected flight changes while
  // the form stays mounted, flush the outgoing flight's edits, then seed the
  // incoming flight from the module cache synchronously BEFORE the browser paints.
  // useLayoutEffect re-renders with the new data before paint, so the user never
  // sees the previous flight's values (or a blank frame) during the switch.
  // The scroll offset is intentionally preserved for side-by-side comparison.
  useLayoutEffect(() => {
    if (flightIdProp === prevFlightIdRef.current) return;
    const outgoingId = prevFlightIdRef.current;
    prevFlightIdRef.current = flightIdProp;

    // Persist any unsaved edits to the flight we're leaving. forceSave reads the
    // outgoing formData synchronously and dedupes against lastSavedStateRef.
    if (outgoingId) void forceSave();

    // Reset transient UI + reconciliation refs for the incoming flight.
    baselineFlightIdRef.current = null;
    closePickers();
    editingFlightInitializedRef.current = null;
    prevLiveFlightRef.current = undefined;

    // Seed the incoming flight from cache for an instant, correct first paint.
    // If it was never opened this session, fall back to an empty form — the
    // resolvedFlight effect then populates it once useLiveQuery resolves.
    const cached = flightIdProp ? flightDataCache.get(flightIdProp) : null;
    if (cached) {
      setFormData(cached);
      setManualOverrides(cached.manualOverrides ?? {});
    } else {
      setFormData(createEmptyFlightLog());
      setManualOverrides({});
    }
  }, [flightIdProp, forceSave, closePickers, prevFlightIdRef, baselineFlightIdRef, editingFlightInitializedRef, prevLiveFlightRef, setFormData, setManualOverrides]);

  return { forceSave };
}
