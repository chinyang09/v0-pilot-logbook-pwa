import { describe, expect, it } from "vitest"
import { backupReminder, documentReminder, reminderHours } from "../reminders"

const noon = (ymd: string) => Date.parse(`${ymd}T04:00:00Z`)
const doc = (description: string, expiryDate: string, over = {}) => ({ id: description, code: "CUSTOM", description, expiryDate, warningDays: 30, criticalDays: 7, ...over })

describe("a document running out", () => {
  const medical = doc("Medical", "2027-01-31")

  it("is said at 30 days, in its last week and once gone, each once", () => {
    let said: Record<string, string> = {}
    const on = (ymd: string) => {
      const r = documentReminder([medical], noon(ymd), said)
      said = r.said
      return r.words
    }
    expect(on("2026-12-31")).toBeNull()
    expect(on("2027-01-01")).toEqual({ title: "Medical · 30 days left", body: "Valid until 31 Jan 27." })
    expect(on("2027-01-02")).toBeNull()
    expect(on("2027-01-24")?.title).toBe("Medical · 7 days left")
    expect(on("2027-01-31")).toBeNull()
    expect(on("2027-02-01")).toEqual({ title: "Medical · expired", body: "Last valid 31 Jan 27." })
    expect(on("2027-02-02")).toBeNull()
  })

  it("goes by the day at home", () => {
    // 2100 on the 23rd in London is the 24th in Singapore.
    expect(documentReminder([medical], Date.parse("2027-01-23T21:00:00Z"), { Medical: "2027-01-31:30" }).words?.title).toBe("Medical · 7 days left")
  })

  it("is said again for the date it is renewed to, and never for one long lapsed", () => {
    const renewed = { ...medical, expiryDate: "2028-01-31" }
    const after = documentReminder([renewed], noon("2027-02-01"), { Medical: "2027-01-31:7" })
    expect(after).toEqual({ words: null, said: {} })
    expect(documentReminder([renewed], noon("2028-01-02"), after.said).words?.title).toBe("Medical · 29 days left")
    expect(documentReminder([doc("Old Visa", "2024-05-01")], noon("2027-01-02")).words).toBeNull()
  })

  it("says several in one, soonest first, and a passport at seven months and at thirty days", () => {
    const passport = doc("Passport", "2027-07-20", { warningDays: 210 })
    expect(documentReminder([passport, medical], noon("2027-01-02")).words).toEqual({ title: "2 documents", body: "Medical · 29 days left\nPassport · 199 days left" })
    expect(documentReminder([passport], noon("2027-06-21"), { Passport: "2027-07-20:210" }).words?.title).toBe("Passport · 29 days left")
  })
})

describe("a backup that is due", () => {
  const now = noon("2027-01-02")
  const old = Date.parse("2026-09-01T00:00:00Z")

  it("is said once for each that has grown old", () => {
    const first = backupReminder(old, 300, now)
    expect(first.words).toEqual({ title: "Full backup due", body: "Last saved 1 Sep 26." })
    expect(backupReminder(old, 300, now, first.said).words).toBeNull()
    expect(backupReminder(now - 86_400_000, 300, now, first.said).words).toBeNull()
    expect(backupReminder(null, 300, now).words?.body).toBe("None on record yet.")
    expect(backupReminder(null, 3, now).words).toBeNull()
  })
})

it("is said between noon and nine in the evening at home", () => {
  expect(reminderHours(Date.parse("2027-01-02T03:59:00Z"))).toBe(false)
  expect(reminderHours(Date.parse("2027-01-02T04:00:00Z"))).toBe(true)
  expect(reminderHours(Date.parse("2027-01-02T13:00:00Z"))).toBe(false)
})
