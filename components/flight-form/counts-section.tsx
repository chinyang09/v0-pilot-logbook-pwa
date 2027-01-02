"use client";

/**
 * Takeoffs, landings, holds and autolands: what the flight holds, the rest
 * behind one row, as in TIME. Worked out from PF and the sun, corrected by
 * hand on five flights of 333; holds and autolands on none. Open, every row in
 * its own place, so nothing moves under the thumb on a + .
 */
import { FormSection } from "@/components/ui/form-section";
import { useState } from "react";
import { pinsAfterCount } from "@/lib/utils/flight-calculations";
import { ToggleRow, FoldRow } from "@/components/ui/settings-row";
import { COUNT_ROWS } from "@/components/flight-form/options";
import { NumberRow } from "@/components/flight-form/rows";
import type { FlightFormModel } from "@/components/flight-form/use-flight-form";

export function CountsSection({ form }: { form: FlightFormModel }) {
  const { formData, setManualOverrides, updateField, airportsPending, entryKind, calculatedFields, timeDisclosureKey } = form;
  const [moreCountsFor, setMoreCountsFor] = useState<string | null>(null);
  const moreCountsOpen = moreCountsFor === timeDisclosureKey;
  // A count taken down to 0 keeps its row: gone, the next tap landed on the one under it.
  const [touchedCounts, setTouchedCounts] = useState<{ key: string; fields: readonly string[] }>({ key: "", fields: [] });
  const countStays = (field: string) => touchedCounts.key === timeDisclosureKey && touchedCounts.fields.includes(field);
  if (entryKind === "positioning") return null;

  return (
    <FormSection title="Takeoffs & Landings">
      {COUNT_ROWS.filter(({ field }) => moreCountsOpen || !!formData[field] || countStays(field)).map(({ field, label, pins }) => (
        <NumberRow
          key={field}
          label={label}
          value={formData[field] || 0}
          onChange={(val) => {
            setTouchedCounts((t) => ({ key: timeDisclosureKey, fields: t.key === timeDisclosureKey ? [...t.fields, field] : [field] }));
            updateField(field, val);
            if (pins) {
              const worked = airportsPending ? null : calculatedFields;
              setManualOverrides((prev) => pinsAfterCount(prev ?? {}, field, { ...formData, [field]: val }, worked));
            }
          }}
        />
      ))}
      {(moreCountsOpen || formData.ipcIcc) && (
        <ToggleRow
          label="IPC / ICC"
          checked={formData.ipcIcc || false}
          onCheckedChange={(checked) => updateField("ipcIcc", checked)}
        />
      )}
      <FoldRow
        label={moreCountsOpen ? "Less" : "Add or Correct"}
        open={moreCountsOpen}
        onToggle={() => setMoreCountsFor(moreCountsOpen ? null : timeDisclosureKey)}
      />
    </FormSection>
  );
}
