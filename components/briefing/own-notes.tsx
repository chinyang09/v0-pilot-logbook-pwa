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
import { FormSection } from "@/components/ui/form-section"
import { refreshBriefingCaches, useBriefingNote } from "@/hooks/data/use-briefings"
import { saveBriefingNote } from "@/lib/db"
import { formatDayAt } from "@/lib/utils/date"
import { NoteText } from "./note-text"

export function OwnNote({ label, value, placeholder, onCommit, foot }: { label: string; value: string; placeholder: string; onCommit: (t: string) => void; foot?: string }) {
  return (
    <div className="row-divider px-4 py-2.5">
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{label}</p>
      <NoteText label={label} value={value} placeholder={placeholder} onCommit={onCommit} />
      {foot ? <p className="mt-1 text-[12px] text-muted-foreground">{foot}</p> : null}
    </div>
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
    </React.Fragment>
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
