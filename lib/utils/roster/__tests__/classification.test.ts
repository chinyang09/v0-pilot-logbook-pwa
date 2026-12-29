/**
 * Tests for the safe-vs-critical change classifier.
 */

import { describe, it, expect } from "vitest";
import { classifyChanges, isSafeChange } from "../classification";
import type { FlightLog } from "../../../../types/entities/flight.types";
import type { FieldDiff } from "../reconciler";

function makeFlight(overrides: Partial<FlightLog> = {}): FlightLog {
  return {
    id: "f-1",
    date: "2026-04-02",
    flightNumber: "TR638",
    aircraftReg: "9V-TNJ",
    aircraftType: "32N",
    departureIcao: "WSSS",
    departureIata: "SIN",
    arrivalIcao: "VTBS",
    arrivalIata: "BKK",
    departureTimezone: 8,
    arrivalTimezone: 7,
    scheduledOut: "03:50",
    scheduledIn: "07:22",
    outTime: "04:49",
    offTime: "",
    onTime: "",
    inTime: "07:22",
    blockTime: "02:33",
    flightTime: "00:00",
    nightTime: "00:00",
    dayTime: "02:33",
    picId: "",
    picName: "",
    sicId: "",
    sicName: "",
    additionalCrew: [],
    pilotFlying: true,
    pilotRole: "SIC",
    picTime: "00:00",
    sicTime: "02:33",
    picusTime: "00:00",
    dualTime: "00:00",
    instructorTime: "00:00",
    dayTakeoffs: 0,
    dayLandings: 0,
    nightTakeoffs: 0,
    nightLandings: 0,
    autolands: 0,
    remarks: "",
    endorsements: "",
    manualOverrides: {},
    ifrTime: "00:00",
    actualInstrumentTime: "00:00",
    simulatedInstrumentTime: "00:00",
    crossCountryTime: "00:00",
    multiPilotTime: "00:00",
    soloTime: "00:00",
    approaches: [],
    holds: 0,
    ipcIcc: false,
    createdAt: 1_700_000_000_000,
    syncStatus: "synced",
    ...overrides,
  };
}

describe("isSafeChange", () => {
  const flight = makeFlight();

  it("treats picName changes as safe", () => {
    expect(
      isSafeChange(
        { field: "picName", from: "Old Name", to: "New Name" },
        flight
      )
    ).toBe(true);
  });

  it("treats company OOOI times as safe — they are the record of record", () => {
    expect(
      isSafeChange(
        { field: "outTime", from: "04:00", to: "04:49" },
        flight
      )
    ).toBe(true);
  });

  it("treats the pilot's own day/night and PF call as critical", () => {
    expect(
      isSafeChange({ field: "pilotFlying", from: "true", to: "false" }, flight)
    ).toBe(false);
    expect(
      isSafeChange({ field: "nightLandings", from: "1", to: "0" }, flight)
    ).toBe(false);
  });

  it("treats critical-field empty→value as safe (enrichment)", () => {
    expect(
      isSafeChange(
        { field: "aircraftReg", from: "", to: "9V-TNJ" },
        flight
      )
    ).toBe(true);
  });

  it("treats truncated→full PIC name as safe", () => {
    expect(
      isSafeChange(
        {
          field: "picName",
          from: "Muhammad Farhan Bin ", // 20 chars truncated
          to: "Muhammad Farhan Bin Abdul Latiff",
        },
        flight
      )
    ).toBe(true);
  });
});

describe("classifyChanges", () => {
  const flight = makeFlight();
  const today = "2026-05-09";

  it("future flight → update_safe regardless of fields", () => {
    const future = makeFlight({ date: "2026-06-01" });
    const changes: FieldDiff[] = [
      { field: "outTime", from: "04:00", to: "04:49" },
    ];
    expect(classifyChanges(future, changes, [], today)).toBe("update_safe");
  });

  it("past flight + only safe fields → update_safe", () => {
    const changes: FieldDiff[] = [
      { field: "picName", from: "Old", to: "New" },
    ];
    expect(classifyChanges(flight, changes, [], today)).toBe("update_safe");
  });

  it("past flight + critical field → update_consult", () => {
    const changes: FieldDiff[] = [
      { field: "nightLandings", from: "1", to: "0" },
    ];
    expect(classifyChanges(flight, changes, [], today)).toBe("update_consult");
  });

  it("past flight + company times only → update_safe", () => {
    const changes: FieldDiff[] = [
      { field: "outTime", from: "04:00", to: "04:49" },
      { field: "blockTime", from: "02:00", to: "02:33" },
    ];
    expect(classifyChanges(flight, changes, [], today)).toBe("update_safe");
  });

  it("past flight + edits → edited_conflict regardless of fields", () => {
    const changes: FieldDiff[] = [
      { field: "picName", from: "Old", to: "New" },
    ];
    expect(
      classifyChanges(flight, changes, ["has_signature"], today)
    ).toBe("edited_conflict");
  });

  it("a report's times into blanks are no conflict with the pilot's remark", () => {
    const blank = makeFlight({ date: "2026-06-01", outTime: "", inTime: "" });
    const times = [
      { field: "outTime", from: "", to: "01:05" },
      { field: "blockTime", from: "00:00", to: "02:10" },
      { field: "date", from: "2026-06-01", to: "2026-05-31" },
    ] as never;
    expect(classifyChanges(blank, times, ["has_remarks"], "2026-08-01")).toBe("update_safe");
    // Over a time that is there, it is asked; on a signed flight, always.
    expect(classifyChanges(makeFlight({ date: "2026-06-01" }), [{ field: "outTime", from: "01:00", to: "01:05" }] as never, ["has_remarks"], "2026-08-01")).toBe("edited_conflict");
    expect(classifyChanges(blank, times, ["has_signature"], "2026-08-01")).toBe("edited_conflict");
  });

  it("past flight + manual-override edit reason → edited_conflict", () => {
    const changes: FieldDiff[] = [
      { field: "outTime", from: "04:00", to: "04:49" },
    ];
    expect(
      classifyChanges(flight, changes, ["has_manual_overrides"], today)
    ).toBe("edited_conflict");
  });
});

describe("a report never closes over the pilot's record unasked", () => {
  const today = "2026-05-09";
  const times: FieldDiff[] = [{ field: "outTime", from: "04:00", to: "04:49" }];

  it("asks before changing a signed or locked flight, whatever its date", () => {
    for (const reason of ["has_signature", "is_locked"] as const) {
      expect(classifyChanges(makeFlight({ date: today }), times, [reason], today)).toBe("edited_conflict");
      expect(classifyChanges(makeFlight({ date: "2026-06-01", outTime: "", inTime: "" }), times, [reason], today)).toBe("edited_conflict");
    }
  });

  it("judges a flight already flown TODAY as flown", () => {
    const flown = makeFlight({ date: today, outTime: "01:00", inTime: "03:00" });
    expect(classifyChanges(flown, [{ field: "pilotFlying", from: "true", to: "false" }], [], today)).toBe("update_consult");
    expect(classifyChanges(flown, times, ["has_remarks"], today)).toBe("edited_conflict");
    expect(classifyChanges(flown, times, [], today)).toBe("update_safe");
  });

  it("asks before changing who flies, or the role, on a flight ahead", () => {
    const ahead = makeFlight({ date: "2026-06-01", outTime: "", inTime: "" });
    expect(classifyChanges(ahead, [{ field: "pilotRole", from: "SIC", to: "PICUS" }], [], today)).toBe("update_consult");
    expect(classifyChanges(ahead, [{ field: "pilotFlying", from: "true", to: "false" }], [], today)).toBe("update_consult");
    expect(classifyChanges(ahead, [{ field: "scheduledOut", from: "04:00", to: "04:30" }], [], today)).toBe("update_safe");
  });

  it("asks before replacing an aeroplane already named on a flight ahead, and fills a blank", () => {
    const ahead = makeFlight({ date: "2026-06-01", outTime: "", inTime: "" });
    expect(classifyChanges(ahead, [{ field: "aircraftReg", from: "9V-NCA", to: "9V-NCH" }], [], today)).toBe("update_consult");
    expect(classifyChanges(ahead, [{ field: "aircraftReg", from: "", to: "9V-NCH" }], [], today)).toBe("update_safe");
  });
});
