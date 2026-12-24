"use client"

/**
 * The pilot's own notes that belong to a PLACE or an AEROPLANE rather than to
 * a flight: an airport's company and community notes (`note:airport:WBGG`) and
 * an aeroplane's defects (`note:aircraft:9V-NCA`). Written while preparing a
 * flight, and read and written on the airport's and the aeroplane's own pages
 * too — they were only to be found again by opening some flight's briefing
 * (the audit, 25 Dec 2026).
 */

import * as React from "react"
import { Share } from "lucide-react"
import { FormSection } from "@/components/ui/form-section"
import { refreshBriefingCaches, useBriefingNote } from "@/hooks/data/use-briefings"
import { saveBriefingNote } from "@/lib/db"
import { airportNotesText } from "@/lib/briefing/share-notes"
import { shareText } from "@/lib/utils/share-flight"
import { showToast } from "@/lib/utils/undo-toast"
import { formatDayAt, utcDayOfKey, utcMidnightMs } from "@/lib/utils/date"
import { passingLines } from "@/lib/briefing/note-typing"
import { useDayKey } from "@/hooks/use-day-key"
import { cn } from "@/lib/utils"
import type { BriefingNoteRecord } from "@/types/entities/briefing.types"
import { NoteText } from "./note-text"

/** The header's share button for a set of notes. */
export function ShareIconButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="relative -my-1 -mr-1.5 flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors active:bg-secondary/50 after:absolute after:-inset-1.5 after:content-['']">
      <Share className="h-4 w-4" aria-hidden />
    </button>
  )
}

export function OwnNote({ label, value, placeholder, onCommit, foot }: { label: string; value: string; placeholder: string; onCommit: (t: string) => void; foot?: string }) {
  return (
    <div className="row-divider px-4 py-3">
      <p className="mb-1 text-[12px] font-semibold text-muted-foreground">{label}</p>
      <NoteText label={`${label} notes`} value={value} placeholder={placeholder} onCommit={onCommit} />
      {foot ? <p className="mt-1 text-[12px] text-muted-foreground">{foot}</p> : null}
    </div>
  )
}

/** Hand a set of notes to the share sheet, else the clipboard. */
export async function shareNotes(text: string) {
  const done = await shareText(text)
  if (done === "copied") showToast("Notes copied")
  if (done === "failed") showToast("Couldn't share these notes")
}

/** When these notes were last edited, and what in them was only so for a while (works, a closure, equipment out). */
export function EditedLine({ note, texts, className }: { note: BriefingNoteRecord | null | undefined; texts: readonly string[]; className?: string }) {
  const today = useDayKey()
  const at = note?.updatedAt ?? note?.createdAt
  if (!at || !texts.some((t) => t.trim())) return null
  const lapsed = passingLines(texts.join("\n"), at, Math.max(at, utcMidnightMs(utcDayOfKey(today))))
  return (
    <p className={cn("text-[12px] leading-snug text-muted-foreground", className)}>
      Edited {formatDayAt(at, undefined, { weekday: false })}
      {lapsed.length > 0 && (
        <>
          {". Still so? "}
          <span className="text-foreground">{lapsed.slice(0, 2).join(" · ")}</span>
          {lapsed.length > 2 ? ` · ${lapsed.length - 2} more` : ""}
        </>
      )}
    </p>
  )
}

/** An airport's two notes. Keyed by the airport: a draft belongs to the one it was typed for. */
export function AirportNotes({ icao }: { icao: string }) {
  const note = useBriefingNote("airport", icao)
  const save = (patch: { company?: string; community?: string }) => void saveBriefingNote("airport", icao, patch).then(refreshBriefingCaches)
  return (
    <React.Fragment key={icao}>
      <OwnNote label="Company" value={note?.company ?? ""} placeholder="The company's airport briefing, summarised" onCommit={(t) => save({ company: t })} />
      <OwnNote label="Community" value={note?.community ?? ""} placeholder="What other pilots say to look out for" onCommit={(t) => save({ community: t })} />
      <EditedLine note={note} texts={[note?.company ?? "", note?.community ?? ""]} className="px-4 py-2.5" />
    </React.Fragment>
  )
}

/** The same on the airport's own page, a card of its own that can be passed on. */
export function AirportNotesSection({ icao, title = "Your Notes" }: { icao: string; title?: string }) {
  const text = airportNotesText(icao, useBriefingNote("airport", icao))
  return (
    <FormSection title={title} action={text ? <ShareIconButton label={`Share your notes on ${icao} as text`} onClick={() => void shareNotes(text)} /> : undefined}>
      <AirportNotes icao={icao} />
    </FormSection>
  )
}

/** The defects the pilot has noted on one aeroplane, with whatever the plan says beside them. */
export function AircraftDefects({ registration, children }: { registration: string; children?: React.ReactNode }) {
  const defects = useBriefingNote("aircraft", registration || null)
  return (
    <FormSection title="Defects">
      <OwnNote
        key={registration}
        label={registration}
        value={defects?.notes ?? ""}
        placeholder="Deferred items, as you find them"
        onCommit={(t) => void saveBriefingNote("aircraft", registration, { notes: t }).then(refreshBriefingCaches)}
        foot={
          defects?.notes?.trim()
            ? `Noted ${formatDayAt(defects.updatedAt ?? defects.createdAt, undefined, { weekday: false })}. Verify against the tech log.`
            : "Kept for this aeroplane's next flight. Verify against the tech log."
        }
      />
      {children}
    </FormSection>
  )
}
