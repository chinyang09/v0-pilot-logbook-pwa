import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"
import { parseTafCache } from "../parse"
import {
  briefStations,
  briefWindow,
  categoryOf,
  hazardLine,
  hazardsOf,
  metarConditions,
  parseTaf,
  periodTag,
  readConditions,
  stationWindows,
  metarReadings,
  freezingOver,
  windAt,
} from "../brief"

const xml = readFileSync(path.join(__dirname, "fixtures", "tafs.sample.xml"), "utf8")
const tafs = parseTafCache(xml)
const parsed = (id: string) => parseTaf(tafs[id].raw, tafs[id].issued)
const at = (iso: string) => Date.parse(iso)

describe("reading a TAF into periods", () => {
  it("WSSS: base, BECMG, TEMPO, BECMG — each on its own times", () => {
    const t = parsed("WSSS")
    expect(t.station).toBe("WSSS")
    expect(t.periods.map((p) => p.kind)).toEqual(["base", "BECMG", "TEMPO", "BECMG"])
    expect(t.from).toBe(at("2026-11-18T12:00Z"))
    expect(t.to).toBe(at("2026-11-19T18:00Z"))
    const tempo = t.periods[2]
    expect(tempo.from).toBe(at("2026-11-19T05:00Z"))
    expect(tempo.to).toBe(at("2026-11-19T08:00Z"))
    expect(tempo.text).toBe("TEMPO 1905/1908 3000 TSRA FEW012CB BKN015")
    // A BECMG runs on to the next FM or the end: what a later one restates is `broughtBy`'s.
    expect(t.periods[1].from).toBe(at("2026-11-19T04:00Z"))
    expect(t.periods[1].to).toBe(t.to)
    expect(t.periods[1].doneAt).toBe(at("2026-11-19T06:00Z"))
  })

  it("a change group keeps what it does not restate", () => {
    const tempo = parsed("WSSS").periods[2]
    // The BECMG before it brought 18010KT; the TEMPO states no wind.
    expect(tempo.conditions.windKt).toBe(10)
    expect(tempo.conditions.visM).toBe(3000)
    expect(categoryOf(tempo.conditions)).toBe("IFR")
  })

  it("a PROB TEMPO is one indicator", () => {
    const t = parseTaf("TAF XXXX 181100Z 1812/1918 9999 FEW020 PROB30 TEMPO 1814/1818 0800 FG", at("2026-11-18T11:00Z"))
    expect(t.periods.map((p) => p.kind)).toEqual(["base", "PROB"])
    expect(t.periods[1]).toMatchObject({ prob: 30, tempo: true })
  })

  it("FM groups run to the next FM, and a day before the issue's is next month", () => {
    const t = parseTaf("TAF KXXX 302330Z 0100/0206 18010KT P6SM SKC FM011500 27015G28KT 3SM -RA OVC008", at("2026-11-30T23:30Z"))
    expect(t.from).toBe(at("2026-12-01T00:00Z"))
    expect(t.periods[0].to).toBe(at("2026-12-01T15:00Z"))
    expect(t.periods[1].from).toBe(at("2026-12-01T15:00Z"))
    expect(t.periods[1].to).toBe(at("2026-12-02T06:00Z"))
    expect(categoryOf(t.periods[1].conditions)).toBe("IFR")
    expect(hazardsOf(t.periods[1].conditions)).toEqual(["G28KT"])
  })
})

/* Measured on every TAF in force on 25 Dec 2026 (2,754): a hazard still in force
   was missed on 101 of them, and one already gone was named on 162. */
describe("what each line still brings", () => {
  const over = (raw: string, from: string, to: string) => {
    const t = parseTaf(raw, at("2026-12-25T05:00Z"))
    return briefWindow(t, at(from), at(to))
  }
  const FOG = "TAF VIDP 250500Z 2506/2612 27004KT 0400 FG VV001 BECMG 2508/2510 6000 HZ NSC BECMG 2512/2514 33008KT"

  it("what a BECMG has cleared is gone once the change is complete, and not before", () => {
    expect(over(FOG, "2026-12-25T09:00Z", "2026-12-25T11:00Z").hazards).toContain("FG")
    const after = over(FOG, "2026-12-25T10:00Z", "2026-12-25T12:00Z")
    expect(after).toMatchObject({ hazards: [], flagged: [] })
    // The base still gives the wind, so its line still counts.
    expect(after.touching).toEqual([0, 1])
    // Once the wind is restated too, nothing of it is left.
    expect(over(FOG, "2026-12-25T15:00Z", "2026-12-25T17:00Z").touching).toEqual([1, 2])
  })

  it("a storm stays through a later change of wind alone", () => {
    const t = "TAF WIII 250500Z 2506/2612 18005KT 9999 SCT020 BECMG 2508/2509 3000 TSRA BKN015CB BECMG 2512/2513 27015KT"
    expect(over(t, "2026-12-25T18:00Z", "2026-12-25T20:00Z")).toMatchObject({ hazards: ["TS", "CB"], flagged: [1], worst: "IFR" })
  })

  it("visibility restated past a kilometre ends the fog, without NSW", () => {
    const t = "TAF ZGGG 250500Z 2506/2612 00000KT 0800 FG BECMG 2508/2509 5000"
    expect(over(t, "2026-12-25T10:00Z", "2026-12-25T12:00Z").hazards).toEqual([])
  })

  it("INTER (Australia) is a change of its own, never part of the line before it", () => {
    const t = "TAF YSSY 250515Z 2506/2612 20035G45KT 6000 RA SCT010 FM260300 04018KT CAVOK INTER 2508/2512 4000 TSRA BKN014CB PROB30 INTER 2603/2609 2000 +TSRA"
    const p = parseTaf(t, at("2026-12-25T05:15Z"))
    expect(p.periods.map(periodTag)).toEqual(["", "FM", "INTER", "PROB30 INTER"])
    expect(p.periods[1].stated).toMatchObject({ cavok: true, visM: 9999, weather: [] })
    expect(hazardLine(over(t, "2026-12-25T09:00Z", "2026-12-25T11:00Z").hazards)).toBe("G45KT · INTER TS CB")
    expect(over(t, "2026-12-26T09:00Z", "2026-12-26T11:00Z").hazards).toEqual([])
  })

  it("remarks are kept and read for nothing", () => {
    const p = parseTaf("TAF CYYZ 250500Z 2506/2612 24010KT P6SM SKC RMK NXT FCST BY 251200Z", at("2026-12-25T05:00Z"))
    expect(p.periods).toHaveLength(1)
    expect(p.periods[0].text).toContain("RMK NXT FCST BY 251200Z")
    expect(hazardsOf(p.periods[0].stated)).toEqual([])
  })

  it("weather is read in pairs: thunder with snow is no duststorm", () => {
    expect(hazardsOf(readConditions(["+TSSN"]))).toEqual(["TS", "SN", "+TSSN"])
    expect(hazardsOf(readConditions(["-RAPL"]))).toEqual(["PL"])
  })
})

describe("conditions", () => {
  it("reads visibility in statute miles, whole and fractional", () => {
    expect(readConditions(["1", "1/2SM"]).visM).toBe(2414)
    expect(readConditions(["P6SM"]).visM).toBe(9999)
  })

  it("CAVOK is clear, and NSW / NSC clear what they name", () => {
    expect(categoryOf(readConditions(["CAVOK"]))).toBe("VFR")
    expect(readConditions(["NSW"]).weather).toEqual([])
    // No cloud, in the report's own word — the airport tile says it (the owner: a blank corner reassured nobody).
    expect(metarConditions("METAR WSSS 181430Z 36006KT 9999 NSC 26/25 Q1013")).toMatchObject({ clouds: [], noCloud: "NSC" })
    expect(metarConditions("METAR VTBS 181430Z 18006KT 9999 NCD 30/22 Q1009").noCloud).toBe("NCD")
    expect(metarConditions("METAR KSEA 181430Z 18006KT 10SM CLR 10/02 A3001").noCloud).toBe("CLR")
    expect(metarConditions("METAR WSSS 181430Z 36006KT 9999 FEW016 26/25 Q1013").noCloud).toBeUndefined()
  })

  it("names the hazards a briefing would, most serious first", () => {
    expect(hazardsOf(readConditions(["32015G25KT", "-TSRA", "FEW020CB"]))).toEqual(["TS", "CB", "G25KT"])
    expect(hazardsOf(readConditions(["0300", "FG", "VV001"]))).toEqual(["FG", "Vis 300m", "Ceiling 100ft"])
    expect(hazardsOf(readConditions(["9999", "FEW020"]))).toEqual([])
  })

  it("a METAR's trend and remarks are not what it observed", () => {
    const c = metarConditions("METAR WSSS 181430Z 36006KT 9999 FEW016 FEW020CB BKN150 26/25 Q1013 TEMPO 2000 TSRA")
    expect(c.visM).toBe(9999)
    expect(c.weather).toBeUndefined()
    expect(hazardsOf(c)).toEqual(["CB"])
    expect(categoryOf(c)).toBe("VFR")
  })
})

describe("a flight's window at an airport", () => {
  it("VTCC: an arrival inside the evening TEMPO is told about the thunderstorm", () => {
    const b = briefWindow(parsed("VTCC"), at("2026-11-18T19:00Z"), at("2026-11-18T21:00Z"))
    expect(b.touching).toEqual([0, 2])
    expect(b.hazards).toEqual(["TEMPO TS", "TEMPO CB"])
  })

  it("WSSS: a departure before the TEMPO sees VFR and nothing to note", () => {
    const b = briefWindow(parsed("WSSS"), at("2026-11-19T01:00Z"), at("2026-11-19T03:00Z"))
    expect(b.worst).toBe("VFR")
    expect(b.hazards).toEqual([])
  })

  it("WSSS: one inside it sees IFR, TS and CB, marked TEMPO", () => {
    const b = briefWindow(parsed("WSSS"), at("2026-11-19T05:30Z"), at("2026-11-19T07:30Z"))
    expect(b.worst).toBe("IFR")
    expect(b.hazards).toEqual(["TEMPO TS", "TEMPO CB"])
  })

  it("puts each airport's time ± one hour, in the order flown", () => {
    const w = stationWindows([
      { label: "TR490", departureIcao: "WSSS", arrivalIcao: "VTCC", departMs: at("2026-11-18T02:00Z"), arriveMs: at("2026-11-18T04:30Z") },
    ])
    expect(w.map((x) => [x.station, x.role, new Date(x.fromMs).toISOString().slice(11, 16)])).toEqual([
      ["WSSS", "dep", "01:00"],
      ["VTCC", "arr", "03:30"],
    ])
  })
})

describe("each airport of a duty, briefed", () => {
  const windows = stationWindows([
    { label: "TR490", departureIcao: "WSSS", arrivalIcao: "VTCC", departMs: at("2026-11-18T17:00Z"), arriveMs: at("2026-11-18T19:30Z") },
  ])
  const answer = {
    metar: { WSSS: { raw: "METAR WSSS 181430Z 36006KT 9999 FEW016 FEW020CB BKN150 26/25 Q1013 NOSIG", at: at("2026-11-18T14:30Z"), category: "VFR" } },
    taf: { VTCC: { raw: tafs.VTCC.raw, issued: tafs.VTCC.issued } },
  }

  it("lights the TAF periods the arrival falls in, and names what they bring", () => {
    const [sin, bkk] = briefStations(["WSSS", "VTCC"], windows, answer)
    expect(bkk.touchedBy.get(2)?.map((w) => w.label)).toEqual(["TR490"])
    expect(bkk.hazards).toEqual(["TEMPO TS", "TEMPO CB"])
    // No TAF for WSSS here: what the duty meets there is the METAR's.
    expect(sin.taf).toBeNull()
    expect(sin.worst).toBe("VFR")
    expect(sin.hazards).toEqual(["CB"])
  })

  it("a station the source has nothing for keeps its times, with nothing read", () => {
    const [sin] = briefStations(["WSSS"], windows, null)
    expect(sin.windows).toHaveLength(1)
    expect(sin.metar).toBeNull()
    expect(sin.worst).toBeNull()
  })
})

describe("hazards as a line", () => {
  it("groups each tag's hazards under it", async () => {
    const { hazardLine } = await import("../brief")
    expect(hazardLine(["CB", "TEMPO TS", "TEMPO CB", "PROB30 FG"])).toBe("CB · TEMPO TS CB · PROB30 FG")
  })
})

describe("metarReadings", () => {
  it("reads temperature, dew point and QNH off the body, not the trend", () => {
    expect(metarReadings("METAR WSSS 181430Z 36006KT 9999 FEW020 28/24 Q1009 TEMPO TSRA")).toEqual({ tempC: 28, dewC: 24, qnhHpa: 1009 })
    expect(metarReadings("METAR KSEA 181453Z 18010KT 10SM OVC020 M02/M05 A2992 RMK AO2")).toEqual({ tempC: -2, dewC: -5, qnhHpa: 1013 })
    expect(metarReadings("METAR XXXX 181430Z 36006KT 9999")).toEqual({ tempC: null, dewC: null, qnhHpa: null })
  })
})

describe("the TAF's temperatures", () => {
  // Xi'an on 29 Dec 2026, TR135 off at 1755Z.
  const raw = "TAF ZLXY 290303Z 2906/3006 06003MPS 3000 HZ NSC TX06/2907Z TNM06/2923Z BECMG 2914/2915 1200 BR"
  const taf = parseTaf(raw, at("2026-12-29T03:03Z"))
  const over = (h: string, t = taf) => freezingOver(t, at(`2026-12-${h}Z`) - 3_600_000, at(`2026-12-${h}Z`) + 3_600_000)

  it("are kept in what is shown, and read with their times", () => {
    expect(taf.periods.map((p) => p.text).join(" ")).toBe(raw)
    expect(taf.temps).toEqual([{ c: 6, at: at("2026-12-29T07:00Z") }, { c: -6, at: at("2026-12-29T23:00Z") }])
    expect(taf.periods[0].conditions).toMatchObject({ visM: 3000, weather: ["HZ"] })
  })

  it("say it freezes only while it does", () => {
    expect(over("29T17:55")).toEqual({ c: -6, at: at("2026-12-29T23:00Z") })
    expect(over("29T10:00")).toBeNull()
    expect(over("30T05:59")).toBeNull()
    expect(over("29T17:55", parseTaf("TAF WSSS 290500Z 2906/3012 02008KT 9999 FEW015", at("2026-12-29T05:00Z")))).toBeNull()
    expect(over("29T20:00", parseTaf("TAF XXXX 290500Z 2906/3012 02008KT 9999 FEW015 TX04/2907Z TN01/2923Z", at("2026-12-29T05:00Z")))).toBeNull()
  })

  it("and with the METAR, where the TAF's high is already past (TR135's, issued at 0902Z)", () => {
    const later = parseTaf("TAF ZLXY 290902Z 2912/3012 06003MPS 4000 HZ NSC TX07/3007Z TNM06/2923Z", at("2026-12-29T09:02Z"))
    const [from, to] = [at("2026-12-29T16:55Z"), at("2026-12-29T18:55Z")]
    const now = (c: number, h = "13:00") => ({ c, at: at(`2026-12-29T${h}Z`) })
    expect(freezingOver(later, from, to)).toBeNull()
    expect(freezingOver(later, from, to, now(-1))).toEqual({ c: -6, at: at("2026-12-29T23:00Z") })
    expect(freezingOver(later, from, to, now(12))).toBeNull()
    // A TAF with no temperatures: the METAR's own, while it is near.
    const none = parseTaf("TAF ZGHA 291100Z 2912/3012 36004MPS 9999 NSC", at("2026-12-29T11:00Z"))
    expect(freezingOver(none, from, to, now(-1, "16:00"))).toEqual({ c: -1, at: at("2026-12-29T16:00Z") })
    expect(freezingOver(none, from, to, now(-1, "09:00"))).toBeNull()
  })
})

describe("the wind forecast for an instant", () => {
  // Hong Kong's of 30 Dec 2026, over TR982's arrival the next day.
  const taf = parseTaf("TAF VHHH 300800Z 3009/3115 31010KT 7000 FEW020 TEMPO 3009/3010 4000 HZ BECMG 3009/3011 09010KT TEMPO 3100/3109 05025G35KT 4000 BR -RA BECMG 3103/3105 32010KT BECMG 3113/3115 02010KT", Date.UTC(2026, 11, 30, 8))
  const at = (d: number, h: number, m = 0) => windAt(taf, Date.UTC(2026, 11, d, h, m))
  it("is what prevails, the last change to it", () => {
    expect(at(30, 20)).toEqual({ dir: 90, kt: 10 })
    expect(at(31, 8)).toEqual({ dir: 320, kt: 10 })
    expect(at(31, 12, 35)).toEqual({ dir: 320, kt: 10 })
    expect(at(31, 14)).toEqual({ dir: 20, kt: 10 })
  })
  it("and nothing past its end", () => {
    expect(at(31, 18)).toBeNull()
  })
})
