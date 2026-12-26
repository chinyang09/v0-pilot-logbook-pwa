/**
 * What typing a note is helped with (the owner, 24 Dec 2026: "if you were to
 * type notes in as a pilot, how would you rate the current setup"). Read off
 * the 25 notes the owner keeps: a runway label typed by hand on every other
 * line ("07L: "), and text pasted from a chat carrying characters nobody can
 * see. The lines themselves are `note-lines.ts`. Pure.
 */

import { isRunway, noteRunways } from "./runway-notes"

/** Zero-width spaces and joiners a chat app leaves in what is copied out of it (never U+200D, which holds an emoji together). */
const INVISIBLE = /[\u200b\u200c\u2060\ufeff]/g

/** Pasted text without what cannot be seen: invisible characters, and the padding after a line's words. */
export function cleanPaste(text: string): string {
  return text
    .replace(INVISIBLE, "")
    .replace(/\u00a0/g, " ")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+$/gm, "")
}

/** "1. ", "2) ", "- " at the start of a line; never the "3.5" or "1200m" a line may open with. */
const ITEM = /^(\s*)(?:(\d{1,2})([.)])(?!\d)(\s*)|([-•*])(\s+))/

/**
 * The runways to offer while a note is typed: the airport's ends by number
 * first ("02" is what a pilot writes for all of 02L / C / R), then each end —
 * less those the note already has. An airport whose runways are not known is
 * offered what its other notes name.
 */
export function runwayLabels(ends: readonly string[], note: string, others: readonly (string | undefined)[] = []): string[] {
  const known = ends.length ? ends : noteRunways(others)
  const numbers = [...new Set(known.map((e) => e.slice(0, 2)))]
  const has = noteRunways([note])
  return [...new Set([...numbers, ...known])].filter((l) => !has.some((h) => isRunway(h, l)))
}

/** A line about something that was so when it was written: works, a closure, equipment out, a NOTAM. */
const PASSING = /\b(?:WIP|U\/S|NOTAMS?|CLSD|CLOSED|TEMP(?:ORARY|ORARILY)?|UNTIL)\b/i
/** One AIRAC cycle. */
const PASSING_AFTER_MS = 28 * 24 * 3600_000

/** The lines of a note that may no longer be so, once it has stood unedited for a cycle. */
export function passingLines(note: string, editedMs: number | null | undefined, nowMs: number): string[] {
  if (!editedMs || nowMs - editedMs < PASSING_AFTER_MS) return []
  return note
    .split("\n")
    .filter((l) => PASSING.test(l))
    .map((l) => l.replace(INVISIBLE, "").replace(ITEM, "").trim())
}
