/**
 * What typing a note is helped with (the owner, 24 Dec 2026: "if you were to
 * type notes in as a pilot, how would you rate the current setup"). Read off
 * the 25 notes the owner keeps: a runway label typed by hand on every other
 * line ("07L: "), lists numbered by hand ("1) … 2) …"), and text pasted from
 * a chat carrying characters nobody can see. Pure; the caret comes back with
 * the text wherever the text is changed under it.
 */

import { isRunway, noteRunways } from "./runway-notes"

export interface Typed {
  text: string
  caret: number
}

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
 * What a line break just typed at `caret` turns into: the next item of the
 * list it was typed in, or — on an item with nothing in it — the end of the
 * list. The numbers after it move up with it. Null: an ordinary line break.
 */
export function continueList(before: string, after: string, caret: number): Typed | null {
  if (after.length !== before.length + 1 || after[caret - 1] !== "\n" || after.slice(0, caret - 1) + after.slice(caret) !== before) return null
  const start = after.lastIndexOf("\n", caret - 2) + 1
  const line = after.slice(start, caret - 1)
  const m = ITEM.exec(line)
  if (!m) return null
  const rest = after.slice(caret)
  if (!line.slice(m[0].length).replace(INVISIBLE, "").trim()) return { text: after.slice(0, start) + rest, caret: start }
  if (m[5]) {
    const mark = `${m[1]}${m[5]}${m[6]}`
    return { text: after.slice(0, caret) + mark + rest, caret: caret + mark.length }
  }
  const n = Number(m[2])
  const mark = `${m[1]}${n + 1}${m[3]}${m[4] || " "}`
  // The items under it, for as long as they count on from this one.
  const lines = rest.split("\n")
  for (let i = 1; i < lines.length; i++) {
    const next = ITEM.exec(lines[i])
    if (!next?.[2] || Number(next[2]) !== n + i) break
    lines[i] = lines[i].replace(next[2], String(n + i + 1))
  }
  return { text: after.slice(0, caret) + mark + lines.join("\n"), caret: caret + mark.length }
}

/** A runway's label put in at the caret, on a line of its own: "VMR" → "VMR\n02: ". */
export function withRunway(text: string, caret: number, runway: string): Typed {
  const head = text.slice(0, caret).replace(/[ \t]+$/, "")
  const tail = text.slice(caret)
  const put = `${head}${head && !head.endsWith("\n") ? "\n" : ""}${runway}: `
  return { text: put + (tail && !tail.startsWith("\n") ? `\n${tail}` : tail), caret: put.length }
}

/**
 * A list begun, or gone on with, on the line the caret is in: "1. " (the
 * number after the item above it) or "- ". A line that is an item already
 * loses its marker.
 */
export function withListMark(text: string, caret: number, kind: "number" | "bullet"): Typed {
  const start = text.lastIndexOf("\n", caret - 1) + 1
  const has = ITEM.exec(text.slice(start))
  if (has) return { text: text.slice(0, start) + text.slice(start + has[0].length), caret: Math.max(start, caret - has[0].length) }
  const above = start > 0 ? ITEM.exec(text.slice(text.lastIndexOf("\n", start - 2) + 1, start - 1)) : null
  const mark = kind === "bullet" ? "- " : above?.[2] ? `${Number(above[2]) + 1}${above[3]} ` : "1. "
  return { text: text.slice(0, start) + mark + text.slice(start), caret: caret + mark.length }
}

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
