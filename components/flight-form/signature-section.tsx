"use client";

/**
 * The signature: the row that signs, not a section to open first. Signing
 * happens FULL SCREEN: a signature is a drawing, and it was being collected in
 * a 120px strip at the bottom of a long form; the summary stays here, the act
 * moves out. Under it, sending it to be signed.
 */
import { FormSection } from "@/components/ui/form-section";
import { formatDayAt } from "@/lib/utils/date";
import { PenLine } from "lucide-react";
import { SendFlightRow } from "@/components/signing/send-flight-row";
import { SignedSince } from "@/components/signed-since";
import { SwipeableRow } from "@/components/flight-form/rows";
import type { FlightFormModel } from "@/components/flight-form/use-flight-form";

export function SignatureSection({ form }: { form: FlightFormModel }) {
  const { formData, updateField, withUndo, setSignatureOpen, flightCrew } = form;
  return (
    <FormSection title="Signature">
    {/* Taken off by a swipe, like any row — with the way back a captain's
        signature needs. */}
    <SwipeableRow onClear={formData.signature ? () => withUndo("Signature", ["signature"], () => updateField("signature", undefined)) : undefined}>
    <button
      type="button"
      onClick={() => setSignatureOpen(true)}
      className="row-divider flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
      {formData.signature ? (
        <span className="min-w-0">
          <span className="block truncate font-medium">
            {formData.signature.signerName}
            {formData.signature.signerRole && (
              <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                ({formData.signature.signerRole.toUpperCase()})
              </span>
            )}
          </span>
          <span className="block text-xs text-muted-foreground">
            Signed{" "}
            {formatDayAt(formData.signature.capturedAt)}
            {formData.signature.link && " · on a link sent to them"}
          </span>
          <SignedSince flight={formData} />
        </span>
      ) : (
        <span className="text-muted-foreground">
          {flightCrew.length === 0
            ? "Assign crew to enable signing"
            : "Tap to sign"}
        </span>
      )}
      <PenLine className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
    </button>
    </SwipeableRow>
    <SendFlightRow flight={formData} crew={flightCrew} />
    </FormSection>
  );
}
