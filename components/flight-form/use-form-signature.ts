/** Who may sign, and putting a signature on the figures it was put to. */
import { useState, useMemo, useCallback } from "react";
import { usePersonnel } from "@/hooks/data";
import { type FlightSignature, updatePersonnel } from "@/lib/db";
import type { SignatureCrewMember } from "@/components/signature-canvas";
import { figuresToSign } from "@/lib/utils/signed-figures";
import { pickSelfCard } from "@/lib/utils/self-card";
import type { FormRecord } from "@/components/flight-form/use-form-record";

export function useFormSignature(
  { formData, setFormData, formDataRef, setOpenedSigned }: FormRecord,
  personnel: ReturnType<typeof usePersonnel>["personnel"],
) {
  const [signatureOpen, setSignatureOpen] = useState(false);
  // Build flight crew list for signature selection
  const flightCrew = useMemo((): SignatureCrewMember[] => {
    const crew: SignatureCrewMember[] = [];
    const selfId = pickSelfCard(personnel)?.id;

    // Add PIC if assigned
    if (formData.picId && formData.picName) {
      const picPersonnel = personnel.find((p) => p.id === formData.picId);
      crew.push({
        id: formData.picId,
        name: formData.picName === "Self" ? (picPersonnel?.name || "Self") : formData.picName,
        role: "pic",
        self: formData.picName === "Self" || formData.picId === selfId,
        licenseNumber: picPersonnel?.licenceNumber,
      });
    }

    // Add SIC if assigned
    if (formData.sicId && formData.sicName) {
      const sicPersonnel = personnel.find((p) => p.id === formData.sicId);
      crew.push({
        id: formData.sicId,
        name: formData.sicName === "Self" ? (sicPersonnel?.name || "Self") : formData.sicName,
        role: "sic",
        self: formData.sicName === "Self" || formData.sicId === selfId,
        licenseNumber: sicPersonnel?.licenceNumber,
      });
    }

    // Add additional crew with instructor/examiner roles
    if (formData.additionalCrew) {
      for (const ac of formData.additionalCrew) {
        if (ac.id && ac.name) {
          const acPersonnel = personnel.find((p) => p.id === ac.id);
          // Map additional crew role to signer role
          const signerRole: SignatureCrewMember["role"] =
            ac.role === "Instructor" ? "instructor" : ac.role === "Examiner" ? "examiner" : "relief";
          crew.push({
            id: ac.id,
            name: ac.name,
            role: signerRole,
            licenseNumber: acPersonnel?.licenceNumber,
          });
        }
      }
    }

    return crew;
  }, [formData.picId, formData.picName, formData.sicId, formData.sicName, formData.additionalCrew, personnel]);

  // Signature handling
  const handleSignatureSave = useCallback((signature: FlightSignature) => {
    setOpenedSigned(formDataRef.current.id ?? null);
    setFormData((prev) => ({
      ...prev,
      signature: { ...signature, certified: figuresToSign(prev) },
    }));
  }, [formDataRef, setFormData, setOpenedSigned]);

  // Handle license update from signature component
  const handleLicenseUpdate = useCallback(
    async (crewId: string, licenseNumber: string) => {
      try {
        await updatePersonnel(crewId, { licenceNumber: licenseNumber });
      } catch (error) {
        console.error("Failed to update personnel license:", error);
      }
    },
    []
  );

  return { signatureOpen, setSignatureOpen, flightCrew, handleSignatureSave, handleLicenseUpdate };
}
