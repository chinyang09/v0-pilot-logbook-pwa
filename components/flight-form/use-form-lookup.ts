/** The flight number's Lookup: what it found, what it wrote, and what of the pilot's own it kept. */
import { dateOn } from "@/lib/utils/shown-time";
import { useRef, useState, useCallback, useMemo } from "react";
import type { FlightSuggestion } from "@/lib/lookup/flight-suggest";
import { type LookupOwned, lookupPatch, ownedAfter, withAirlinePrefix, isSeedable } from "@/lib/utils/flight-seed";
import { useFlightLookup } from "@/hooks/use-flight-suggestion";
import { useAirlineCode } from "@/hooks/use-airline-code";
import { sameFlightNumber, EMPTY_OWNED, conflictLabels } from "@/components/flight-form/lookup-words";
import type { FormRecord } from "@/components/flight-form/use-form-record";

export function useFormLookup({ formData, setFormData, formDataRef, updateField, zulu }: FormRecord) {
  // An empty Flight # starts with the pilot's airline when it is focused
  // ("TR", cursor after it). Only typing commits it, so a pilot who clears the
  // field and leaves it has an empty field — and one flying another airline's
  // number just types over it.
  const airline = useAirlineCode();
  const flightNumberRef = useRef<HTMLInputElement>(null);

  // Flight number + date → that flight (lib/lookup/flight-suggest.ts), asked
  // only on the Lookup button or Enter. The answer fills blanks and whatever
  // the previous lookup wrote (lib/utils/flight-seed.ts `lookupPatch`), so
  // 288 then 289 moves the route with the number; what the pilot entered
  // stays, and "Replace" writes over it.
  const [lookupOwned, setLookupOwned] = useState<{ id: string | undefined; owned: LookupOwned }>(() => ({
    id: formData.id,
    owned: {},
  }));
  const applyLookup = useCallback(
    (s: FlightSuggestion, asked = s.date, overwrite = false) => {
      const prev = formDataRef.current;
      // An answer that lands after the pilot moved on — another number,
      // another date, another flight open — is not about this record.
      if (prev.date !== asked || !sameFlightNumber(prev.flightNumber, s.flightNumber, airline)) return;
      const previous = lookupOwned.id === prev.id ? lookupOwned.owned : EMPTY_OWNED;
      // Its own UTC date: on SGT the day asked can be the one before (`dateOn`).
      const dated = { ...prev, date: s.date };
      const { patch } = lookupPatch(dated, s, previous, { overwrite });
      setLookupOwned({ id: prev.id, owned: ownedAfter(dated, previous, patch) });
      if (Object.keys(patch).length || asked !== s.date) setFormData((current) => ({ ...current, ...patch, date: s.date }));
    },
    [formDataRef, airline, lookupOwned.id, lookupOwned.owned, setFormData]
  );
  const flightLookup = useFlightLookup(applyLookup);
  const [lookupFor, setLookupFor] = useState(formData.id);
  if (lookupFor !== formData.id) {
    setLookupFor(formData.id);
    flightLookup.reset();
  }
  const runLookup = useCallback(() => {
    // The input's own text: a keystroke's commit to the form is a transition
    // and may not have landed when the button is pressed.
    const typed = flightNumberRef.current?.value ?? formData.flightNumber ?? "";
    const number = withAirlinePrefix(typed, airline);
    if (number !== typed) updateField("flightNumber", number);
    // The pilot's own scheduled OUT picks between two same-day departures; one
    // the previous lookup wrote belongs to the previous number, not this one.
    const ownOut =
      lookupOwned.id === formData.id && lookupOwned.owned.scheduledOut === formData.scheduledOut ? undefined : formData.scheduledOut;
    // With no time on it yet the date is the day at home: 2235Z on it is the UTC day before's flight.
    const untimed = !formData.outTime && !formData.scheduledOut;
    void flightLookup.run(number, formData.date || "", ownOut, untimed ? (day, out) => dateOn(day, out, zulu) : undefined);
  }, [zulu, formData.outTime, airline, flightLookup, formData.date, formData.flightNumber, formData.id, formData.scheduledOut, lookupOwned, updateField]);
  // The status line speaks for the number and date it was asked about; once
  // either changes it has nothing to say until the pilot asks again.
  const lookupState =
    flightLookup.state &&
    flightLookup.state.date === formData.date &&
    sameFlightNumber(formData.flightNumber, flightLookup.state.number, airline)
      ? flightLookup.state
      : null;
  const lookupEnabled = isSeedable(formData);
  // What the pilot's OWN values say differently from the answer, read off the
  // form as it stands — so an edit after the lookup (agreeing or not) moves
  // the Replace offer with it, rather than a list taken when the answer came.
  const lookupDiffers = useMemo(() => {
    if (lookupState?.status !== "found") return [];
    const owned = lookupOwned.id === formData.id ? lookupOwned.owned : EMPTY_OWNED;
    return conflictLabels(lookupPatch(formData, lookupState.suggestion, owned).conflicts);
  }, [lookupState, lookupOwned, formData]);

  return { airline, flightNumberRef, applyLookup, runLookup, lookupState, lookupEnabled, lookupDiffers };
}
