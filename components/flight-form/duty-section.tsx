"use client";

/** Who flew it, and in what role. */
import { FormSection } from "@/components/ui/form-section";
import { ChevronsUpDown } from "lucide-react";
import { pickSelfCard } from "@/lib/utils/self-card";
import { ToggleRow } from "@/components/ui/settings-row";
import { roleLabel } from "@/lib/utils/logbook-rules";
import { reconcilePilotRole, nonPicPfRoleOf, withLoggingPreferences } from "@/lib/utils/roster/pilot-role";
import { ChoicePicker } from "@/components/ui/option-menu";
import { PILOT_ROLE_OPTIONS } from "@/components/flight-form/options";
import type { FlightFormModel } from "@/components/flight-form/use-flight-form";

export function DutySection({ form }: { form: FlightFormModel }) {
  const { formData, updateField, formPilotFlying, formPilotRole, personnel, preferences, authority } = form;
  return (
    <FormSection title="Duty">

      <ToggleRow
        label="Pilot Flying"
        checked={formPilotFlying}
        onCheckedChange={(checked) => {
          updateField("pilotFlying", checked);
          // The role follows who had the controls: a first officer's
          // flown leg takes their card's convention (SIC or PICUS), and
          // PICUS falls back to SIC when they were monitoring. A captain
          // stays PIC either way — see `reconcilePilotRole`.
          const nextRole = reconcilePilotRole({
            currentRole: formPilotRole,
            pilotFlying: checked,
            nonPicPfRole: nonPicPfRoleOf(
              withLoggingPreferences(pickSelfCard(personnel), preferences.logging),
              preferences.importDefaults?.nonPicPfRole,
              formData.date
            ),
          });
          if (nextRole !== formData.pilotRole) updateField("pilotRole", nextRole);
        }}
      />

      {/* The whole row opens the app's own menu. Named by the logbook
          rules. "Examiner" used to be offered too; it is not a role the
          record can hold, so choosing it filed the hours under nothing. */}
      <ChoicePicker
        label="Pilot Role"
        value={formPilotRole}
        options={PILOT_ROLE_OPTIONS(authority)}
        onValueChange={(role) => updateField("pilotRole", role)}
        className="row-divider flex w-full items-center justify-between px-4 py-4 text-left outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2"
      >
        <span className="text-foreground">Pilot Role</span>
        <span className="flex items-center gap-1 text-foreground">
          {roleLabel(formPilotRole, authority)}
          <ChevronsUpDown className="h-4 w-4 text-muted-foreground" aria-hidden />
        </span>
      </ChoicePicker>
    </FormSection>
  );
}
