/**
 * The NOTAM register: a flag follows what a NOTAM SAYS through a re-issue and
 * new dates; "new" is what a briefing brought that no earlier one did; what
 * the pilot has not flagged stays available, folded away.
 */

import { describe, it, expect } from "vitest"
import { expiredRecords, groupNotams, notamCounts, readByMs, registerChanges, registerRecordOf, statusOf, NOTAM_KEEP_AFTER_MS } from "../notams"
import { notamKey } from "../parse"
import { notamRecordId } from "../ids"
import type { Notam } from "../types"
import type { NotamRecord } from "@/types/entities/briefing.types"

const notam = (id: string, location: string, text: string, extra: Partial<Notam> = {}): Notam => ({
  key: notamKey(location, text),
  id,
  location,
  locationName: location,
  section: "Destination Airport",
  category: "AIRPORT",
  fromMs: Date.UTC(2026, 10, 1),
  toMs: Date.UTC(2026, 11, 31),
  toText: "31-DEC-26 2359",
  schedule: "",
  limits: "",
  text,
  duplicate: false,
  ...extra,
})

const NOW = Date.UTC(2026, 10, 22, 12)

function applyCreates(changes: ReturnType<typeof registerChanges>): Map<string, NotamRecord> {
  return new Map(changes.create.map((c) => [c.id, { ...c, createdAt: NOW } as NotamRecord]))
}

describe("an import into the register", () => {
  const s2 = notam("1A3350/26", "WSSS", "TWY S2 CLSD")
  const w9 = notam("1A3351/26", "WSSS", "TWY W9 CLSD")

  it("creates a record for each NOTAM never seen, once however many copies the bulletin carries", () => {
    const dupe = notam("1A9999/26", "WSSS", "TWY S2 CLSD")
    const c = registerChanges([s2, w9, dupe], new Map(), "brief:438:2026-11-22:WSSS", NOW)
    expect(c.create.map((r) => r.notamId)).toEqual(["1A3350/26", "1A3351/26"])
    expect(c.create.every((r) => !r.flagged && r.firstBriefingId === "brief:438:2026-11-22:WSSS")).toBe(true)
    expect(c.update).toEqual([])
  })

  it("keeps the flag through a re-issue under a new number and new dates, and writes only what moved", () => {
    const reg = applyCreates(registerChanges([s2], new Map(), "brief:a", NOW))
    reg.get(notamRecordId(s2.key))!.flagged = true
    const reissued = notam("1A4100/26", "WSSS", "TWY S2 CLSD", { toMs: Date.UTC(2027, 0, 31), toText: "31-JAN-27 2359" })
    const c = registerChanges([reissued], reg, "brief:b", NOW + 3_600_000)
    expect(c.create).toEqual([])
    expect(c.update).toEqual([{ id: notamRecordId(s2.key), patch: { notamId: "1A4100/26", toMs: Date.UTC(2027, 0, 31), toText: "31-JAN-27 2359" } }])
    expect(c.update[0].patch).not.toHaveProperty("flagged")
    expect(statusOf(reissued, reg, "brief:b")).toBe("flagged")
  })

  it("never purges a NOTAM the bulletin carries — a re-issue after its last issue lapsed keeps its record", () => {
    const reg = applyCreates(registerChanges([s2, w9], new Map(), "brief:a", NOW))
    const lapsed = NOW - NOTAM_KEEP_AFTER_MS - 86_400_000
    for (const r of reg.values()) r.toMs = lapsed
    // S2 is issued again with the same words; W9 is not in the new bulletin.
    const again = notam("1A5000/26", "WSSS", "TWY S2 CLSD", { toMs: NOW + 30 * 86_400_000 })
    const c = registerChanges([again], reg, "brief:b", NOW)
    expect(c.purge).toEqual([notamRecordId(w9.key)])
    expect(c.update.map((u) => u.id)).toEqual([notamRecordId(s2.key)])
  })

  it("writes nothing when the same briefing is opened again", () => {
    const reg = applyCreates(registerChanges([s2, w9], new Map(), "brief:a", NOW))
    expect(registerChanges([s2, w9], reg, "brief:a", NOW + 60_000)).toEqual({ create: [], update: [], purge: [] })
  })
})

describe("a briefing's NOTAMs", () => {
  const a = notam("1", "WBGG", "D-ATIS LIVE OPR TRIAL")
  const b = notam("2", "WBGG", "TWY C CLSD")
  const c = notam("3", "WBGG", "CRANE 120FT")
  const reg = applyCreates(registerChanges([a, b], new Map(), "brief:first", NOW))
  reg.get(notamRecordId(a.key))!.flagged = true

  it("are flagged, new (first came with THIS briefing, or never imported) or known", () => {
    expect(statusOf(a, reg, "brief:later")).toBe("flagged")
    expect(statusOf(b, reg, "brief:later")).toBe("known")
    expect(statusOf(b, reg, "brief:first")).toBe("new")
    expect(statusOf(c, reg, "brief:later")).toBe("new")
  })

  it("group by location, a NOTAM's copies folded into one with every number", () => {
    const copy = notam("4", "WBGG", "D-ATIS LIVE OPR TRIAL")
    const groups = groupNotams([a, b, c, copy], reg, "brief:later")
    expect(groups).toHaveLength(1)
    expect(groups[0].flagged.map((v) => v.ids)).toEqual([["1", "4"]])
    expect(groups[0].fresh.map((v) => v.notam.id)).toEqual(["3"])
    expect(groups[0].known.map((v) => v.notam.id)).toEqual(["2"])
    expect(notamCounts(groups)).toEqual({ flagged: 1, new: 1, known: 1, total: 3 })
  })

  it("leave the register a week after their validity ends — a PERM one never", () => {
    const old = { ...reg.get(notamRecordId(b.key))!, toMs: NOW - NOTAM_KEEP_AFTER_MS - 1 }
    const perm = { ...reg.get(notamRecordId(a.key))!, toMs: null }
    expect(expiredRecords([old, perm], NOW).map((r) => r.id)).toEqual([old.id])
  })
})

describe("flagging a NOTAM the register does not hold", () => {
  it("builds its record from the NOTAM as the briefing has it, unflagged, first seen there", () => {
    const n = notam("1A7000/26", "WBKK", "RWY 02 CLSD")
    const r = registerRecordOf(n, "brief:x", NOW)
    expect(r.id).toBe(notamRecordId(n.key))
    expect(r).toMatchObject({ key: n.key, notamId: "1A7000/26", location: "WBKK", flagged: false, firstBriefingId: "brief:x", firstSeenAt: NOW })
    // Once held with the flag on, it reads flagged on that briefing and any other.
    const reg = new Map([[r.id, { ...r, flagged: true, createdAt: NOW } as NotamRecord]])
    expect(statusOf(n, reg, "brief:x")).toBe("flagged")
    expect(statusOf(n, reg, "brief:y")).toBe("flagged")
  })
})

describe("an older package read again (TR553 of 25 Nov, to prepare TR537 of 27 Dec)", () => {
  const DAY = 86_400_000
  const nov = Date.UTC(2026, 10, 25)
  const dec = Date.UTC(2026, 11, 25)
  const twy = notam("1A3350/26", "WSSS", "TWY S2 CLSD", { toMs: nov + 5 * DAY })
  const extended = { ...twy, id: "1A4900/26", toMs: dec + 90 * DAY }

  it("puts back neither the number nor the dates a later one brought", () => {
    const reg = applyCreates(registerChanges([extended], new Map(), "brief:a", dec - DAY, dec - DAY))
    expect(registerChanges([twy], reg, "brief:553:2026-11-25:VVTS", dec, nov)).toEqual({ create: [], update: [], purge: [] })
    // The next real one still moves it, and what it brings is dated by itself.
    expect(registerChanges([{ ...extended, toMs: dec + 200 * DAY }], reg, "brief:b", dec, dec).update).toHaveLength(1)
    expect(registerChanges([twy], new Map(), "brief:553:2026-11-25:VVTS", dec, nov).create[0]).toMatchObject({ firstSeenAt: dec, lastSeenAt: nov })
  })

  it("is not NEW again where it was read for the flight it came with, and is where it came in only now", () => {
    const id = "brief:553:2026-11-25:VVTS"
    const borrowed = readByMs({ date: "2026-11-25", data: { flight: { date: "2026-12-27" } } })
    const read = applyCreates(registerChanges([twy], new Map(), id, nov, nov))
    expect(statusOf(twy, read, id)).toBe("new")
    expect(statusOf(twy, read, id, borrowed)).toBe("known")
    expect(statusOf(twy, applyCreates(registerChanges([twy], new Map(), id, dec, nov)), id, borrowed)).toBe("new")
    expect(readByMs({ date: "2026-11-25", data: { flight: { date: "2026-11-25" } } })).toBeNull()
  })
})
