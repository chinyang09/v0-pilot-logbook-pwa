/** The crew beyond the two seats, and the approaches. */
import { useCallback } from "react";
import type { AdditionalCrew, Approach } from "@/lib/db";
import { getApproachCategory } from "@/lib/utils/flight-calculations";
import type { EntryType } from "@/types/entities/flight.types";
import type { FormRecord } from "@/components/flight-form/use-form-record";

export function useFormLists({ formData, setFormData }: FormRecord, entryKind: EntryType, formPilotFlying: boolean) {
  const swapCrew = useCallback(() => {
    setFormData((prev) => ({
      ...prev,
      picId: prev.sicId,
      picName: prev.sicName,
      sicId: prev.picId,
      sicName: prev.picName,
    }));
  }, [setFormData]);

  // Additional crew management, by ROW (members are added through the crew
  // picker). By index, not id: an imported member may carry no crew-card id,
  // and such a row could be neither re-roled nor removed.
  const updateAdditionalCrew = useCallback(
    (at: number, updates: Partial<AdditionalCrew>) => {
      setFormData((prev) => ({
        ...prev,
        additionalCrew: (prev.additionalCrew || []).map((c, i) =>
          i === at ? { ...c, ...updates } : c
        ),
      }));
    },
    [setFormData]
  );

  const removeAdditionalCrew = useCallback((at: number) => {
    setFormData((prev) => ({
      ...prev,
      additionalCrew: (prev.additionalCrew || []).filter((_, i) => i !== at),
    }));
  }, [setFormData]);

  // Approaches management
  const addApproach = useCallback((runway = "") => {
    const newApproach: Approach = {
      id: `approach-${Date.now()}`,
      type: "ILS",
      category: "precision",
      runway,
      airport: formData.arrivalIcao || "",
    };
    setFormData((prev) => ({
      ...prev,
      approaches: [...(prev.approaches || []), newApproach],
    }));
  }, [formData.arrivalIcao, setFormData]);

  const updateApproach = useCallback(
    (id: string, updates: Partial<Approach>) => {
      setFormData((prev) => ({
        ...prev,
        approaches: (prev.approaches || []).map((a) => {
          if (a.id === id) {
            const updated = { ...a, ...updates };
            if (updates.type && !updates.category) {
              updated.category = getApproachCategory(updates.type);
            }
            return updated;
          }
          return a;
        }),
      }));
    },
    [setFormData]
  );

  const removeApproach = useCallback((id: string) => {
    setFormData((prev) => ({
      ...prev,
      approaches: (prev.approaches || []).filter((a) => a.id !== id),
    }));
  }, [setFormData]);

  // Where a tapped runway goes: a landing this pilot flew with no approach on
  // it yet, or the last one added with its runway still blank.
  const lastApproach = formData.approaches?.[formData.approaches.length - 1];
  const runwayFor: "new" | string | null =
    entryKind !== "flight" || !formData.arrivalIcao
      ? null
      : lastApproach
        ? lastApproach.runway ? null : lastApproach.id
        : formPilotFlying && formData.outTime ? "new" : null;

  return { swapCrew, updateAdditionalCrew, removeAdditionalCrew, addApproach, updateApproach, removeApproach, runwayFor };
}
