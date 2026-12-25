/** One leg either side of midnight UTC — 0800 in Singapore — in two reports read together. */
import { describe, expect, it } from "vitest";
import { crossHydrate } from "../cross-hydrate";

const row = (over: object) => ({ departureIata: "SIN", arrivalIata: "PEN", aircraftType: "320", aircraftReg: "9V-TNG", picName: "", remarks: "", ...over });
const logbook = (...sectors: object[]) => ({ sectors: sectors.map((s) => row(s)) }) as never;
const schedule = (...sectors: object[]) => ({ operations: sectors.map((s) => ({ kind: "create", sector: row({ aircraftType: "32N", crew: [], ...s }) })) }) as never;

describe("crossHydrate across midnight UTC", () => {
  it("off blocks at 0756 for 0800, on a schedule printed before it: one flight", () => {
    const out = crossHydrate(logbook({ date: "2026-12-26", outTime: "23:56", inTime: "01:20" }), schedule({ date: "2026-12-27", flightNumber: "TR424", scheduledOut: "00:00", scheduledIn: "01:25" }));
    expect(out.sectors).toHaveLength(1);
    expect(out.sectors[0]).toMatchObject({ flightNumber: "TR424", scheduledOut: "00:00", date: "2026-12-26" });
  });
  it("takes the leg of its own date first, and never one hours away", () => {
    const out = crossHydrate(
      logbook({ date: "2026-12-26", outTime: "23:56", inTime: "01:20" }),
      schedule({ date: "2026-12-27", flightNumber: "TR424", scheduledOut: "00:00" }, { date: "2026-12-26", flightNumber: "TR498", scheduledOut: "23:50" }),
    );
    expect(out.sectors.map((s) => s.flightNumber).sort()).toEqual(["TR424", "TR498"]);
    expect(out.unmatchedSchedule.map((s) => s.flightNumber)).toEqual(["TR424"]);
    expect(crossHydrate(logbook({ date: "2026-12-26", outTime: "20:10" }), schedule({ date: "2026-12-27", flightNumber: "TR424", scheduledOut: "00:00" })).sectors).toHaveLength(2);
  });
});
