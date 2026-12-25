/**
 * A currency's days left are whole days of the HOME calendar, wherever the
 * phone is and whatever its clocks do: a summer-time change on the phone's own
 * calendar made one of them 23 or 25 hours, and a layover to the west gave the
 * document a day more than it has.
 */
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("../../../user-db", () => ({ userDb: {} }))
vi.mock("../sync-queue.store", () => ({ addToSyncQueue: vi.fn() }))

import { getCurrencyStatus } from "../currencies.store"
import type { Currency } from "@/types/entities/roster.types"

const doc = (expiryDate: string): Currency =>
  ({ id: "c", code: "MEDICAL", description: "Medical", expiryDate, warningDays: 30, criticalDays: 7 }) as unknown as Currency

describe("getCurrencyStatus across a summer-time change", () => {
  const saved = process.env.TZ
  afterEach(() => {
    vi.useRealTimers()
    process.env.TZ = saved
  })

  for (const zone of ["Europe/London", "America/New_York", "Asia/Singapore", "UTC"]) {
    it(`counts whole days in ${zone}`, () => {
      process.env.TZ = zone
      vi.useFakeTimers()
      // 20 October, 10:00 local; the clocks go back on the last Sunday of
      // October in London and the first Sunday of November in New York.
      vi.setSystemTime(new Date(2026, 9, 20, 10, 0))
      expect(getCurrencyStatus(doc("2026-11-20")).daysRemaining).toBe(31)
      expect(getCurrencyStatus(doc("2026-10-20")).daysRemaining).toBe(0)
      expect(getCurrencyStatus(doc("2026-10-19")).status).toBe("expired")
      // and the spring change, 23-hour day
      vi.setSystemTime(new Date(2026, 2, 1, 10, 0))
      expect(getCurrencyStatus(doc("2026-04-01")).daysRemaining).toBe(31)
    })
  }

  it("lapses at midnight in Singapore, on a layover too", () => {
    process.env.TZ = "Europe/London"
    vi.useFakeTimers()
    // 0100 on 1 February in Singapore, still 31 January where the phone is.
    vi.setSystemTime(new Date("2027-01-31T17:00:00Z"))
    expect(getCurrencyStatus(doc("2027-01-31")).status).toBe("expired")
    vi.setSystemTime(new Date("2027-01-31T15:59:00Z"))
    expect(getCurrencyStatus(doc("2027-01-31")).daysRemaining).toBe(0)
  })
})
