/**
 * Tests for the "Generated on..." footer parser.
 */

import { describe, it, expect } from "vitest";
import {
  parseGeneratedAt,
  isPlannedRow,
} from "../shared/generated-at";

describe("isPlannedRow", () => {
  // Generated at 0930 in Singapore, 25 July 2026: 0130Z.
  const gen = Date.UTC(2026, 6, 25, 1, 30);

  it("reads a sector on blocks before the report as flown", () => {
    expect(isPlannedRow("2026-07-24", "23:10", "00:55", gen)).toBe(false); // in on the 25th
    expect(isPlannedRow("2025-06-04", "03:00", "03:48", gen)).toBe(false);
  });

  it("reads one still ahead as planned, the same evening's too", () => {
    expect(isPlannedRow("2026-07-25", "11:40", "13:55", gen)).toBe(true);
    expect(isPlannedRow("2026-07-27", "03:00", "05:00", gen)).toBe(true);
    // Off blocks before the report, not on blocks until after it.
    expect(isPlannedRow("2026-07-24", "23:10", "02:20", gen)).toBe(true);
  });

  it("takes only a later day as ahead when the row has no times", () => {
    expect(isPlannedRow("2026-07-25", "", "", gen)).toBe(false);
    expect(isPlannedRow("2026-07-26", "", "", gen)).toBe(true);
  });
});

describe("parseGeneratedAt", () => {
  // Singapore time, whatever clock the flights are in: the owner's report of
  // 18 Nov 26 prints 22:19 and its file was made at 22:19+08:00.
  it("is the instant, not the clock printed", () => {
    expect(parseGeneratedAt("Generated on Nov 18, 2026 22:19 Page 1 of 6")).toBe(Date.parse("2026-11-18T22:19:00+08:00"));
  });

  it("parses the canonical ecrew footer with double space", () => {
    const text = '"Generated on  May 09, 2026 02:48",,,,Page 1 of 1';
    const result = parseGeneratedAt(text);
    expect(result).toBe(Date.UTC(2026, 4, 8, 18, 48));
  });

  it("parses single-spaced variant", () => {
    expect(parseGeneratedAt("Generated on May 09, 2026 03:31")).toBe(
      Date.UTC(2026, 4, 8, 19, 31)
    );
  });

  it("parses single-digit day", () => {
    expect(parseGeneratedAt("Generated on May 9, 2026 02:48")).toBe(
      Date.UTC(2026, 4, 8, 18, 48)
    );
  });

  it("returns null when footer is missing", () => {
    expect(parseGeneratedAt("Some random CSV content")).toBeNull();
  });

  it("returns null on unknown month", () => {
    expect(parseGeneratedAt("Generated on Frobnary 09, 2026 02:48")).toBeNull();
  });

  it("returns null on empty input", () => {
    expect(parseGeneratedAt("")).toBeNull();
  });

  it("orders timestamps correctly: newer report > older report", () => {
    const older = parseGeneratedAt("Generated on May 09, 2026 02:48");
    const newer = parseGeneratedAt("Generated on May 09, 2026 03:31");
    expect(older).not.toBeNull();
    expect(newer).not.toBeNull();
    expect(newer!).toBeGreaterThan(older!);
  });
});
