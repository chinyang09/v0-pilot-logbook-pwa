/**
 * The logbook as pages to print, sign and hand over (Dec 2026) — for a licence
 * renewal, an interview, and to have on paper at all. The CSV is for a
 * spreadsheet; an examiner wants a book.
 *
 * | | |
 * |---|---|
 * | the first page | the totals carried to date: what the time was flown as, the conditions, takeoffs and landings, each type, and PIC under supervision by whether it is signed |
 * | the entries | oldest first, UTC, each hour column named as the pilot's logbook rules name it, only the columns this logbook has ever used |
 * | every page's foot | this page, brought forward, total to date — so any page can be checked against the one before |
 * | the signature | drawn from the strokes the captain made, on the line it certifies |
 *
 * The figures are the STORED ones, added up as the Experience page adds them
 * (`entrySum`), hours from before this logbook brought forward on the first
 * page. Printed for part of the book, what came before that part is brought
 * forward too. A positioning sector is not a logbook entry and is left out.
 * PURE, but for the compression.
 */

import { pilotRemarks } from "@/lib/utils/remarks"
import type { FlightLog } from "@/types/entities/flight.types"
import { formatDay } from "@/lib/utils/date"
import { getEntryType } from "@/lib/utils/entry-type"
import { addSum, emptySum, entrySum, experienceOf, landingsOf, type BroughtForward, type HourField, type Sum } from "@/lib/utils/experience"
import { isChangedSinceSigned } from "@/lib/utils/signed-figures"
import { sortFlights } from "@/lib/utils/flight-sort"
import { TIME_CATEGORIES, categoryLabel, timeCategory, type LogbookAuthority } from "@/lib/utils/logbook-rules"
import { PdfPage, clipText, textWidth, twoLines, writePdf } from "./pdf"
import { ICAO_CODES, type AirportCodes } from "@/lib/airports/airport-codes"

const W = 842
const H = 595
const M = 24
const TOP = 46
const HEAD = 24
const ROW = 14.5
const FOOT_ROW = 13
/** Three totals, then the pilot's own signature line. */
const FOOT = FOOT_ROW * 3 + 30
const ROWS = Math.floor((H - M - TOP - HEAD - FOOT) / ROW)

export interface LogbookPdfInput {
  flights: readonly FlightLog[]
  before: readonly BroughtForward[]
  authority: LogbookAuthority
  /** The pilot, as their crew card has them. */
  pilot: { name: string; licence?: string }
  typeOf: (f: FlightLog) => string
  /** Airports as the pilot reads them; ICAO unless told. */
  codes?: AirportCodes
  /** The UTC day it is printed on; entries after it are not in the book yet. */
  today: string
  /** Print only from this day; what came before is brought forward. */
  from?: string
}

const hours = (min: number) => (min > 0 ? `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, "0")}` : "")
const count = (v: number) => (v > 0 ? String(v) : "")
const shortDay = (ymd: string) => formatDay(ymd, { weekday: false })

interface Column {
  head: string
  /** A second line above the heads of a pair: "Takeoffs". */
  group?: string
  width: number
  align?: "right" | "center"
  cell: (f: FlightLog, sum: Sum) => string
  total?: (s: Sum) => string
}

/** The hour categories this book has ever held time in, in the rules' order. */
function usedCategories(all: Sum) {
  return TIME_CATEGORIES.filter((c) => all.hours[c.field as HourField] > 0)
}

function columnsFor(all: Sum, authority: LogbookAuthority, typeOf: (f: FlightLog) => string, codes: AirportCodes): Column[] {
  const sim = (f: FlightLog) => getEntryType(f) === "simulator"
  const cats = usedCategories(all)
  const hour = (head: string, field: HourField, width: number, group?: string): Column => ({ head, group, width, align: "right", cell: (_, s) => hours(s.hours[field]), total: (s) => hours(s.hours[field]) })
  const catWidth = Math.min(30, 260 / Math.max(1, cats.length))
  const fixed: Column[] = [
    { head: "Date", width: 42, cell: (f) => shortDay(f.date) },
    { head: "Flight", width: 34, cell: (f) => (sim(f) ? f.simSessionCode || "Simulator" : (f.flightNumber ?? "")) },
    { head: "Dep", group: "Departure", width: 26, cell: (f) => codes.short(f.departureIcao, f.departureIata) },
    { head: "Out", group: "", width: 24, cell: (f) => f.outTime ?? "" },
    { head: "Arr", group: "Arrival", width: 26, cell: (f) => codes.short(f.arrivalIcao, f.arrivalIata) },
    { head: "In", group: "", width: 24, cell: (f) => f.inTime ?? "" },
    { head: "Aircraft", width: 41, cell: (f) => f.aircraftReg ?? "" },
    { head: "Type", width: 26, cell: (f) => typeOf(f) || f.aircraftType || "" },
    hour("Block", "block", 32),
    ...cats.map((c) => hour(categoryLabel(c, authority).label, c.field as HourField, catWidth)),
    ...(all.hours.sim > 0 ? [hour("Sim", "sim", 26)] : []),
    ...(
      [
        ["Day", "Takeoffs", "dayTakeoffs"],
        ["Ngt", "", "nightTakeoffs"],
        ["Day", "Landings", "dayLandings"],
        ["Ngt", "", "nightLandings"],
      ] as const
    ).map(([head, group, key]): Column => ({ head, group, width: key === "nightLandings" ? 21 : 18, align: "right", cell: (_, s) => count(s.counts[key]), total: (s) => count(s.counts[key]) })),
  ]
  const left = W - 2 * M - fixed.reduce((w, c) => w + c.width, 0)
  const signed = 46
  const name = Math.min(96, Math.max(48, (left - signed) * 0.55))
  return [
    ...fixed,
    { head: "PIC", width: name, cell: (f) => f.picName ?? "" },
    { head: "Signed", width: signed, cell: () => "" },
    { head: "Remarks", width: left - signed - name, cell: (f) => pilotRemarks(f.remarks) },
  ]
}

/** The strokes as they were made, inside a box, keeping their shape. */
function drawSignature(page: PdfPage, f: FlightLog, x: number, y: number, w: number, h: number): void {
  const s = f.signature
  if (!s) return
  const strokes = (Array.isArray(s.strokes) ? s.strokes : []).map((k) => (Array.isArray(k?.points) ? k.points : [])).filter((p) => p.length > 0)
  if (strokes.length === 0) {
    page.text("Signed", x + 1, y + h - 2, { size: 6 })
    return
  }
  const ratio = s.aspectRatio && Number.isFinite(s.aspectRatio) && s.aspectRatio > 0 ? s.aspectRatio : 3
  const width = Math.min(w, h * ratio)
  const height = Math.min(h, width / ratio)
  const top = y + (h - height) / 2
  for (const points of strokes) {
    // A stroke is stored point by point as the finger moved; on a line 14pt high every one is not seen.
    const step = Math.max(1, Math.floor(points.length / 40))
    page.stroke(points.filter((_, i) => i % step === 0 || i === points.length - 1).map((p) => ({ x: x + p.x * width, y: top + p.y * height })), 0.5)
  }
}

function heading(page: PdfPage, pilot: LogbookPdfInput["pilot"], right: string): void {
  page.text("Pilot Logbook", M, 32, { size: 11, bold: true })
  page.text([pilot.name, pilot.licence ? `Licence ${pilot.licence}` : ""].filter(Boolean).join("  ·  "), M + 84, 32, { size: 9 })
  page.text(right, W - M, 32, { size: 8, grey: 0.35, align: "right" })
}

/** Two figures a row, the way the Experience page has them. */
function block(page: PdfPage, title: string, x: number, y: number, width: number, heads: string[], rows: string[][]): number {
  const col = 62
  page.text(title, x, y, { size: 9, bold: true })
  heads.forEach((h, i) => page.text(h, x + width - (heads.length - 1 - i) * col, y, { size: 7, grey: 0.35, align: "right" }))
  page.line(x, y + 4, x + width, y + 4, 0.6)
  rows.forEach((r, k) => {
    const at = y + 16 + k * 13
    page.text(clipText(r[0], width - heads.length * col, 8.5), x, at, { size: 8.5 })
    r.slice(1).forEach((v, i) => page.text(v || "–", x + width - (heads.length - 1 - i) * col, at, { size: 8.5, align: "right" }))
    page.line(x, at + 4, x + width, at + 4, 0.25, 0.75)
  })
  return y + 16 + rows.length * 13 + 14
}

function summaryPage(input: LogbookPdfInput, sofar: readonly FlightLog[], range: string): PdfPage {
  const { authority, today, before, typeOf } = input
  const e = experienceOf(sofar, before, today, typeOf)
  const page = new PdfPage(W, H)
  heading(page, input.pilot, `To ${shortDay(today)}`)
  page.line(M, 40, W - M, 40, 0.8)

  const mid = W / 2 + 12
  const width = W / 2 - M - 12
  const of = (field: HourField) => [hours(e.period.hours[field]), hours(e.total.hours[field])]
  const both = ["12 months", "Total"]

  let y = 62
  y = block(page, "Total Time", M, y, width, both, [
    ["Block", ...of("block")],
    ...(e.before.hours.block > 0 ? [["Of it, before this logbook", "", hours(e.before.hours.block)]] : []),
    ["Sectors", count(e.period.counts.sectors), count(e.total.counts.sectors)],
    ...(e.total.hours.sim > 0 ? [["Simulator", ...of("sim")]] : []),
  ])
  const rowsOf = (kind: "function" | "condition") => usedCategories(e.total).filter((c) => c.kind === kind).map((c) => [categoryLabel(c, authority).label, ...of(c.field as HourField)])
  const functions = rowsOf("function")
  // CAAS enters certified PIC U/S in the P1 column (Appendix B, Case B), as the Experience page says it.
  if (authority === "CAAS" && e.supervised.certified > 0) functions.push(["P1 with signed PIC U/S", "", hours(e.total.hours.picTime + e.supervised.certified)])
  if (functions.length > 0) y = block(page, "Flown As", M, y, width, both, functions)
  const conditions = rowsOf("condition")
  if (conditions.length > 0) y = block(page, "Conditions", M, y, width, both, conditions)
  const picus = e.supervised
  if (picus.certified + picus.unsigned > 0) {
    block(page, categoryLabel(timeCategory("picusTime"), authority).label, M, y, width, ["In this logbook"], [
      ["Signed by the PIC", hours(picus.certified)],
      ["Not signed", hours(picus.unsigned)],
    ])
  }

  let r = 62
  r = block(page, "Takeoffs & Landings", mid, r, width, both, [
    ["Day takeoffs", count(e.period.counts.dayTakeoffs), count(e.total.counts.dayTakeoffs)],
    ["Night takeoffs", count(e.period.counts.nightTakeoffs), count(e.total.counts.nightTakeoffs)],
    ["Day landings", count(e.period.counts.dayLandings), count(e.total.counts.dayLandings)],
    ["Night landings", count(e.period.counts.nightLandings), count(e.total.counts.nightLandings)],
    ...(e.total.counts.autolands > 0 ? [["Autolands", count(e.period.counts.autolands), count(e.total.counts.autolands)]] : []),
  ])
  r = block(page, "Recent", mid, r, width, ["Block", "Landings"], e.recent.map((w) => [`Last ${w.label.toLowerCase()}`, hours(w.block), count(w.landings)]))
  // As many types as there is paper for, the most flown first; the rest together.
  const room = Math.max(1, Math.floor((H - 70 - r - 16) / 13))
  const types = e.types.slice(0, e.types.length > room ? room - 1 : room).map((t) => [t.type, hours(t.periodBlock), hours(t.hours.block), count(landingsOf(t.counts))])
  if (e.types.length > room) {
    const rest = e.types.slice(room - 1)
    types.push([`${rest.length} other types`, hours(rest.reduce((a, t) => a + t.periodBlock, 0)), hours(rest.reduce((a, t) => a + t.hours.block, 0)), count(rest.reduce((a, t) => a + landingsOf(t.counts), 0))])
  }
  if (types.length > 0) block(page, "By Type", mid, r, width, ["12 months", "Total", "Landings"], types)

  page.text(range, M, H - 40, { size: 8 })
  page.text("Dates and times are UTC. Every hour is block time, in hours and minutes.", M, H - 28, { size: 7.5, grey: 0.35 })
  signatureLine(page, H - 34)
  return page
}

function signatureLine(page: PdfPage, y: number): void {
  const x = W - M - 300
  page.text("Pilot's signature", x, y, { size: 7.5, grey: 0.35 })
  page.line(x + 62, y + 1, x + 200, y + 1, 0.4)
  page.text("Date", x + 210, y, { size: 7.5, grey: 0.35 })
  page.line(x + 230, y + 1, x + 300, y + 1, 0.4)
}

/** The pages, ready to write: exported apart from the file for the tests. */
export function logbookPages(input: LogbookPdfInput): { pages: PdfPage[]; entries: number } {
  const { flights, before, authority, today, typeOf, from } = input
  const book = sortFlights(flights.filter((f) => f.deletedAt == null && !!f.date && f.date <= today))
    .reverse()
    .flatMap((f) => {
      const sum = entrySum(f)
      return sum ? [{ f, sum }] : []
    })
  const all = emptySum()
  for (const b of before) addSum(all, b)
  const forward = emptySum()
  for (const b of before) addSum(forward, b)
  for (const { f, sum } of book) {
    addSum(all, sum)
    if (from && f.date < from) addSum(forward, sum)
  }
  const shown = from ? book.filter(({ f }) => f.date >= from) : book
  const range = shown.length > 0 ? `${shown.length} ${shown.length === 1 ? "entry" : "entries"}, ${shortDay(shown[0].f.date)} to ${shortDay(shown[shown.length - 1].f.date)}` : "No entries"
  const pages = [summaryPage(input, book.map((b) => b.f), range)]

  const columns = columnsFor(all, authority, typeOf, input.codes ?? ICAO_CODES)
  const sheets = Math.ceil(shown.length / ROWS)
  for (let p = 0; p < sheets; p++) {
    const rows = shown.slice(p * ROWS, (p + 1) * ROWS)
    const page = new PdfPage(W, H)
    heading(page, input.pilot, `${shortDay(rows[0].f.date)} – ${shortDay(rows[rows.length - 1].f.date)}  ·  Page ${p + 1} of ${sheets}`)

    // Heads, on a grey band; a pair has its name over it.
    page.fill(M, TOP, W - 2 * M, HEAD, 0.93)
    let x = M
    const edges: number[] = []
    for (const c of columns) {
      if (c.group) page.text(c.group, x + 2, TOP + 9, { size: 6, grey: 0.35 })
      const at = c.align === "right" ? x + c.width - (c.head === "Ngt" && c.width > 18 ? 5 : 2) : x + 2
      // A name too long for its column goes over two lines, then smaller.
      const words = c.head.split(/\s+|(?<=-)/)
      const lines = !c.group && words.length > 1 && textWidth(c.head, 6.5, true) > c.width - 3 ? [words[0], words.slice(1).join(" ")] : [c.head]
      lines.forEach((l, i) => {
        const size = Math.min(6.5, (6.5 * (c.width - 3)) / Math.max(1, textWidth(l, 6.5, true)))
        page.text(l, at, TOP + 19 - (lines.length - 1 - i) * 8, { size, bold: true, align: c.align })
      })
      edges.push(x)
      x += c.width
    }

    const sums = emptySum()
    const y0 = TOP + HEAD
    const cells = (values: string[], y: number, bold = false) =>
      columns.forEach((c, i) => {
        if (!values[i]) return
        const room = c.width - 3
        if (c.align === "right") {
          // A figure is never cut: a long one is set smaller.
          page.text(values[i], edges[i] + c.width - (columns[i + 1]?.total || !c.total ? 2 : 5), y, { size: Math.min(7, (7 * room) / Math.max(1, textWidth(values[i], 7, bold))), bold, align: "right" })
          return
        }
        // Words that do not fit go over two smaller lines: a name, a remark.
        if (textWidth(values[i], 7) <= room) page.text(values[i], edges[i] + 2, y, { size: 7 })
        else twoLines(values[i], room, 5.6).forEach((l, k, all) => page.text(l, edges[i] + 2, all.length > 1 ? y - 3.6 + k * 6.2 : y, { size: 5.6 }))
      })
    rows.forEach(({ f, sum }, k) => {
      const y = y0 + k * ROW
      addSum(sums, sum)
      cells(columns.map((c) => c.cell(f, sum)), y + 10)
      const at = columns.findIndex((c) => c.head === "Signed")
      const changed = !!f.signature && isChangedSinceSigned(f)
      drawSignature(page, f, edges[at] + 2, y + 1.5, columns[at].width - (changed ? 10 : 4), ROW - 3)
      if (changed) page.text("*", edges[at] + columns[at].width - 7, y + 11, { size: 9, bold: true })
      page.line(M, y + ROW, W - M, y + ROW, 0.25, 0.78)
    })

    // The foot keeps its place on a short last page.
    const foot = y0 + ROWS * ROW
    const total = emptySum()
    addSum(total, forward)
    addSum(total, sums)
    ;(
      [
        ["This page", sums],
        ["Brought forward", forward],
        ["Total to date", total],
      ] as const
    ).forEach(([label, s], k) => {
      const y = foot + k * FOOT_ROW
      const bold = k === 2
      if (bold) page.fill(M, y, W - 2 * M, FOOT_ROW, 0.93)
      page.text(label, M + 2, y + 9.5, { size: 7, bold })
      cells(columns.map((c) => c.total?.(s) ?? ""), y + 9.5, bold)
    })
    page.line(M, foot, W - M, foot, 0.8)
    // The hours and counts are ruled off from what they belong to.
    const ruled = columns.flatMap((c, i) => (c.total && !columns[i - 1]?.total ? [edges[i]] : !c.total && columns[i - 1]?.total ? [edges[i]] : []))
    for (const e of ruled) page.line(e, TOP, e, foot + 3 * FOOT_ROW, 0.4, 0.5)
    signatureLine(page, H - M)
    if (rows.some(({ f }) => f.signature && isChangedSinceSigned(f))) page.text("* Changed after it was signed", M, H - M, { size: 7.5, grey: 0.35 })
    pages.push(page)
    addSum(forward, sums)
  }
  return { pages, entries: shown.length }
}

export async function logbookPdf(input: LogbookPdfInput): Promise<{ bytes: Uint8Array; entries: number; pages: number }> {
  const { pages, entries } = logbookPages(input)
  return { bytes: await writePdf(pages, `Pilot Logbook${input.pilot.name ? `, ${input.pilot.name}` : ""}`), entries, pages: pages.length }
}

/** `logbook-2026-12-24.pdf` — the day it was printed. */
export const logbookPdfName = (nowMs: number) => `logbook-${new Date(nowMs).toISOString().slice(0, 10)}.pdf`
