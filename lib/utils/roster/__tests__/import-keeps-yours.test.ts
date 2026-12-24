/**
 * What an import must leave alone, through the real executor and stores on a
 * real IndexedDB: a change the pilot turned down, a category they switched
 * off, a currency they keep by hand.
 */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/sync", () => ({ syncService: { notifyDataChange: () => {} } }));
vi.mock("@/lib/airlines/pilot-airline", () => ({ REPORT_FORMAT_AIRLINE: "TR", resolvePilotAirline: async () => "TR" }));

import { addFlight, addPersonnel, referenceDb, saveUserPreferences, getUserPreferences, userDb } from "@/lib/db";
import { createEmptyFlightLog } from "@/lib/utils/flight-calculations";
import type { PlannedImport } from "@/lib/utils/parsers/schedule-parser";
import type { Currency } from "@/types/entities/roster.types";
import type { FlightLog } from "@/types/entities/flight.types";
import { executeRosterImport } from "../executor";
import { warningDaysFor } from "../currency-import";
import { reconcileRoster } from "../reconciler";
import { recordReportImport } from "../report-tracking";

const plan = (over: Partial<PlannedImport>): PlannedImport =>
  ({ operations: [], personnelToCreate: [], personnelToUpdate: [], currencies: [], groundDuties: [], generatedAt: Date.parse("2026-12-20T00:00:00Z"), ...over }) as unknown as PlannedImport;

const currency = (over: Partial<Currency> = {}): Currency =>
  ({ id: "c1", code: "MEDIC", description: "Class 1 Medical", expiryDate: "2027-01-31", warningDays: 60, criticalDays: 14, autoUpdate: true, createdAt: 1, syncStatus: "synced", ...over }) as Currency;
const reported = { code: "MEDIC", description: "MEDICAL", expiryDate: "2028-01-31", warningDays: 30, criticalDays: 7, autoUpdate: true, lastUpdatedFrom: "schedule_csv" } as never;

const flight = (over: Partial<FlightLog> = {}) =>
  addFlight({
    ...createEmptyFlightLog({ pilotFlying: true, pilotRole: "SIC" }),
    date: "2026-12-10",
    flightNumber: "TR456",
    departureIcao: "WSSS",
    departureIata: "SIN",
    arrivalIcao: "WMKP",
    arrivalIata: "PEN",
    outTime: "13:00",
    offTime: "13:12",
    onTime: "14:20",
    inTime: "14:28",
    blockTime: "01:28",
    flightTime: "01:08",
    sicTime: "01:28",
    nightTime: "00:10",
    dayTime: "01:18",
    dayTakeoffs: 1,
    dayLandings: 1,
    ...over,
  });

beforeEach(async () => {
  await Promise.all([userDb.flights, userDb.currencies, userDb.personnel, userDb.syncQueue, userDb.syncMeta, userDb.discrepancies, userDb.settings].map((t) => (t as { clear: () => Promise<void> }).clear()));
  await addPersonnel({ name: "Me", isMe: true, defaultSIC: true } as never);
  const at = (icao: string, iata: string, latitude: number, longitude: number) =>
    ({ id: 0, icao, iata, name: icao, city: "", state: "", country: "", latitude, longitude, elevation: 0, tz: "Asia/Singapore" }) as never;
  await referenceDb.airports.bulkPut([at("WSSS", "SIN", 1.35, 103.99), at("WMKP", "PEN", 5.3, 100.28)]);
});

describe("currencies in a report", () => {
  it("moves the expiry and leaves the pilot's name and warning days", async () => {
    await userDb.currencies.put(currency());
    await executeRosterImport(plan({ currencies: [reported] }));
    expect(await userDb.currencies.get("c1")).toMatchObject({ expiryDate: "2028-01-31", description: "Class 1 Medical", warningDays: 60, criticalDays: 14, autoUpdate: true });
  });

  it("changes nothing with Update From Schedule off, and leaves it off", async () => {
    await userDb.currencies.put(currency({ autoUpdate: false }));
    await executeRosterImport(plan({ currencies: [reported] }));
    expect(await userDb.currencies.get("c1")).toMatchObject({ expiryDate: "2027-01-31", autoUpdate: false });
    expect(await userDb.currencies.count()).toBe(1);
  });

  it("does not take an older report's dates over a newer one's", async () => {
    await userDb.currencies.put(currency({ expiryDate: "2029-01-31" }));
    await recordReportImport("schedule", Date.parse("2026-12-22T00:00:00Z"));
    await executeRosterImport(plan({ currencies: [reported] }));
    expect((await userDb.currencies.get("c1"))?.expiryDate).toBe("2029-01-31");
  });

  it("keeps a renewal typed by hand while the company's record is behind, and says so", async () => {
    await userDb.currencies.put(currency({ expiryDate: "2029-01-31", lastUpdatedFrom: "manual" }));
    const r = await executeRosterImport(plan({ currencies: [reported] }));
    expect((await userDb.currencies.get("c1"))?.expiryDate).toBe("2029-01-31");
    expect(r.documentChanges).toEqual([{ name: "Class 1 Medical", from: "2028-01-31", to: "2029-01-31", kept: true }]);
    // The report catches up past it: the company's date again.
    const later = await executeRosterImport(plan({ currencies: [{ ...(reported as object), expiryDate: "2029-02-28" } as never] }));
    expect(await userDb.currencies.get("c1")).toMatchObject({ expiryDate: "2029-02-28", lastUpdatedFrom: "schedule_csv" });
    expect(later.documentChanges).toEqual([{ name: "Class 1 Medical", from: "2029-01-31", to: "2029-02-28" }]);
  });

  it("says a document it added, but not a whole first list", async () => {
    const first = await executeRosterImport(plan({ currencies: [reported] }));
    expect(first.documentChanges).toEqual([]);
    const second = await executeRosterImport(plan({ currencies: [reported, { ...(reported as object), code: "LVO", description: "Low Visibility" } as never] }));
    expect(second.documentChanges).toEqual([{ name: "Low Visibility", from: null, to: "2028-01-31" }]);
  });

  it("updates the live one where a binned copy of the code is kept, and leaves the bin alone", async () => {
    await userDb.currencies.bulkPut([currency({ id: "c0", deletedAt: 5 }), currency()]);
    await executeRosterImport(plan({ currencies: [reported] }));
    expect((await userDb.currencies.get("c1"))?.expiryDate).toBe("2028-01-31");
    expect((await userDb.currencies.get("c0"))?.expiryDate).toBe("2027-01-31");
    expect(await userDb.currencies.count()).toBe(2);
  });
});

describe("flights in a report", () => {
  const op = (f: FlightLog, accepted: boolean) =>
    ({ kind: "update_consult", flight: f, sector: {}, accepted, changes: [{ field: "flightNumber", from: "TR456", to: "TR458" }] }) as never;

  it("turning a change down works nothing out again", async () => {
    const f = await flight();
    await executeRosterImport(plan({ operations: [op(f, false)] }));
    const kept = await userDb.flights.get(f.id);
    expect(kept).toMatchObject({ flightNumber: "TR456", nightTime: "00:10", dayTime: "01:18", dayTakeoffs: 1, dayLandings: 1, nightLandings: 0 });
    expect(kept?.importDecisions).toBeTruthy();
  });

  it("an accepted change respects the Auto-fill switches", async () => {
    const prefs = await getUserPreferences();
    await saveUserPreferences({ ...prefs, autoFill: { ...prefs!.autoFill, sic: false, night: false } } as never);
    const f = await flight({ sicTime: "00:00" });
    await executeRosterImport(plan({ operations: [op(f, true)] }));
    expect(await userDb.flights.get(f.id)).toMatchObject({ flightNumber: "TR458", sicTime: "00:00", nightTime: "00:10" });
  });

  it("a locked flight is asked about", async () => {
    const f = await flight({ isLocked: true });
    const [first] = reconcileRoster({
      sectors: [{ date: f.date, flightNumber: "TR456", aircraftType: "", departureIata: "SIN", arrivalIata: "PEN", departureIcao: "WSSS", arrivalIcao: "WMKP", actualOut: "13:05", actualIn: "14:28", sourceLine: 1 } as never],
      existingFlights: [f],
      csvDateRange: { start: "2026-12-01", end: "2026-12-31" },
      currentUser: { id: "me", name: "Me" },
    } as never);
    expect(first).toMatchObject({ kind: "edited_conflict", editReasons: ["is_locked"] });
  });

  it("a passport it adds is warned about with six months still on it, a check a month ahead", () => {
    expect(warningDaysFor("PASSP", "Passport")).toBe(210);
    expect(warningDaysFor("MEDIC", "MEDICAL")).toBe(30);
  });
});
