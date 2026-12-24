import { describe, expect, it } from "vitest"
import { autoFillGaps } from "../auto-fill-gaps"
import { DEFAULT_AUTO_FILL_PREFERENCES } from "@/types/db/stores.types"
import type { FlightLog } from "@/types/entities/flight.types"

const f = (id: string, over: Partial<FlightLog> = {}) =>
  ({ id, date: "2026-12-23", entryType: "flight", departureIcao: "WSSS", arrivalIcao: "ZGHA", outTime: "11:09", offTime: "11:41", onTime: "15:51", inTime: "15:59", blockTime: "04:50", ifrTime: "00:00", crossCountryTime: "04:50", multiPilotTime: "04:50", manualOverrides: {}, ...over }) as FlightLog
const off = DEFAULT_AUTO_FILL_PREFERENCES

describe("autoFillGaps", () => {
  it("counts the flights blank beside ones that are filled, at the block, with the switch off", () => {
    const [gap, ...rest] = autoFillGaps([f("a", { ifrTime: "04:50" }), f("b"), f("c")], off)
    expect(rest).toEqual([])
    expect(gap).toMatchObject({ key: "ifr", filled: 1, sealed: 0, fills: [{ id: "b", value: "04:50" }, { id: "c", value: "04:50" }] })
  })
  it("says nothing of a category the pilot has never kept, until its switch is on", () => {
    expect(autoFillGaps([f("a"), f("b")], off)).toEqual([])
    expect(autoFillGaps([f("a"), f("b")], { ...off, ifr: true })[0].fills).toHaveLength(2)
  })
  it("leaves the signed, the locked, the pinned, the binned, the unflown and what is not flying", () => {
    const gaps = autoFillGaps(
      [
        f("held", { ifrTime: "04:50" }),
        f("signed", { signature: {} as never }),
        f("locked", { isLocked: true }),
        f("pinned", { manualOverrides: { ifrTime: true } }),
        f("binned", { deletedAt: 1 }),
        f("ahead", { outTime: "", inTime: "" }),
        f("carried", { entryType: "positioning" }),
        f("sim", { entryType: "simulator", isSimulator: true }),
        f("open"),
      ],
      off,
    )
    expect(gaps[0]).toMatchObject({ sealed: 2, fills: [{ id: "open", value: "04:50" }] })
  })
  it("does not call a return to the same airport a cross-country gap", () => {
    const xc = autoFillGaps([f("a"), f("ramp", { arrivalIcao: "WSSS", crossCountryTime: "00:00" })], off).find((g) => g.key === "xc")
    expect(xc).toBeUndefined()
  })
})
