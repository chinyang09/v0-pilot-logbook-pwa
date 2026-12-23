/**
 * A NOTAM's or an INTAM's words as a reader wants them (the owner, Nov 2026:
 * "many unnecessary newlines … improve the algorithm to better format the
 * notams", and "bold and highlight keywords relating to runway, rwy, taxiway,
 * twy, u/s, unserviceable, inactive").
 *
 * The bulletin is printed at ~65 characters a line, so most of its newlines
 * are the printer's, not the writer's. `reflowLines` joins a line to the next
 * unless something says the writer broke it: the next line starts an item
 * ("- ", "A)", "II)", "2.1", "A. ", "1.THE"), a label ("NR:", "RMK:"), or a
 * rule of dashes; or this line ends a thought (":" or ";", or "." on a line
 * that stopped short of the width); or it is a short line on its own (a
 * heading). A number alone on its line ("2", "2.1") is the numbering of the
 * line after it. And the bulletin wraps text that was ALREADY wrapped, a little
 * wider: a full line, then its last word or two alone ("… JUNCTIONS OF TWY
 * W/TWY" / "V5" / "AND TWY W/TWY W5 SB CLSD") — such a remnant ends nothing.
 * `highlightSpans` marks the facilities (RWY 02R/20L, TWY N2,
 * ACFT STAND 604, ILS …) and the words that say one cannot be used (CLSD,
 * U/S, NOT AVBL …). Pure.
 */

import type { Notam } from "./types"

export interface TextBlock {
  kind: "para" | "item" | "heading" | "rule"
  text: string
}

const ITEM = /^(?:[-•*]\s+|\d{1,2}\)\s*|[IVX]{1,4}\.\s+|\(?[A-Z]\)\s*|\(?[a-z]\)\s+|[IVX]{1,4}\)\s*|\d{1,2}(?:\.\d{1,2})*\.?\s+|\d{1,2}\.(?=[A-Z])|[A-Z]\.\s+)/
const LABEL = /^(?:[A-Z][A-Z0-9 ()/-]{1,28}:(?:\s|$)|RMK\/)/
const RULE = /^[-=_]{4,}$/
const LONE_NUMBER = /^\d{1,2}(?:\.\d{1,2})*\.?$/
/** A line cut on a word that cannot end a thought carries on. */
const JOINING = /(?:\b(?:AND|OR|OF|TO|THE|AT|FOR|WITH|IN|ON|BY|FROM|BTN|WI|A|AN|IS|ARE|BE|WILL|SHALL|THAT|FLW|NOT|VIA|DUE)|[,-])$/

/** A line opening on a word that cannot open a thought. */
const CARRIES_ON = /^(?:AND|OR|OF|TO|AT|FOR|WITH|IN|ON|BY|FROM|FM|BTN|WI|IS|ARE|BE|WILL|SHALL|CLSD|U\/S)\b/
/** The bulletin's print width: a word that would run past it went to the next line. */
const PRINT_WIDTH = 66
const firstWord = (l: string) => l.split(" ", 1)[0]
/** Whether the printer, not the writer, ended a line: the next line's first word did not fit on it. */
const wasFull = (line: string, next: string) => line.length + 1 + firstWord(next).length > PRINT_WIDTH
/** The same for a line whose indent (up to three columns) has been trimmed. */
const nearlyFull = (line: string, next: string) => line.length + 4 + firstWord(next).length > PRINT_WIDTH
/** "1 INTRODUCTION", "2.1 …" — a number with nothing to say it is one of a list. */
const BARE_NUMBER = /^\d{1,2}(?:\.\d{1,2})*\s/

/**
 * Whether a line opens an item or a label of its own. Not where the line
 * before runs into it: "… RWY 02L/20R CL AND" / "40 M FM TWY CL", "… NOTE" /
 * "1 SHOULD READ:", "… FLW SID PROCEDURE" / "U/S:" (a title that lost its U/S).
 */
function opens(line: string, prev: string | undefined): "item" | "label" | null {
  const label = LABEL.test(line)
  if (!label && !ITEM.test(line)) return null
  if (prev && !/[.:;)]$/.test(prev)) {
    if (BARE_NUMBER.test(line) && (JOINING.test(prev) || wasFull(prev, line))) return null
    if (label && nearlyFull(prev, line) && (JOINING.test(prev) || CARRIES_ON.test(line))) return null
  }
  return label ? "label" : "item"
}

/** Lines, as printed, into the blocks the writer meant. */
export function reflowLines(input: readonly string[]): TextBlock[] {
  // A lone number belongs to the line after it ("2" over "STEEL AND FRANGIBLE FRAMES").
  const lines: string[] = []
  for (let i = 0; i < input.length; i++) {
    const l = input[i].replace(/\s+/g, " ").trim()
    if (!l) continue
    const next = input[i + 1]?.trim()
    if (LONE_NUMBER.test(l) && next && !LONE_NUMBER.test(next)) {
      lines.push(`${l} ${next.replace(/\s+/g, " ")}`)
      i++
    } else lines.push(l)
  }
  if (lines.length === 0) return []
  const width = Math.max(48, ...lines.map((l) => l.length))
  const short = (l: string) => l.length < width * 0.55

  /**
   * The last word or two of a full line, wrapped twice: what follows carries
   * on — unless it stands as a heading ("… 1100" / "UTC" / "NEW STANDS").
   */
  const isRemnant = (i: number) => {
    const line = lines[i]
    const next = lines[i + 1]
    if (i === 0 || !next || (cur?.parts.length ?? 0) < 2 || line.split(" ").length > 2 || !nearlyFull(lines[i - 1], line)) return false
    // "… 26 NOVEMBER 2026, 1100" / "UTC" is a time complete, and so its line.
    if (line === "UTC") return CARRIES_ON.test(next)
    return CARRIES_ON.test(next) || !short(next) || /[.;,]$/.test(next)
  }

  const blocks: TextBlock[] = []
  let cur: { kind: TextBlock["kind"]; parts: string[] } | null = null
  const flush = () => {
    if (!cur) return
    const text = cur.parts.join(" ")
    const kind = cur.kind === "para" && cur.parts.length === 1 && short(text) && !/[.:;!?)]$/.test(text) ? "heading" : cur.kind
    blocks.push({ kind, text })
    cur = null
  }
  lines.forEach((line, i) => {
    if (RULE.test(line)) {
      flush()
      blocks.push({ kind: "rule", text: "" })
      return
    }
    const startsAs = opens(line, lines[i - 1])
    if (!cur || startsAs) {
      flush()
      cur = { kind: startsAs === "item" ? "item" : "para", parts: [line] }
    } else cur.parts.push(line)
    const next = lines[i + 1]
    const ends =
      /[:;]$/.test(line) ||
      (/[.!?)]$/.test(line) && line.length < width - 10) ||
      // "RWY 02C/20C" on its own over what it is about, where it would have fitted here.
      (!!next && i + 2 < lines.length && next.split(" ").length <= 3 && !/[.,;]$/.test(next) && !CARRIES_ON.test(next) && !JOINING.test(line) && !wasFull(line, next)) ||
      // A short line on its own is a heading; a short last line of a wrapped
      // paragraph usually ends it ("… 1100" / "UTC" before a heading), though
      // now and then a sentence carries on past one ("… FOR" / "SAFETY").
      (short(line) && !JOINING.test(line) && !(next && /^[a-z]/.test(next)) && !isRemnant(i))
    if (ends) flush()
  })
  flush()
  // Two rules in a row are one, and none opens or closes the text; a heading needs something under it.
  return blocks
    .filter((b, i) => !(b.kind === "rule" && (i === 0 || blocks[i - 1].kind === "rule" || i === blocks.length - 1)))
    .map((b, i, all) => (b.kind === "heading" && (i === all.length - 1 || all[i + 1].kind === "rule") ? { ...b, kind: "para" as const } : b))
}

/** An item's marker and its words: "A) FOR LDG", "A)BTN 1800", "1.THE A321", "2.1 TWO …"; null for anything else. */
export function splitItem(text: string): { marker: string; text: string } | null {
  const m = text.match(/^([-•*]|\(?(?:[A-Za-z]|[IVX]{1,4}|\d{1,2})\)|\d{1,2}(?:\.\d{1,2})*\.?|[A-Z]\.|[IVX]{1,4}\.)\s*([\s\S]+)$/)
  return m ? { marker: m[1], text: m[2] } : null
}

const NUMBER_LINE = /^[A-Z]{1,2}\d{1,4}\/\d{2}\b/

/**
 * How many opening lines only say which NOTAM this is and when: a
 * supplement's number ("SX0184/26 AIP SUPPLEMENT"), its aerodrome
 * ("WSSS/SINGAPORE CHANGI") and VALIDITY. Only under a NUMBER line, and only
 * at the top: "DVOR/DME VKB 112.3MHZ CH70X U/S" is four letters and a slash
 * too, and read as an aerodrome anywhere it was dropped — the NOTAM showed
 * everything but that the VOR was out.
 */
function headerLength(lines: readonly string[], location: string): number {
  if (!NUMBER_LINE.test(lines[0] ?? "")) return 0
  let i = 1
  while (i < lines.length && (/^AI[PC]\s/i.test(lines[i]) || lines[i] === location || /^[A-Z]{4}\s*[/-]\s*[A-Z]/.test(lines[i]) || VALIDITY.test(lines[i]))) i++
  return i
}
const VALIDITY = /^VALIDITY\s*:/i

const TITLE_MAX = 160
/** A single sentence is shown whole a good deal past that, rather than cut. */
const SENTENCE_MAX = 240

/**
 * A NOTAM as its title and what follows it. The title is the writer's first
 * PARAGRAPH, reflowed, never the printer's first line: cut at the line, a
 * sentence ran on into the body with a gap in the middle ("… INCLUDING
 * JUNCTION OF TWY" / "W/TWY W5 NORTHBOUND/TWY Q CLSD DUE WIP", the owner,
 * Dec 2026), and collapsed it did not say the taxiway was closed. A paragraph
 * too long for a title gives its first sentence; one with no short sentence,
 * its opening words, the body then holding all of it.
 *
 * What says only which NOTAM this is is left out (`headerLength`).
 */
function split(n: Pick<Notam, "text" | "location">): { title: string; body: TextBlock[] } {
  const all = n.text.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean)
  const from = headerLength(all, n.location)
  if (from === all.length) return { title: all[0] ?? "", body: [] }
  // The VALIDITY line stands between a supplement's title and its text.
  const parts: string[][] = [[]]
  for (const l of all.slice(from)) {
    if (VALIDITY.test(l)) parts.push([])
    else parts[parts.length - 1].push(l)
  }
  if (from > 0 && parts[0].length > 1) {
    // Under a supplement's header the first line is its title, on its own:
    // it runs on only where the next word did not fit, or it ends mid-thought.
    const [head] = parts
    let used = 1
    while (used < head.length && !opens(head[used], head[used - 1]) && !RULE.test(head[used]) && !/[.:]$/.test(head[used - 1]) && (JOINING.test(head[used - 1]) || wasFull(head[used - 1], head[used]))) used++
    parts.splice(0, 1, [head.slice(0, used).join(" ")], head.slice(used))
  }
  const blocks = parts.flatMap((p) => reflowLines(p))
  const first = blocks[0]?.text ?? ""
  const tidy = (t: string) => t.replace(/^[A-Z][A-Z ]+ (AP|AIRPORT|INTL)\s+-\s+(?=\S)/, "").replace(/\s+F\)\s.*$/, "")
  if (first.length <= TITLE_MAX) return { title: tidy(first), body: blocks.slice(1) }
  const sentence = first.match(/^(.{12,160}?[.])\s+(?=[A-Z0-9(])/)
  if (sentence) return { title: tidy(sentence[1]), body: [{ kind: "para", text: first.slice(sentence[0].length) }, ...blocks.slice(1)] }
  if (first.length <= SENTENCE_MAX) return { title: tidy(first), body: blocks.slice(1) }
  return { title: `${first.slice(0, TITLE_MAX).replace(/\s+\S*$/, "")}…`, body: blocks }
}

/**
 * A NOTAM's TITLE — the line that says what it is about, for the collapsed
 * row (the owner, Nov 2026: "ID or header or title, with validity shown when
 * collapsed"). An AIP supplement opens with its own number, "AIP SUPPLEMENT",
 * the aerodrome and a VALIDITY line before it says anything; those are skipped.
 */
export function notamTitle(n: Pick<Notam, "text" | "location">): string {
  return split(n).title
}

/**
 * What a NOTAM says past its title, reflowed — nothing when the title is all
 * of it ("TWY S2 CLSD"). The number, the aerodrome and the VALIDITY line are
 * not repeated: the row's header says them.
 */
export function notamBody(n: Pick<Notam, "text" | "location">): TextBlock[] {
  return split(n).body
}

/* ── keywords ────────────────────────────────────────────────────────────── */

export interface TextSpan {
  text: string
  /** A facility (RWY 02R/20L, TWY N2) or a word that says it cannot be used (CLSD, U/S). */
  tone?: "facility" | "status"
}

// "02R/20L", "N2", "W", "504" — a runway's or a navaid's straight after its
// word too ("RWY34L", how the Chinese NOTAMs print it).
const DIGITS = String.raw`(?:\d{3}[LR]?(?![\dA-Z])|\d{2}[LRC]?(?:\/\d{2}[LRC]?)?(?![\dA-Z]))`
const LETTERS = String.raw`(?:[A-Z]{1,2}\d{1,2}[A-Z]?\b|[B-Z]\b(?!\/S\b|')|A\b(?!')(?!\s+(?:PORTION|SECTION|PART)\b))`
const FACILITY = String.raw`\b(?:RWYS?|RUNWAYS?|TWYS?|TAXIWAYS?|TXL|TAXILANES?|RET|(?:ACFT |AIRCRAFT )?STANDS?|ILS|LOC|GP|GS|DME|VOR|NDB|PAPI|ALS|RVR|ATIS)(?:\s*${DIGITS}|\s+${LETTERS}|\b)`
const STATUS = String.raw`\b(?:CLSD|CLOSED|CLOSURES?|U\/S|UNSERVICEABLE|UNSERVICEABILITY|INACTIVE|NOT (?:BE )?AVBL|NOT (?:BE )?AVAILABLE|UNAVAILABLE|NOT IN SERVICE|WITHDRAWN|OUT OF SERVICE|OTS|DEACTIVATED|SUSPENDED|INOP|DOWNGRAD(?:ED|ING)?|NOT AUTH|PROHIBITED|WIP|WORK IN PROGRESS)\b`
const KEYWORDS = new RegExp(`(${STATUS})|(${FACILITY})`, "g")

/** A line of text cut into spans, its facilities and its "cannot be used" words marked. */
export function highlightSpans(text: string): TextSpan[] {
  const out: TextSpan[] = []
  let last = 0
  for (const m of text.matchAll(KEYWORDS)) {
    const at = m.index ?? 0
    if (at > last) out.push({ text: text.slice(last, at) })
    out.push({ text: m[0], tone: m[1] ? "status" : "facility" })
    last = at + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}
