"use client";

/** The hours, named by the pilot's logbook rules. */
import { FormSection } from "@/components/ui/form-section";
import { useState } from "react";
import { isBlockFollowingField, categoryState } from "@/lib/utils/flight-calculations";
import { FoldRow } from "@/components/ui/settings-row";
import { TIME_CATEGORIES, categoryLabel, showsCategory, leadsTimeSection, isWholeFlight } from "@/lib/utils/logbook-rules";
import { formatTimeShort } from "@/lib/utils/time";
import { gateSpan } from "@/lib/utils/entry-type";
import { SwipeableRow } from "@/components/flight-form/rows";
import { TimeDisplayRow } from "@/components/flight-form/time-rows";
import type { FlightFormModel } from "@/components/flight-form/use-flight-form";

export function TimeSection({ form }: { form: FlightFormModel }) {
  const {
    formData,
    manualOverrides,
    updateField,
    markManualOverride,
    formPilotRole,
    entryKind,
    sessionSpan,
    soloWarning,
    soloImpossible,
    calculatedFields,
    withUndo,
    oooi,
    plannedSpan,
    authority,
    openTimePicker,
    timeDisclosureKey,
  } = form;
  // "More Categories" in the TIME section: open for ONE flight, so the next
  // flight shown by a mounted form (the desktop panel) starts folded again.
  const [moreTimeFor, setMoreTimeFor] = useState<string | null>(null);
  const moreTimeOpen = moreTimeFor === timeDisclosureKey;

  return (
    <FormSection title="Time">

      {entryKind === "positioning" ? (
        // Carried, not flown: the time on board is duty (the FDP pipeline
        // reads its OUT/IN) and is held in no hour field.
        <TimeDisplayRow
          label="Positioning"
          value={gateSpan(formData.outTime, formData.inTime) || "00:00"}
        />
      ) : entryKind === "simulator" ? (
        // A session is an EVENT: its length lives in the one field a
        // flight uses for hood time, told apart by the entry type.
        <SwipeableRow
          onClear={() => withUndo("Session", ["simulatedInstrumentTime"], () => {
            updateField("simulatedInstrumentTime", "00:00");
            markManualOverride("simulatedInstrumentTime", false);
          })}
        >
          <TimeDisplayRow
            label="Session"
            value={formData.simulatedInstrumentTime || "00:00"}
            showUseButton={
              (formData.simulatedInstrumentTime || "00:00") === "00:00" && !!sessionSpan
            }
            useLabel={`USE ${sessionSpan}`}
            onUse={() => {
              updateField("simulatedInstrumentTime", sessionSpan);
              markManualOverride("simulatedInstrumentTime", true);
            }}
            onEdit={() => openTimePicker("simulatedInstrumentTime", "utc")}
          />
        </SwipeableRow>
      ) : (
        <>
          <TimeDisplayRow
            label="Total Time"
            value={formData.blockTime || "00:00"}
            helper={
              oooi.longBlock
                ? "Over 20 hours · check Out and In"
                : plannedSpan
                  ? `Scheduled ${plannedSpan}`
                  : undefined
            }
            warning={oooi.longBlock}
            placeholder={plannedSpan ? "--:--" : undefined}
          />

          <TimeDisplayRow
            label="Night"
            value={formData.nightTime || calculatedFields?.nightTime || "00:00"}
            secondaryLabel="Day"
            secondaryValue={
              formData.dayTime || calculatedFields?.dayTime || "00:00"
            }
            // Not flown yet: Night and Day are no more a zero than the
            // Total Time over them.
            placeholder={plannedSpan ? "--:--" : undefined}
          />

          {/* One row per hour category, named by the pilot's logbook
              rules (Settings › Logging) with the other authorities' names
              beneath. Night is the row above; a category the rules do not
              keep is offered only once it holds time, so nothing logged
              is hidden. */}
          {(() => {
            const renderCategory = (category: (typeof TIME_CATEGORIES)[number]) => {
            const { field } = category;
            const { label, helper } = categoryLabel(category, authority);
            const value = formData[field] || "00:00";
            // Solo on a two-pilot type, or with another pilot aboard, is
            // a mistake in the record. Said, not silently corrected.
            const warning = field === "soloTime" ? soloWarning : null;
            // Nothing to offer while there is no block: a column of
            // "USE 0:00" down an unflown sector offered to copy a zero.
            const offerUse =
              value === "00:00" &&
              (formData.blockTime || "00:00") !== "00:00" &&
              !(field === "soloTime" && soloImpossible);
            return (
              <SwipeableRow
                key={field}
                onClear={() => withUndo(label, [field], () => {
                  updateField(field, "00:00");
                  markManualOverride(field, false);
                })}
              >
                <TimeDisplayRow
                  label={label}
                  // PIC U/S has its rule in Settings, beside the choice: not again on every leg.
                  helper={warning ?? (field === "picusTime" ? undefined : helper)}
                  warning={!!warning}
                  value={value}
                  placeholder={plannedSpan && value === "00:00" ? "--:--" : undefined}
                  showUseButton={offerUse}
                  useLabel={`USE ${formatTimeShort(formData.blockTime || "00:00")}`}
                  onUse={() => {
                    // "Use the block" — not a pin. The override with a
                    // figure EQUAL to the block is how that is stored, so
                    // the category follows the block when OUT/IN move
                    // and reads the same way when the flight is reopened.
                    updateField(field, formData.blockTime || "00:00");
                    markManualOverride(field, true);
                  }}
                  onEdit={() => openTimePicker(field, "utc")}
                  locked={isBlockFollowingField(field) && categoryState(formData, field, manualOverrides) === "pinned"}
                />
              </SwipeableRow>
            );
            };
            const offered = TIME_CATEGORIES.filter(
              (c) => c.field !== "nightTime" && showsCategory(c, authority, formData[c.field])
            );
            // The figures this flight holds (and its seat's role time)
            // lead; every other category waits behind ONE row instead of
            // each standing at 0:00 with its own USE (`leadsTimeSection`).
            const lead = offered.filter((c) => leadsTimeSection(c, formData[c.field], formPilotRole, formData.blockTime));
            const more = offered.filter((c) => !leadsTimeSection(c, formData[c.field], formPilotRole, formData.blockTime));
            const whole = more.filter((c) => isWholeFlight(c, formData[c.field], formData.blockTime));
            return (
              <>
                {lead.map(renderCategory)}
                {more.length > 0 && (
                  <FoldRow
                    label="More Categories"
                    held={whole.length > 0 ? `${whole.map((c) => categoryLabel(c, authority).label).join(", ")} ${formatTimeShort(formData.blockTime || "00:00")}` : undefined}
                    open={moreTimeOpen}
                    onToggle={() => setMoreTimeFor(moreTimeOpen ? null : timeDisclosureKey)}
                  />
                )}
                {moreTimeOpen && more.map(renderCategory)}
              </>
            );
          })()}
        </>
      )}
    </FormSection>
  );
}
