/**
 * The flight in the form: the row it stands on, the form's own copy, the pins
 * on it, and how the copy follows the row underneath (pickers, other devices).
 */
import { ymdOn, HOME_CLOCK } from "@/lib/utils/home-clock";
import { shownDay } from "@/lib/utils/shown-time";
import { utcInstant } from "@/lib/utils/roster/roster-days";
import { useRef, useState, useLayoutEffect, useEffect, useMemo, useCallback } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { userDb } from "@/lib/db/user-db";
import { formatDay } from "@/lib/utils/date";
import { usePersonnel, useAirportByIcao } from "@/hooks/data";
import type { FlightLog } from "@/lib/db";
import { rebaseForm } from "@/lib/utils/form-patch";
import { flightInstantMs } from "@/lib/airports/code-changes";
import { pickSelfCard } from "@/lib/utils/self-card";
import { createEmptyFlightLog, pinsOnceBegun } from "@/lib/utils/flight-calculations";
import { withLoggingPreferences } from "@/lib/utils/roster/pilot-role";
import { usePreferences } from "@/components/providers/preferences-provider";
import { flightDataCache, sameWrite, PICKER_FIELDS } from "@/components/flight-form/flight-cache";
import { isPickingFor, pickingFor, readsFirst } from "@/components/flight-form/reading";
import { offsetOn } from "@/components/flight-form/options";

export type FormRecord = ReturnType<typeof useFormRecord>;

export function useFormRecord({
  flightIdProp,
  editingFlight,
  personnel,
  preferences,
}: {
  flightIdProp?: string;
  editingFlight?: FlightLog | null;
  personnel: ReturnType<typeof usePersonnel>["personnel"];
  preferences: ReturnType<typeof usePreferences>["preferences"];
}) {
  const editingFlightInitializedRef = useRef<string | null>(null);
  // --- useLiveQuery for reactive flight data (both desktop and mobile) ---
  // `undefined` while the query is in flight, `null` once it has answered
  // "no such row" — the two used to read the same, so a flight id that is not
  // on this device left the panel blank forever.
  //
  // It answers with the CACHED copy when the row is that same write (and
  // starts from it): the hook re-renders only when its answer is a different
  // object, and an equal copy re-rendered the whole form on every open — and
  // on every re-run of the query that changed nothing.
  const liveFlight = useLiveQuery(
    async () => {
      if (!flightIdProp) return undefined;
      const row = (await userDb.flights.get(flightIdProp)) ?? null;
      const cached = flightDataCache.get(flightIdProp);
      return row && cached && sameWrite(row, cached) ? cached : row;
    },
    [flightIdProp],
    flightIdProp ? flightDataCache.get(flightIdProp) : undefined
  );

  // Resolve which flight data to use
  const resolvedFlight = editingFlight || liveFlight || null;

  // Synchronous fallback for the first render after a re-mount, before
  // useLiveQuery has resolved. Avoids the blank-then-populate flicker.
  const cachedFlight = flightIdProp ? flightDataCache.get(flightIdProp) ?? null : null;

  // Initialize form data from resolvedFlight (draft or existing flight)
  const [formData, setFormData] = useState<Partial<FlightLog>>(() => {
    if (resolvedFlight) {
      editingFlightInitializedRef.current = resolvedFlight.id;
      return resolvedFlight;
    }
    // Seed from cache for an instant first paint. Leave editingFlightInitializedRef
    // unset so the resolvedFlight effect still reconciles with live data once it loads.
    if (cachedFlight) {
      return cachedFlight;
    }
    return createEmptyFlightLog();
  });
  // A closed entry (`SealBar`): locked, or signed — until the pilot opens this
  // one to edit. Signing it here leaves it open: they are still filling it in.
  const [openedSigned, setOpenedSigned] = useState<string | null>(() => (isPickingFor(flightIdProp) ? flightIdProp! : null));
  const sealed = !!formData.isLocked || (!!formData.signature && openedSigned !== formData.id);
  const sealedRef = useRef(sealed);
  useLayoutEffect(() => {
    sealedRef.current = sealed;
  }, [sealed]);
  // A flight that is finished is READ until the pilot asks for the form.
  // Settled as it opens: one being typed in never turns into a page to read.
  const [reading, setReading] = useState<{ id?: string; on: boolean }>({ on: false });
  if (reading.id !== formData.id) setReading({ id: formData.id, on: !isPickingFor(formData.id) && readsFirst(formData) });
  const reads = reading.on && reading.id === formData.id;
  // The latest form state, for effects that must not re-run on every keystroke.
  const formDataRef = useRef(formData);
  useLayoutEffect(() => {
    formDataRef.current = formData;
  }, [formData]);
  /** The form of this flight, whatever closed it: the pilot's own act. */
  const openForm = useCallback(() => {
    const { id, isLocked } = formDataRef.current;
    setReading({ id, on: false });
    setOpenedSigned(id ?? null);
    if (isLocked) setFormData((prev) => ({ ...prev, isLocked: false }));
  }, []);
  // Taken: the next time this flight opens it is read again.
  useEffect(() => {
    if (formData.id) pickingFor(null);
  }, [formData.id]);
  const baselineRef = useRef<Partial<FlightLog> | null>(null);
  const baselineOverridesRef = useRef<FlightLog["manualOverrides"]>(undefined);

  // Track manual overrides state
  const [manualOverrides, setManualOverrides] = useState<
    FlightLog["manualOverrides"]
  >(resolvedFlight?.manualOverrides || cachedFlight?.manualOverrides || {});
  // The flight's first OUT or IN lets go of a pin put on an empty figure before it.
  const begun = !!(formData.outTime || formData.inTime);
  const [begunWas, setBegunWas] = useState({ id: formData.id, begun });
  if (begunWas.id !== formData.id || begunWas.begun !== begun) {
    setBegunWas({ id: formData.id, begun });
    if (begun && begunWas.id === formData.id) {
      setManualOverrides((pins) => pinsOnceBegun({ ...formData, outTime: "", inTime: "" }, pins ?? {}));
    }
  }
  const manualOverridesRef = useRef(manualOverrides);
  useLayoutEffect(() => {
    manualOverridesRef.current = manualOverrides;
  }, [manualOverrides]);

  // Keep the module cache current so the next re-mount can seed synchronously.
  useEffect(() => {
    if (liveFlight) flightDataCache.set(liveFlight.id, liveFlight);
  }, [liveFlight]);

  // Get airport data
  // The two airports this flight names — looked up by ICAO, not by loading the
  // whole ~29k-row table to find them (see `useAirportByIcao`).
  const depLookup = useAirportByIcao(formData.departureIcao);
  const arrLookup = useAirportByIcao(formData.arrivalIcao);
  const depAirport = depLookup ?? null;
  const arrAirport = arrLookup ?? null;
  // An airport still being LOOKED UP is not a missing one. Computed against the
  // gap, night time and the takeoffs/landings came out as zeros, and if the
  // lookup was slow enough those zeros were what the form saved.
  const airportsPending =
    (!!formData.departureIcao && depLookup === undefined) ||
    (!!formData.arrivalIcao && arrLookup === undefined);

  // An airport's offset ON THE DAY of the flight. It was today's: a flight
  // logged on the other side of a summer-time change (Melbourne in March,
  // opened in May) showed its local times an hour out, and a time entered in
  // LOCAL was stored an hour wrong in UTC.
  const depInstant = flightInstantMs(formData.date || "", formData.outTime || formData.scheduledOut);
  const arrInstant = flightInstantMs(
    formData.date || "",
    formData.inTime || formData.scheduledIn || formData.outTime || formData.scheduledOut,
    formData.outTime || formData.scheduledOut
  );

  // Its day on the OTHER of the two clocks, where that is another day: 2235Z
  // on the 30th is the 31st at home, and nothing on the form said so.
  const zulu = preferences.display.useZuluTime;
  const shownDate = shownDay(formData as FlightLog, zulu);
  const otherDay = useMemo(() => {
    const at = utcInstant(formData.date || "", formData.outTime || formData.scheduledOut);
    if (at === null) return undefined;
    const other = ymdOn(at, !zulu);
    return other === shownDate ? undefined : `${formatDay(other, { year: false })} ${zulu ? HOME_CLOCK : "UTC"}`;
  }, [formData.date, formData.outTime, formData.scheduledOut, shownDate, zulu]);
  // For the effect that names a newly chosen airport: it runs on the airport, not on every time typed.
  const depInstantRef = useRef(depInstant);
  const arrInstantRef = useRef(arrInstant);
  useLayoutEffect(() => {
    depInstantRef.current = depInstant;
    arrInstantRef.current = arrInstant;
  }, [depInstant, arrInstant]);
  // Tracks the flight currently loaded into the form. The instant-swap handling
  // when this changes lives in a useLayoutEffect defined after forceSave (below),
  // so it can flush the outgoing flight before swapping.
  const prevFlightIdRef = useRef(flightIdProp);

  // Update form data when resolvedFlight changes (e.g., after refresh or live query)
  useEffect(() => {
    if (!resolvedFlight) return;
    if (editingFlightInitializedRef.current === resolvedFlight.id) return;

    editingFlightInitializedRef.current = resolvedFlight.id;
    // Already showing THIS write of the row — the list's copy, seeded from
    // the cache (`primeFlightCache`). Replacing it with the equal copy the
    // live query read re-rendered the whole form twice on every open (once
    // for the copy, once more as the calculations were laid over it again).
    if (sameWrite(formDataRef.current, resolvedFlight)) return;
    setFormData(resolvedFlight);
    setManualOverrides(resolvedFlight.manualOverrides || {});
    // Re-init only on flight identity change. Depending on the full
    // resolvedFlight would re-run on every reactive useLiveQuery write and
    // clobber the user's in-progress edits (manualOverrides protection).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedFlight?.id]);

  // --- Follow the row underneath the form (picker writes AND sync pulls) ---
  // Every field the database changed is adopted unless the user has changed
  // it here since the baseline (see `lib/utils/form-patch.ts`). Following only
  // the picker fields left the rest of the copy stale after a pull, and the
  // next auto-save sent that stale copy back — reverting another device's
  // OOOI times, signature and lock without anyone touching this form.
  const prevLiveFlightRef = useRef<FlightLog | undefined>(undefined);
  useEffect(() => {
    if (!liveFlight || !flightIdProp) return;

    // First load: already handled by initialization or the effect above
    const previous = prevLiveFlightRef.current;
    prevLiveFlightRef.current = liveFlight;
    if (!previous || previous.id !== liveFlight.id) return;
    // The baseline is taken on the first debounced state; until then the row
    // the form was following is what it last agreed with.
    const baseline = baselineRef.current?.id === liveFlight.id ? baselineRef.current : null;

    const current = formDataRef.current;
    if (current.id !== liveFlight.id) return;
    const next = rebaseForm<FlightLog>({
      form: current,
      baseline: baseline ?? previous,
      previous,
      live: liveFlight,
      alwaysAdopt: PICKER_FIELDS,
    });
    if (next.adopted.length === 0) return;
    if (baseline) baselineRef.current = next.baseline;
    setFormData(next.form);

    // The overrides live in their own state, which is what every
    // recalculation reads — so they have to follow the row too, key by key.
    // Adopted into the form copy alone, another device's pin stayed "auto"
    // here, and the next OUT/IN edit recomputed the figure and sent it back
    // over the pin.
    if (next.adopted.includes("manualOverrides")) {
      const mine = manualOverridesRef.current ?? {};
      const followed = rebaseForm<NonNullable<FlightLog["manualOverrides"]>>({
        form: mine,
        baseline: baselineOverridesRef.current ?? mine,
        previous: previous.manualOverrides ?? {},
        live: liveFlight.manualOverrides ?? {},
      });
      if (followed.adopted.length > 0) {
        if (baselineOverridesRef.current) baselineOverridesRef.current = followed.baseline;
        setManualOverrides(followed.form);
      }
    }
  }, [liveFlight, flightIdProp]);

  useEffect(() => {
    if (!depAirport && !arrAirport) return;

    setFormData((prev) => {
      const updated = { ...prev };
      let changed = false;

      if (prev.departureIcao) {
        const airport =
          depAirport?.icao.toUpperCase() === prev.departureIcao.toUpperCase() ? depAirport : null;
        if (
          airport &&
          (!prev.departureIata || prev.departureTimezone === undefined)
        ) {
          updated.departureIata = airport.iata || "";
          updated.departureTimezone = offsetOn(airport.tz, depInstantRef.current);
          changed = true;
        }
      }

      if (prev.arrivalIcao) {
        const airport =
          arrAirport?.icao.toUpperCase() === prev.arrivalIcao.toUpperCase() ? arrAirport : null;
        if (
          airport &&
          (!prev.arrivalIata || prev.arrivalTimezone === undefined)
        ) {
          updated.arrivalIata = airport.iata || "";
          updated.arrivalTimezone = offsetOn(airport.tz, arrInstantRef.current);
          changed = true;
        }
      }

      return changed ? updated : prev;
    });
  }, [depAirport, arrAirport]);

  useEffect(() => {
    if (resolvedFlight || !personnel.length) return;

    // The card as Settings › Logging says it is (seat, PF convention).
    const selfCrew = withLoggingPreferences(pickSelfCard(personnel), preferences.logging);
    if (selfCrew?.id) {
      if (selfCrew.defaultPIC) {
        setFormData((prev) => ({
          ...prev,
          pilotRole: "PIC",
          picId: selfCrew.id,
          picName: "Self",
        }));
      } else if (selfCrew.defaultSIC) {
        setFormData((prev) => ({
          ...prev,
          pilotRole: "SIC",
          sicId: selfCrew.id,
          sicName: "Self",
        }));
      }
    }
  // Use resolvedFlight?.id (not the full object) so this effect only re-runs when
  // the flight identity changes, not on every useLiveQuery reactive update.
  // Avoids spurious self-crew default applications during sync Dexie writes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedFlight?.id, personnel]);

  // Update field helper
  const updateField = useCallback(
    <K extends keyof FlightLog>(field: K, value: FlightLog[K]) => {
      setFormData((prev) => ({ ...prev, [field]: value }));
    },
    []
  );

  const commitRemarks = useCallback((v: string) => updateField("remarks", v), [updateField]);
  const commitFlightNumber = useCallback((v: string) => updateField("flightNumber", v), [updateField]);

  // Mark manual override
  const markManualOverride = useCallback(
    (field: keyof FlightLog["manualOverrides"], value: boolean) => {
      setManualOverrides((prev) => ({ ...prev, [field]: value }));
    },
    []
  );

  return {
    liveFlight,
    resolvedFlight,
    cachedFlight,
    formData,
    setFormData,
    formDataRef,
    manualOverrides,
    setManualOverrides,
    updateField,
    commitRemarks,
    commitFlightNumber,
    markManualOverride,
    sealed,
    sealedRef,
    reads,
    openForm,
    setOpenedSigned,
    baselineRef,
    baselineOverridesRef,
    editingFlightInitializedRef,
    prevFlightIdRef,
    prevLiveFlightRef,
    depAirport,
    arrAirport,
    airportsPending,
    zulu,
    shownDate,
    otherDay,
  };
}
