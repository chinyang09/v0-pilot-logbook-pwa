"use client";

/** The approaches flown, a row each, and the runway a tap away. */
import { CODE_INPUT_PROPS } from "@/lib/utils/input-props";
import { FormSection } from "@/components/ui/form-section";
import { ChevronsUpDown } from "lucide-react";
import type { Approach } from "@/lib/db";
import { RunwayChoice } from "@/components/runway-choice";
import { AddRow } from "@/components/ui/settings-row";
import { expectedInMs } from "@/lib/utils/flight-day";
import { ChoicePicker } from "@/components/ui/option-menu";
import { DraftInput, toUpper } from "@/components/flight-form/draft-fields";
import { approachTypeOptions } from "@/components/flight-form/options";
import { SwipeableRow } from "@/components/flight-form/rows";
import type { FlightFormModel } from "@/components/flight-form/use-flight-form";

export function ApproachesSection({ form }: { form: FlightFormModel }) {
  const { formData, withUndo, addApproach, updateApproach, removeApproach, runwayFor } = form;
  return (
    <FormSection title="Approaches">

      {/* Taken off by a swipe, like every row of the form. The category
          (precision or not) follows from the type, which says it. */}
      {(formData.approaches || []).map((approach) => (
        <SwipeableRow
          key={approach.id}
          onClear={() => withUndo(`${approach.type || "Approach"} ${approach.runway || ""}`.trim(), ["approaches"], () => removeApproach(approach.id))}
        >
          <div className="flex items-center justify-between gap-3 px-4 py-4">
            <ChoicePicker
              label="Approach Type"
              value={approach.type}
              options={approachTypeOptions(approach.type)}
              onValueChange={(type) => updateApproach(approach.id, { type: type as Approach["type"] })}
              align="start"
              className="-my-1.5 -ml-2 flex h-9 items-center gap-1 rounded-full px-2 text-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring"
            >
              {approach.type}
              <ChevronsUpDown className="h-4 w-4 text-muted-foreground" aria-hidden />
            </ChoicePicker>
            <DraftInput
              type="text"
              value={approach.runway || ""}
              transform={toUpper}
              onCommit={(runway) => updateApproach(approach.id, { runway })}
              placeholder="Runway"
              aria-label="Runway"
              {...CODE_INPUT_PROPS}
              className="w-24 min-w-0 bg-transparent text-right text-foreground outline-none placeholder:normal-case placeholder:text-muted-foreground"
            />
          </div>
        </SwipeableRow>
      ))}

      {/* One tap for the ordinary landing: an ILS on the runway pressed.
          On an approach added below it, its runway. */}
      {runwayFor && (
        <RunwayChoice
          icao={formData.arrivalIcao || ""}
          atMs={expectedInMs({ ...formData, date: formData.date || "" })}
          label={runwayFor === "new" ? "ILS" : "Runway"}
          onPick={(runway) => (runwayFor === "new" ? addApproach(runway) : updateApproach(runwayFor, { runway }))}
        />
      )}

      <AddRow label="Add Approach" onClick={() => addApproach()} />
    </FormSection>
  );
}
