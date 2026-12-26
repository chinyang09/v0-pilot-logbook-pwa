/**
 * Shared helpers for turning reconciler operations into a review-ready plan:
 * default per-row acceptance flags and the summary counts. Previously these
 * two switch statements were copy-pasted across the schedule parser and both
 * branches of the unified import button (and drifted). One definition now.
 */

import type { FlightLog } from "@/types/entities/flight.types";
import type { ReconcilerOperation } from "./reconciler";

/** Op kinds that are safe to apply without the user opting in per row. */
const DEFAULT_ACCEPTED_KINDS = new Set<ReconcilerOperation["kind"]>([
  "create",
  "skip_identical",
  "skip_non_airline",
  "skip_stale_report",
  "update_safe",
]);

export type AcceptedOperation<T extends ReconcilerOperation = ReconcilerOperation> =
  T & { accepted: boolean };

/**
 * An op that would apply by itself but must be ASKED about: its times could
 * not be converted with confidence, it is a flight the pilot deleted and the
 * report still carries, or an older roster's on a day a newer one has changed. The review lists these under "Check", unticked,
 * and an import that has any always opens the review.
 */
export function needsAnswer(op: ReconcilerOperation): boolean {
  if (op.kind === "create") return !!op.binned || !!op.sector.timesUncertain || !!op.sector.superseded;
  return op.kind === "update_safe" && !!op.sector.timesUncertain;
}

/** Applied without asking — the one rule for the plan and the review alike. */
export function isAutoApplied(op: ReconcilerOperation): boolean {
  return DEFAULT_ACCEPTED_KINDS.has(op.kind) && !needsAnswer(op);
}

/**
 * Attach the default acceptance flag to each operation.
 *
 * An op whose sector carries `timesUncertain` is NEVER auto-accepted, whatever
 * its kind. That flag means the parser could not convert the row's times to
 * UTC with confidence — a Local Station report naming an airport nothing could
 * resolve — so the times may be a whole timezone out. Auto-applying those as
 * `update_safe` would be a silent, hours-wide rewrite, which is exactly the
 * class of change that never gets looked at.
 */
export function applyDefaultAcceptance(
  operations: ReconcilerOperation[],
  /** A flight ahead the company has dropped: its removal is offered ticked. */
  withdrawn: (flight: FlightLog) => boolean = () => false
): AcceptedOperation[] {
  return operations.map((op) => ({
    ...op,
    accepted: isAutoApplied(op) || (op.kind === "delete_missing" && withdrawn(op.flight)),
  }));
}

export interface PlanSummary {
  toCreate: number;
  toUpdate: number;
  toDelete: number;
  identical: number;
  ignored: number;
  staleSkipped: number;
}

/** Count operations into the review-modal summary buckets. */
export function summarizeOperations(
  operations: Array<{ kind: ReconcilerOperation["kind"] }>
): PlanSummary {
  const summary: PlanSummary = {
    toCreate: 0,
    toUpdate: 0,
    toDelete: 0,
    identical: 0,
    ignored: 0,
    staleSkipped: 0,
  };
  for (const op of operations) {
    switch (op.kind) {
      case "create":
        summary.toCreate++;
        break;
      case "update_conflict":
      case "edited_conflict":
      case "update_safe":
      case "update_consult":
        summary.toUpdate++;
        break;
      case "delete_missing":
        summary.toDelete++;
        break;
      case "skip_identical":
      // A decided row changes nothing unless the user ticks it, so it counts
      // as unchanged in the pre-review summary.
      case "skip_decided":
        summary.identical++;
        break;
      case "skip_non_airline":
        summary.ignored++;
        break;
      case "skip_stale_report":
        summary.staleSkipped++;
        break;
    }
  }
  return summary;
}
