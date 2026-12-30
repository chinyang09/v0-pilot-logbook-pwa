import { describe, expect, it, vi } from "vitest"
import { formatRestSpan } from "../dashboard/duty-status"
import { formatDay, formatDayAt, formatDayParts, formatYMDMedium, formatYMDShort, formatDayRange, isWithinADayOfToday, dayKeyOfDate, utcDayOfKey } from "../date"
import { isUnloggedPast } from "../logbook-now"

describe("the app's day: Ddd, d Mmm yy", () => {
  it("writes a stored date with weekday, unpadded day, month and two-digit year", () => {
    expect(formatDay("2026-11-27")).toBe("Fri, 27 Nov 26")
    expect(formatDay("2026-11-06")).toBe("Fri, 6 Nov 26")
    expect(formatDay("2011-01-03")).toBe("Mon, 3 Jan 11")
    expect(formatDay("2000-02-29")).toBe("Tue, 29 Feb 00")
  })

  it("drops parts, never reorders them", () => {
    expect(formatDay("2026-11-27", { weekday: false })).toBe("27 Nov 26")
    expect(formatDay("2026-11-27", { year: false })).toBe("Fri, 27 Nov")
    expect(formatDay("2026-11-27", { weekday: false, year: false })).toBe("27 Nov")
    expect(formatYMDMedium("2026-04-16")).toBe("Thu, 16 Apr 26")
  })

  it("says the year of a short date only where it is not this year's", () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date("2026-12-27T07:00:00Z"))
      expect(formatYMDShort("2026-01-22")).toBe("22 Jan")
      expect(formatYMDShort("2025-08-07")).toBe("7 Aug 25")
      // Five weeks on, the same visit is last year's: "Last there 22 Jan", a week before, it was not.
      vi.setSystemTime(new Date("2027-01-30T07:00:00Z"))
      expect(formatYMDShort("2026-01-22")).toBe("22 Jan 26")
      expect(formatDayAt(Date.parse("2027-01-22T04:00:00Z"), "UTC", { year: "other" })).toBe("Fri, 22 Jan")
    } finally {
      vi.useRealTimers()
    }
  })

  it("passes through what is not a date", () => {
    expect(formatDay("")).toBe("")
    expect(formatDay("soon")).toBe("soon")
  })

  it("reads an instant on the calendar of the zone asked", () => {
    // 23:30Z on the 5th is the 6th in Singapore, still the 5th in New York.
    const at = Date.UTC(2026, 10, 5, 23, 30)
    expect(formatDayAt(at, "UTC")).toBe("Thu, 5 Nov 26")
    expect(formatDayAt(at, "Asia/Singapore")).toBe("Fri, 6 Nov 26")
    expect(formatDayAt(at, "America/New_York", { weekday: false, year: false })).toBe("5 Nov")
  })

  it("is home base's calendar where no zone is asked, wherever the phone is", () => {
    const at = Date.UTC(2026, 10, 26, 16, 5) // 0005 on the 27th at Changi
    expect(formatDayAt(at)).toBe(formatDayParts(2026, 10, 27))
    expect(formatDayAt(at - 6 * 60_000)).toBe(formatDayParts(2026, 10, 26))
  })
})


describe("a rest's length reads the same on the dashboard and the FDP page", () => {
  it("is a clock under 100 hours and days + hours from there", () => {
    expect(formatRestSpan(642)).toBe("10:42")
    expect(formatRestSpan(99 * 60 + 59)).toBe("99:59")
    expect(formatRestSpan(100 * 60)).toBe("4d 4h")
    expect(formatRestSpan(510 * 60 + 13)).toBe("21d 6h")
  })
})
describe("formatDayRange", () => {
  it("inside one year carries the year once, on the end", () => {
    expect(formatDayRange("2026-11-01", "2026-11-30")).toBe("1 Nov – 30 Nov 26")
  })
  it("across two years carries each end's own", () => {
    expect(formatDayRange("2026-12-28", "2027-01-03")).toBe("28 Dec 26 – 3 Jan 27")
  })
  it("a single day is just that day", () => {
    expect(formatDayRange("2026-11-07", "2026-11-07")).toBe("7 Nov 26")
  })
})

describe("isWithinADayOfToday — what NOW is offered on", () => {
  // useDayKey()'s shape: "local|utc", zero-padded.
  const key = "2026-11-10|2026-11-10"

  it("is true today and a day either side (UTC)", () => {
    expect(isWithinADayOfToday("2026-11-10", key)).toBe(true)
    expect(isWithinADayOfToday("2026-11-09", key)).toBe(true)
    expect(isWithinADayOfToday("2026-11-11", key)).toBe(true)
  })

  it("is false for a flight from another week or year", () => {
    expect(isWithinADayOfToday("2026-11-08", key)).toBe(false)
    expect(isWithinADayOfToday("2026-11-12", key)).toBe(false)
    expect(isWithinADayOfToday("2025-06-21", key)).toBe(false)
  })

  it("reads the UTC half of the key across a month end", () => {
    expect(isWithinADayOfToday("2026-11-30", "2026-12-01|2026-12-01")).toBe(true)
    expect(isWithinADayOfToday("2026-11-29", "2026-12-01|2026-12-01")).toBe(false)
  })

  it("keeps the offer when the date or the key cannot be read", () => {
    expect(isWithinADayOfToday("", key)).toBe(true)
    expect(isWithinADayOfToday(undefined, key)).toBe(true)
    expect(isWithinADayOfToday("2025-06-21", "")).toBe(true)
  })
})

describe("useDayKey's key — compared as a stored YYYY-MM-DD", () => {
  it("is zero-padded on both halves", () => {
    const at = new Date(Date.UTC(2026, 11, 3, 4, 0))
    expect(utcDayOfKey(dayKeyOfDate(at))).toBe("2026-12-03")
    expect(dayKeyOfDate(at)).toMatch(/^\d{4}-\d{2}-\d{2}\|\d{4}-\d{2}-\d{2}$/)
  })

  it("on 3 Dec a flight on 22–29 Dec is still ahead, not 'not logged' (the owner's logbook)", () => {
    const today = utcDayOfKey(dayKeyOfDate(new Date(Date.UTC(2026, 11, 3, 4, 0))))
    for (const date of ["2026-12-10", "2026-12-19", "2026-12-22", "2026-12-29"]) {
      expect(isUnloggedPast({ date, outTime: "", inTime: "", scheduledOut: "02:00", scheduledIn: "04:00" }, today)).toBe(false)
    }
    expect(isUnloggedPast({ date: "2026-12-02", outTime: "", inTime: "", scheduledOut: "02:00", scheduledIn: "04:00" }, today)).toBe(true)
  })

  it("an overnight sector written H:MM keeps until its arrival day is over", () => {
    expect(isUnloggedPast({ date: "2026-12-02", outTime: "", inTime: "", scheduledOut: "23:40", scheduledIn: "9:05" }, "2026-12-03")).toBe(false)
  })

  it("before the key is known nothing is called past", () => {
    expect(utcDayOfKey("")).toBe("")
  })
})
