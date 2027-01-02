"use client";

/**
 * The flight form's state and everything that changes it, in one place. The
 * sections (`flight-section.tsx` and its neighbours) only draw what it gives.
 *
 * The ORDER of the calls is part of it: effects run in the order they are
 * declared, and the scroll is restored, then a flight being left is saved.
 */
import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { usePersonnel } from "@/hooks/data";
import type { FlightLog } from "@/lib/db";
import { usePreferences } from "@/components/providers/preferences-provider";
import { ImageImportButton } from "@/components/image-import-button";
import { HeaderControl, HeaderTextButton, HEADER_BUTTON } from "@/components/ui/header-controls";
import { useRegisterDetailActions } from "@/hooks/use-page-actions";
import { cn } from "@/lib/utils";
import { useLowerSections } from "@/components/flight-form/use-lower-sections";
import { useFormRecord } from "@/components/flight-form/use-form-record";
import { useFormFigures } from "@/components/flight-form/use-form-figures";
import { useAutoSave, useFlushOnLeave } from "@/components/flight-form/use-form-saving";
import { useFormLookup } from "@/components/flight-form/use-form-lookup";
import { useFormPhoto } from "@/components/flight-form/use-form-photo";
import { useFormEdits } from "@/components/flight-form/use-form-edits";
import { useFormScroll } from "@/components/flight-form/use-form-scroll";
import { useFormPickers } from "@/components/flight-form/use-form-pickers";
import { useFormTimes } from "@/components/flight-form/use-form-times";
import { useFormLists } from "@/components/flight-form/use-form-lists";
import { useFormSignature } from "@/components/flight-form/use-form-signature";

export type FlightFormModel = ReturnType<typeof useFlightForm>;

export function useFlightForm({
  editingFlight,
  flightId: flightIdProp,
}: {
  editingFlight?: FlightLog | null;
  flightId?: string;
}) {
  const { personnel } = usePersonnel();
  const { preferences } = usePreferences();
  const clockSeparator = preferences.display.clockSeparator;
  const airportPref = preferences.display.airportIdentifier;
  const authority = preferences.logging.authority;
  const [activeTimePicker, setActiveTimePicker] = useState<string | null>(null);
  // Which clock the picker edits — the row's UTC column or its local one.
  const [timePickerFrame, setTimePickerFrame] = useState<"utc" | "home">("utc");
  const openTimePicker = useCallback((field: keyof FlightLog, frame: "utc" | "home") => {
    setTimePickerFrame(frame);
    setActiveTimePicker(field);
  }, []);

  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const closePickers = useCallback(() => {
    setActiveTimePicker(null);
    setDatePickerOpen(false);
  }, []);

  // Scroll position preservation across picker navigation
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const { lowerStage, lowerSentinelRef } = useLowerSections(scrollContainerRef);
  const record = useFormRecord({ flightIdProp, editingFlight, personnel, preferences });
  const figures = useFormFigures(record, preferences, lowerStage);
  const saving = useAutoSave(record, flightIdProp);
  const lookup = useFormLookup(record);

  /** False once the form is gone: an Undo then writes the stored flight. */
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);
  const photos = useFormPhoto(record, airportPref, aliveRef);
  const edits = useFormEdits(record, aliveRef);
  const scroll = useFormScroll(record, { scrollContainerRef, flightIdProp, editingFlight, airportPref });
  const { forceSave } = useFlushOnLeave(record, saving, { flightIdProp, lowerMounted: figures.lowerMounted, closePickers });
  const pickers = useFormPickers(record.formData, scroll.saveScrollPosition, forceSave);
  const times = useFormTimes(record, {
    entryKind: figures.entryKind,
    photoRead: photos.photoRead,
    activeTimePicker,
    setActiveTimePicker,
    clockSeparator,
  });
  const lists = useFormLists(record, figures.entryKind, figures.formPilotFlying);
  const signing = useFormSignature(record, personnel);

  // Register detail panel actions for the header: a TOOL, a header control
  // like every other.
  const { reads, openForm } = record;
  const locked = !!record.formData.isLocked;
  const detailActions = useMemo(() => {
    if (reads) return <HeaderTextButton primary onClick={openForm}>{locked ? "Unlock" : "Edit"}</HeaderTextButton>;
    return (
      <HeaderControl>
        <ImageImportButton
          onFile={photos.photo.read}
          busy={photos.photo.busy}
          variant="ghost"
          size="icon"
          className={cn(HEADER_BUTTON, "w-11 [&_svg]:!size-5")}
        />
      </HeaderControl>
    );
  }, [photos.photo.read, photos.photo.busy, reads, openForm, locked]);

  // No camera over a closed entry: it takes no times. Nor on a simulator or a
  // positioning sector: neither has a page of times to photograph.
  useRegisterDetailActions(detailActions, scroll.drawn && (reads || (!record.sealed && figures.entryKind === "flight")));

  return {
    ...record,
    ...figures,
    ...lookup,
    ...photos,
    ...edits,
    ...scroll,
    ...pickers,
    ...times,
    ...lists,
    ...signing,
    personnel,
    preferences,
    clockSeparator,
    airportPref,
    authority,
    activeTimePicker,
    setActiveTimePicker,
    timePickerFrame,
    setTimePickerFrame,
    openTimePicker,
    datePickerOpen,
    setDatePickerOpen,
    scrollContainerRef,
    lowerStage,
    lowerSentinelRef,
    /** Which flight a fold ("More Categories") was opened for: the next one starts folded. */
    timeDisclosureKey: flightIdProp ?? "new",
  };
}
