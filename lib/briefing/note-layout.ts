/**
 * How a note READS (the owner, 24 Dec 2026: "make notes pleasant to edit, easy
 * to use, easy to read"). A pilot types "07L: V, S6 / 25R: V, S3", "3) NADP 1"
 * and "Terrain - NW @ 2723ft" on a phone; this says which part of each line is
 * its label and which its words, so a list hangs, runways line up and a
 * subject stands out — off the text as typed, which is never changed. Every
 * piece carries where it is IN that text, so a tap on a word puts the caret on
 * that word. Pure.
 */

import { isRunway, noteParts, saysRunway } from "./runway-notes"

export interface NoteLine {
  kind: "text" | "item" | "runway"
  /** What stands in the margin: "1", "•", "07L"; "" for a line under one. */
  mark: string
  /** The words, as typed, and where they start in the note. */
  text: string
  at: number
  /** How much of `text` is its subject ("Terrain" of "Terrain - NW @ 2723ft"). */
  subject: number
  runways: string[] | null
  /** A blank line stood over it. */
  gap: boolean
}

const SPACE = "[\\s\\u200b\\u200c\\u2060\\ufeff]"
const ITEM = new RegExp(`^${SPACE}*(?:(\\d{1,2})[.)](?!\\d)|([-•*])(?=${SPACE}))${SPACE}*`)
const LEAD = new RegExp(`^${SPACE}+`)
const TAIL = new RegExp(`${SPACE}+$`)
/** "Terrain - …", "DEP Freq: …", "RWY 22 - …": short, and before the first dash or colon. A month there opens a season ("May - Nov (Typhoon)"), not a subject. */
const SUBJECT = /^(?=[^-:]*[A-Za-z]{2})(?!(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* - )[A-Z][A-Za-z0-9/&().' ]{1,28}?(?= - |: )/

function line(kind: NoteLine["kind"], mark: string, raw: string, at: number, runways: string[] | null, gap: boolean): NoteLine {
  const lead = LEAD.exec(raw)?.[0].length ?? 0
  const text = raw.slice(lead).replace(TAIL, "")
  return { kind, mark, text, at: at + lead, subject: kind === "runway" ? 0 : (SUBJECT.exec(text)?.[0].length ?? 0), runways, gap }
}

/** The note as lines to draw. Joined up, their marks and words are the note's: only spacing, and a "/" between two runways, is left to the layout. */
export function noteLayout(note: string): NoteLine[] {
  const out: NoteLine[] = []
  let at = 0
  let gap = false
  const parts = noteParts(note)
  parts.forEach((p, i) => {
    const rows = p.text.split(/(?<=\n)/)
    let from = at
    rows.forEach((raw, r) => {
      const words = raw.replace(TAIL, "")
      const blank = words.replace(LEAD, "") === ""
      if (p.runways) {
        if (r === 0) {
          const label = /^[^:]*:/.exec(raw)![0]
          let rest = raw.slice(label.length)
          // "07L: 2A / 25R: 2D" — the slash is what the two lines now say.
          if (parts[i + 1]?.runways && !p.text.endsWith("\n")) rest = rest.replace(/\s*\/\s*$/, "")
          out.push(line("runway", p.runways.join(" / "), rest, from + label.length, p.runways, gap))
          gap = false
        } else if (!blank) out.push(line("runway", "", raw, from, p.runways, false))
      } else if (blank) gap = out.length > 0
      else {
        const m = ITEM.exec(raw)
        out.push(m ? line("item", m[1] ?? "•", raw.slice(m[0].length), from + m[0].length, null, gap) : line("text", "", raw, from, null, gap))
        gap = false
      }
      from += raw.length
    })
    at += p.text.length
  })
  return out
}

/** Whose a line is, read for one runway: that runway's, another's, or everybody's. All everybody's where the note does not speak of it. */
export function lineFor(l: NoteLine, note: string, runway: string | null | undefined): "mine" | "other" | null {
  if (!runway || !l.runways || !saysRunway(note, runway)) return null
  return l.runways.some((r) => isRunway(r, runway)) ? "mine" : "other"
}

/** The words cut at each frequency, the thing looked for: ["Apron Freq ", "121.9"], odd ones the frequencies. */
export const atFrequencies = (text: string): string[] => text.split(/((?<![\d.])1[1-3]\d\.\d{1,3}(?!\d|\.\d))/)
