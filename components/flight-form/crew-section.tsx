"use client";

/** The two seats, and whoever else was aboard. */
import { FormSection } from "@/components/ui/form-section";
import { useState } from "react";
import { ArrowLeftRight, User } from "lucide-react";
import type { AdditionalCrew } from "@/lib/db";
import { AddRow } from "@/components/ui/settings-row";
import { additionalCrewField } from "@/lib/utils/crew-complement";
import { AlsoSectorsNote } from "@/components/also-sectors-note";
import { SwipeableRow, SettingsRow, AdditionalCrewRow } from "@/components/flight-form/rows";
import type { FlightFormModel } from "@/components/flight-form/use-flight-form";

export function CrewSection({ form }: { form: FlightFormModel }) {
  const { formData, updateField, withUndo, openCrewPicker, sim, swapCrew, updateAdditionalCrew, removeAdditionalCrew } = form;
  // An additional-crew row the pilot has added but not yet filled: its role,
  // and how many crew the flight had when it was added. It is DERIVED away
  // once the pick lands (the list has grown), with no effect to clear it.
  const [crewSlot, setCrewSlot] = useState<{ role: AdditionalCrew["role"]; count: number } | null>(null);
  const crewCount = formData.additionalCrew?.length ?? 0;
  const crewSlotRole = crewSlot && crewSlot.count === crewCount ? crewSlot.role : null;
  const setCrewSlotRole = (role: AdditionalCrew["role"] | null) =>
    setCrewSlot(role ? { role, count: crewCount } : null);

  return (
    <FormSection
      title="Crew"
      // Only when there is someone to swap.
      action={
        (formData.picName || formData.sicName) && (
          <button
            type="button"
            onClick={swapCrew}
            aria-label="Swap PIC and SIC"
            className="relative flex items-center gap-1 in-data-sealed:hidden press-fade text-[13px] font-medium text-primary after:absolute after:-inset-x-3 after:-inset-y-2.5 after:content-['']"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden />
            Swap
          </button>
        )
      }
    >
      <SwipeableRow
        onClear={() => withUndo("PIC", ["picId", "picName"], () => {
          updateField("picId", "");
          updateField("picName", "");
        })}
      >
        <SettingsRow
          label="PIC / P1"
          value={formData.picName}
          placeholder="Select"
          onClick={() => openCrewPicker("picId")}
          showChevron
          icon={<User className="h-4 w-4" />}
        />
      </SwipeableRow>
      {!sim && <AlsoSectorsNote flightId={formData.id} kind="pic" />}

      <SwipeableRow
        onClear={() => withUndo("SIC", ["sicId", "sicName"], () => {
          updateField("sicId", "");
          updateField("sicName", "");
        })}
      >
        <SettingsRow
          label="SIC / P2"
          value={formData.sicName}
          placeholder="Select"
          onClick={() => openCrewPicker("sicId")}
          showChevron
          icon={<User className="h-4 w-4" />}
        />
      </SwipeableRow>
      {!sim && <AlsoSectorsNote flightId={formData.id} kind="sic" />}

      {/* Crew beyond the two seats — a relief pilot on an augmented crew,
          a check pilot, an instructor. Each is a row in the PIC/SIC rows'
          own structure: the ROLE is the label on the left and opens the
          role menu; the NAME is the value on the right and opens the crew
          picker for THIS row (`additionalCrewField(role, i)` — the pick
          replaces it, in its role). Swipe clears it, as it does a seat. */}
      {(formData.additionalCrew ?? []).map((member, i) => (
        <SwipeableRow key={member.id ?? `${member.name}-${i}`} onClear={() => withUndo(member.name || "Crew member", ["additionalCrew"], () => removeAdditionalCrew(i))}>
          <AdditionalCrewRow
            role={member.role}
            name={member.name || "Unnamed"}
            onRoleChange={(role) => updateAdditionalCrew(i, { role })}
            onPickCrew={() => openCrewPicker(additionalCrewField(member.role, i))}
          />
        </SwipeableRow>
      ))}

      {/* "Add Crew" makes the ROW first — its role chosen on the left, its
          name picked on the right, as on a filled row. It is the form's
          own state until the pick lands (`crewSlot` is DERIVED away once
          the list grows), so an abandoned row writes nothing. */}
      {crewSlotRole && (
        <SwipeableRow onClear={() => setCrewSlotRole(null)}>
          <AdditionalCrewRow
            role={crewSlotRole}
            onRoleChange={setCrewSlotRole}
            onPickCrew={() => openCrewPicker(additionalCrewField(crewSlotRole))}
          />
        </SwipeableRow>
      )}

      {!crewSlotRole && <AddRow label="Add Crew" onClick={() => setCrewSlotRole("Relief Pilot")} />}
    </FormSection>
  );
}
