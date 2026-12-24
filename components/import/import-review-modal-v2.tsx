/**
 * Unified import review modal — v2.
 *
 * Tab-navigated review: operations are bucketed (New / Updated / Changes /
 * Your edits / Removed / Protected) and each bucket renders as a list of
 * flight cards rather than paragraphs of `field: from → to` text. Rows the
 * report already agrees with are not listed at all — they are counted in the
 * header instead. Changed values show
 * the old figure struck through in grey next to the new one in the accent
 * colour, so a card reads as a flight first and a diff second.
 *
 * Buckets that need the user's consent carry a checkbox per card plus a
 * select-all toggle; auto-applied buckets are read-only.
 */

"use client";

import { formatDayAt, formatDayRange } from "@/lib/utils/date";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { MODAL_SCRIM, RadialBlurBackdrop } from "@/components/ui/chrome-overlays";
import { cn } from "@/lib/utils";
import type {
  AcceptableOperation,
  PlannedImport,
} from "@/lib/utils/parsers/schedule-parser";
import { usePreferences } from "@/components/providers/preferences-provider";
import { ImportFlightCard, type CardTone } from "./import-flight-card";
import { isAutoApplied, needsAnswer } from "@/lib/utils/roster/plan-summary";
import type { FieldDiff } from "@/lib/utils/roster/reconciler";
import type { PilotRole } from "@/types/entities/flight.types";

interface Props {
  plan: PlannedImport | null;
  isOpen: boolean;
  onConfirm: (updatedPlan: PlannedImport) => void;
  onCancel: () => void;
}

type Bucket =
  | "check"
  | "creates"
  | "safe"
  | "consult"
  | "deletions"
  | "decided"
  | "protected";

type Entry = { op: AcceptableOperation; index: number };

const BUCKET_META: Record<
  Bucket,
  { label: string; tone: CardTone; selectable: boolean; hint: string }
> = {
  check: {
    label: "Check",
    tone: "consult",
    selectable: true,
    hint: "You deleted these, or their times could not be read for certain. Tick to take them.",
  },
  creates: {
    label: "New",
    tone: "create",
    selectable: false,
    hint: "Added to your logbook automatically.",
  },
  safe: {
    label: "Updates",
    tone: "safe",
    selectable: false,
    hint: "Crew, route and future-flight details applied automatically.",
  },
  consult: {
    label: "Changes",
    tone: "consult",
    selectable: true,
    hint: "The report differs from what you have. Tick what to take.",
  },
  decided: {
    label: "Earlier Decisions",
    tone: "consult",
    selectable: true,
    hint: "You already answered these, so they were left alone. Tick one only if you want to change your mind.",
  },
  deletions: {
    label: "Remove",
    tone: "delete",
    selectable: true,
    hint: "Not on this report. A flight ahead that the company took off is ticked; untick to keep it.",
  },
  protected: {
    label: "Protected",
    tone: "safe",
    selectable: false,
    hint: "Left alone — your data came from a newer report than this one.",
  },
};

/**
 * True when taking this change would replace something the USER wrote — a
 * signature, remarks, a manual override, or an edit made after the last sync.
 * Everything else in the same list only overwrites data a previous import put
 * there, which costs nothing.
 */
function isUserAuthored(op: AcceptableOperation): boolean {
  return op.kind === "edited_conflict";
}

const BUCKET_ORDER: Bucket[] = [
  "check",
  "consult",
  "deletions",
  "creates",
  "safe",
  "decided",
  "protected",
];

const PAGE_SIZE = 25;

export function ImportReviewModalV2({
  plan,
  isOpen,
  onConfirm,
  onCancel,
}: Props) {
  const [acceptance, setAcceptance] = useState<Map<number, boolean>>(new Map());
  // Op indices where the user deliberately chose the company's day/night split
  // over our sun-position calculation. Empty by default — ours always wins
  // unless the user opts out per flight.
  const [useCompanyToLdg, setUseCompanyToLdg] = useState<Set<number>>(new Set());
  // Per-op pilot-role overrides. Empty means "use the role derived from the
  // user's import setting"; an entry means they picked a different one.
  const [roleOverrides, setRoleOverrides] = useState<Map<number, PilotRole>>(
    new Map()
  );
  // Op indices where the user chose to KEEP the pilot-flying value already in
  // their logbook rather than take the report's.
  const [useRecordedPf, setUseRecordedPf] = useState<Set<number>>(new Set());
  const [activeTab, setActiveTab] = useState<Bucket | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const { preferences } = usePreferences();
  const displayPrefs = preferences.display;

  const partitioned = useMemo(() => {
    const out: Record<Bucket, Entry[]> = {
      check: [],
      creates: [],
      safe: [],
      consult: [],
      deletions: [],
      decided: [],
      protected: [],
    };
    if (!plan) return out;

    plan.operations.forEach((op, index) => {
      const entry: Entry = { op, index };
      if (needsAnswer(op)) {
        out.check.push(entry);
        return;
      }
      switch (op.kind) {
        case "create":
          out.creates.push(entry);
          break;
        case "update_safe":
          out.safe.push(entry);
          break;
        case "update_consult":
        case "update_conflict":
        case "edited_conflict":
          // One list: the action is identical (tick to take the report's
          // value). The only thing that differs is what it costs you, and
          // that belongs on the card, not in a separate tab.
          out.consult.push(entry);
          break;
        case "delete_missing":
          out.deletions.push(entry);
          break;
        case "skip_decided":
          out.decided.push(entry);
          break;
        case "skip_stale_report":
          out.protected.push(entry);
          break;
        // Flights that already match the report need no attention and are
        // never listed — they are only counted, below.
        case "skip_identical":
        case "skip_non_airline":
          break;
      }
    });
    // Rows that would overwrite something the user authored sink to the
    // bottom, so "Select all" (which skips them) reads as a clean top block
    // and the ones needing a real decision cluster where they're noticed.
    out.consult.sort(
      (a, b) => Number(isUserAuthored(a.op)) - Number(isUserAuthored(b.op))
    );
    return out;
  }, [plan]);

  // Flights already matching the report: counted for reassurance, never listed.
  const unchangedCount = useMemo(
    () =>
      plan?.operations.filter(
        (op) => op.kind === "skip_identical" || op.kind === "skip_non_airline"
      ).length ?? 0,
    [plan]
  );

  const tabs = useMemo(
    () =>
      BUCKET_ORDER.filter((b) => partitioned[b].length > 0).map((b) => ({
        value: b,
        label: BUCKET_META[b].label,
        count: partitioned[b].length,
      })),
    [partitioned]
  );

  // Default to the first bucket that wants attention (BUCKET_ORDER puts the
  // consent-required buckets first), without fighting an explicit choice.
  const current: Bucket | null =
    activeTab && partitioned[activeTab].length > 0
      ? activeTab
      : (tabs[0]?.value as Bucket | undefined) ?? null;

  if (!plan) return null;

  // As the plan has it (a flight the company dropped is already ticked) until the pilot says.
  const getAccept = (index: number) => acceptance.get(index) ?? plan.operations[index].accepted;

  const setAccept = (index: number, value: boolean) => {
    setAcceptance((prev) => {
      const next = new Map(prev);
      next.set(index, value);
      return next;
    });
  };

  /**
   * Bulk toggle. Ticking never touches rows that would overwrite the user's
   * own entries — those stay a per-row decision, which is the whole reason
   * they no longer need a separate tab. Clearing applies to everything.
   */
  const setBucketAccept = (bucket: Bucket, value: boolean) => {
    setAcceptance((prev) => {
      const next = new Map(prev);
      for (const { op, index } of partitioned[bucket]) {
        if (value && isUserAuthored(op)) continue;
        next.set(index, value);
      }
      return next;
    });
  };

  const toggleCompanyToLdg = (index: number, value: boolean) => {
    setUseCompanyToLdg((prev) => {
      const next = new Set(prev);
      if (value) next.add(index);
      else next.delete(index);
      return next;
    });
  };

  const setRoleOverride = (index: number, role: PilotRole) => {
    setRoleOverrides((prev) => {
      const next = new Map(prev);
      next.set(index, role);
      return next;
    });
  };

  const toggleRecordedPf = (index: number, value: boolean) => {
    setUseRecordedPf((prev) => {
      const next = new Set(prev);
      if (value) next.add(index);
      else next.delete(index);
      return next;
    });
  };

  const handleConfirm = () => {
    const updatedOperations = plan.operations.map((op, index) => {
      const accepted = isAutoApplied(op) ? true : getAccept(index);

      // Deliberate opt-out: swap our calculated day/night figures back to the
      // company's for this flight only. Untouched otherwise — our calculator
      // is the default everywhere.
      const wantsCompany = useCompanyToLdg.has(index);
      const keepsRecordedPf = useRecordedPf.has(index);
      const role = roleOverrides.get(index);
      if ((wantsCompany || role || keepsRecordedPf) && "changes" in op && op.changes) {
        const all = op.changes as FieldDiff[];
        // Keeping the recorded pilot-flying value drops both halves of that
        // decision — the flag and the role it would have forced. Those dropped
        // diffs are remembered so the same report doesn't re-ask next time.
        const isPfPair = (c: FieldDiff) =>
          c.field === "pilotFlying" || c.field === "pilotRole";
        const declinedChanges = keepsRecordedPf ? all.filter(isPfPair) : [];
        const changes = all
          .filter((c) => !keepsRecordedPf || !isPfPair(c))
          .map((c) => {
            if (wantsCompany && c.companyValue !== undefined) {
              return { ...c, to: c.companyValue };
            }
            if (role && c.field === "pilotRole") return { ...c, to: role };
            return c;
          });
        return { ...op, changes, accepted, declinedChanges };
      }
      return { ...op, accepted };
    });
    onConfirm({ ...plan, operations: updatedOperations });
  };

  const countAccepted = (bucket: Bucket) =>
    partitioned[bucket].filter((e) => getAccept(e.index)).length;

  const checkAccepted = countAccepted("check");
  const consultAccepted = countAccepted("consult");
  const deleteAccepted = countAccepted("deletions");
  const revertAccepted = countAccepted("decided");

  const totalActions =
    partitioned.creates.length +
    partitioned.safe.length +
    checkAccepted +
    consultAccepted +
    revertAccepted +
    deleteAccepted;

  const breakdown = [
    partitioned.creates.length && `${partitioned.creates.length} new`,
    partitioned.safe.length && `${partitioned.safe.length} updated`,
    checkAccepted && `${checkAccepted} checked`,
    consultAccepted && `${consultAccepted} overwritten`,
    revertAccepted && `${revertAccepted} reversed`,
    deleteAccepted && `${deleteAccepted} deleted`,
  ]
    .filter(Boolean)
    .join(" · ");

  const generatedDate = plan.generatedAt
    ? `${formatDayAt(plan.generatedAt, "UTC")} ${new Date(plan.generatedAt).toISOString().slice(11, 16)}Z`
    : null;

  const entries = current ? partitioned[current] : [];
  const meta = current ? BUCKET_META[current] : null;
  const shown = entries.slice(0, visibleCount);
  const selectedInTab = current ? countAccepted(current) : 0;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent
        // Raise above the floating nav pill (z-[100]) so the modal header
        // isn't hidden behind it. Constrain to the visible viewport with
        // safe-area insets top + bottom so it never extends under the nav
        // pill or the mobile bottom nav.
        className="z-[110] flex flex-col max-w-[calc(100%-2rem)] sm:max-w-3xl gap-0 overflow-hidden rounded-3xl border-white/10 bg-card p-0 shadow-2xl h-[calc(100dvh-7rem-var(--install-banner-height))] max-h-[46rem] top-[calc(var(--install-banner-height)+var(--top-inset)+4.5rem)] translate-y-0 sm:top-[50%] sm:-translate-y-1/2"
        // The scrim is heaviest around the dialog and clears toward the
        // screen edges, so the app stays readable behind it.
        overlayClassName={cn("z-[105]", MODAL_SCRIM)}
        // Rendered inside the dialog's own portal, between the overlay and the
        // panel — the panel itself is `overflow-hidden` AND transformed, so it
        // would clip even a fixed-position child.
        backdropSlot={<RadialBlurBackdrop className="fixed inset-0 z-[106]" />}
      >
        {/* Header, list, footer — one column, each in its own band.
            The header and footer used to FLOAT over the list on blurred
            glass: seventeen backdrop-filters (the tabs, two glass buttons,
            two fades) re-blurred on every scroll frame — 23 long frames in a
            short scroll at 4× (550ms worst) against 2 without them — and on a
            phone the cards faded out under ~300px of blur before they reached
            the title. On a card the list simply scrolls between two edges. */}
        <div className="shrink-0 border-b border-border/60">
          {/* Title and report meta share one row — stacked, the meta wrapped
              to two lines and pushed the tabs (and the whole list) down. */}
          <DialogHeader className="flex-row items-baseline gap-x-3 gap-y-0 space-y-0 px-4 pt-4 pr-12 sm:px-6 sm:pt-5 sm:pr-12">
            <DialogTitle className="shrink-0 text-base">
              Review Import
            </DialogTitle>
            <DialogDescription className="min-w-0 flex-1 truncate text-right text-xs tabular-nums">
              {formatDayRange(plan.dateRange.start, plan.dateRange.end)}
              {generatedDate ? ` · ${generatedDate}` : ""}
              {unchangedCount > 0 ? ` · ${unchangedCount} match` : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="px-4 pb-3 pt-2.5 sm:px-6">
            <SegmentedTabs
              tabs={tabs}
              value={(current ?? tabs[0]?.value) as Bucket}
              onChange={(v) => {
                setActiveTab(v);
                setVisibleCount(PAGE_SIZE);
              }}
            />
          </div>
        </div>

        {/* `overscroll-contain` stops the scroll chaining into the page behind
            the dialog once this list hits its end. */}
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 py-3 sm:px-6">
          {meta && (
            <div className="mb-3 flex items-start justify-between gap-3">
              <p className="text-xs text-muted-foreground">{meta.hint}</p>
              {meta.selectable && entries.length > 1 && (
                <button
                  type="button"
                  onClick={() => setBucketAccept(current!, selectedInTab === 0)}
                  className="shrink-0 text-xs font-medium text-primary hover:underline"
                >
                  {selectedInTab === 0 ? "Select all" : "Clear all"}
                </button>
              )}
            </div>
          )}

          <div
            key={current ?? "empty"}
            className="space-y-2 duration-200 animate-in fade-in-0"
          >
            {shown.map(({ op, index }) => (
              <ImportFlightCard
                key={`${index}-${op.kind}`}
                op={op}
                displayPrefs={displayPrefs}
                tone={
                  isUserAuthored(op) ? "conflict" : meta?.tone ?? "safe"
                }
                checked={meta?.selectable ? getAccept(index) : undefined}
                onCheckedChange={
                  meta?.selectable ? (v) => setAccept(index, v) : undefined
                }
                useCompany={useCompanyToLdg.has(index)}
                onUseCompanyChange={(v) => toggleCompanyToLdg(index, v)}
                roleOverride={roleOverrides.get(index)}
                onRoleChange={(role) => setRoleOverride(index, role)}
                useRecordedPf={useRecordedPf.has(index)}
                onUseRecordedPfChange={(v) => toggleRecordedPf(index, v)}
              />
            ))}

            {entries.length === 0 && (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Nothing to review here.
              </p>
            )}

            {entries.length > shown.length && (
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
              >
                Show {Math.min(PAGE_SIZE, entries.length - shown.length)} more
                <span className="ml-1 text-muted-foreground tabular-nums">
                  ({entries.length - shown.length} left)
                </span>
              </Button>
            )}
          </div>
        </div>

        <DialogFooter className="shrink-0 flex-row items-center justify-between gap-3 border-t border-border/60 px-4 py-3 sm:px-6">
          <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            {breakdown || "No changes selected"}
          </p>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="outline" onClick={onCancel}>
              Cancel
            </Button>
            <Button onClick={handleConfirm} className="font-semibold">
              Apply
              {totalActions > 0 && (
                <span className="ml-1 tabular-nums">{totalActions}</span>
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
