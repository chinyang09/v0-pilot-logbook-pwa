"use client"

/**
 * The CHECK between a photo read and the flight's times (the owner, 22 Dec
 * 2026: "can the uploaded photo or taken photo be part of a verification UI
 * before confirming and adding the timings to the flight form? So the photo
 * will be shown along with where and what was OCRed … a clean structure of
 * the out, off, on, in as a feedback for confirmation").
 *
 * | | |
 * |---|---|
 * | the photo | as taken, each time it read OUTLINED where it was read and named (OUT / OFF / ON / IN) — `locateReadTimes` |
 * | the times | Out, Off, On, In in a column, each as read, editable in place; one the read was unsure of says so; one an hour or more from flight tracking's says that too |
 * | a row tapped | its outline is lit on the photo and the others dimmed, so "is this the number it took?" is one look |
 * | Use Times | the times — as checked — go into the form, the flight's own; nothing is written before |
 * | Cancel | nothing is written |
 *
 * Its own dialog, opened once the read is done; the read's progress dialog
 * closes as this one opens.
 */

import { useMemo, useState } from "react"
import { AlertTriangle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { MODAL_SCRIM, RadialBlurBackdrop } from "@/components/ui/chrome-overlays"
import { OCR_MAX_SIDE } from "@/lib/ocr/limits"
import type { OooiReadField, ReadRegion } from "@/lib/ocr"
import { cn } from "@/lib/utils"

export const REVIEW_FIELDS: readonly OooiReadField[] = ["outTime", "offTime", "onTime", "inTime"]
const LABEL: Record<OooiReadField, string> = { outTime: "Out", offTime: "Off", onTime: "On", inTime: "In" }

export interface PhotoReview {
  /** The photo, as an object URL the reader revokes. */
  url: string
  /** The times as read, "HH:MM". */
  times: Partial<Record<OooiReadField, string>>
  unsure: OooiReadField[]
  regions: Partial<Record<OooiReadField, ReadRegion>>
  /** Flight tracking's times for this flight, where it has them — the distance check. */
  tracked?: Partial<Record<OooiReadField, string>>
}

/** "0455" / "4:55" / "04:55" → "04:55"; "" stays blank; anything else null. */
export function parseTypedTime(text: string): string | null | "" {
  const t = text.replace(/\s/g, "")
  if (!t) return ""
  const m = t.match(/^(\d{1,2}):?(\d{2})$/)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return `${String(h).padStart(2, "0")}:${m[2]}`
}

const apart = (a: string, b: string) => {
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
  const d = Math.abs(toMin(a) - toMin(b))
  return Math.min(d, 1440 - d)
}

export function PhotoReviewDialog({
  review,
  onUse,
  onCancel,
}: {
  review: PhotoReview | null
  onUse: (times: Partial<Record<OooiReadField, string>>) => void
  onCancel: () => void
}) {
  return (
    <Dialog open={!!review} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent
        className="z-[110] flex max-h-[calc(100dvh-2rem)] max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden rounded-3xl border-white/10 bg-card p-0 shadow-2xl sm:max-w-md"
        overlayClassName={cn("z-[105]", MODAL_SCRIM)}
        backdropSlot={<RadialBlurBackdrop className="fixed inset-0 z-[106]" />}
        showCloseButton={false}
      >
        <DialogHeader className="space-y-0 px-5 pt-5 text-left">
          <DialogTitle className="text-base">Check the times</DialogTitle>
          <DialogDescription className="text-xs">Each time is outlined where it was read. Nothing is logged until you use them.</DialogDescription>
        </DialogHeader>
        {/* Keyed on the photo: each read starts from what it read. */}
        {review && <ReviewBody key={review.url} review={review} onUse={onUse} onCancel={onCancel} />}
      </DialogContent>
    </Dialog>
  )
}

function ReviewBody({
  review,
  onUse,
  onCancel,
}: {
  review: PhotoReview
  onUse: (times: Partial<Record<OooiReadField, string>>) => void
  onCancel: () => void
}) {
  // What the pilot has in each box, as typed ("0455").
  const [typed, setTyped] = useState<Record<OooiReadField, string>>(() => ({
    outTime: (review.times.outTime ?? "").replace(":", ""),
    offTime: (review.times.offTime ?? "").replace(":", ""),
    onTime: (review.times.onTime ?? "").replace(":", ""),
    inTime: (review.times.inTime ?? "").replace(":", ""),
  }))
  const [focus, setFocus] = useState<OooiReadField | null>(null)
  // The photo's size as drawn by the browser, oriented — the engine read it at
  // `OCR_MAX_SIDE`, so its regions are scaled by the same factor.
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)

  const parsed = useMemo(() => {
    const out = {} as Record<OooiReadField, string | null | "">
    for (const k of REVIEW_FIELDS) out[k] = parseTypedTime(typed[k])
    return out
  }, [typed])
  const invalid = REVIEW_FIELDS.some((k) => parsed[k] === null)
  const any = REVIEW_FIELDS.some((k) => parsed[k])

  const view = size ? Math.min(1, OCR_MAX_SIDE / Math.max(size.w, size.h)) : 1
  const vw = size ? size.w * view : 0
  const vh = size ? size.h * view : 0
  const stroke = Math.max(1.5, Math.min(vw, vh) / 220)

  return (
    <>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-2 pt-3 overscroll-contain">
          {(
            // The photo, the outlines laid exactly over it: the box is the
            // image's own drawn size, so the SVG's viewBox maps 1:1.
            <div className="flex justify-center rounded-2xl bg-black/80">
              <div className="relative inline-block max-w-full">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, not an asset */}
                <img
                  src={review.url}
                  alt="The photo the times were read from"
                  className="block max-h-[38dvh] w-auto max-w-full rounded-2xl object-contain"
                  onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                  draggable={false}
                />
                {size && (
                  <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${vw} ${vh}`} preserveAspectRatio="none">
                    {REVIEW_FIELDS.map((k) => {
                      const r = review.regions[k]
                      if (!r) return null
                      const pad = r.h * 0.18
                      const lit = focus === null || focus === k
                      const warn = review.unsure.includes(k)
                      return (
                        <g key={k} className={cn("transition-opacity duration-200", lit ? "opacity-100" : "opacity-25")}>
                          <rect
                            x={r.x - pad}
                            y={r.y - pad}
                            width={r.w + 2 * pad}
                            height={r.h + 2 * pad}
                            rx={pad}
                            fill="none"
                            className={warn ? "stroke-status-warning" : "stroke-primary"}
                            strokeWidth={stroke}
                          />
                          <text
                            x={r.x - pad}
                            y={r.y - pad - stroke * 1.5}
                            className={warn ? "fill-status-warning" : "fill-primary"}
                            fontSize={Math.max(10, r.h * 0.55)}
                            fontWeight={700}
                          >
                            {LABEL[k].toUpperCase()}
                          </text>
                        </g>
                      )
                    })}
                  </svg>
                )}
              </div>
            </div>
          )}
          {/* The four times, in their order — the form's own rows, in brief. */}
          <div className="mt-3 overflow-hidden rounded-2xl border border-border">
            {REVIEW_FIELDS.map((k) => {
              const value = parsed[k]
              const unsure = review.unsure.includes(k) && typed[k] === (review.times[k] ?? "").replace(":", "")
              const tracked = review.tracked?.[k]
              const gap = value && tracked ? apart(value, tracked) : 0
              const located = !!review.regions[k]
              const note =
                value === null
                  ? { text: "Not a time", warn: true }
                  : unsure
                    ? { text: "Unsure · check", warn: true }
                    : gap >= 60
                      ? { text: `Tracked ${tracked} · ${Math.floor(gap / 60)}:${String(gap % 60).padStart(2, "0")} apart`, warn: true }
                      : value && !located && review.times[k]
                        ? { text: "Read, not placed on the photo", warn: false }
                        : !value
                          ? { text: "Not read", warn: false }
                          : null
              return (
                <label key={k} className={cn("flex min-h-14 items-center gap-3 px-4 py-2", k !== "outTime" && "border-t border-border", focus === k && "bg-muted/50")}>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-foreground">{LABEL[k]}</span>
                    {/* Always a line, so a note appearing moves nothing. */}
                    <span className={cn("flex h-4 items-center gap-1 truncate text-xs", note?.warn ? "text-status-warning" : "text-muted-foreground")}>
                      {note?.warn && <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />}
                      {note?.text ?? "\u00a0"}
                    </span>
                  </span>
                  <input
                    inputMode="numeric"
                    autoComplete="off"
                    enterKeyHint="done"
                    maxLength={5}
                    aria-label={`${LABEL[k]}, UTC`}
                    aria-invalid={value === null || undefined}
                    placeholder="----"
                    value={typed[k]}
                    onFocus={() => setFocus(k)}
                    onBlur={() => setFocus((f) => (f === k ? null : f))}
                    onChange={(e) => setTyped((t) => ({ ...t, [k]: e.target.value.replace(/[^\d:]/g, "") }))}
                    // 17px: under 16 an iPhone zooms the page into the field.
                    className={cn(
                      "h-10 w-[5.5rem] rounded-xl border bg-background px-3 text-right text-[17px] font-semibold tabular-nums tracking-wide outline-none focus:ring-2 focus:ring-primary",
                      value === null ? "border-destructive" : "border-border",
                    )}
                  />
                  <span className="w-7 shrink-0 text-xs text-muted-foreground">UTC</span>
                </label>
              )
            })}
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
          <Button variant="outline" className="h-11 px-4" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            className="h-11 px-5 font-semibold"
            disabled={invalid || !any}
            onClick={() => {
              const times: Partial<Record<OooiReadField, string>> = {}
              for (const k of REVIEW_FIELDS) if (parsed[k]) times[k] = parsed[k] as string
              onUse(times)
            }}
          >
            Use Times
          </Button>
        </div>
    </>
  )
}
