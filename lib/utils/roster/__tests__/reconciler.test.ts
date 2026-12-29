/**
 * Tests for roster reconciler.
 */

import { describe, it, expect } from "vitest";
import {
  deriveSectorCrew,
  mergeReliefCrew,
  reconcileRoster,
  type ParsedSector,
} from "../reconciler";
import type { FlightLog } from "../../../../types/entities/flight.types";
import { IMPORT_DECISION_RETENTION_MS } from "../import-decisions";

// ============================================================
// Fixture helpers
// ============================================================

function makeFlight(overrides: Partial<FlightLog> = {}): FlightLog {
  const base: FlightLog = {
    id: crypto.randomUUID(),
    date: "2026-04-02",
    flightNumber: "TR638",
    aircraftReg: "",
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
    dayTime: "00:00",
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
    updatedAt: 1_700_000_000_000,
    syncStatus: "synced",
  };
  return { ...base, ...overrides };
}

function makeSector(overrides: Partial<ParsedSector> = {}): ParsedSector {
  return {
    date: "2026-04-02",
    flightNumber: "TR638",
    aircraftType: "32N",
    departureIata: "SIN",
    arrivalIata: "BKK",
    scheduledOut: "03:50",
    scheduledIn: "07:22",
    actualOut: "04:49",
    actualIn: "07:22",
    sourceLine: 6,
    ...overrides,
  };
}

// ============================================================
// Creates
// ============================================================

describe("reconcileRoster — create", () => {
  it("classifies a sector with no DB match as 'create'", () => {
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    expect(ops).toHaveLength(1);
    expect(ops[0].kind).toBe("create");
  });

  it("creates with actual times when present, scheduled-only when not", () => {
    const schedOnly = makeSector({ actualOut: undefined, actualIn: undefined });
    const ops = reconcileRoster({
      sectors: [schedOnly],
      existingFlights: [],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    const op = ops[0];
    if (op.kind !== "create") throw new Error("expected create");
    expect(op.sector.scheduledOut).toBe("03:50");
    expect(op.sector.actualOut).toBeUndefined();
  });
});

// ============================================================
// A sector that spills past the report's stated range
// ============================================================

describe("reconcileRoster — the report's last duty spills a day", () => {
  // eCrew's "01/01/2026 - 31/01/2026" report carries a 01/02/2026 row: the
  // return leg of a duty that started on the 31st. The caller now widens the
  // MATCH pool to cover it (`flight-window.ts`) while still handing the
  // reconciler the stated range — these two tests are the reason that split
  // exists.
  const STATED = { start: "2026-01-01", end: "2026-01-31" };

  const spilledSector = makeSector({
    date: "2026-02-01",
    flightNumber: "TR135",
    departureIata: "XIY",
    arrivalIata: "SIN",
    scheduledOut: "16:35",
    scheduledIn: "22:24",
    actualOut: "18:24",
    actualIn: "00:13",
  });

  const spilledFlight = makeFlight({
    date: "2026-02-01",
    flightNumber: "TR135",
    departureIcao: "ZLXY",
    departureIata: "XIY",
    arrivalIcao: "WSSS",
    arrivalIata: "SIN",
    scheduledOut: "16:35",
    scheduledIn: "22:24",
    outTime: "18:24",
    inTime: "00:13",
    aircraftReg: "9V-TNH",
  });

  it("matches the out-of-range flight instead of creating a duplicate", () => {
    // The flight is in the pool because the caller widened the window. Without
    // that it was absent, the sector had nothing to pair with, and `create`
    // fired — auto-accepted, so every re-upload added another copy.
    const ops = reconcileRoster({
      sectors: [spilledSector],
      existingFlights: [spilledFlight],
      csvDateRange: STATED,
    });
    expect(ops.map((o) => o.kind)).not.toContain("create");
    expect(ops).toHaveLength(1);
  });

  it("still refuses to propose deleting anything outside the stated range", () => {
    // The widened pool must NOT widen the delete scope: a report is
    // authoritative for the window it names and merely present outside it, so
    // an unrelated February flight is nobody's business here.
    const unrelatedFebruary = makeFlight({
      date: "2026-02-14",
      flightNumber: "TR900",
    });

    const ops = reconcileRoster({
      sectors: [spilledSector],
      existingFlights: [spilledFlight, unrelatedFebruary],
      csvDateRange: STATED,
    });

    expect(ops.map((o) => o.kind)).not.toContain("delete_missing");
  });

  it("does delete an unmatched flight INSIDE the stated range", () => {
    const insideRange = makeFlight({
      date: "2026-01-15",
      flightNumber: "TR900",
    });

    const ops = reconcileRoster({
      sectors: [spilledSector],
      existingFlights: [spilledFlight, insideRange],
      csvDateRange: STATED,
    });

    const deletes = ops.filter((o) => o.kind === "delete_missing");
    expect(deletes).toHaveLength(1);
  });
});

// ============================================================
// Identical match
// ============================================================

describe("reconcileRoster — skip_identical", () => {
  it("skips when CSV and DB agree on all times", () => {
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [makeFlight()],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    expect(ops).toHaveLength(1);
    expect(ops[0].kind).toBe("skip_identical");
  });
});

// ============================================================
// Time differences → conflict
// ============================================================

describe("reconcileRoster — update_conflict", () => {
  it("flags a conflict when scheduled times differ", () => {
    const dbFlight = makeFlight({ scheduledOut: "04:00" });
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [dbFlight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    expect(ops[0].kind).toBe("update_conflict");
    if (ops[0].kind !== "update_conflict") return;
    expect(ops[0].changes.map((c) => c.field)).toContain("scheduledOut");
  });

  it("flags conflict when actual times in CSV differ from DB", () => {
    const dbFlight = makeFlight({ outTime: "04:30" });
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [dbFlight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    expect(ops[0].kind).toBe("update_conflict");
  });

  it("does NOT flag conflict when CSV has no actuals and DB has actuals", () => {
    const csvSector = makeSector({
      actualOut: undefined,
      actualIn: undefined,
    });
    const ops = reconcileRoster({
      sectors: [csvSector],
      existingFlights: [makeFlight()],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    expect(ops[0].kind).toBe("skip_identical");
  });
});

// ============================================================
// User-edited flights → edited_conflict (separate bucket)
// ============================================================

describe("reconcileRoster — edited_conflict", () => {
  it("flags edited when flight has a signature", () => {
    const dbFlight = makeFlight({
      scheduledOut: "04:00",
      signature: {
        strokes: [],
        capturedAt: 1_700_000_100_000,
      } as any,
    });
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [dbFlight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    expect(ops[0].kind).toBe("edited_conflict");
  });

  it("flags edited when user changed remarks after initial sync", () => {
    const dbFlight = makeFlight({
      remarks: "Turbulence on descent",
      updatedAt: 1_700_000_500_000,
      lastSyncedAt: 1_700_000_000_000,
      scheduledOut: "04:00",
    });
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [dbFlight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    expect(ops[0].kind).toBe("edited_conflict");
  });

  it("flags edited when an hour category holds a figure of the pilot's own", () => {
    const dbFlight = makeFlight({ scheduledOut: "04:00", ifrTime: "01:00", manualOverrides: { ifrTime: true } });
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [dbFlight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    expect(ops[0].kind).toBe("edited_conflict");
  });

  it("does not treat a category set to the block (USE) as an edit — it follows the block", () => {
    const dbFlight = makeFlight({ scheduledOut: "04:00", ifrTime: "02:33", manualOverrides: { ifrTime: true } });
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [dbFlight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    expect(ops[0].kind).toBe("update_conflict");
  });

  it("treats freshly-imported flights as NOT edited", () => {
    const dbFlight = makeFlight({ scheduledOut: "04:00" });
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [dbFlight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    expect(ops[0].kind).toBe("update_conflict");
  });
});

// ============================================================
// Flight-number matching — TR638 vs bare "638"
// ============================================================

describe("reconcileRoster — flight-number normalization", () => {
  it("matches 'TR638' in CSV to '638' in DB", () => {
    const dbFlight = makeFlight({ flightNumber: "638" });
    const ops = reconcileRoster({
      sectors: [makeSector({ flightNumber: "TR638" })],
      existingFlights: [dbFlight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    expect(ops[0].kind).toBe("skip_identical");
  });

  it("matches '638' in CSV to 'TR638' in DB", () => {
    const dbFlight = makeFlight({ flightNumber: "TR638" });
    const ops = reconcileRoster({
      sectors: [makeSector({ flightNumber: "638" })],
      existingFlights: [dbFlight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    expect(ops[0].kind).toBe("skip_identical");
  });
});

// ============================================================
// Fallback route matching — when flight numbers differ
// ============================================================

describe("reconcileRoster — fallback route match", () => {
  it("matches same-date same-route flights when flight numbers differ", () => {
    const dbFlight = makeFlight({ flightNumber: "TR999" });
    const ops = reconcileRoster({
      sectors: [makeSector({ flightNumber: "TR638" })],
      existingFlights: [dbFlight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    expect(ops[0].kind).toBe("update_conflict");
    if (ops[0].kind !== "update_conflict") return;
    expect(ops[0].changes.map((c) => c.field)).toContain("flightNumber");
  });
});

// ============================================================
// Missing from roster — deletion candidates
// ============================================================

describe("reconcileRoster — delete_missing", () => {
  it("flags TR-prefixed DB flights within CSV range that aren't in CSV", () => {
    const orphan = makeFlight({
      id: "orphan-1",
      flightNumber: "TR888",
      departureIata: "SIN",
      arrivalIata: "KUL",
      date: "2026-04-10",
    });
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [makeFlight(), orphan],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    const deletes = ops.filter((o) => o.kind === "delete_missing");
    expect(deletes).toHaveLength(1);
    if (deletes[0].kind !== "delete_missing") return;
    expect(deletes[0].flight.id).toBe("orphan-1");
  });

  it("does NOT flag non-TR flights for deletion (manual / other carrier)", () => {
    const personalFlight = makeFlight({
      id: "personal-1",
      flightNumber: "N12345",
      date: "2026-04-10",
    });
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [makeFlight(), personalFlight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    expect(ops.filter((o) => o.kind === "delete_missing")).toHaveLength(0);
    expect(ops.filter((o) => o.kind === "skip_non_airline")).toHaveLength(1);
  });

  it("does NOT flag flights outside the CSV date range", () => {
    const priorFlight = makeFlight({
      id: "prior-1",
      flightNumber: "TR100",
      date: "2026-03-15",
    });
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [makeFlight(), priorFlight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    expect(ops.filter((o) => o.kind === "delete_missing")).toHaveLength(0);
  });

});

// ============================================================
// Stale-report gate — evaluated per source
// ============================================================

describe("reconcileRoster — per-source stale gate", () => {
  const JUL24 = Date.UTC(2026, 6, 24, 12, 36);
  const JUL25 = Date.UTC(2026, 6, 25, 2, 10);
  const range = { start: "2026-04-01", end: "2026-04-30" };

  it("skips a schedule report older than the flight's schedule stamp", () => {
    const flight = makeFlight({ scheduleReportAt: JUL25, scheduledOut: "04:00" });
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [flight],
      csvDateRange: range,
      reportGeneratedAt: JUL24,
      reportSource: "schedule",
      scheduleGeneratedAt: JUL24,
    });
    expect(ops[0].kind).toBe("skip_stale_report");
  });

  it("gates on the newest company report of EITHER kind", () => {
    // Schedule and logbook come out of the same company system, so a Jul-24
    // file is older company data than an already-applied Jul-25 one whatever
    // kind each was.
    const flight = makeFlight({ logbookReportAt: JUL25, scheduledOut: "04:00" });
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [flight],
      csvDateRange: range,
      reportGeneratedAt: JUL24,
      reportSource: "schedule",
      scheduleGeneratedAt: JUL24,
    });
    expect(ops[0].kind).toBe("skip_stale_report");
  });

  it("judges a multi-stream import on its NEWEST stamp", () => {
    const flight = makeFlight({ scheduleReportAt: JUL24, scheduledOut: "04:00" });
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [flight],
      csvDateRange: range,
      reportGeneratedAt: JUL25,
      reportSource: "cross_hydrated",
      scheduleGeneratedAt: JUL24, // older half...
      logbookGeneratedAt: JUL25, // ...but the pair is judged on this
    });
    expect(ops[0].kind).toBe("update_conflict");
  });

  it("a report made between two others does not undo what the newest one repeated", () => {
    // Stamped by the first of the three: the newest found nothing to change.
    const flight = makeFlight({ scheduleReportAt: JUL24 - 86_400_000, scheduledOut: "04:00" });
    const input = {
      sectors: [makeSector()],
      existingFlights: [flight],
      csvDateRange: range,
      reportGeneratedAt: JUL24,
      scheduleGeneratedAt: JUL24,
      heard: { generatedAt: JUL25, range },
    };
    expect(reconcileRoster({ ...input, reportSource: "schedule" })[0].kind).toBe("skip_stale_report");
    // Another month's report says nothing of this one, nor a schedule of the crew logbook's rows.
    expect(reconcileRoster({ ...input, reportSource: "schedule", heard: { generatedAt: JUL25, range: { start: "2026-05-01", end: "2026-05-31" } } })[0].kind).toBe("update_conflict");
    expect(reconcileRoster({ ...input, reportSource: "logbook" })[0].kind).toBe("update_conflict");
  });

  it("still honours the legacy single watermark", () => {
    const flight = makeFlight({ reportGeneratedAt: JUL25, scheduledOut: "04:00" });
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [flight],
      csvDateRange: range,
      reportGeneratedAt: JUL24,
      reportSource: "schedule",
      scheduleGeneratedAt: JUL24,
    });
    expect(ops[0].kind).toBe("skip_stale_report");
  });
});

// ============================================================
// Summary
// ============================================================

describe("reconcileRoster — summary counts", () => {
  it("produces one operation per input sector plus one per deletion candidate", () => {
    const orphan = makeFlight({
      id: "orphan",
      flightNumber: "TR888",
      date: "2026-04-10",
    });
    const ops = reconcileRoster({
      sectors: [makeSector(), makeSector({ flightNumber: "TR639" })],
      existingFlights: [orphan],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    // 2 creates + 1 delete
    expect(ops).toHaveLength(3);
  });
});

// ============================================================
// TO/LDG decision memory — once decided, don't re-flag
// ============================================================

describe("reconcileRoster — TO/LDG decision marker", () => {
  it("does NOT diff TO/LDG when the existing flight remarks carry the decision marker", () => {
    const flight = makeFlight({
      remarks: "Some pilot note\n[TO/LDG decision recorded] 2026-04-15",
      dayTakeoffs: 1,
      nightTakeoffs: 0,
      dayLandings: 1,
      nightLandings: 0,
    });
    const ops = reconcileRoster({
      sectors: [
        makeSector({
          dayTakeoffs: 0,
          nightTakeoffs: 1,
          dayLandings: 0,
          nightLandings: 1,
        } as unknown as Parameters<typeof makeSector>[0]),
      ],
      existingFlights: [flight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    if (
      ops[0].kind === "update_conflict" ||
      ops[0].kind === "update_safe" ||
      ops[0].kind === "update_consult" ||
      ops[0].kind === "edited_conflict"
    ) {
      const toLdgFields = ops[0].changes
        .map((c) => c.field)
        .filter((f) =>
          ["dayTakeoffs", "nightTakeoffs", "dayLandings", "nightLandings"].includes(f)
        );
      expect(toLdgFields).toHaveLength(0);
    }
  });

  it("applies OUR calculated day/night value and flags the company's figure", () => {
    const flight = makeFlight({
      dayTakeoffs: 0,
      nightTakeoffs: 0,
      dayLandings: 0,
      nightLandings: 0,
    });
    const ops = reconcileRoster({
      sectors: [
        makeSector({
          // Company recorded a DAY takeoff; our sun calc says NIGHT.
          dayTakeoffs: 1,
          nightTakeoffs: 0,
          dayLandings: 1,
          nightLandings: 0,
          suggestedDayTakeoffs: 0,
          suggestedNightTakeoffs: 1,
        } as unknown as Parameters<typeof makeSector>[0]),
      ],
      existingFlights: [flight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    if (ops[0].kind !== "update_conflict") {
      throw new Error(`expected update_conflict got ${ops[0].kind}`);
    }
    // We trust our calculator: the night takeoff is applied...
    const nightTo = ops[0].changes.find((c) => c.field === "nightTakeoffs");
    expect(nightTo?.to).toBe("1");
    // ...and the company's disagreeing figure is surfaced for the UI badge.
    expect(nightTo?.companyValue).toBe("0");

    // Our calc agrees with the existing 0 day-takeoffs, so nothing to change
    // there — the company's erroneous "1" is simply not applied.
    expect(
      ops[0].changes.find((c) => c.field === "dayTakeoffs")
    ).toBeUndefined();
  });

  it("does NOT flag a company value when our calc agrees with it", () => {
    const flight = makeFlight({ dayLandings: 0, nightLandings: 0 });
    const ops = reconcileRoster({
      sectors: [
        makeSector({
          dayLandings: 0,
          nightLandings: 1,
          suggestedDayLandings: 0,
          suggestedNightLandings: 1,
        } as unknown as Parameters<typeof makeSector>[0]),
      ],
      existingFlights: [flight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    if (ops[0].kind !== "update_conflict") {
      throw new Error(`expected update_conflict got ${ops[0].kind}`);
    }
    const nightLdg = ops[0].changes.find((c) => c.field === "nightLandings");
    expect(nightLdg?.to).toBe("1");
    expect(nightLdg?.companyValue).toBeUndefined();
  });
});

// ============================================================
// PIC truncation handshake — logbook 20-char limit vs schedule full names
// ============================================================

describe("reconcileRoster — picName truncation handshake", () => {
  it("does NOT diff when sector resolved to a truncated form of the existing full name", () => {
    const flight = makeFlight({
      picName: "Siah Yang Tek, Timothy",
      picId: "personnel-A",
    });
    const ops = reconcileRoster({
      sectors: [
        makeSector({
          // Sector resolved to truncated form (resolver couldn't find the
          // existing personnel for some reason — e.g., legacy data).
          picRawName: "Siah Yang Tek, Timot",
          picResolvedName: "Siah Yang Tek, Timot",
          picPersonnelId: "personnel-NEW",
        } as unknown as Parameters<typeof makeSector>[0]),
      ],
      existingFlights: [flight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    // Should be skip_identical (no name/id diff and no other changes).
    expect(ops[0].kind).toBe("skip_identical");
  });

  it("DOES diff when sector resolved to the longer/canonical form", () => {
    const flight = makeFlight({
      picName: "Siah Yang Tek, Timot",
      picId: "personnel-OLD",
    });
    const ops = reconcileRoster({
      sectors: [
        makeSector({
          picResolvedName: "Siah Yang Tek, Timothy",
          picPersonnelId: "personnel-A",
        } as unknown as Parameters<typeof makeSector>[0]),
      ],
      existingFlights: [flight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    if (ops[0].kind !== "update_conflict") {
      throw new Error(`expected update_conflict got ${ops[0].kind}`);
    }
    expect(ops[0].changes.map((c) => c.field)).toContain("picName");
  });
});

// ============================================================
// Full-crew reconciliation on updates (schedule carries CPT + FO)
// ============================================================

describe("reconcileRoster — crew update from schedule", () => {
  const currentUser = { id: "me", crewId: "9766" };

  it("adds the SIC (FO) to an existing flight that had no SIC", () => {
    const flight = makeFlight({
      picName: "Self",
      picId: "me",
      sicName: "",
      sicId: "",
    });
    const ops = reconcileRoster({
      sectors: [
        makeSector({
          crew: [
            { role: "CPT", crewId: "2841", name: "Tham Meiting, Joann", personnelId: "p-cpt" },
            // User (crewId 9766) is the FO on this sector → SIC = Self.
            { role: "FO", crewId: "9766", name: "Lim Chin Yang", personnelId: "me" },
          ],
        } as unknown as Parameters<typeof makeSector>[0]),
      ],
      existingFlights: [flight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
      currentUser,
    });
    if (
      ops[0].kind !== "update_conflict" &&
      ops[0].kind !== "update_safe" &&
      ops[0].kind !== "update_consult"
    ) {
      throw new Error(`expected an update op, got ${ops[0].kind}`);
    }
    const fields = ops[0].changes.map((c) => c.field);
    expect(fields).toContain("picName");
    expect(fields).toContain("sicName");
    const sicName = ops[0].changes.find((c) => c.field === "sicName");
    expect(sicName?.to).toBe("Self");
    const picName = ops[0].changes.find((c) => c.field === "picName");
    expect(picName?.to).toBe("Tham Meiting, Joann");
  });

  it("upgrades a truncated PIC name to the schedule's full form", () => {
    const flight = makeFlight({
      picName: "Siah Yang Tek, Timot",
      picId: "p-old",
    });
    const ops = reconcileRoster({
      sectors: [
        makeSector({
          crew: [
            {
              role: "CPT",
              crewId: "6409",
              name: "Siah Yang Tek, Timothy",
              personnelId: "p-new",
            },
            { role: "FO", crewId: "9766", name: "Lim Chin Yang", personnelId: "me" },
          ],
        } as unknown as Parameters<typeof makeSector>[0]),
      ],
      existingFlights: [flight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
      currentUser,
    });
    if (
      ops[0].kind !== "update_conflict" &&
      ops[0].kind !== "update_safe" &&
      ops[0].kind !== "update_consult"
    ) {
      throw new Error(`expected an update op, got ${ops[0].kind}`);
    }
    const picName = ops[0].changes.find((c) => c.field === "picName");
    expect(picName?.to).toBe("Siah Yang Tek, Timothy");
    // id follows the name upgrade
    const picId = ops[0].changes.find((c) => c.field === "picId");
    expect(picId?.to).toBe("p-new");
  });

  it("does NOT downgrade a full PIC name to a truncated re-import", () => {
    const flight = makeFlight({
      picName: "Siah Yang Tek, Timothy",
      picId: "p-full",
      sicName: "Self",
      sicId: "me",
    });
    const ops = reconcileRoster({
      sectors: [
        makeSector({
          crew: [
            { role: "CPT", crewId: "6409", name: "Siah Yang Tek, Timot", personnelId: "p-trunc" },
            { role: "FO", crewId: "9766", name: "Lim Chin Yang", personnelId: "me" },
          ],
        } as unknown as Parameters<typeof makeSector>[0]),
      ],
      existingFlights: [flight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
      currentUser,
    });
    // Same person (truncated), SIC already Self → nothing to change.
    expect(ops[0].kind).toBe("skip_identical");
  });

  it("marks the user as PIC (Self) when they are the captain", () => {
    const flight = makeFlight({ picName: "", picId: "", sicName: "", sicId: "" });
    const ops = reconcileRoster({
      sectors: [
        makeSector({
          crew: [
            { role: "CPT", crewId: "9766", name: "Lim Chin Yang", personnelId: "me" },
            { role: "FO", crewId: "3000", name: "Other Pilot", personnelId: "p-fo" },
          ],
        } as unknown as Parameters<typeof makeSector>[0]),
      ],
      existingFlights: [flight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
      currentUser,
    });
    if (
      ops[0].kind !== "update_conflict" &&
      ops[0].kind !== "update_safe" &&
      ops[0].kind !== "update_consult"
    ) {
      throw new Error(`expected an update op, got ${ops[0].kind}`);
    }
    const picName = ops[0].changes.find((c) => c.field === "picName");
    expect(picName?.to).toBe("Self");
    const sicName = ops[0].changes.find((c) => c.field === "sicName");
    expect(sicName?.to).toBe("Other Pilot");
  });
});

// ============================================================
// Sun-position day/night context on TO/LDG diffs
// ============================================================

describe("reconcileRoster — TO/LDG sun-position note", () => {
  it("attaches OUT/IN times + sunrise/sunset cutoff to a TO/LDG diff", () => {
    const flight = makeFlight({
      arrivalIata: "CJB",
      dayLandings: 1,
      nightLandings: 0,
    });
    const ops = reconcileRoster({
      sectors: [
        makeSector({
          arrivalIata: "CJB",
          // Logbook says night landing; existing flight has day landing.
          dayLandings: 0,
          nightLandings: 1,
          suggestedDayLandings: 0,
          suggestedNightLandings: 1,
          toLdgContext: {
            outUtc: "12:53",
            inUtc: "17:13",
            depLocal: "20:53",
            depTzOffset: 8,
            depSunStatus: "night",
            depSunriseUtc: "22:55",
            depSunsetUtc: "11:00",
            arrLocal: "22:43",
            arrTzOffset: 5.5,
            arrSunStatus: "night",
            arrSunriseUtc: "00:35",
            arrSunsetUtc: "12:50",
          },
        } as unknown as Parameters<typeof makeSector>[0]),
      ],
      existingFlights: [flight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    if (
      ops[0].kind !== "update_conflict" &&
      ops[0].kind !== "update_consult"
    ) {
      throw new Error(`expected an update op, got ${ops[0].kind}`);
    }
    // The day-landing is cleared and the night-landing applied, per our calc.
    const dayLdg = ops[0].changes.find((c) => c.field === "dayLandings");
    expect(dayLdg?.to).toBe("0");
    const nightLdg = ops[0].changes.find((c) => c.field === "nightLandings");
    expect(nightLdg?.to).toBe("1");
    // The sunrise/sunset evidence rides on the sector for the UI to render —
    // it is no longer stuffed into a prose note on the diff.
    expect(ops[0].sector.toLdgContext?.arrSunsetUtc).toBe("12:50");
    expect(ops[0].sector.toLdgContext?.arrSunStatus).toBe("night");
  });
});

// ============================================================
// Turnaround disambiguation — both legs same date, same aircraft
// ============================================================

describe("reconcileRoster — turnaround matching", () => {
  it("does NOT match a SIN→DVO logbook sector against an existing DVO→SIN flight on same day + same reg", () => {
    // Existing flight: DVO→SIN turn (TR561)
    const dvoSin = makeFlight({
      id: "tr561",
      flightNumber: "TR561",
      departureIata: "DVO",
      arrivalIata: "SIN",
      aircraftReg: "9V-NCE",
      date: "2026-04-08",
    });
    // Existing flight: SIN→DVO turn (TR560)
    const sinDvo = makeFlight({
      id: "tr560",
      flightNumber: "TR560",
      departureIata: "SIN",
      arrivalIata: "DVO",
      aircraftReg: "9V-NCE",
      date: "2026-04-08",
    });

    // Logbook sector for SIN→DVO leg (no flight number, has reg).
    const ops = reconcileRoster({
      sectors: [
        {
          date: "2026-04-08",
          flightNumber: "",
          aircraftType: "A21N",
          departureIata: "SIN",
          arrivalIata: "DVO",
          actualOut: "18:22",
          actualIn: "21:57",
          aircraftReg: "9V-NCE",
          sourceLine: 10,
        },
      ],
      existingFlights: [dvoSin, sinDvo],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });

    // Should match TR560, NOT TR561.
    const updateOp = ops.find(
      (o) => o.kind === "update_conflict" || o.kind === "skip_identical"
    );
    expect(updateOp).toBeDefined();
    if (
      updateOp?.kind !== "update_conflict" &&
      updateOp?.kind !== "skip_identical"
    )
      return;
    expect(updateOp.flight.id).toBe("tr560");
    expect(updateOp.flight.flightNumber).toBe("TR560");
  });

  it("falls back to date + arrival + reg when departure was stored wrong (XSP vs SIN)", () => {
    // User's existing TR560 has stale departureIata "XSP" instead of "SIN".
    const tr560StaleDep = makeFlight({
      id: "tr560-stale",
      flightNumber: "TR560",
      departureIata: "XSP",
      arrivalIata: "DVO",
      aircraftReg: "9V-NCE",
      date: "2026-04-08",
    });
    const tr561 = makeFlight({
      id: "tr561",
      flightNumber: "TR561",
      departureIata: "DVO",
      arrivalIata: "SIN",
      aircraftReg: "9V-NCE",
      date: "2026-04-08",
    });

    const ops = reconcileRoster({
      sectors: [
        {
          date: "2026-04-08",
          flightNumber: "",
          aircraftType: "A21N",
          departureIata: "SIN",
          arrivalIata: "DVO",
          actualOut: "18:22",
          actualIn: "21:57",
          aircraftReg: "9V-NCE",
          sourceLine: 10,
        },
      ],
      existingFlights: [tr560StaleDep, tr561],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });

    // Should still match TR560 via the arrival+reg fallback so the user can
    // accept the departureIata fix instead of seeing a spurious "missing
    // from roster" delete suggestion.
    const matchOp = ops.find((o) => o.kind === "update_conflict");
    expect(matchOp).toBeDefined();
    if (matchOp?.kind !== "update_conflict") return;
    expect(matchOp.flight.id).toBe("tr560-stale");
    // The diff should include the dep-airport correction.
    expect(matchOp.changes.map((c) => c.field)).toContain("departureIata");
  });
});

// ============================================================
// Declined-decision memory
// ============================================================

describe("reconcileRoster — import decisions", () => {
  const declined = (field: string, value: string, at = Date.now()) => ({
    [field]: { declined: value, at },
  });

  it("does not re-raise a change the user already turned down", () => {
    const dbFlight = makeFlight({
      scheduledOut: "04:00",
      importDecisions: declined("scheduledOut", "03:50"),
    });
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [dbFlight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    // Nothing left to ask about — but the decision is offered back so it can
    // be deliberately reversed.
    expect(ops[0].kind).toBe("skip_decided");
    if (ops[0].kind !== "skip_decided") return;
    expect(ops[0].reverts).toHaveLength(1);
    expect(ops[0].reverts[0].field).toBe("scheduledOut");
    expect(ops[0].reverts[0].to).toBe("03:50");
    expect(ops[0].reverts[0].direction).toBe("take_report");
  });

  it("asks again once the decision has aged past the retention window", () => {
    const stale = Date.now() - (IMPORT_DECISION_RETENTION_MS + 86_400_000);
    const dbFlight = makeFlight({
      scheduledOut: "04:00",
      importDecisions: declined("scheduledOut", "03:50", stale),
    });
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [dbFlight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    expect(ops[0].kind).toBe("update_conflict");
  });

  it("offers to restore a value an accepted change overwrote", () => {
    const dbFlight = makeFlight({
      importDecisions: {
        remarks: { replaced: "my note", at: Date.now() },
      },
      remarks: "company note",
    });
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [dbFlight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    expect(ops[0].kind).toBe("skip_decided");
    if (ops[0].kind !== "skip_decided") return;
    expect(ops[0].reverts[0]).toMatchObject({
      field: "remarks",
      from: "company note",
      to: "my note",
      direction: "restore_yours",
    });
  });

  it("still raises the field when a later report proposes a different value", () => {
    const dbFlight = makeFlight({
      scheduledOut: "04:00",
      importDecisions: declined("scheduledOut", "03:50"),
    });
    const ops = reconcileRoster({
      sectors: [makeSector({ scheduledOut: "03:30" })],
      existingFlights: [dbFlight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    expect(ops[0].kind).toBe("update_conflict");
    if (ops[0].kind !== "update_conflict") return;
    expect(ops[0].changes.map((c) => c.field)).toContain("scheduledOut");
  });

  it("only mutes the declined field, not the rest of the row", () => {
    const dbFlight = makeFlight({
      scheduledOut: "04:00",
      scheduledIn: "07:00",
      importDecisions: declined("scheduledOut", "03:50"),
    });
    const ops = reconcileRoster({
      sectors: [makeSector()],
      existingFlights: [dbFlight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    if (ops[0].kind !== "update_conflict") throw new Error("expected conflict");
    const fields = ops[0].changes.map((c) => c.field);
    expect(fields).toContain("scheduledIn");
    expect(fields).not.toContain("scheduledOut");
  });
});

// ============================================================
// Augmented crews — more than one captain or first officer
// ============================================================

describe("deriveSectorCrew — an augmented crew", () => {
  const currentUser = { id: "me", crewId: "9766" } as Parameters<typeof deriveSectorCrew>[1];
  const sector = (crew: unknown) => makeSector({ crew } as unknown as Partial<ParsedSector>);

  it("seats the COMMANDER as PIC and this pilot as SIC, and lists the rest as relief pilots", () => {
    const result = deriveSectorCrew(
      sector([
        { role: "CPT", crewId: "1000", name: "Relief Captain", personnelId: "p-rc" },
        { role: "CPT", crewId: "2000", name: "Commander", personnelId: "p-cmd", commander: true },
        { role: "FO", crewId: "3000", name: "Other FO", personnelId: "p-fo" },
        { role: "FO", crewId: "9766", name: "Lim Chin Yang", personnelId: "me" },
      ]),
      currentUser
    );
    expect(result).toMatchObject({ picId: "p-cmd", picName: "Commander", sicId: "me", sicName: "Self", isSelfFO: true });
    expect(result.additionalCrew).toEqual([
      { id: "p-rc", name: "Relief Captain", role: "Relief Pilot", byReport: true },
      { id: "p-fo", name: "Other FO", role: "Relief Pilot", byReport: true },
    ]);
  });

  it("keeps a relief captain who is this pilot as Self, out of the PIC seat", () => {
    const result = deriveSectorCrew(
      sector([
        { role: "CPT", crewId: "2000", name: "Commander", personnelId: "p-cmd", commander: true },
        { role: "CPT", crewId: "9766", name: "Lim Chin Yang", personnelId: "me" },
        { role: "FO", crewId: "3000", name: "Other FO", personnelId: "p-fo" },
      ]),
      currentUser
    );
    expect(result.isSelfCPT).toBe(false);
    expect(result.additionalCrew).toEqual([{ id: "me", name: "Self", role: "Relief Pilot", byReport: true }]);
  });

  it("puts a second officer on the flight as a relief pilot, never in a seat", () => {
    const result = deriveSectorCrew(
      sector([
        { role: "CPT", crewId: "2000", name: "Commander", personnelId: "p-cmd", commander: true },
        { role: "FO", crewId: "9766", name: "Lim Chin Yang", personnelId: "me" },
        { role: "SO", crewId: "4000", name: "Second Officer", personnelId: "p-so" },
      ]),
      currentUser
    );
    expect(result).toMatchObject({ picName: "Commander", sicName: "Self" });
    expect(result.additionalCrew).toEqual([{ id: "p-so", name: "Second Officer", role: "Relief Pilot", byReport: true }]);
  });

  it("adds no relief pilots to an ordinary two-pilot crew", () => {
    const result = deriveSectorCrew(
      sector([
        { role: "CPT", crewId: "2000", name: "Commander", personnelId: "p-cmd" },
        { role: "FO", crewId: "9766", name: "Lim Chin Yang", personnelId: "me" },
      ]),
      currentUser
    );
    expect(result.additionalCrew).toEqual([]);
    expect(result.picName).toBe("Commander");
  });
});

describe("reconcileRoster — a sector logged as positioning", () => {
  it("takes the company's times but nothing about who flew it", () => {
    const flight = makeFlight({
      entryType: "positioning",
      pilotFlying: false,
      dayLandings: 0,
      dayTakeoffs: 0,
      outTime: "04:40",
    });
    const ops = reconcileRoster({
      sectors: [makeSector({ isPilotFlying: true, dayLandings: 1, dayTakeoffs: 1 } as Partial<ParsedSector>)],
      existingFlights: [flight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
    });
    const op = ops[0];
    if (!("changes" in op)) throw new Error(`expected an op with changes, got ${op.kind}`);
    const fields = op.changes.map((c) => c.field);
    expect(fields).toContain("outTime");
    expect(fields).not.toContain("pilotFlying");
    expect(fields).not.toContain("dayLandings");
    expect(fields).not.toContain("dayTakeoffs");
  });
});

describe("reconcileRoster — relief pilots on an EXISTING flight", () => {
  // The owner's 18 Nov 26 TR696: the flight was logged before the report
  // listed its SO. A re-import diffed the two seats only, so the SO never
  // reached it.
  const currentUser = { id: "me", crewId: "9766" };
  const crew = [
    { role: "CPT", crewId: "2599", name: "Woon Kok Heng, Benson", personnelId: "p-cpt", commander: true },
    { role: "FO", crewId: "9766", name: "Lim Chin Yang", personnelId: "me" },
    { role: "SO", crewId: "10563", name: "Joe Chin Jia Hao", personnelId: "p-so" },
  ];
  const sector = () => makeSector({ crew } as unknown as Parameters<typeof makeSector>[0]);
  const seated = { picName: "Woon Kok Heng, Benson", picId: "p-cpt", sicName: "Self", sicId: "me" };
  const reconcile = (flight: FlightLog) =>
    reconcileRoster({
      sectors: [sector()],
      existingFlights: [flight],
      csvDateRange: { start: "2026-04-01", end: "2026-04-30" },
      currentUser,
    });
  const crewChange = (ops: ReturnType<typeof reconcile>) => {
    const op = ops[0];
    if (!("changes" in op)) return undefined;
    return op.changes.find((c) => c.field === "additionalCrew");
  };

  it("adds the SO, as a relief pilot", () => {
    const ops = reconcile(makeFlight(seated));
    const change = crewChange(ops)!;
    expect(change.to).toBe("Joe Chin Jia Hao (Relief Pilot)");
    expect(change.value).toEqual([{ id: "p-so", name: "Joe Chin Jia Hao", role: "Relief Pilot", byReport: true }]);
  });

  it("keeps whoever the pilot already put on the flight", () => {
    const observer = { name: "A Checker", role: "Observer" as const };
    const change = crewChange(reconcile(makeFlight({ ...seated, additionalCrew: [observer] })))!;
    expect(change.value).toEqual([observer, { id: "p-so", name: "Joe Chin Jia Hao", role: "Relief Pilot", byReport: true }]);
  });

  it("raises nothing once the SO is aboard, by id or by name", () => {
    expect(crewChange(reconcile(makeFlight({ ...seated, additionalCrew: [{ name: "JOE CHIN JIA HAO", role: "Relief Pilot", byReport: true }] })))).toBeUndefined();
    expect(crewChange(reconcile(makeFlight({ ...seated, additionalCrew: [{ id: "p-so", name: "Joe C.", role: "Relief Pilot", byReport: true }] })))).toBeUndefined();
  });

  // 29 Dec 2026, the owner's TR134: a training pilot on the first roster, gone
  // from every one since, stayed on the flight and nothing said so.
  describe("one the report no longer lists", () => {
    const gone = { id: "p-x", name: "Old Relief", role: "Relief Pilot" as const };
    const observer = { name: "A Checker", role: "Observer" as const };
    const kinds = (flight: FlightLog) =>
      reconcileRoster({ sectors: [sector()], existingFlights: [flight], csvDateRange: { start: "2026-04-01", end: "2026-04-30" }, currentUser, useLegacyUpdateConflict: false })[0].kind;

    it("comes off, the report's own in their place", () => {
      const change = crewChange(reconcile(makeFlight({ ...seated, additionalCrew: [{ ...gone, byReport: true }] })))!;
      expect(change.value).toEqual([{ id: "p-so", name: "Joe Chin Jia Hao", role: "Relief Pilot", byReport: true }]);
      expect(kinds(makeFlight({ ...seated, additionalCrew: [{ ...gone, byReport: true }] }))).toBe("update_safe");
    });

    it("is asked about on a flown flight where a report is not known to have put them on", () => {
      expect(kinds(makeFlight({ ...seated, additionalCrew: [gone] }))).toBe("update_consult");
    });

    it("is never asked for by a list without a captain and a first officer, nor an observer taken off", () => {
      expect(mergeReliefCrew({ ...seated, additionalCrew: [gone] }, [])).toBeNull();
      expect(mergeReliefCrew({ ...seated, additionalCrew: [observer] }, [], true)).toBeNull();
      expect(mergeReliefCrew({ ...seated, additionalCrew: [gone, observer] }, [], true)).toEqual([observer]);
    });
  });
});

// ============================================================
// One leg either side of midnight UTC (0800 in Singapore)
// ============================================================

describe("reconcileRoster — a leg across midnight UTC (Dec 2026)", () => {
  const RANGE = { start: "2026-04-01", end: "2026-04-30" };
  const run = (sector: Partial<ParsedSector>, flight: Partial<FlightLog>, more: Partial<FlightLog>[] = []) =>
    reconcileRoster({ sectors: [makeSector(sector)], existingFlights: [flight, ...more].map((f) => makeFlight(f)), csvDateRange: RANGE });
  const dateChange = (op: ReturnType<typeof run>[number]) => ("changes" in op ? op.changes.find((c) => c.field === "date") : undefined);

  it("a flight ahead retimed from 0650 to 0810 of one Singapore morning is the same flight, a UTC day on", () => {
    const ops = run(
      { date: "2026-04-27", scheduledOut: "00:10", scheduledIn: "02:25", actualOut: undefined, actualIn: undefined },
      { id: "x", date: "2026-04-26", scheduledOut: "22:50", scheduledIn: "01:05", outTime: "", inTime: "", blockTime: "00:00", sicTime: "00:00" },
    );
    expect(ops).toHaveLength(1);
    expect("flight" in ops[0] && ops[0].flight.id).toBe("x");
    expect(dateChange(ops[0])).toEqual({ field: "date", from: "2026-04-26", to: "2026-04-27" });
  });

  it("a red-eye off blocks after midnight finds its row still dated by the schedule", () => {
    const ops = run(
      { date: "2026-04-15", scheduledOut: "23:55", scheduledIn: "02:10", actualOut: "00:28", actualIn: "02:40" },
      { date: "2026-04-14", scheduledOut: "23:55", scheduledIn: "02:10", outTime: "", inTime: "" },
    );
    expect(ops).toHaveLength(1);
    expect(dateChange(ops[0])?.to).toBe("2026-04-15");
  });

  it("a flown row with its actual times alone finds the flight it was rostered as, a UTC day on", () => {
    // Off blocks at 0756 for 0800 in Singapore; a flown row prints no schedule.
    const held = { id: "x", date: "2026-04-15", scheduledOut: "00:00", scheduledIn: "02:15", outTime: "", inTime: "" };
    const flown = { date: "2026-04-14", scheduledOut: undefined, scheduledIn: undefined, actualOut: "23:56", actualIn: "02:08" };
    // By its number, and by its route alone (the crew logbook report prints no numbers).
    for (const flightNumber of [makeSector({}).flightNumber, ""]) {
      const ops = run({ ...flown, flightNumber }, held);
      expect(ops.map((o) => ("flight" in o ? o.flight.id : o.kind))).toEqual(["x"]);
      expect(dateChange(ops[0])).toEqual({ field: "date", from: "2026-04-15", to: "2026-04-14" });
    }
    // The next day's is not it.
    expect(run(flown, { ...held, scheduledOut: "10:00" }).some((o) => o.kind === "create")).toBe(true);
  });

  it("one the pilot has logged keeps its day when the report has no times yet", () => {
    const ops = run(
      { date: "2026-04-14", scheduledOut: "23:55", scheduledIn: "02:10", actualOut: undefined, actualIn: undefined },
      { date: "2026-04-15", scheduledOut: "23:55", scheduledIn: "02:10", outTime: "00:28", inTime: "02:40" },
    );
    expect(ops).toHaveLength(1);
    expect(ops[0].kind).not.toBe("create");
    expect(dateChange(ops[0])).toBeUndefined();
  });

  it("the same number the next day is another flight, and the same date is taken first", () => {
    const at = { scheduledOut: "00:10", scheduledIn: "02:25", outTime: "", inTime: "" };
    const next = run({ date: "2026-04-27", scheduledOut: "00:10", scheduledIn: "02:25", actualOut: undefined, actualIn: undefined }, { date: "2026-04-26", ...at });
    expect(next.map((o) => o.kind).sort()).toEqual(["create", "delete_missing"]);
    const both = run(
      { date: "2026-04-27", scheduledOut: "00:10", scheduledIn: "02:25", actualOut: undefined, actualIn: undefined },
      { id: "eve", date: "2026-04-26", ...at, scheduledOut: "22:50", scheduledIn: "01:05" },
      [{ id: "same", date: "2026-04-27", ...at }],
    );
    expect(both.find((o) => o.kind !== "delete_missing" && "flight" in o && o.flight.id === "same")).toBeDefined();
  });

  it("another route under the number is not", () => {
    const ops = run(
      { date: "2026-04-27", scheduledOut: "00:10", scheduledIn: "02:25", actualOut: undefined, actualIn: undefined },
      { date: "2026-04-26", scheduledOut: "22:50", scheduledIn: "01:05", outTime: "", inTime: "", arrivalIata: "SGN", arrivalIcao: "VVTS" },
    );
    expect(ops.some((o) => o.kind === "create")).toBe(true);
  });
});
