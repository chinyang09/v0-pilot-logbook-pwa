import { describe, expect, it } from "vitest"
import { utcMidnightMs } from "@/lib/utils/date"

const parsed = (s: string) => Date.parse(`${s}T00:00:00Z`)

describe("utcMidnightMs", () => {
  it("equals the string parse for every day across leap and ordinary years", () => {
    for (let ms = Date.UTC(1999, 0, 1); ms <= Date.UTC(2032, 11, 31); ms += 86400e3) {
      const ymd = new Date(ms).toISOString().slice(0, 10)
      expect(utcMidnightMs(ymd)).toBe(ms)
    }
  })

  it("answers what the parse answers for anything not a plain date", () => {
    for (const s of ["", "2026-02-30", "2026-13-01", "2026-00-10", "2026-1-05", "2026/01/05", "x026-01-05", "2026-01-05T"]) {
      expect(Object.is(utcMidnightMs(s), parsed(s))).toBe(true)
    }
  })
})
