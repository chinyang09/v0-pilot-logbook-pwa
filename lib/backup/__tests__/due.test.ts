import { expect, it } from "vitest"
import { BACKUP_DUE_MS, backupDue } from "../due"

it("a full backup is due once there is a logbook worth one, and every ninety days", () => {
  const now = Date.parse("2027-01-02T00:00:00Z")
  expect(backupDue(null, 5, now)).toBe(false)
  expect(backupDue(null, 300, now)).toBe(true)
  expect(backupDue(now - BACKUP_DUE_MS + 1, 300, now)).toBe(false)
  expect(backupDue(now - BACKUP_DUE_MS - 1, 300, now)).toBe(true)
})
