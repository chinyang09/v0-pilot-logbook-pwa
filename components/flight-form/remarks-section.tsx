"use client";

/** Remarks. */
import { pilotRemarks } from "@/lib/utils/remarks";
import { FormSection } from "@/components/ui/form-section";
import { RemarksField } from "@/components/flight-form/draft-fields";
import { SwipeableRow } from "@/components/flight-form/rows";
import type { FlightFormModel } from "@/components/flight-form/use-flight-form";

export function RemarksSection({ form }: { form: FlightFormModel }) {
  const { formData, commitRemarks, clearField, withUndo } = form;
  return (
    <FormSection title="Remarks">

      {/* Typed IN the row, multi-line, and growing with what is written.
          It was a native `prompt()`: one cramped line under the site's
          origin, the old remark unreadable past its first words, and no
          way to write a second line — on the field where a pilot records
          what happened on the flight. */}
      <SwipeableRow onClear={() => withUndo("Remarks", ["remarks"], () => clearField("remarks"))}>
        <div className="px-4 py-3 row-divider">
          <RemarksField value={pilotRemarks(formData.remarks)} onCommit={commitRemarks} />
        </div>
      </SwipeableRow>
    </FormSection>
  );
}
