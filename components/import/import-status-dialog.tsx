/**
 * Import status dialog — the progress / success / failure surface shown while
 * an import runs, before the review modal takes over.
 *
 * Dressed like the review modal: an OPAQUE panel over a radial backdrop. It
 * was translucent (/70, then /95), and the page behind — the logbook's empty
 * state, mostly — ghosted through behind the dialog's own text. The flat `bg-black/50`
 * scrim a default dialog ships with reads fine over a dark app but turns a
 * light theme into grey mush (the glass sidebar in particular), so the veil is
 * much lighter in light mode and the blur does the separating instead.
 */

"use client";

import { useRef } from "react";
import type React from "react";
import { AlertTriangle, Check, CheckCircle2, Loader2, Upload, UserRound, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  MODAL_SCRIM,
  RadialBlurBackdrop,
} from "@/components/ui/chrome-overlays";
import { cn } from "@/lib/utils";
import { formatDayAt, formatDayRange } from "@/lib/utils/date";
import type { RosterChange } from "@/lib/utils/roster/roster-diff";
import type { DocumentChange } from "@/lib/utils/roster/currency-import";
import type { FlightChange } from "@/lib/utils/roster/flight-changes";
import { DocumentChangesList, FlightChangesList, RosterChangesList } from "./roster-changes";
import type { ReportTotalsCheck } from "@/lib/utils/roster/report-totals-check";

export interface ImportStage {
  percent: number;
  stage: string;
  detail?: string;
}

/** A question the import needs answered before it can go on. */
export interface ImportQuestion {
  title: string;
  description: string;
  body: React.ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ImportStatusDialog({
  open,
  onOpenChange,
  progress,
  errorMsg,
  summary,
  totals,
  changes,
  documents,
  notes,
  flights,
  question,
  onUndo,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  progress: ImportStage | null;
  errorMsg: string | null;
  summary: string | null;
  /** The report's own totals against the logbook's, once written. */
  totals?: ReportTotalsCheck | null;
  /** The days whose roster the report changed. */
  changes?: RosterChange[];
  /** What it did about the pilot's documents. */
  documents?: DocumentChange[];
  /** What it could not settle by itself, a sentence each. */
  notes?: string[];
  /** What the report changed on flights already held. */
  flights?: FlightChange[];
  question?: ImportQuestion | null;
  /** Take the whole import back (`lib/import-undo/`). */
  onUndo?: () => void;
  onDone: () => void;
}) {
  const asking = !!question && !progress && !errorMsg;
  const done = !progress && !asking && (errorMsg || summary);

  // The question comes once this has CLOSED: it closes through its own history
  // entry, and one asked before that was dismissed by it.
  const undoing = useRef(false);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next || !undoing.current) return onOpenChange(next);
        undoing.current = false;
        onUndo?.();
      }}
    >
      <DialogContent
        className="z-[110] flex max-h-[85dvh] flex-col max-w-[calc(100%-2rem)] gap-0 page-flat overflow-hidden rounded-3xl border-border p-4 shadow-2xl sm:max-w-sm sm:p-5"
        overlayClassName={cn("z-[105]", MODAL_SCRIM)}
        backdropSlot={<RadialBlurBackdrop className="fixed inset-0 z-[106]" />}
        showCloseButton={false}
      >
        <DialogHeader className="flex-row items-center gap-3 space-y-0 text-left">
          <span
            aria-hidden
            className={cn(
              "grid size-11 shrink-0 place-items-center rounded-full",
              errorMsg
                ? "bg-destructive/10 text-destructive"
                : summary && !progress
                  ? "bg-status-valid/10 text-status-valid"
                  : "bg-primary/10 text-primary"
            )}
          >
            {progress ? (
              <Loader2 className="size-5 animate-spin" />
            ) : asking ? (
              <UserRound className="size-5" />
            ) : errorMsg ? (
              <XCircle className="size-5" />
            ) : summary ? (
              <CheckCircle2 className="size-5" />
            ) : (
              <Upload className="size-5" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle className="text-base">
              {progress
                ? "Importing"
                : asking
                  ? question.title
                  : errorMsg
                  ? summary ? "Not All Imported" : "Import Failed"
                  : summary
                    ? "Import Complete"
                    : "Import"}
            </DialogTitle>
            <DialogDescription className={cn("text-xs", progress && "truncate")}>
              {progress
                ? progress.stage
                : asking
                  ? question.description
                  : errorMsg
                  ? summary ?? "Nothing was changed"
                  : summary
                    ? "Your logbook is up to date"
                    : "Select a report file"}
            </DialogDescription>
          </div>
          {progress && (
            <span className="shrink-0 text-sm font-medium tabular-nums text-muted-foreground">
              {progress.percent}%
            </span>
          )}
        </DialogHeader>

        {progress && (
          <div className="mt-4">
            {/* Rounded track + accent fill, width eased on the compositor —
                the shadcn Progress default reads as a form control here. */}
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/10">
              <div
                className="h-full w-full origin-left rounded-full bg-primary transition-transform duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                style={{ transform: `scaleX(${Math.max(2, progress.percent) / 100})` }}
              />
            </div>
            <p className="mt-2.5 truncate text-xs text-muted-foreground">{progress.detail}</p>
          </div>
        )}

        {errorMsg && (
          <p className="mt-4 rounded-2xl bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
            {errorMsg}
          </p>
        )}

        {asking && (
          <>
            <div className="mt-4">{question.body}</div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" className="h-10 px-4" onClick={question.onCancel}>
                Cancel
              </Button>
              <Button className="h-10 px-5 font-semibold" onClick={question.onConfirm}>
                {question.confirmLabel}
              </Button>
            </div>
          </>
        )}

        {/* One scroller: a list each ran past the foot of a phone. */}
        {summary && !errorMsg && !progress && !asking && (
          <div className="min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain scrollbar-hide">
            <p className="mt-4 px-4 text-sm text-foreground">{summary}</p>

            {notes && notes.length > 0 && (
              <ul className="mt-3 space-y-1.5 px-4 text-sm text-muted-foreground" aria-label="Notes">
                {notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}

            {flights && flights.length > 0 && (
              <section className="mt-5" aria-label="Flights changed">
                <h3 className="px-4 text-[13px] font-medium text-muted-foreground">Flights Changed · {flights.length}</h3>
                <div className="tile-group mt-2">
                  <FlightChangesList flights={flights} rowClassName={ROW} />
                </div>
              </section>
            )}

            {changes && changes.length > 0 && (
              <section className="mt-5" aria-label="Roster changes">
                <h3 className="px-4 text-[13px] font-medium text-muted-foreground">
                  Roster Changes · {changes.length} {changes.length === 1 ? "Day" : "Days"}
                </h3>
                <div className="tile-group mt-2">
                  <RosterChangesList changes={changes} rowClassName={ROW} />
                </div>
              </section>
            )}

            {documents && documents.length > 0 && (
              <section className="mt-5" aria-label="Documents">
                <h3 className="px-4 text-[13px] font-medium text-muted-foreground">Documents</h3>
                <div className="tile-group mt-2">
                  <DocumentChangesList documents={documents} rowClassName={ROW} />
                </div>
              </section>
            )}

            {totals && <TotalsCheck check={totals} />}
          </div>
        )}

        {done && (
          <div className="mt-4 flex shrink-0 justify-end gap-2">
            {onUndo && !errorMsg && (
              <DialogClose asChild>
                <Button variant="outline" className="h-10 px-4" onClick={() => (undoing.current = true)}>
                  Undo
                </Button>
              </DialogClose>
            )}
            <Button className="h-10 px-5 font-semibold" onClick={onDone}>
              Done
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

const ROW = "row-divider px-4 py-3";

const hm = (minutes: number) => {
  const m = Math.abs(minutes)
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`
}

/**
 * The report's "Total Hours and Statistics" beside the logbook's own figures
 * for the same days. A row that differs is amber with the difference; the
 * note under it says when the report was generated, because after that its
 * figures are the plan and a flight swapped since is the logbook being right.
 */
function TotalsCheck({ check }: { check: ReportTotalsCheck }) {
  const generatedBeforeEnd =
    check.generatedAt != null && new Date(check.generatedAt).toISOString().slice(0, 10) < check.range.end
  return (
    <section className="mt-5" aria-label="Report totals">
      <div className="flex items-baseline justify-between gap-2 pr-4">
        <h3 className="px-4 text-[13px] font-medium text-muted-foreground">Report Totals</h3>
        <span className="text-xs text-muted-foreground">{formatDayRange(check.range.start, check.range.end)}</span>
      </div>
      <div className="tile-group mt-2 px-4 py-2">
      <table className="w-full text-[13px] tabular-nums">
        <thead className="sr-only">
          <tr>
            <th>Figure</th>
            <th>Report</th>
            <th>Logbook</th>
          </tr>
        </thead>
        <tbody>
          {check.rows.map((r) => {
            const value = (n: number) => (r.duration ? hm(n) : String(n))
            const ok = r.delta === 0
            return (
              <tr key={r.key} className="border-t border-border/50 first:border-t-0">
                <td className="py-1 pr-2 text-muted-foreground">{r.label}</td>
                <td className="py-1 pr-2 text-right text-foreground">{value(r.report)}</td>
                <td className={cn("py-1 text-right", ok ? "text-muted-foreground" : "font-medium text-status-warning")}>
                  {ok ? (
                    <span className="inline-flex items-center gap-1">
                      <Check aria-hidden className="size-3" />
                      <span className="sr-only">Matches</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <AlertTriangle aria-hidden className="size-3" />
                      {value(r.logbook)} ({r.delta > 0 ? "+" : "−"}
                      {r.duration ? hm(r.delta) : Math.abs(r.delta)})
                    </span>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      </div>
      <p className="mt-2 px-4 text-xs text-muted-foreground">
        {check.matches
          ? "Every figure agrees"
          : generatedBeforeEnd
            ? `Report of ${formatDayAt(check.generatedAt!, undefined, { weekday: false })}, the schedule after that`
            : "The logbook differs from the report where marked."}
      </p>
    </section>
  )
}
