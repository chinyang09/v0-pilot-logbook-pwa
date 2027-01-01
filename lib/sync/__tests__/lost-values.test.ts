import { expect, it } from "vitest"
import { lostValues, type ConflictRow } from "../lost-values"

const row = (field: string, kept: unknown, lost: unknown, more: Partial<ConflictRow> = {}): ConflictRow => ({ id: `${field}-${more.at ?? 1}`, collection: "flights", recordId: "f1", field, kept, lost, at: 1, ...more })
const of = (rows: ConflictRow[], record: Record<string, unknown> = {}) => lostValues(rows, (_c, id) => (id === "f1" ? { id, ...record } : undefined))

it("a time typed on both devices, and the figures that followed from it left out", () => {
  const got = of([row("outTime", "11:54", "11:53"), row("blockTime", "04:10", "04:11"), row("scheduleReportAt", 2, 1)], { outTime: "11:54" })
  expect(got).toMatchObject([{ field: "outTime", kept: "11:54", lost: "11:53", ids: ["outTime-1"], use: { outTime: "11:53" }, undo: { outTime: "11:54" } }])
})

it("nothing once the value has moved on, the record is gone, or both said the same", () => {
  expect(of([row("outTime", "11:54", "11:53")], { outTime: "11:55" })).toEqual([])
  expect(of([row("outTime", "11:54", "11:53")], { outTime: "11:54", deletedAt: 5 })).toEqual([])
  expect(of([row("outTime", "11:54", "11:53", { recordId: "gone" })])).toEqual([])
  expect(of([row("approaches", [], null)], { approaches: [] })).toEqual([])
})

it("a pilot's note keeps both sides in the merge, so is never asked about", () => {
  expect(lostValues([row("procedures", "a\nb", "a", { collection: "briefingNotes" })], () => ({ procedures: "a\nb" }))).toEqual([])
})

it("a captain goes back with their own card, or with none", () => {
  const record = { picName: "Tan", picId: "t" }
  expect(of([row("picName", "Tan", "Wong"), row("picId", "t", "w")], record)[0].use).toEqual({ picName: "Wong", picId: "w" })
  expect(of([row("picName", "Tan", "Wong")], record)[0]).toMatchObject({ use: { picName: "Wong", picId: "" }, undo: record })
})

it("PF and the role are one thing to weigh, whichever came first", () => {
  const got = of([row("pilotRole", "PICUS", "SIC"), row("pilotFlying", true, false)], { pilotFlying: true, pilotRole: "PICUS" })
  expect(got.map((v) => [v.field, v.use])).toEqual([["pilotFlying", { pilotFlying: false, pilotRole: "SIC" }]])
})

it("fought over twice, the newest is asked about and settles both", () => {
  expect(of([row("remarks", "a", "b"), row("remarks", "c", "a", { at: 9 })], { remarks: "c" })).toMatchObject([{ lost: "a", ids: ["remarks-9", "remarks-1"] }])
})
