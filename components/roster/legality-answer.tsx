"use client"

/**
 * What the Legality Check answers: the verdict, each problem, and the figures
 * a pilot reads back to crewing. Shown under the check's own form, and again
 * under the duty as it goes onto the roster (`add-to-roster-panel.tsx`), whose
 * real sector times it is then read on.
 */

import { AlertTriangle } from "lucide-react"
import { FormSection } from "@/components/ui/form-section"
import { ReadOnlyRow } from "@/components/ui/settings-row"
import { cn } from "@/lib/utils"
import { restMinimumText } from "@/lib/utils/dashboard/duty-status"
import { MAX_CONSECUTIVE_WORK_DAYS } from "@/lib/utils/roster/days-off"
import { dutyName } from "@/lib/utils/roster/duty-timeline"
import { type AskedResult, type LegalityProblem, type LegalityResult } from "@/lib/utils/roster/legality-check"

/** The form's own clock and day, so the answer reads in the same one. */
export interface AnswerWords {
  clock: (ms: number) => string
  day: (ms: number) => string
  sameDay: (a: number, b: number) => boolean
  span: (minutes: number) => string
}

export function LegalityAnswer({ result, scrollTo = false, ...words }: AnswerWords & { result: LegalityResult; /** Come into view as it appears. */ scrollTo?: boolean }) {
  const cautions = result.problems.filter((p) => p.severity === "caution").length
  return (
    <div
      className="scroll-mt-[calc(var(--chrome-top)+1rem)] space-y-4"
      // The answer is under the form on a phone; it comes up as it is asked for.
      ref={scrollTo ? bringIntoView : undefined}
    >
      <div className="space-y-1">
        <div
          role="status"
          className={cn(
            "rounded-xl py-3 text-center text-sm font-semibold",
            !result.legal ? "bg-status-error/10 text-status-error" : cautions > 0 ? "bg-status-warning/10 text-status-warning" : "bg-status-valid/10 text-status-valid",
          )}
        >
          {result.legal ? "Legal" : "Not Legal"}
        </div>
        {result.problems.map((p) => (
          <ProblemRow key={p.key} problem={p} {...words} />
        ))}
      </div>

      {result.duties.map((d, i) => (
        <DutyFigures key={d.id} title={d.runsOn.length > 0 ? `One Duty With ${d.runsOn.map(dutyName).join(", ")}` : result.duties.length > 1 ? `Duty ${i + 1}` : "This Duty"} duty={d} {...words} />
      ))}

      {result.tightest && (
        <FormSection title="Closest Limit">
          <ReadOnlyRow label={result.tightest.label} value={`${words.span(result.tightest.used)}/${words.span(result.tightest.limit)} · ${words.day(result.tightest.atMs)}`} tone={result.tightest.used > result.tightest.limit ? "over" : null} />
        </FormSection>
      )}
    </div>
  )
}

/** Once, as the answer appears — a later change is read where the pilot is. */
function bringIntoView(el: HTMLDivElement | null) {
  if (!el) return
  requestAnimationFrame(() => el.scrollIntoView({ block: "nearest", behavior: "smooth" }))
}

/** The FDP page's finding row: what, how much, where it is written. */
function ProblemRow({ problem: p, clock, day, span }: AnswerWords & { problem: LegalityProblem }) {
  return (
    <div
      className={cn(
        "flex min-h-9 items-center justify-between gap-3 rounded-md px-3 py-1.5 text-xs",
        p.severity === "violation" ? "bg-status-error/10 text-status-error" : "bg-status-warning/10 text-status-warning",
      )}
    >
      <span className="flex min-w-0 items-start gap-1.5 font-semibold">
        <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="tabular-nums">
          {day(p.atMs)} · {p.text}
          {p.legalFromMs !== undefined && <span className="block font-medium">Enough from {clock(p.legalFromMs)}, {day(p.legalFromMs)}</span>}
        </span>
      </span>
      <span className="shrink-0 text-right tabular-nums">
        {p.used !== undefined && p.limit !== undefined && <span className="block">{span(p.used)}/{span(p.limit)}</span>}
        {p.source && <span className="block opacity-80">{p.source}</span>}
      </span>
    </div>
  )
}

/** What a pilot reads back to crewing. */
function DutyFigures({ title, duty: { block, rest, next, daysOn, runsOn, sectors }, clock, day, sameDay, span }: AnswerWords & { title: string; duty: AskedResult }) {
  const restText = (r: NonNullable<AskedResult["rest"]>) =>
    `${span(Math.max(0, r.minutes))} · Min ${r.requiredMinutes !== null ? restMinimumText({ requiredMinutes: r.requiredMinutes, minimumMinutes: r.minimumMinutes, withNight: r.withNight ?? false }, span) : "—"}`
  return (
    <FormSection title={title}>
      {runsOn.length > 0 && <ReadOnlyRow label="Sectors" value={String(sectors)} />}
      {block.maxFdpMinutes > 0 && (
        <>
          <ReadOnlyRow label="FDP" value={`${span(block.fdpMinutes)}/${span(block.maxFdpMinutes)}`} tone={block.fdpMinutes > block.maxFdpMinutes ? "over" : null} />
          {block.fdpLimitMs !== null && <ReadOnlyRow label="Latest In" value={`${clock(block.fdpLimitMs)}${sameDay(block.fdpLimitMs, block.startMs) ? "" : ` · ${day(block.fdpLimitMs)}`}`} />}
        </>
      )}
      {rest && <ReadOnlyRow label="Rest Before" value={restText(rest)} tone={rest.compliant === false ? "over" : null} />}
      {next?.restBefore && <ReadOnlyRow label={`Rest to ${dutyName(next)}`} value={restText(next.restBefore)} tone={next.restBefore.compliant === false ? "over" : null} />}
      <ReadOnlyRow label="Days On in a Row" value={`${daysOn} · Max ${MAX_CONSECUTIVE_WORK_DAYS}`} tone={daysOn > MAX_CONSECUTIVE_WORK_DAYS ? "over" : null} />
    </FormSection>
  )
}
