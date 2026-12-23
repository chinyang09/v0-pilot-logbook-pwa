/**
 * NOTAM and INTAM words as a reader wants them — the printer's line breaks
 * joined, the writer's kept — off the REAL TR438 package, and the keywords
 * marked.
 */

import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"
import { parseBriefing } from "../parse"
import { highlightSpans, notamBody, notamTitle, reflowLines, splitItem } from "../notam-text"

const load = (name: string) => parseBriefing(JSON.parse(readFileSync(path.join(__dirname, "fixtures", `${name}.pages.json`), "utf8")))
const b = load("tr438-wsss-wbgg")
const tr125 = load("tr125-zgha-wsss")
const at = (id: string, location = "") => tr125.notams.items.find((n) => n.id === id && (!location || n.location === location))!
const notam = (id: string) => b.notams.items.find((n) => n.id === id)!

describe("reflowing a NOTAM", () => {
  it("joins the printer's lines into the writer's items", () => {
    const body = notamBody(notam("SX171/26"))
    expect(body.map((x) => x.kind)).toEqual(["item", "item", "item", "item"])
    expect(body[0].text).toBe(
      "- THIS AIRAC AIP SUPPLEMENT IS TO INFORM AIRCRAFT OPERATORS AND PILOTS THAT RUNWAY 02R/20L WILL BE CLOSED FOR ALL AIRCRAFT OPERATIONS FROM 01 OCTOBER 2026, 0000UTC TO 14 APRIL 2027, 2359UTC.",
    )
  })

  it("does not repeat the number, the aerodrome, the VALIDITY line or the title", () => {
    const text = notamBody(notam("SX171/26")).map((x) => x.text).join(" ")
    expect(text).not.toMatch(/SX0171|VALIDITY|WSSS\/SINGAPORE|FULL CLOSURE/)
    expect(notamTitle(notam("SX171/26"))).toBe("FULL CLOSURE OF RWY 02R/20L")
  })

  it("leaves nothing to expand when the title is all of it", () => {
    expect(notamBody(notam("1A3350/26"))).toEqual([])
    expect(notamTitle(notam("1A3350/26"))).toBe("TWY S2 CLSD")
  })

  it("keeps numbered and lettered items, and puts a lone number on its line", () => {
    const body = notamBody(notam("SX172/26"))
    expect(body[0]).toEqual({ kind: "item", text: "2 STEEL AND FRANGIBLE FRAMES" })
    expect(body[1].text).toMatch(/^2\.1 TWO STEEL FRAMES .* MOUNTED ON TOP WILL BE ERECTED/)
    const sx173 = notamBody(notam("SX173/26")).map((x) => x.text)
    expect(sx173).toContain('A) TWY CLSD MARKINGS (YELLOW "X") ARE PAINTED AT ALL ENTRANCES TO THE CLSD RET W3.')
    expect(sx173.filter((t) => /^[A-D]\) /.test(t))).toHaveLength(8)
  })

  it("ends a labelled line at its own end, before the heading under it", () => {
    const sx168 = notamBody(notam("SX168/26")).map((x) => x.text)
    expect(sx168).toContain("PERIOD: FROM 01 OCTOBER 2026, 1101 UTC TO 26 NOVEMBER 2026, 1100 UTC")
  })

  it("keeps rules and labelled lines apart", () => {
    const sx120 = notamBody(notam("SX120/25"))
    expect(sx120.some((x) => x.kind === "rule")).toBe(true)
    const sx174 = notamBody(notam("SX174/26")).map((x) => x.text)
    expect(sx174).toContain("ELEV: 4.74M (15.55FT)")
  })

  it("reads an INTAM the same way", () => {
    const tail = b.intams.find((i) => /TAIL STRIKE/.test(i.title))!
    const blocks = reflowLines(tail.body.split("\n"))
    expect(blocks[0]).toEqual({ kind: "para", text: "A RECENT AIRBUS LANDING IN SINGAPORE RESULTED IN A TAIL STRIKE. CREW ARE TO REVIEW ON THE GROUND CLEARANCE LIMITS FOR THE AIRCRAFT:" })
    expect(blocks[1]).toEqual({ kind: "item", text: "1.THE A321NEO HAS A LOWER MARGIN FOR PITCH COMPARED TO THE A320CEO/NEO." })
  })
})

describe("a NOTAM's title", () => {
  it("is the whole sentence, not the printer's first line of it", () => {
    expect(notamTitle(at("1A3829/26"))).toBe("TWY W BTN TWY W5 SOUTHBOUND AND TWY P, INCLUDING JUNCTION OF TWY W/TWY W5 NORTHBOUND/TWY Q CLSD DUE WIP")
    expect(notamBody(at("1A3829/26"))).toEqual([])
    // Wrapped twice: "… JUNCTIONS OF TWY W/TWY" / "V5" / "AND TWY W/TWY W5 …".
    expect(notamTitle(at("1A3809/26"))).toBe("TWY W BTN TWY W5 NB AND TWY V6, INCLUDING JUNCTIONS OF TWY W/TWY V5 AND TWY W/TWY W5 SB CLSD DUE WIP.")
    expect(notamBody(at("1A3809/26"))).toEqual([])
  })

  it("keeps its U/S when the printer put it alone on the next line", () => {
    expect(notamTitle(at("1G5537/26"))).toBe("DUE TO GUTANG NDB 'W' 388KHZ LIMITED TO USE,FLW SID PROCEDURE U/S:")
    expect(notamTitle(at("1G4436/26"))).toMatch(/FLW APPROACH PROCEDURE U\/S:$/)
  })

  it("never takes a facility for the aerodrome's own line", () => {
    // "DVOR/DME …" and "TAKE-OFF." read as "WSSS/SINGAPORE" and were dropped.
    expect(notamTitle(at("1A5181/26"))).toMatch(/^DVOR\/DME VKB 112\.3MHZ CH70X U\/S/)
    expect(notamTitle(at("1G5542/26"))).toBe("RWY18L/36R AND RWY18R/36L NOT AVBL FOR HUD LOW VISIBILITY TAKE-OFF.")
    expect(notamTitle(notam("1A937/26"))).toMatch(/^DVOR\/DME 03 AND NDB 03 DATA UNUSABLE\. DO NOT USE/)
  })

  it("is a long paragraph's first sentence, the rest under it", () => {
    const trid = at("1A5991/26")
    expect(notamTitle(trid)).toBe("TRID (TRAJECTORY-REVISED INFORMATION DELIVERY) INFORMATION SERVICE TRIAL PROVIDED WITHIN SHANGHAI FIR.")
    expect(notamBody(trid)[0].text).toMatch(/^APPLICABLE TO ACARS-EQUIPPED AIRCRAFT ONLY\./)
  })

  it("stands apart from a supplement's text", () => {
    expect(notamTitle(at("SX1/26"))).toBe("SUSPENSION OF PHNOM PENH INTL AP (VDPP) IAP CHARTS")
    expect(notamTitle(at("SX29/26"))).toBe("HONG KONG INTL AP PAVED AREAS ADJ TO THE CENTRE RWY (RWY 07C/25C)")
  })
})

describe("nothing a NOTAM says is lost", () => {
  it.each(["tr438-wsss-wbgg", "tr439-wbgg-wsss", "tr552-wsss-vvts", "tr125-zgha-wsss"])("%s: every word is in the title or the body", (name) => {
    for (const n of load(name).notams.items) {
      const shown = new Map<string, number>()
      for (const w of [notamTitle(n), ...notamBody(n).map((x) => x.text)].join(" ").split(/\s+/)) shown.set(w, (shown.get(w) ?? 0) + 1)
      const lines = n.text.split("\n").filter((l) => !/^-+$/.test(l) && !/^VALIDITY\s*:/.test(l))
      // Under a number line, the header: "AIP SUPPLEMENT" and the aerodrome's own line.
      const text = /^[A-Z]{1,2}\d+\/\d{2}\b/.test(lines[0]) ? lines.slice(1).filter((l, i) => !(i < 2 && /^[A-Z]{4}\s*[/-]\s*[A-Z]/.test(l))) : lines
      const lost = text
        .map((l) => l.replace(/^[A-Z][A-Z ]+ (AP|AIRPORT|INTL)\s+-\s+(?=\S)/, ""))
        .join(" ")
        .split(/\s+/)
        .filter((w) => {
          const c = shown.get(w) ?? 0
          shown.set(w, c - 1)
          return w && c <= 0
        })
      expect([n.location, n.id, lost]).toEqual([n.location, n.id, []])
    }
  })
})

describe("items", () => {
  it("splits the marker from its words, spaced or not", () => {
    expect(splitItem("1)ADJ RWY NON-OPR")).toEqual({ marker: "1)", text: "ADJ RWY NON-OPR" })
    expect(splitItem("A)BTN 1800 - 2130 UTC.")).toEqual({ marker: "A)", text: "BTN 1800 - 2130 UTC." })
    expect(splitItem("1.THE A321NEO")).toEqual({ marker: "1.", text: "THE A321NEO" })
    expect(splitItem("2.1 TWO STEEL FRAMES")).toEqual({ marker: "2.1", text: "TWO STEEL FRAMES" })
    expect(splitItem("- RWY 35L:")).toEqual({ marker: "-", text: "RWY 35L:" })
  })
  it("does not open one on a number the sentence runs into", () => {
    expect(notamBody(at("SX65/25")).some((x) => /^40 M FM/.test(x.text))).toBe(false)
  })
})

describe("keywords", () => {
  it("marks a single-letter taxiway, a lettered ILS and a runway printed against its word", () => {
    const marked = (t: string) => highlightSpans(t).filter((s) => s.tone === "facility").map((s) => s.text)
    expect(marked("TWY W BTN TWY W5 SOUTHBOUND AND TWY P, INCLUDING JUNCTION OF TWY W/TWY Q")).toEqual(["TWY W", "TWY W5", "TWY P", "TWY W", "TWY Q"])
    expect(marked("RWY18L/36R AND RWY04 ILS Z U/S")).toEqual(["RWY18L/36R", "RWY04", "ILS Z"])
    expect(marked("DUE TO TWY A PORTION")).toEqual(["TWY"])
  })
  it("marks facilities with their designators and the words that close them", () => {
    expect(highlightSpans("TWY N2 BEHIND ACFT STAND 504 CLSD.")).toEqual([
      { text: "TWY N2", tone: "facility" },
      { text: " BEHIND " },
      { text: "ACFT STAND 504", tone: "facility" },
      { text: " " },
      { text: "CLSD", tone: "status" },
      { text: "." },
    ])
    const spans = highlightSpans("RWY 02R/20L IS NOT AVBL FOR CIV USE. ILS U/S")
    expect(spans.filter((s) => s.tone).map((s) => [s.text, s.tone])).toEqual([
      ["RWY 02R/20L", "facility"],
      ["NOT AVBL", "status"],
      ["ILS", "facility"],
      ["U/S", "status"],
    ])
  })

  it("leaves a word that only contains a keyword alone", () => {
    expect(highlightSpans("RETAINED STANDARD").every((s) => !s.tone)).toBe(true)
  })
})
