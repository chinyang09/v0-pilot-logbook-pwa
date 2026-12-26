import { describe, expect, it } from "vitest"
import { backupName, makeBackup, planRestore, readBackup, restoreAdds, type Rows } from "../backup"

const flight = (id: string, o = {}) => ({ id, date: "2026-12-23", flightNumber: "TR124", departureIcao: "WSSS", arrivalIcao: "ZGHA", outTime: "11:09", scheduledOut: "10:15", picId: "p1", deletedAt: null, serverSeq: 9, userId: "u", syncStatus: "synced", updatedAt: 5, ...o })
const rows = (o: Rows = {}): Rows => ({
  settings: [{ id: "settings", display_timeFormat: "24h", logging_airline: "TR" }],
  aircraft: [{ id: "a1", registration: "9V-NCA" }],
  personnel: [{ id: "me", name: "Self Pilot", crewId: "00012", isMe: true }, { id: "p1", name: "Kao", crewId: "77" }],
  flights: [flight("f1", { signature: { strokes: [[1, 2]] } }), flight("gone", { deletedAt: 3, flightNumber: "TR9" })],
  scheduleEntries: [{ id: "duty:2026-12-25:LOFF", date: "2026-12-25", dutyCode: "LOFF" }],
  briefingNotes: [{ id: "note:route:WSSS-ZGHA", scope: "route", ref: "WSSS-ZGHA", procedures: { sid: { plan: "", sector: "02: 6A" }, star: { plan: "", sector: "36R: 1X" } }, notes: "" }],
  ...o,
})
const file = (r = rows()) => readBackup(JSON.stringify(makeBackup(r, { madeAt: Date.UTC(2026, 11, 26), schema: 13, callsign: "OOOI" })))

describe("a backup", () => {
  it("holds what the pilot put in, less the Bin and the sync's bookkeeping", () => {
    const f = file()
    expect(f.data.flights).toHaveLength(1)
    expect(f.data.flights![0]).toMatchObject({ id: "f1", signature: { strokes: [[1, 2]] } })
    for (const k of ["serverSeq", "userId", "syncStatus"]) expect(f.data.flights![0]).not.toHaveProperty(k)
    expect(backupName(f.madeAt)).toBe("oooi-backup-2026-12-26.json")
  })
  it("refuses a file cut short, one that is something else, one from a newer app", () => {
    const text = JSON.stringify(makeBackup(rows(), { madeAt: 1, schema: 13 }))
    expect(() => readBackup(text.slice(0, -40))).toThrow(/damaged/)
    expect(() => readBackup('{"a":1}')).toThrow(/not an OOOI backup/)
    expect(() => readBackup(text.replace('"version":1', '"version":2'))).toThrow(/newer/)
  })
})

describe("putting it back", () => {
  it("onto an empty account: everything", () => {
    const p = planRestore(file(), {})
    expect(restoreAdds(p)).toBe("1 flight, 2 crew cards, 1 aircraft, 1 roster day, 1 note, your settings")
    expect(p.add.personnel!.find((x) => x.id === "me")!.isMe).toBe(true)
  })
  it("onto the logbook it was made from: nothing", () => {
    const p = planRestore(file(), rows())
    expect(restoreAdds(p)).toBe("")
    expect(p).toMatchObject({ add: {}, patch: [], differ: 0, binned: 0 })
  })
  it("never over a flight changed since, never out of the Bin", () => {
    expect(planRestore(file(), rows({ flights: [flight("f1", { remarks: "mine" })] }))).toMatchObject({ add: {}, differ: 1, binned: 0 })
    expect(planRestore(file(), rows({ flights: [flight("f1", { deletedAt: 8 })] }))).toMatchObject({ add: {}, differ: 0, binned: 1 })
  })
  it("the same flight and captain under other ids are not added twice, and what is added points at the ones here", () => {
    const was = rows({ flights: [flight("f1"), flight("f2", { flightNumber: "TR125", outTime: "17:07" })] })
    const p = planRestore(file(was), { flights: [flight("new1", { picId: "k9" })], personnel: [{ id: "k9", name: "KAO W F", crewId: "077" }, { id: "i", name: "Me", crewId: "12", isMe: true }], aircraft: [{ id: "x", registration: "9VNCA" }] })
    expect(p.add.flights!.map((f) => [f.id, f.picId])).toEqual([["f2", "k9"]])
    expect(p.add.personnel).toBeUndefined()
    expect(p.add.aircraft).toBeUndefined()
  })
  it("one card stays the pilot's own", () => {
    const p = planRestore(file(), { personnel: [{ id: "i", name: "Other", crewId: "5", isMe: true }] })
    expect(p.add.personnel!.every((x) => !x.isMe)).toBe(true)
  })
  it("a roster day that says something else by now is left", () => {
    expect(planRestore(file(), { scheduleEntries: [{ id: "duty:2026-12-25:SBYC", date: "2026-12-25", dutyCode: "SBYC" }] }).add.scheduleEntries).toBeUndefined()
  })
  it("an emptied note gets its words back, one rewritten keeps the new ones; a setting made here stands", () => {
    const p = planRestore(file(), rows({
      settings: [{ id: "settings", display_timeFormat: "12h" }],
      briefingNotes: [{ id: "note:route:WSSS-ZGHA", scope: "route", ref: "WSSS-ZGHA", procedures: { sid: { plan: "", sector: "" }, star: { plan: "", sector: "36R: 2X" } }, notes: "" }],
    }))
    expect(p.patch).toEqual([
      { collection: "settings", id: "settings", fields: { logging_airline: "TR" } },
      { collection: "briefingNotes", id: "note:route:WSSS-ZGHA", fields: { procedures: { sid: { plan: "", sector: "02: 6A" }, star: { plan: "", sector: "36R: 2X" } } } },
    ])
  })
})
