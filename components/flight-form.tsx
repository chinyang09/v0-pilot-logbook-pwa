"use client";

/**
 * A flight, open to read and edit. Its state is `useFlightForm`; each section
 * is a file of its own beside it (`components/flight-form/`).
 */
import { PanelMessage } from "@/components/ui/page-loading";
import { memo } from "react";
import { ScrollIndicator } from "@/components/ui/scroll-indicator";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import type { FlightLog } from "@/lib/db";
import { FlightCheckBar } from "@/components/flight-checks";
import { LOWER_STAGES } from "@/components/flight-form/depth";
import { SealBar, SEALED_PROPS } from "@/components/flight-form/rows";
import { useFlightForm } from "@/components/flight-form/use-flight-form";
import { FlightReading } from "@/components/flight-form/flight-reading";
import { FlightSection } from "@/components/flight-form/flight-section";
import { DutySection } from "@/components/flight-form/duty-section";
import { ApproachesSection } from "@/components/flight-form/approaches-section";
import { SignatureSection } from "@/components/flight-form/signature-section";
import { CrewSection } from "@/components/flight-form/crew-section";
import { TimeSection } from "@/components/flight-form/time-section";
import { CountsSection } from "@/components/flight-form/counts-section";
import { RemarksSection } from "@/components/flight-form/remarks-section";
import { FormPickers } from "@/components/flight-form/form-pickers";
import { LowerPlaceholder } from "@/components/flight-form/lower-placeholder";

interface FlightFormProps {
  onFlightAdded: (flight: FlightLog) => void;
  onClose: () => void;
  editingFlight?: FlightLog | null;
  /** When provided, the form loads data from Dexie via useLiveQuery */
  flightId?: string;
  /** If true, picker navigation uses main panel instead of full-page navigation */
  isDesktop?: boolean;
  /** Open this flight's Divert form in the same panel; absent where the panel has no such selection. */
  onDivert?: (flightId: string) => void;
  /** It never went: record the duty it leaves (`CancelledPanel`). */
  onCancelled?: (flightId: string) => void;
}

/**
 * Memoised on what the form actually reads. Every caller hands it inline
 * `onFlightAdded`/`onClose` arrows, which the form does not call, so each
 * re-render of the panel around it — two of them in the first second of every
 * open — re-rendered all ~300 of the form's components for nothing.
 */
export const FlightForm = memo(
  FlightFormImpl,
  (a, b) => a.flightId === b.flightId && a.isDesktop === b.isDesktop && a.editingFlight === b.editingFlight,
);

function FlightFormImpl({ editingFlight, flightId, onDivert, onCancelled }: FlightFormProps) {
  const router = useRouter();
  const form = useFlightForm({ editingFlight, flightId });
  const { formData, resolvedFlight, sealed, reads, openForm, sim, entryKind, missing, binned } = form;
  const { photo, lowerStage, lowerSentinelRef, scrollContainerRef, handleScroll, titleSpacerRef } = form;

  if (missing || binned) {
    return (
      <PanelMessage
        title={binned ? "This Flight Is in the Bin" : "Flight Not Found"}
        description={
          binned
            ? "Restore it from there."
            : "Deleted, or not synced to this device yet."
        }
      >
        {binned && (
          <Button variant="secondary" className="h-10" onClick={() => router.push("/recently-deleted")}>
            Open Bin
          </Button>
        )}
      </PanelMessage>
    );
  }

  // Wait silently for useLiveQuery to resolve — returning null keeps the
  // previous panel content visible, avoiding a flash/spinner on selection change.
  if (flightId && !resolvedFlight && !formData.id) {
    return null;
  }

  return (
    <div className="h-full relative">
      {photo.dialog}
      <div ref={scrollContainerRef} data-elastic onScroll={handleScroll} className="page-flat h-full overflow-y-auto overscroll-contain scrollbar-hide">
        <ScrollIndicator />
        <div className="min-h-full pt-chrome pb-chrome">
          {/* Zero height: its edge is the header's lower edge at rest, which is
              what the collapsing title measures the route row against. */}
          <div ref={titleSpacerRef} aria-hidden />

          {/* Form Content — pt only: a pb here would stack under pb-chrome and
              push this panel's rest line 16px above every other panel's */}
          <div className="space-y-6 px-panel pt-4">
            {reads && <FlightReading form={form} />}
            {!reads && sealed && (
              <SealBar
                locked={!!formData.isLocked}
                signedBy={formData.signature?.signerName}
                onOpen={openForm}
              />
            )}
            {!sim && <FlightCheckBar flightId={formData.id} />}
            {/* The rows of a closed entry are read, not changed. */}
            {!reads && (
            <div {...(sealed ? SEALED_PROPS : { className: "space-y-6" })}>
              <FlightSection form={form} onDivert={onDivert} onCancelled={onCancelled} />

              {/* Everything under the FLIGHT section is under the first screen
                  on a phone: it mounts a beat after it, in three commits
                  (`lowerStage`). */}
              {/* In the order a flight is FINISHED (24 Dec 2026, off the owner's own
                  edits): who flew it, the approach, the captain's signature — then
                  what is mostly read. Those three were a screen each apart, with
                  the crew, the hours and nine counters between them. */}
              {lowerStage >= 1 && (
                <>
                  {/* A positioning sector was not flown by this pilot: no role, no
                      landings, no approaches to record. */}
                  {entryKind !== "positioning" && (
                    <>
                      {/* A session is no sector: nobody flew it for the record, in no seat. */}
                      {!sim && <DutySection form={form} />}
                      <ApproachesSection form={form} />
                    </>
                  )}
                  <SignatureSection form={form} />
                </>
              )}
              {lowerStage >= 2 && (
                <>
                  <CrewSection form={form} />
                  <TimeSection form={form} />
                </>
              )}
              {lowerStage >= 3 && (
                <>
                  <CountsSection form={form} />
                  <RemarksSection form={form} />
                </>
              )}
              {lowerStage < LOWER_STAGES && <LowerPlaceholder lowerSentinelRef={lowerSentinelRef} />}
            </div>
            )}

            <FormPickers form={form} />
          </div>
        </div>
      </div>
    </div>
  );
}
