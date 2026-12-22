/**
 * OOOI Data Extractor - Layout-Aware Implementation
 *
 * Optimized for Airbus MCDU AOC VOYAGE RPT displays.
 * Uses bounding box geometry for reliable extraction.
 *
 * Target layout:
 *   DOOR CLS    OUT       (label row)
 *   0336        0340      (value row - OUT is right column)
 *   IN          TAXI
 *   0630        0345      (IN is left column)
 *   ON          OFF
 *   0626        0354      (ON left, OFF right)
 *   BLOCK       FLIGHT
 *   0250        0232      (BLOCK left, FLIGHT right)
 */

// ============================================
// Types
// ============================================

export interface OcrResult {
  text: string
  confidence: number
  box: number[][] // [[x1,y1], [x2,y2], [x3,y3], [x4,y4]]
}

export interface ExtractedFlightData {
  date?: string
  flightNumber?: string
  aircraftReg?: string
  aircraftType?: string
  departureIcao?: string
  departureIata?: string
  arrivalIcao?: string
  arrivalIata?: string
  scheduledOut?: string
  scheduledIn?: string
  outTime?: string
  offTime?: string
  onTime?: string
  inTime?: string
  blockTime?: string
  flightTime?: string
  confidence: number
  rawText?: string
}

interface OcrRow {
  items: OcrResult[]
  midY: number
}

// ============================================
// Geometry Utilities
// ============================================

function getBoxMidY(box: number[][]): number {
  return (box[0][1] + box[2][1]) / 2
}

function getBoxMidX(box: number[][]): number {
  return (box[0][0] + box[1][0]) / 2
}

function getBoxHeight(box: number[][]): number {
  return Math.abs(box[2][1] - box[0][1])
}

/**
 * Calculate row tolerance based on median text height
 */
function calculateTolerance(results: OcrResult[]): number {
  if (results.length < 2) return 20

  const heights = results
    .map((r) => getBoxHeight(r.box))
    .filter((h) => h > 5)
    .sort((a, b) => a - b)

  if (heights.length === 0) return 20

  const median = heights[Math.floor(heights.length / 2)]
  return Math.max(median * 0.6, 15)
}

// ============================================
// Row Grouping
// ============================================

/**
 * Group OCR results into visual rows by Y-coordinate
 */
function groupIntoRows(results: OcrResult[], tolerance: number): OcrRow[] {
  const rows: OcrRow[] = []

  for (const item of results) {
    const midY = getBoxMidY(item.box)

    const existingRow = rows.find((r) => Math.abs(r.midY - midY) < tolerance)

    if (existingRow) {
      existingRow.items.push(item)
    } else {
      rows.push({ items: [item], midY })
    }
  }

  // Sort items within rows by X (left to right)
  for (const row of rows) {
    row.items.sort((a, b) => getBoxMidX(a.box) - getBoxMidX(b.box))
  }

  // Sort rows by Y (top to bottom)
  return rows.sort((a, b) => a.midY - b.midY)
}

/**
 * Get combined text from a row
 */
function getRowText(row: OcrRow): string {
  return row.items.map((i) => i.text.trim()).join(" ")
}

/**
 * Get left/right value from a row (for two-column layout)
 */
function getColumnValue(row: OcrRow, side: "left" | "right"): string | undefined {
  if (row.items.length >= 2) {
    return side === "left" ? row.items[0].text.trim() : row.items[row.items.length - 1].text.trim()
  }

  // Single item - try splitting by whitespace
  if (row.items.length === 1) {
    const parts = row.items[0].text.trim().split(/\s+/)
    if (parts.length >= 2) {
      return side === "left" ? parts[0] : parts[parts.length - 1]
    }
  }

  return undefined
}

// ============================================
// Time Parsing
// ============================================

/**
 * Map the digits OCR most commonly confuses for letters back to digits. Only
 * applied to strings already expected to be time tokens, so it can only rescue
 * a parse that would otherwise return undefined — never corrupt a clean one.
 */
function normalizeTimeDigits(s: string): string {
  return s
    .replace(/[OoQ]/g, "0")
    .replace(/[IilL]/g, "1")
    .replace(/[Ss]/g, "5")
    .replace(/B/g, "8")
}

/**
 * Format HHMM or HH:MM to HH:MM
 */
function formatTime(raw: string | undefined): string | undefined {
  if (!raw) return undefined

  // Remove leading 'A' (actual time prefix) and whitespace, then repair common
  // OCR digit/letter confusions (e.g. "O340" → "0340").
  let cleaned = normalizeTimeDigits(raw.replace(/^A/i, "").trim())

  // Recover a dropped leading zero ("340" → "0340").
  if (/^\d{3}$/.test(cleaned)) cleaned = "0" + cleaned

  // Match HHMM or HH:MM
  const match = cleaned.match(/^(\d{2}):?(\d{2})$/)
  if (!match) return undefined

  const hours = parseInt(match[1], 10)
  const minutes = parseInt(match[2], 10)

  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return undefined
  }

  return `${match[1]}:${match[2]}`
}

/**
 * Check if string is valid HH:MM time
 */
function isValidTime(time: string | undefined): time is string {
  if (!time) return false
  return /^\d{2}:\d{2}$/.test(time)
}

/**
 * Convert HH:MM to minutes
 */
function toMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number)
  return h * 60 + m
}

/**
 * Calculate duration handling day rollover
 */
function getDuration(start: string, end: string): number {
  let startMins = toMinutes(start)
  let endMins = toMinutes(end)
  if (endMins < startMins) endMins += 1440
  return endMins - startMins
}

// ============================================
// Time Validation
// ============================================

/**
 * Validate OOOI times using physics-based logic
 */
function validateTimes(data: ExtractedFlightData): number {
  const { outTime, offTime, onTime, inTime, blockTime, flightTime } = data
  let score = 0

  // 1. Sequence check: OUT < OFF < ON < IN
  const times = [
    { name: "OUT", val: outTime },
    { name: "OFF", val: offTime },
    { name: "ON", val: onTime },
    { name: "IN", val: inTime },
  ].filter((t) => isValidTime(t.val))

  if (times.length >= 2) {
    let sequential = true
    for (let i = 1; i < times.length; i++) {
      const prev = toMinutes(times[i - 1].val!)
      let curr = toMinutes(times[i].val!)
      if (curr < prev) curr += 1440 // day rollover
      if (curr <= prev) sequential = false
    }
    if (sequential) score += 0.4
  }

  // 2. Block time check (OUT to IN)
  if (isValidTime(outTime) && isValidTime(inTime)) {
    const block = getDuration(outTime, inTime)
    if (block > 0 && block <= 1200) score += 0.15 // <= 20 hours
  }

  // 3. Flight time check (OFF to ON)
  if (isValidTime(offTime) && isValidTime(onTime)) {
    const flight = getDuration(offTime, onTime)
    if (flight > 0 && flight <= 1140) score += 0.15 // <= 19 hours
  }

  // 4. Taxi-out check (OUT to OFF): 3-120 min typical
  if (isValidTime(outTime) && isValidTime(offTime)) {
    const taxi = getDuration(outTime, offTime)
    if (taxi >= 3 && taxi <= 120) score += 0.1
  }

  // 5. Taxi-in check (ON to IN): 2-60 min typical
  if (isValidTime(onTime) && isValidTime(inTime)) {
    const taxi = getDuration(onTime, inTime)
    if (taxi >= 2 && taxi <= 60) score += 0.1
  }

  // 6. Verify computed times match
  if (isValidTime(blockTime) && isValidTime(outTime) && isValidTime(inTime)) {
    const computed = getDuration(outTime, inTime)
    const reported = toMinutes(blockTime)
    if (Math.abs(computed - reported) <= 2) score += 0.05
  }

  if (isValidTime(flightTime) && isValidTime(offTime) && isValidTime(onTime)) {
    const computed = getDuration(offTime, onTime)
    const reported = toMinutes(flightTime)
    if (Math.abs(computed - reported) <= 2) score += 0.05
  }

  return Math.min(1, score)
}

// ============================================
// Layout Extraction (Primary)
// ============================================

/**
 * Extract times using layout-aware geometry
 */
function extractFromLayout(results: OcrResult[]): ExtractedFlightData {
  const data: ExtractedFlightData = { confidence: 0 }

  if (results.length === 0) return data

  const tolerance = calculateTolerance(results)
  const rows = groupIntoRows(results, tolerance)

  // Store raw text for debugging
  data.rawText = rows.map(getRowText).join("\n")

  // Scan for label patterns and extract from next row
  for (let i = 0; i < rows.length - 1; i++) {
    const labelText = getRowText(rows[i]).toUpperCase()
    const valueRow = rows[i + 1]

    // "DOOR CLS" + "OUT" row → OUT is right column of next row
    if (/DOOR\s*CL[SO]?/.test(labelText) && /OUT/.test(labelText)) {
      const val = formatTime(getColumnValue(valueRow, "right"))
      if (val && !data.outTime) data.outTime = val
    }

    // "IN" + "TAXI" row → IN is left column of next row
    if (/\bIN\b/.test(labelText) && /TAXI/.test(labelText)) {
      const val = formatTime(getColumnValue(valueRow, "left"))
      if (val && !data.inTime) data.inTime = val
    }

    // "ON" + "OFF" row → ON left, OFF right of next row
    if (/\bON\b/.test(labelText) && /\bOFF\b/.test(labelText)) {
      const onVal = formatTime(getColumnValue(valueRow, "left"))
      const offVal = formatTime(getColumnValue(valueRow, "right"))
      if (onVal && !data.onTime) data.onTime = onVal
      if (offVal && !data.offTime) data.offTime = offVal
    }

    // "BLOCK" + "FLIGHT" row → times in next row
    if (/BLOCK/.test(labelText) && /FLIGHT/.test(labelText)) {
      const blockVal = formatTime(getColumnValue(valueRow, "left"))
      const flightVal = formatTime(getColumnValue(valueRow, "right"))
      if (blockVal && !data.blockTime) data.blockTime = blockVal
      if (flightVal && !data.flightTime) data.flightTime = flightVal
    }
  }

  data.confidence = validateTimes(data)
  return data
}

// ============================================
// Column Extraction (MCDU, per side)
// ============================================

/**
 * The voyage report is TWO independent columns, each alternating label and
 * value:
 *
 *   DOOR CLS          OUT
 *   0930              ----
 *   IN               TAXI
 *   1237              ----
 *
 * `extractFromLayout` reads it as rows instead — a label row, then the row
 * under it — and that only holds while every slot is filled. A blank slot
 * ("----") is not read at all, so the two columns drift out of step: on a real
 * photo the left value "0930" and the right label "TAXI" came back as ONE line
 * and the "IN … TAXI" label row never formed, losing IN; with OUT and IN both
 * blank a lone "0248" under "BLOCK FLIGHT" had no row partner and FLIGHT was
 * lost. Here every label finds its value on its OWN side, below it and above
 * that side's next label, so a blank slot costs only itself.
 *
 * The engine joins boxes that share a line ("1232 0942"), so a token's x is
 * estimated from its character position within the line's box — enough to
 * tell the two halves of the screen apart, which is all this needs.
 */
interface PlacedToken {
  text: string
  x: number
  y: number
  h: number
}

function placeTokens(results: OcrResult[]): PlacedToken[] {
  const out: PlacedToken[] = []
  for (const r of results) {
    const text = r.text.trim()
    if (!text) continue
    const x0 = Math.min(r.box[0][0], r.box[3][0])
    const x1 = Math.max(r.box[1][0], r.box[2][0])
    const y = getBoxMidY(r.box)
    const h = getBoxHeight(r.box)
    for (const m of text.matchAll(/\S+/g)) {
      const centre = (m.index! + m[0].length / 2) / text.length
      out.push({ text: m[0].toUpperCase(), x: x0 + centre * (x1 - x0), y, h })
    }
  }
  return out
}

const LEFT_LABELS: Record<string, keyof ExtractedFlightData | null> = {
  DOOR: null,
  IN: "inTime",
  ON: "onTime",
  "0N": "onTime",
  BLOCK: "blockTime",
}
const RIGHT_LABELS: Record<string, keyof ExtractedFlightData | null> = {
  OUT: "outTime",
  TAXI: null,
  OFF: "offTime",
  "0FF": "offTime",
  FLIGHT: "flightTime",
}

/** A value slot holds four digits; letters only where OCR confuses them. */
function isTimeToken(text: string): boolean {
  return /^[\dOoQIilLSsB]{4}$/.test(text) && /\d.*\d/.test(text)
}

function extractFromColumns(results: OcrResult[]): ExtractedFlightData {
  const data: ExtractedFlightData = { confidence: 0 }
  const tokens = placeTokens(results)

  type Label = PlacedToken & { side: "left" | "right"; field: keyof ExtractedFlightData | null }
  const labels = tokens.flatMap((t): Label[] => {
    if (t.text in LEFT_LABELS) return [{ ...t, side: "left", field: LEFT_LABELS[t.text] }]
    if (t.text in RIGHT_LABELS) return [{ ...t, side: "right", field: RIGHT_LABELS[t.text] }]
    return []
  })
  const left = labels.filter((l) => l.side === "left")
  const right = labels.filter((l) => l.side === "right")
  // Both columns must be present to know where the screen divides.
  if (left.length === 0 || right.length === 0) return data

  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
  const divide = (mean(left.map((l) => l.x)) + mean(right.map((l) => l.x))) / 2
  const lineH = [...labels.map((l) => l.h)].sort((a, b) => a - b)[Math.floor(labels.length / 2)]

  const values = tokens.filter((t) => isTimeToken(t.text))

  for (const column of [left, right]) {
    const sorted = [...column].sort((a, b) => a.y - b.y)
    sorted.forEach((label, i) => {
      if (!label.field) return
      // The slot under a label runs to the next label on the SAME side; the
      // last one gets two and a half lines (it is followed by the UTC clock).
      const top = label.y + lineH * 0.3
      const bottom = i + 1 < sorted.length ? sorted[i + 1].y : label.y + lineH * 2.5
      const hit = values
        .filter((v) => (label.side === "left" ? v.x < divide : v.x >= divide))
        .filter((v) => v.y > top && v.y < bottom)
        .sort((a, b) => a.y - b.y)[0]
      const time = hit && formatTime(hit.text)
      if (time && !data[label.field]) (data as unknown as Record<string, unknown>)[label.field] = time
    })
  }

  data.confidence = validateTimes(data)
  return data
}

// ============================================
// String Extraction (Fallback)
// ============================================

/**
 * Extract times from concatenated text (fallback for poor OCR)
 */
function extractFromText(text: string): ExtractedFlightData {
  const data: ExtractedFlightData = { confidence: 0, rawText: text }
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean)

  for (let i = 0; i < lines.length - 1; i++) {
    const label = lines[i].toUpperCase()
    const values = lines[i + 1].match(/\b(\d{4})\b/g)
    if (!values) continue

    if (/DOOR/.test(label) && /OUT/.test(label) && values.length >= 2) {
      data.outTime = data.outTime || formatTime(values[1])
    }

    if (/\bIN\b/.test(label) && /TAXI/.test(label) && values.length >= 1) {
      data.inTime = data.inTime || formatTime(values[0])
    }

    if (/\bON\b/.test(label) && /\bOFF\b/.test(label) && values.length >= 2) {
      data.onTime = data.onTime || formatTime(values[0])
      data.offTime = data.offTime || formatTime(values[1])
    }

    if (/BLOCK/.test(label) && /FLIGHT/.test(label) && values.length >= 2) {
      data.blockTime = data.blockTime || formatTime(values[0])
      data.flightTime = data.flightTime || formatTime(values[1])
    }
  }

  data.confidence = validateTimes(data)
  return data
}

// ============================================
// EFB "Time Summary" Extraction
// ============================================

/**
 * A different shape of source entirely: the EFB flight-record "Time Summary",
 * which is ROW-oriented — one labelled row per event, with a PLANNED column and
 * an ACTUAL column — where the MCDU report is a grid of label rows above value
 * rows. So it gets its own pass rather than more special cases in the other one.
 *
 *   TYPE              PLANNED       ACTUAL
 *   Off Block         01:20 UTC     27 Jul  01:25
 *   Takeoff           01:30 UTC     27 Jul  01:43
 *   Landing           04:53 UTC     27 Jul  05:12
 *   On Block          05:03 UTC     27 Jul  05:15
 *   Block Time        3h43m         3h50m
 *
 * Off Block / Takeoff / Landing / On Block are OUT / OFF / ON / IN. The ACTUAL
 * cell also carries a date ("27 Jul"), and each value is followed by a yellow
 * delta ("+00:05") that must never be read as a time — hence the `+` filter.
 */

/** Times only: a delta ("+00:05") is not one, and neither is a bare year. */
function timeTokensWithX(row: OcrRow): Array<{ value: string; x: number }> {
  const out: Array<{ value: string; x: number }> = []
  for (const item of row.items) {
    const text = item.text.trim()
    if (text.startsWith("+") || text.startsWith("-")) continue
    // A cell may arrive whole ("27 Jul 01:25") or split into its own boxes.
    for (const match of text.matchAll(/(?<![+\-\d])(\d{1,2}:\d{2})(?!\d)/g)) {
      out.push({ value: match[1], x: getBoxMidX(item.box) })
    }
  }
  return out.sort((a, b) => a.x - b.x)
}

/** "3h50m" / "3h 50m" / "50m" → "03:50". The summary states durations this way. */
function parseHmDuration(text: string): string | undefined {
  const hm = text.match(/(\d{1,2})\s*h\s*(\d{1,2})\s*m/i)
  if (hm) {
    const h = Number(hm[1])
    const m = Number(hm[2])
    if (m > 59) return undefined
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`
  }
  const mOnly = text.match(/^(\d{1,3})\s*m$/i)
  if (mOnly) {
    const total = Number(mOnly[1])
    return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(
      total % 60
    ).padStart(2, "0")}`
  }
  return undefined
}

/** Row labels → the OOOI field each one carries. */
const SUMMARY_EVENT_ROWS: Array<{
  test: RegExp
  actual: keyof ExtractedFlightData
  planned?: keyof ExtractedFlightData
}> = [
  { test: /OFF\s*BLOCK/, actual: "outTime", planned: "scheduledOut" },
  { test: /TAKE\s*-?\s*OFF/, actual: "offTime" },
  { test: /LANDING/, actual: "onTime" },
  { test: /ON\s*BLOCK/, actual: "inTime", planned: "scheduledIn" },
]

const SUMMARY_DURATION_ROWS: Array<{
  test: RegExp
  actual: keyof ExtractedFlightData
}> = [
  { test: /BLOCK\s*TIME/, actual: "blockTime" },
  { test: /FLIGHT\s*TIME/, actual: "flightTime" },
]

/** Does this look like a Time Summary rather than an MCDU report? */
export function looksLikeTimeSummary(rows: OcrRow[]): boolean {
  const all = rows.map((r) => getRowText(r).toUpperCase()).join(" ")
  if (/TIME\s*SUMMARY/.test(all)) return true
  // Two of the four event labels is enough — the header may be cropped out.
  const hits = SUMMARY_EVENT_ROWS.filter((e) => e.test.test(all)).length
  return hits >= 2
}

function extractFromTimeSummary(results: OcrResult[]): ExtractedFlightData {
  const data: ExtractedFlightData = { confidence: 0 }
  if (results.length === 0) return data

  const rows = groupIntoRows(results, calculateTolerance(results))
  data.rawText = rows.map(getRowText).join("\n")
  if (!looksLikeTimeSummary(rows)) return data

  // Column anchors from the header, when it survived the crop. Without them a
  // row's rightmost time is taken as the actual, which is the layout's rule
  // anyway — the anchors just make a single-value row unambiguous.
  let plannedX: number | undefined
  let actualX: number | undefined
  for (const row of rows) {
    for (const item of row.items) {
      const t = item.text.trim().toUpperCase()
      if (plannedX === undefined && /^PLANNED$/.test(t)) plannedX = getBoxMidX(item.box)
      if (actualX === undefined && /^ACTUAL$/.test(t)) actualX = getBoxMidX(item.box)
    }
  }

  const assign = (field: keyof ExtractedFlightData, value: string | undefined) => {
    if (!value) return
    const current = data[field]
    if (typeof current === "string" && current) return
    ;(data as unknown as Record<string, unknown>)[field] = value
  }

  for (const row of rows) {
    const label = getRowText(row).toUpperCase()

    const event = SUMMARY_EVENT_ROWS.find((e) => e.test.test(label))
    if (event) {
      const times = timeTokensWithX(row)
      if (times.length === 0) continue

      let planned: string | undefined
      let actual: string | undefined

      if (times.length >= 2) {
        // Leftmost is PLANNED, rightmost is ACTUAL. Anything between is part of
        // the actual cell (a date), which `timeTokensWithX` already excluded.
        planned = times[0].value
        actual = times[times.length - 1].value
      } else if (plannedX !== undefined && actualX !== undefined) {
        const only = times[0]
        const nearPlanned = Math.abs(only.x - plannedX) < Math.abs(only.x - actualX)
        if (nearPlanned) planned = only.value
        else actual = only.value
      } else {
        // No anchors and one value: the summary always fills ACTUAL, and a row
        // may legitimately have no plan (e.g. Last Cabin Door Closed).
        actual = times[0].value
      }

      assign(event.actual, formatTime(actual))
      if (event.planned) assign(event.planned, formatTime(planned))
      continue
    }

    const duration = SUMMARY_DURATION_ROWS.find((d) => d.test.test(label))
    if (duration) {
      // "3h43m  3h50m" — planned then actual; take the last.
      const parts = row.items
        .map((i) => i.text.trim())
        .flatMap((t) => t.split(/\s{2,}/))
        .map(parseHmDuration)
        .filter((v): v is string => Boolean(v))
      if (parts.length > 0) assign(duration.actual, parts[parts.length - 1])
    }
  }

  data.confidence = validateTimes(data)
  return data
}

// ============================================
// Public API
// ============================================

/**
 * Extract flight data from OCR results
 *
 * Uses layout-aware extraction with string fallback
 */
/**
 * A blank slot on the MCDU is a row of dashes (`----`), and the recogniser
 * can read one as digits: on a real photo the empty IN slot came back as
 * "1000". Two things give it away, and real values show neither — measured
 * across all seven photos and every engine, a real time reads at 0.88+
 * confidence and its box is at least ~0.6 of the median line height, while
 * the dashes read at 0.64 in a box under half of it (a dash is a thin
 * stroke, so the detector draws a flat box around it).
 */
const MIN_DIGIT_CONFIDENCE = 0.75
const MIN_DIGIT_HEIGHT = 0.55

function dropDashReads(input: OcrResult[]): OcrResult[] {
  const heights = input.map((r) => r.box[2][1] - r.box[0][1]).filter((h) => h > 0).sort((a, b) => a - b)
  const median = heights.length ? heights[heights.length >> 1] : 0
  return input.filter((r) => {
    if (!/\d/.test(r.text)) return true
    // 0 means "not reported" (a hand-built result), not "certainly wrong".
    if (r.confidence > 0 && r.confidence < MIN_DIGIT_CONFIDENCE) return false
    const h = r.box[2][1] - r.box[0][1]
    return !(median > 0 && h > 0 && h < median * MIN_DIGIT_HEIGHT)
  })
}

export function extractFlightData(input: OcrResult[] | string): ExtractedFlightData {
  // String input → use text extraction
  if (typeof input === "string") {
    return extractFromText(input)
  }

  // Empty input
  if (input.length === 0) {
    return { confidence: 0 }
  }

  input = dropDashReads(input)
  if (input.length === 0) {
    return { confidence: 0 }
  }

  // Two layouts are understood — the MCDU voyage report and the EFB time
  // summary — plus a plain-text fallback. Run them and keep the best read
  // rather than guessing the source up front: a cropped screenshot can look
  // like either, and `validateTimes` already scores a nonsense parse near zero.
  const candidates = [
    extractFromTimeSummary(input),
    extractFromLayout(input),
    extractFromColumns(input),
    extractFromText(input.map((r) => r.text).join("\n")),
  ]

  return candidates.reduce((best, current) =>
    current.confidence > best.confidence ? current : best
  )
}

/**
 * The times a read was UNSURE of — those in a check that `validateTimes`
 * failed (an out-of-order pair, a taxi or a flight of implausible length, a
 * block the screen's own figure disagrees with). The form marks these rows
 * "From photo · check" (Muse audit, Dec 2026): a low-confidence field looked
 * exactly like a sure one, and the score behind it was only ever logged.
 */
export function unsureTimes(data: ExtractedFlightData): Array<"outTime" | "offTime" | "onTime" | "inTime"> {
  const flagged = new Set<"outTime" | "offTime" | "onTime" | "inTime">()
  const order = (["outTime", "offTime", "onTime", "inTime"] as const).filter((k) => isValidTime(data[k]))
  for (let i = 1; i < order.length; i++) {
    const prev = toMinutes(data[order[i - 1]]!)
    let curr = toMinutes(data[order[i]]!)
    if (curr < prev) curr += 1440
    if (curr <= prev) {
      flagged.add(order[i - 1])
      flagged.add(order[i])
    }
  }
  const pair = (a: "outTime" | "offTime" | "onTime" | "inTime", b: typeof a, ok: (min: number) => boolean) => {
    if (isValidTime(data[a]) && isValidTime(data[b]) && !ok(getDuration(data[a]!, data[b]!))) {
      flagged.add(a)
      flagged.add(b)
    }
  }
  pair("outTime", "inTime", (m) => m > 0 && m <= 1200)
  pair("offTime", "onTime", (m) => m > 0 && m <= 1140)
  pair("outTime", "offTime", (m) => m >= 3 && m <= 120)
  pair("onTime", "inTime", (m) => m >= 2 && m <= 60)
  if (isValidTime(data.blockTime) && isValidTime(data.outTime) && isValidTime(data.inTime)) {
    if (Math.abs(getDuration(data.outTime!, data.inTime!) - toMinutes(data.blockTime!)) > 2) {
      flagged.add("outTime")
      flagged.add("inTime")
    }
  }
  if (isValidTime(data.flightTime) && isValidTime(data.offTime) && isValidTime(data.onTime)) {
    if (Math.abs(getDuration(data.offTime!, data.onTime!) - toMinutes(data.flightTime!)) > 2) {
      flagged.add("offTime")
      flagged.add("onTime")
    }
  }
  return order.filter((k) => flagged.has(k))
}

/** How many of OUT / OFF / ON / IN a read found. */
export function timesRead(data: ExtractedFlightData): number {
  return (["outTime", "offTime", "onTime", "inTime"] as const).filter((k) => isValidTime(data[k])).length
}

/**
 * Validate extracted data (for debugging)
 */
export function validateExtractedData(data: ExtractedFlightData): {
  score: number
  issues: string[]
} {
  const issues: string[] = []
  const { outTime, offTime, onTime, inTime } = data

  // Check sequence
  const times = [
    { name: "OUT", val: outTime },
    { name: "OFF", val: offTime },
    { name: "ON", val: onTime },
    { name: "IN", val: inTime },
  ].filter((t) => isValidTime(t.val))

  for (let i = 1; i < times.length; i++) {
    const prev = toMinutes(times[i - 1].val!)
    let curr = toMinutes(times[i].val!)
    if (curr < prev) curr += 1440
    if (curr <= prev) {
      issues.push(`${times[i].name} should be after ${times[i - 1].name}`)
    }
  }

  return { score: data.confidence, issues }
}

// ============================================
// Where each time was read (the photo check)
// ============================================

export type OooiReadField = "outTime" | "offTime" | "onTime" | "inTime"

/** A region of the image the engine read, in its pixels (the photo at `OCR_MAX_SIDE`). */
export interface ReadRegion {
  x: number
  y: number
  w: number
  h: number
}

/** Each field's label as the time summary (a row) and the MCDU report (a token) write it. */
const FIELD_LABELS: Record<OooiReadField, { row: RegExp; token: string[] }> = {
  outTime: { row: /OFF\s*-?\s*BLOCK/, token: ["OUT"] },
  offTime: { row: /TAKE\s*-?\s*OFF/, token: ["OFF", "0FF"] },
  onTime: { row: /LANDING/, token: ["ON", "0N"] },
  inTime: { row: /ON\s*-?\s*BLOCK/, token: ["IN"] },
}

interface Hit extends ReadRegion {
  cx: number
  cy: number
}

/** Every place `value` ("04:55") appears: a four-digit slot or a clock, each cut out of its line's box. */
function hitsOf(results: OcrResult[], value: string): Hit[] {
  const out: Hit[] = []
  for (const r of results) {
    const text = r.text
    if (!text.trim()) continue
    const x0 = Math.min(r.box[0][0], r.box[3][0])
    const x1 = Math.max(r.box[1][0], r.box[2][0])
    const y0 = Math.min(r.box[0][1], r.box[1][1])
    const y1 = Math.max(r.box[2][1], r.box[3][1])
    const len = text.length || 1
    for (const m of text.matchAll(/\S+/g)) {
      const token = m[0]
      // "0455", "O455", or a clock inside a cell ("27 Jul 04:55").
      const clock = token.match(/(?<![+\-\d])(\d{1,2}:\d{2})(?!\d)/)
      const read = clock ? formatTime(clock[1].padStart(5, "0")) : /^[\dOoQIilLSsB]{4}$/.test(token) ? formatTime(token) : undefined
      if (read !== value) continue
      const a = x0 + (m.index! / len) * (x1 - x0)
      const b = x0 + ((m.index! + token.length) / len) * (x1 - x0)
      out.push({ x: a, y: y0, w: b - a, h: y1 - y0, cx: (a + b) / 2, cy: (y0 + y1) / 2 })
    }
  }
  return out
}

/**
 * Where on the photo each of OUT / OFF / ON / IN was read, so the check
 * before the times go in can mark them (the owner, 22 Dec 2026: "the photo
 * will be shown along with where and what was OCRed"). A value found once is
 * that place; found more than once (a planned time equal to the actual, a
 * block equal to a time), the one its LABEL points to — on the time summary
 * the rightmost on the label's row (the ACTUAL column), on the MCDU report
 * the nearest below its label — and never one already given to another time.
 * A field it cannot place is left out: the check still lists it.
 */
export function locateReadTimes(input: OcrResult[], data: ExtractedFlightData): Partial<Record<OooiReadField, ReadRegion>> {
  const results = input.filter((r) => r.text && r.box?.length === 4)
  const tokens = placeTokens(results)
  const used: Hit[] = []
  const out: Partial<Record<OooiReadField, ReadRegion>> = {}
  for (const field of ["outTime", "offTime", "onTime", "inTime"] as const) {
    const value = data[field]
    if (!value) continue
    const hits = hitsOf(results, value).filter((h) => !used.some((u) => Math.abs(u.cx - h.cx) < 1 && Math.abs(u.cy - h.cy) < 1))
    if (hits.length === 0) continue
    let pick = hits[0]
    if (hits.length > 1) {
      const labels = FIELD_LABELS[field]
      const row = results.find((r) => labels.row.test(r.text.toUpperCase()))
      if (row) {
        const y = getBoxMidY(row.box)
        const h = getBoxHeight(row.box) || 1
        const onRow = hits.filter((t) => Math.abs(t.cy - y) < h)
        if (onRow.length) pick = onRow.reduce((a, b) => (b.cx > a.cx ? b : a))
      } else {
        const label = tokens.find((t) => labels.token.includes(t.text))
        if (label) {
          const below = hits.filter((t) => t.cy > label.y)
          const pool = below.length ? below : hits
          pick = pool.reduce((a, b) => (b.cy - label.y + Math.abs(b.cx - label.x) < a.cy - label.y + Math.abs(a.cx - label.x) ? b : a))
        }
      }
    }
    used.push(pick)
    out[field] = { x: pick.x, y: pick.y, w: pick.w, h: pick.h }
  }
  return out
}
