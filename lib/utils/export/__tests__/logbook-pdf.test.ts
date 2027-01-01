import { describe, expect, it } from "vitest"
import { extractText, getDocumentProxy } from "unpdf"
import { clipText, pdfText, textWidth } from "../pdf"
import { logbookPages, logbookPdf, type LogbookPdfInput } from "../logbook-pdf"
import type { FlightLog } from "@/types/entities/flight.types"

const flight = (o: Partial<FlightLog>): FlightLog =>
  ({
    id: Math.random().toString(), date: "2026-12-01", entryType: "flight", isSimulator: false, flightNumber: "TR602", aircraftReg: "9V-NCA", aircraftType: "A20N",
    departureIcao: "WSSS", arrivalIcao: "WIII", outTime: "02:05", offTime: "02:15", onTime: "03:55", inTime: "04:00", blockTime: "01:55", flightTime: "01:40",
    nightTime: "00:30", picTime: "00:00", sicTime: "01:55", picusTime: "00:00", dualTime: "00:00", instructorTime: "00:00", multiPilotTime: "00:00", soloTime: "00:00",
    ifrTime: "01:55", dayTakeoffs: 1, dayLandings: 1, nightTakeoffs: 0, nightLandings: 0, picName: "Müller, Zoë", remarks: "", ...o,
  }) as FlightLog

const input = (flights: FlightLog[], o: Partial<LogbookPdfInput> = {}): LogbookPdfInput => ({
  flights, before: [], authority: "CAAS", pilot: { name: "Tan Wei Ming", licence: "S1234" }, typeOf: (f) => f.aircraftType ?? "", today: "2026-12-24", ...o,
})
const read = async (i: LogbookPdfInput) => {
  const { bytes } = await logbookPdf(i)
  return (await extractText(await getDocumentProxy(bytes), { mergePages: false })).text.map((t) => t.replace(/\s+/g, " "))
}
const days = (n: number) => Array.from({ length: n }, (_, i) => flight({ id: `f${i}`, date: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10), flightNumber: `TR${100 + i}` }))

describe("the logbook as a PDF a reader opens", () => {
  it("has the totals first, then the entries oldest first with the totals carried", async () => {
    const [front, one, two] = await read(input(days(40)))
    expect(front).toContain("Tan Wei Ming")
    expect(front).toContain("Licence S1234")
    expect(front).toMatch(/Block 76:40 76:40/)
    expect(front).toContain("40 entries, 1 Oct 26 to 9 Nov 26")
    expect(one.indexOf("TR100")).toBeLessThan(one.indexOf("TR101"))
    expect(one).toContain("Müller, Zoë")
    // 40 at 1:55: what page one came to is what page two brings forward.
    const first = /This page ([\d:]+)/.exec(one)![1]
    expect(/Total to date ([\d:]+)/.exec(one)![1]).toBe(first)
    expect(/Brought forward ([\d:]+)/.exec(two)![1]).toBe(first)
    expect(/Total to date ([\d:]+)/.exec(two)![1]).toBe("76:40")
  })
  it("brings forward the hours from before this logbook, and before the part printed", async () => {
    const before = [{ id: "b", type: "A320", until: "", hours: { block: 60000, sicTime: 60000 }, counts: { dayLandings: 300 } }]
    const [front, page] = await read(input(days(40), { before, from: "2026-11-01" }))
    expect(front).toContain("Of it, before this logbook")
    expect(front).toContain("1076:40")
    expect(front).toContain("9 entries, 1 Nov 26 to 9 Nov 26")
    expect(page).toContain("Page 1 of 1")
    // 1000:00 and the 31 of October at 1:55.
    expect(/Brought forward ([\d:]+)/.exec(page)![1]).toBe("1059:25")
    expect(/Total to date ([\d:]+)/.exec(page)![1]).toBe("1076:40")
    expect(page).not.toContain("TR100")
  })
  it("leaves out what is not an entry: rostered, binned, positioning, a day to come", () => {
    const rows = [flight({}), flight({ outTime: "", inTime: "", blockTime: "00:00" }), flight({ deletedAt: 1 }), flight({ entryType: "positioning" }), flight({ date: "2027-01-02" })]
    expect(logbookPages(input(rows)).entries).toBe(1)
    // A total with no times is one, as it is in the CSV.
    expect(logbookPages(input([...rows, flight({ outTime: "", inTime: "", blockTime: "01:30" })])).entries).toBe(2)
  })
  it("has only the hour columns this book holds, named by its rules", async () => {
    const [, caas] = await read(input([flight({})]))
    expect(caas).toContain("P2")
    expect(caas).not.toContain("P1")
    expect(caas).not.toContain("Solo")
    const [, faa] = await read(input([flight({ picTime: "01:55", sicTime: "00:00" })], { authority: "FAA" }))
    expect(faa).toContain("PIC")
    expect(faa).not.toContain("SIC")
  })
  it("draws a signature from its strokes, and says Signed where it has none", async () => {
    const strokes = [{ points: [{ x: 0, y: 1 }, { x: 0.5, y: 0 }, { x: 1, y: 1 }] }]
    const drawn = logbookPages(input([flight({ signature: { strokes, capturedAt: 1, aspectRatio: 2 } as never })])).pages[1]
    expect(drawn.ops.filter((o) => o.includes("1 J 1 j"))).toHaveLength(1)
    expect((await read(input([flight({ signature: { strokes: [], capturedAt: 1 } as never })])))[1]).toMatch(/Signed.*Signed/)
  })
  it("marks a signature over figures changed since, and says what the mark is", async () => {
    const signature = (outTime: string) => ({ strokes: [], capturedAt: 1, certified: { outTime, inTime: "04:00" } }) as never
    expect((await read(input([flight({ signature: signature("02:05") })])))[1]).not.toContain("Changed after")
    expect((await read(input([flight({ signature: signature("01:05") })])))[1]).toContain("* Changed after it was signed")
  })
  it("is a book of one page with nothing logged", async () => {
    const pages = await read(input([]))
    expect(pages).toHaveLength(1)
    expect(pages[0]).toContain("No entries")
  })
})

describe("text on the page", () => {
  it("keeps what the built-in fonts have, and never writes a broken character", () => {
    expect(pdfText("Zoë – “ok”")).toBe("Zo\xeb \x96 \x93ok\x94")
    expect(pdfText("Nguyễn Đức")).toBe("Nguyen ?uc")
    expect(pdfText("陈")).toBe("?")
  })
  it("measures and cuts to a width", () => {
    expect(textWidth("00", 10)).toBeCloseTo(11.12)
    expect(clipText("A long remark about weather", 40, 7)).toMatch(/…$/)
    expect(textWidth(clipText("A long remark about weather", 40, 7), 7)).toBeLessThanOrEqual(40)
  })
})
