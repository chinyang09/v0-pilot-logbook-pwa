"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import {
  SignatureCanvas,
  type SignatureCrewMember,
} from "@/components/signature-canvas";
import type { FlightSignature } from "@/types/entities/flight.types";
import { useBackDismiss } from "@/hooks/use-back-dismiss";
import { useDialogFocus } from "@/hooks/use-dialog-focus";
import { useExitPresence } from "@/hooks/use-exit-presence";
import { useContentRegionStyle } from "@/components/ui/region-sheet";
import { cn } from "@/lib/utils";

/**
 * Signing, full screen.
 *
 * It used to be a 120px strip at the bottom of the flight form — the one place
 * in the app where the input is a drawing, squeezed into the height of a text
 * row and reached by scrolling past everything else. Signing is a deliberate
 * act at the end of a flight, so it gets the screen: pick who is signing, fill
 * in a licence if it is missing, and sign at whatever size the device offers.
 *
 * Orientation-agnostic by construction rather than by branching — the surface
 * simply fills what is left after the chrome, so turning the device sideways
 * gives a wide, short signing area (which is the natural shape for a signature)
 * and portrait gives a taller one. The stored strokes are normalised to their
 * own bounding box either way, so a signature drawn in one orientation renders
 * identically in the other.
 *
 * "Full screen" means WHAT IS LEFT AFTER THE CHROME, not `inset-0`. On a phone
 * those are the same thing — the dialog is above the bottom nav, so covering
 * the viewport is right. On a tablet they are not: `inset-0` put the signing
 * surface UNDER the sidebar and the nav pill, which draw above it, so on an
 * iPad the panel ran off behind the nav and the top of it was unreachable.
 *
 * So the surface takes the CONTENT REGION instead — the main panel plus the
 * detail panel:
 *
 *   • `top: --chrome-top` / `bottom: --chrome-bottom` — the same clearance
 *     every scroller in the app gets, so it starts below the action buttons
 *     (and the desktop nav pill, which sits between them) and ends on the same
 *     rest line as every list;
 *   • `left` steps across by the sidebar's width, but only while the sidebar is
 *     actually PUSHING (the ≥1120 tier). Below that the sidebar is an overlay
 *     that floats over the panels, so the content region is still the full
 *     width and the dialog should be too;
 *   • inset by `--panel-gutter` and rounded, because at that size it IS a
 *     panel — a square-cornered slab butted against the sidebar's glass edge
 *     reads as a clipping bug rather than a surface.
 *
 * It travels with the content it is sitting in as the sidebar pushes it, on
 * the content's own transform (`usePushShift`), rather than snapping across.
 */
export function SignatureDialog({
  open,
  onClose,
  onSave,
  onLicenseUpdate,
  initialSignature,
  flightCrew,
  title = "Signature",
  covers,
  saveLabel,
  alone = false,
}: {
  open: boolean;
  onClose: () => void;
  onSave: (signature: FlightSignature) => void;
  onLicenseUpdate?: (crewId: string, licenseNumber: string) => void;
  initialSignature?: FlightSignature | null;
  flightCrew: SignatureCrewMember[];
  title?: string;
  /** What one signature is about to stand on, said to whoever signs: "9 sectors · 26:12 PIC U/S". */
  covers?: string;
  saveLabel?: string;
  /** On a page with none of the app round it (`/sign`): the screen itself, no sidebar or bar to keep clear of. */
  alone?: boolean;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const inApp = useContentRegionStyle(dialogRef);
  const region = alone ? { inset: 0 } : inApp.style;
  const isDesktop = inApp.isDesktop && !alone;

  // Escape is the desktop half of "get me out of here"; the system back gesture
  // is the other half, and this is full-screen — it must not be possible to
  // navigate the page out from under it.
  const dismiss = useBackDismiss(open, onClose);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && dismiss();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, dismiss]);

  useDialogFocus(dialogRef, open);
  // It rises in and drops away on the panel clock (design audit, Dec 2026:
  // it had no entrance and vanished in one frame).
  const { mounted, closing } = useExitPresence(open);

  if (!mounted || typeof document === "undefined") return null;

  // z-[110]: above the app chrome (header z-99, nav pill z-100) and BELOW
  // the floating layers — Radix's poppers (z-150) and the option menu
  // (z-200), which the signer picker opens. Above those, the picker opened
  // *behind* the dialog, which is why picking a signer looked broken;
  // at z-[65] — written when the nav pill was 60 — the pill and the header
  // drew over the dialog on a phone and hid its Save button.
  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="signature-dialog-title"
      style={region}
      className={cn(
        "fixed z-[110] flex flex-col bg-chrome",
        closing ? "modal-rise-out" : "modal-rise-in",
        isDesktop && "rounded-2xl border border-card-edge overflow-hidden shadow-2xl"
      )}
    >
      <div
        className={cn(
          "flex items-center justify-between px-4 h-14 flex-shrink-0 sideways:h-11",
          // The safe-area inset belongs to a surface that reaches the screen
          // edge; inside the content region the chrome offset already carries it.
          !isDesktop && "pt-safe"
        )}
      >
        <div className="min-w-0">
          <h2 id="signature-dialog-title" className="truncate text-base font-semibold leading-tight">{title}</h2>
          {covers && <p className="truncate text-xs tabular-nums text-muted-foreground">{covers}</p>}
        </div>
        <button
          type="button"
          onClick={() => dismiss()}
          aria-label="Close"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--chrome-control)] text-foreground sideways:h-9 sideways:w-9"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="flex-1 min-h-0">
        <SignatureCanvas
          fill
          // Save is the CLOSE's follow-up so the marker history entry is
          // released before anything the save triggers can navigate.
          onSave={(sig) => dismiss(() => onSave(sig))}
          onLicenseUpdate={onLicenseUpdate}
          initialSignature={initialSignature}
          flightCrew={flightCrew}
          saveLabel={saveLabel}
        />
      </div>
    </div>,
    document.body
  );
}
