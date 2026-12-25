/**
 * A pilot's route notes are written BY RUNWAY — "VMR", then "02: 6A" and
 * "20: 9B" under it — because that is how a colleague passes them on, and on
 * the day only one of those lines is the flight's (the audit, 25 Dec 2026:
 * 25 notes kept, nearly every one of them like this). This reads which part of
 * a note is which runway's, so the one planned or in use can be lit, read by
 * itself on the Flight Deck, and checked against the OFP.
 *
 * Nothing is ever rewritten or left out of the note itself: what cannot be
 * read as a runway's belongs to every runway.
 */

import type { BriefingNoteRecord } from "@/types/entities/briefing.types"

/** A stretch of the note as written; the parts joined are the note. */
export interface NotePart {
  text: string
  /** The runways it is for; null — for any. */
  runways: string[] | null
}

/** "02:", "25R :", "33/32L:" — never the "121.85:" of a frequency or the "10:" of "1:10:". */
const LABEL = /(?<![\d.:/-])((?:0[1-9]|[12]\d|3[0-6])[LRC]?(?:\s*\/\s*(?:0[1-9]|[12]\d|3[0-6])[LRC]?)*)[\s\u200b]*:(?!\d\d)/g

/** The note cut where a runway is named. */
export function noteParts(note: string): NotePart[] {
  const out: NotePart[] = []
  const lines = note.split(/(?<=\n)/)
  let last: NotePart | null = null
  for (const line of lines) {
    const marks = [...line.matchAll(LABEL)]
    if (marks.length === 0) {
      // Indented under a runway's line: more of the same ("25L: V, S3" / "      S5,S,S1").
      const more = last?.runways && /^[ \t]+\S/.test(line)
      if (more && last) last.text += line
      else out.push((last = { text: line, runways: null }))
      continue
    }
    if (marks[0].index > 0) out.push({ text: line.slice(0, marks[0].index), runways: null })
    marks.forEach((m, i) => {
      const end = marks[i + 1]?.index ?? line.length
      out.push((last = { text: line.slice(m.index, end), runways: m[1].split("/").map((r) => r.trim()) }))
    })
  }
  return out.filter((p) => p.text !== "")
}

/** Whether a note's runway is this one: "02" is all of 02L / 02C / 02R, and "02L" is not 02R. */
export function isRunway(noted: string, runway: string): boolean {
  if (noted.slice(0, 2) !== runway.slice(0, 2)) return false
  return noted.length === 2 || runway.length === 2 || noted === runway
}

const isFor = (p: NotePart, runway: string) => !!p.runways?.some((r) => isRunway(r, runway))

/** What a runway's part says, without its label. */
const said = (p: NotePart) =>
  p.text
    .replace(LABEL, "")
    .replace(/\u200b/g, "")
    .replace(/\s+/g, " ")
    .replace(/[\s/]+$/, "")
    .trim()

/** Every runway the notes name, in order — what can be chosen from. */
export function noteRunways(notes: readonly (string | undefined)[]): string[] {
  const all = new Set<string>()
  for (const n of notes) for (const p of noteParts(n ?? "")) for (const r of p.runways ?? []) all.add(r)
  // "02" beside "02L" is the same end said less exactly.
  return [...all].filter((r) => r.length === 3 || ![...all].some((o) => o.length === 3 && o.startsWith(r))).sort()
}

/** Whether the note has something for this runway. */
export function saysRunway(note: string, runway: string): boolean {
  return noteParts(note).some((p) => isFor(p, runway) && said(p) !== "")
}

/**
 * The note as it reads for ONE runway: "VMR · 6A" from "VMR\n02: 6A\n20: 9B".
 * A line over the runways ("VMR", "GUPTA 1H") is kept with the runways under
 * it; a line after them is everybody's. Null where the note names runways but
 * not this one: the caller shows it whole rather than guess.
 */
export function noteForRunway(note: string, runway: string): string | null {
  const parts = noteParts(note)
  if (!parts.some((p) => p.runways)) return tidy(note)
  if (!saysRunway(note, runway)) return null
  const out: string[] = []
  for (let i = 0; i < parts.length; ) {
    // A block: the lines over some runways, then those runways.
    const over: string[] = []
    while (i < parts.length && !parts[i].runways) over.push(...tidyLines(parts[i++].text))
    const under: NotePart[] = []
    while (i < parts.length && parts[i].runways) under.push(parts[i++])
    const mine = under.filter((p) => isFor(p, runway)).map(said).filter(Boolean)
    if (under.length === 0 || mine.length > 0) out.push(...over, ...mine)
  }
  return joined(out)
}

/** Lines as one: a line that stops at a comma runs on into the next. */
const joined = (lines: string[]) => lines.reduce((a, l) => (a === "" ? l : /[,:;]$/.test(a) ? `${a} ${l}` : `${a} · ${l}`), "")

const tidyLines = (t: string) => t.split("\n").map((l) => l.replace(/\u200b/g, "").replace(/\s+/g, " ").trim()).filter(Boolean)
const tidy = (t: string) => joined(tidyLines(t))

/** "VMR6A" → its fix and designator; null for anything that is not one procedure's name. */
function procedureName(name: string | undefined): { fix: string; designator: string } | null {
  const m = /^([A-Z]{2,5})(\d[A-Z])$/.exec((name ?? "").toUpperCase().replace(/\s+/g, ""))
  return m ? { fix: m[1], designator: m[2] } : null
}
const names = (text: string, fix: string) => new RegExp(`(?<![A-Z])${fix}(?![A-Z])`).test(text.toUpperCase())

/**
 * What the pilot already keeps about this SID or STAR from ANOTHER route out
 * of, or into, the same airport — Changi's VMR was typed afresh for three
 * routes, and once the wrong way round. The newest that names the same fix.
 */
export function noteFromAnotherRoute(
  notes: readonly Pick<BriefingNoteRecord, "ref" | "procedures" | "updatedAt" | "createdAt">[],
  route: string,
  row: "sid" | "star",
  planned: string | undefined,
): { route: string; text: string } | null {
  const p = procedureName(planned)
  if (!p) return null
  const airport = (ref: string) => ref.split("-")[row === "sid" ? 0 : 1]
  const found = notes
    .filter((n) => n.ref !== route && airport(n.ref) === airport(route))
    .map((n) => ({ route: n.ref, text: n.procedures?.[row]?.sector?.trim() ?? "", at: n.updatedAt ?? n.createdAt ?? 0 }))
    .filter((n) => n.text && names(n.text, p.fix))
    .sort((a, b) => b.at - a.at)[0]
  return found ? { route: found.route, text: found.text } : null
}

/**
 * A note that names the OFP's own SID or STAR with ANOTHER designator for the
 * runway planned: "MOXUN" / "02: 1A" against MOXUN1B. Designators move with
 * every AIRAC cycle and a note does not. Null when they agree, or when the
 * note is about another procedure altogether.
 */
export function staleProcedure(note: string, runway: string, planned: string | undefined): string | null {
  return againstPlan(note, runway, planned) === "differs" ? (planned ?? "").toUpperCase().replace(/\s+/g, "") : null
}

/** The note against the SID or STAR the OFP plans off that runway; null where it does not speak of it. */
export function againstPlan(note: string, runway: string, planned: string | undefined): "agrees" | "differs" | null {
  const p = procedureName(planned)
  if (!p) return null
  const read = (saysRunway(note, runway) ? noteForRunway(note, runway) : noteRunways([note]).length ? null : tidy(note))?.toUpperCase()
  if (!read || !names(read, p.fix)) return null
  const named = designatorsOf(read, p.fix)
  return named.length === 0 ? null : named.includes(p.designator) ? "agrees" : "differs"
}

/**
 * The line a note lacks for the runway the OFP plans: "32L: 1E" where RUSBU is
 * kept for 14R, 15 and 33 only — or, with nothing kept, the note's first two.
 * Offered, never written: null where the note speaks of that runway, of another
 * procedure, or names one designator for every runway.
 * `others`: the pilot's notes for the same end of the same airport. Where they
 * all write Changi's runways "02", so does this.
 */
export function addForRunway(note: string, runway: string, planned: string | undefined, others: readonly string[] = []): { line: string; text: string } | null {
  const p = procedureName(planned)
  if (!p) return null
  const kept = noteRunways([note])
  if (tidy(note)) {
    if (kept.length === 0 || saysRunway(note, runway)) return null
    if (fixOf(note) !== p.fix) return null
    // The designator is in the note already ("GUPTA 1G" over its runways): where it goes is the pilot's to say.
    if (designatorsOf(tidy(note).toUpperCase(), p.fix).includes(p.designator)) return null
  }
  const written = tidy(note) ? kept : noteRunways(others)
  const name = written.length > 0 && written.every((r) => r.length === 2) ? runway.slice(0, 2) : runway
  const line = `${name}: ${p.designator}`
  if (!tidy(note)) return { line: `${p.fix} ${line}`, text: `${p.fix}\n${line}` }
  // Under the last runway's line, before what is everybody's.
  const parts = noteParts(note)
  const last = parts.map((x) => !!x.runways).lastIndexOf(true)
  const head = parts.slice(0, last + 1).map((x) => x.text).join("").replace(/\s+$/, "")
  const tail = parts.slice(last + 1).map((x) => x.text).join("")
  return { line, text: `${head}\n${line}${tail ? `\n${tail}` : ""}` }
}

/** The designators a reading names: those against the fix itself ("VMR6A"), else any ("6A"). */
function designatorsOf(read: string, fix: string): string[] {
  const together = [...read.matchAll(new RegExp(`(?<![A-Z])${fix}\\s?(\\d[A-Z])(?![A-Z\\d])`, "g"))].map((d) => d[1])
  return together.length ? together : [...read.matchAll(/(?<![\dA-Z.])\d[A-Z](?![A-Z\d])/g)].map((d) => d[0])
}

/** The fix a SID or STAR note opens with: "VMR", "GUPTA 1H". */
const fixOf = (text: string) => /^\s*([A-Z]{2,5})(?![A-Z])/.exec(text.toUpperCase())?.[1] ?? null

/**
 * The pilot's own note for another route that says something ELSE of the same
 * procedure: VMR kept as "02: 9B / 20: 6A" for Chiang Mai and the other way
 * round for two other routes, and nothing in the app put them side by side
 * (24 Dec 2026). The newest that differs, with what it has for the runways
 * both name. Which of the two is right is the chart's to say.
 */
export function differsElsewhere(
  notes: readonly Pick<BriefingNoteRecord, "ref" | "procedures" | "updatedAt" | "createdAt">[],
  route: string,
  row: "sid" | "star",
  text: string,
): { route: string; runways: { runway: string; designator: string }[] } | null {
  const fix = fixOf(text)
  if (!fix) return null
  const airport = (ref: string) => ref.split("-")[row === "sid" ? 0 : 1]
  const mine = noteRunways([text])
  const found = notes
    .filter((n) => n.ref !== route && airport(n.ref) === airport(route))
    .map((n) => {
      const other = n.procedures?.[row]?.sector ?? ""
      if (fixOf(other) !== fix) return null
      const runways = mine.flatMap((r) => {
        if (!saysRunway(text, r) || !saysRunway(other, r)) return []
        const here = designatorsOf((noteForRunway(text, r) ?? "").toUpperCase(), fix)
        const there = designatorsOf((noteForRunway(other, r) ?? "").toUpperCase(), fix)
        return here.length && there.length && !here.some((d) => there.includes(d)) ? [{ runway: r, designator: there.join("/") }] : []
      })
      return runways.length ? { route: n.ref, runways, at: n.updatedAt ?? n.createdAt ?? 0 } : null
    })
    .filter((n) => n !== null)
    .sort((a, b) => b.at - a.at)[0]
  return found ? { route: found.route, runways: found.runways } : null
}
