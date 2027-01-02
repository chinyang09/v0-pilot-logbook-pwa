/**
 * A note as LINES to amend (the owner, 26 Dec 2026, on the brief as drawn: "you
 * edit line by line, with each runway on its own line"). A line is its HEAD —
 * the runway, number or bullet it hangs on, exactly as typed — and its words;
 * put back together the lines ARE the note, to the character, so opening one
 * to edit it changes nothing. Pure.
 */

import { cleanPaste } from "./note-typing"
import { noteRunways } from "./runway-notes"

export interface EditLine {
  /** What stands before the words, as typed: "36R: ", "1) ", "- ", "      ", "". */
  head: string
  text: string
}

const RWY = "(?:0[1-9]|[12]\\d|3[0-6])[LRC]?"
const RUNWAY = new RegExp(`^[ \\t]*${RWY}(?:\\s*/\\s*${RWY})*[ \\t\\u200b]*:(?!\\d\\d)[ \\t]*`)
/** Another runway further along the line ("07L: 2A / 25R: 2D"): one line of two runways, left as it is written. */
const ANOTHER = new RegExp(`(?<![\\d.:/-])${RWY}[ \\t\\u200b]*:(?!\\d\\d)`)
/** "9.25L DEP" is item 9, about 25L: not a figure, as "9.25" is. */
const NUMBER = /^([ \t\u200b\u2060\ufeff]*)(\d{1,2})([.)])(?!\d(?!\d[LRC]\b))([ \t\u200b\u2060\ufeff]*)/
const BULLET = /^[ \t\u200b\u2060\ufeff]*[-•*][ \t]+/
const INDENT = /^[ \t]+(?=\S)/

function read(line: string): EditLine {
  const r = RUNWAY.exec(line)?.[0]
  if (r && !ANOTHER.test(line.slice(r.length))) return { head: r, text: line.slice(r.length) }
  const head = r ? "" : (NUMBER.exec(line)?.[0] ?? BULLET.exec(line)?.[0] ?? INDENT.exec(line)?.[0] ?? "")
  return { head, text: line.slice(head.length) }
}

export const linesOf = (note: string): EditLine[] => note.split("\n").map(read)
export const textOf = (lines: readonly EditLine[]): string => lines.map((l) => l.head + l.text).join("\n")

/** What is stored once an edit is over: no blank lines left at either end. */
export const settledText = (lines: readonly EditLine[]): string => textOf(lines).replace(/^(?:[ \t]*\n)+/, "").replace(/\s+$/, "")

/** What stands in the margin: "36R", "1", "•", "". */
export function markOf(l: EditLine): { mark: string; runway: boolean } {
  if (RUNWAY.test(l.head)) return { mark: l.head.replace(/[\s\u200b:]/g, "").replace("/", " / "), runway: true }
  const n = NUMBER.exec(l.head)
  return { mark: n ? n[2] : /[-•*]/.test(l.head) ? "•" : "", runway: false }
}

/** The numbers after line `i` go on from it, for as long as they were counting on already (each one `step` out). */
function counted(lines: EditLine[], i: number, step: 1 | -1): EditLine[] {
  const from = NUMBER.exec(lines[i]?.head ?? "")
  if (!from) return lines
  const out = [...lines]
  let n = Number(from[2])
  for (let k = i + 1; k < out.length; k++) {
    const m = NUMBER.exec(out[k].head)
    if (!m || Number(m[2]) !== n + 1 - step) break
    n += 1
    out[k] = { ...out[k], head: `${m[1]}${n}${m[3]}${m[4]}` }
  }
  return out
}

export interface Edited {
  lines: EditLine[]
  /** The line, and the place in its words, the caret goes to. */
  at: number
  caret: number
}

/** Enter: the line cut at the caret, a list going on — or ending, on an item with nothing in it. */
export function breakLine(lines: readonly EditLine[], i: number, before: string, after: string): Edited {
  const l = lines[i]
  const n = NUMBER.exec(l.head)
  const listed = !!n || BULLET.test(l.head)
  if (listed && !before.trim() && !after.trim()) return { lines: put(lines, i, { head: "", text: "" }), at: i, caret: 0 }
  const head = n ? `${n[1]}${Number(n[2]) + 1}${n[3]}${n[4] || " "}` : listed ? l.head : ""
  const next = [...lines.slice(0, i), { ...l, text: before }, { head, text: after }, ...lines.slice(i + 1)]
  return { lines: n ? counted(next, i + 1, 1) : next, at: i + 1, caret: 0 }
}

/** Backspace before the first word: the line loses its head, then joins the one above. */
export function joinUp(lines: readonly EditLine[], i: number): Edited | null {
  const l = lines[i]
  if (l.head) return { lines: put(lines, i, { head: "", text: l.text }), at: i, caret: 0 }
  if (i === 0) return null
  const up = lines[i - 1]
  return { lines: [...lines.slice(0, i - 1), { head: up.head, text: up.text + l.text }, ...lines.slice(i + 1)], at: i - 1, caret: up.text.length }
}

/** A line taken off; the numbers after it close up. */
export function dropLine(lines: readonly EditLine[], i: number): EditLine[] {
  const rest = lines.filter((_, k) => k !== i)
  const gone = NUMBER.exec(lines[i].head)
  const next = NUMBER.exec(rest[i]?.head ?? "")
  if (!gone || !next || Number(next[2]) !== Number(gone[2]) + 1) return rest
  return counted(put(rest, i, { ...rest[i], head: `${next[1]}${gone[2]}${next[3]}${next[4]}` }), i, -1)
}

/** Words pasted into a line that hold line breaks: each its own line, read as it is written. */
export function pasteLines(lines: readonly EditLine[], i: number, whole: string): Edited {
  const [first, ...rest] = cleanPaste(whole).split("\n")
  // Into an empty line, the first is read too ("02: 6A" pasted is a runway's line).
  const own = lines[i].head ? { ...lines[i], text: first } : read(first)
  const more = rest.map(read)
  const last = more[more.length - 1] ?? own
  return { lines: [...lines.slice(0, i), own, ...more, ...lines.slice(i + 1)], at: i + more.length, caret: last.text.length }
}

/** A line for a runway: the empty one the caret is on, else a new one under the runways already there, else at the foot. */
export function addRunwayLine(lines: readonly EditLine[], runway: string, on: number | null): Edited {
  const head = `${runway}: `
  if (on !== null && lines[on] && !lines[on].head && !lines[on].text.trim()) return { lines: put(lines, on, { head, text: "" }), at: on, caret: 0 }
  let i = lines.findLastIndex((l) => markOf(l).runway)
  if (i >= 0) while (lines[i + 1] && !lines[i + 1].head.trim() && lines[i + 1].head) i += 1
  else i = lines.findLastIndex((l) => l.head + l.text !== "")
  return { lines: [...lines.slice(0, i + 1), { head, text: "" }, ...lines.slice(i + 1)], at: i + 1, caret: 0 }
}

/** An empty line at the foot, going on with the list that ends there. */
export function addLine(lines: readonly EditLine[]): Edited {
  const last = lines.length - 1
  const l = lines[last]
  if (l && !l.head && !l.text.trim()) return { lines: [...lines], at: last, caret: 0 }
  return breakLine(lines, last, l.text, "")
}

/** A line made an item of a list, or let go of it. */
export function numbered(lines: readonly EditLine[], i: number): Edited {
  const l = lines[i]
  const above = NUMBER.exec(lines[i - 1]?.head ?? "")
  const head = NUMBER.test(l.head) ? "" : above ? `${above[1]}${Number(above[2]) + 1}${above[3]}${above[4] || " "}` : "1. "
  return { lines: put(lines, i, { head, text: l.text }), at: i, caret: l.text.length }
}

/** The runways to offer a line for: those given, less the ones the note has. */
export function runwaysLeft(lines: readonly EditLine[], offered: readonly string[]): string[] {
  const has = noteRunways([textOf(lines.filter((l) => l.text.trim() || markOf(l).runway))])
  const named = new Set([...has, ...lines.filter((l) => markOf(l).runway).map((l) => markOf(l).mark)])
  return offered.filter((r) => ![...named].some((h) => h === r || (h.length === 2 && r.startsWith(h)) || (r.length === 2 && h.startsWith(r))))
}

const put = (lines: readonly EditLine[], i: number, l: EditLine) => lines.map((x, k) => (k === i ? l : x))
