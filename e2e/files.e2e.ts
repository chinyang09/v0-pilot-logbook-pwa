/** What goes in and out as a file. */
import { readFileSync } from "node:fs"
import path from "node:path"
import { afterAll, afterEach, beforeEach, expect, it } from "vitest"
import { CAPTAIN, closeAll, closeBrowser, device, flown, ME, newAccount, open, until } from "./app"

const LOGTEN = path.resolve("lib/utils/parsers/logten/__tests__/fixtures")
let account: ReturnType<typeof newAccount>
beforeEach(async () => {
  account = newAccount()
  await account.put("personnel", [ME, CAPTAIN])
})
afterEach(closeAll)
afterAll(closeBrowser)

it("a logbook is imported, and the import taken back whole", async () => {
  await account.put("flights", [flown("mine", "TR452", -3)])
  const ipad = await device({ ipad: true })
  await open(ipad, "/import")
  const chooseFiles = async () => {
    const chosen = ipad.page.waitForEvent("filechooser")
    await ipad.page.getByText("Drop Files or Tap to Choose").click()
    await (await chosen).setFiles(["flights.txt", "aircraft.txt", "address-book.txt"].map((f) => path.join(LOGTEN, f)))
  }
  await chooseFiles()
  await ipad.page.getByRole("button", { name: /^Import/ }).last().click({ timeout: 40_000 })
  await ipad.page.getByText("Import Complete").waitFor({ timeout: 30_000 })
  await until(() => account.rows("flights").length, (n) => n > 1, "the imported flights on the server")
  // Offered where it finished, and on the page after that.
  await ipad.page.getByRole("button", { name: "Undo" }).click()
  await ipad.page.getByRole("button", { name: "Cancel" }).click()
  // The same files again change nothing: that dialog has nothing of its own to undo.
  await chooseFiles()
  await ipad.page.getByRole("button", { name: /^(Import|Done)/ }).last().waitFor({ timeout: 40_000 })
  await ipad.page.waitForTimeout(500)
  const go = ipad.page.getByRole("button", { name: /^Import/ }).last()
  if (await ipad.page.getByText("Import Complete").count() === 0) await go.click()
  await ipad.page.getByText("Import Complete").waitFor({ timeout: 30_000 })
  expect(await ipad.page.getByRole("button", { name: "Undo", exact: true }).count()).toBe(0)
  await ipad.page.getByRole("button", { name: "Done" }).click()
  await ipad.page.getByText("Undo Last Import").click()
  await ipad.page.getByRole("button", { name: "Undo Import" }).click()
  await ipad.page.getByText(/^Import undone/).waitFor()
  await until(() => account.rows("flights").map((f) => f.id), (ids) => ids.length === 1 && ids[0] === "mine", "only the pilot's own flight left")
  expect(account.rows("personnel").map((p) => p.id).sort()).toEqual(["c1", "me"])
  expect(ipad.errors).toEqual([])
})

it("the logbook goes out as CSV, as PDF and as a backup", async () => {
  await account.put("flights", [flown("a", "TR452", -3), flown("b", "TR453", -3, { outTime: "03:00", offTime: "03:12", onTime: "03:52", inTime: "04:00" })])
  const phone = await device()
  await open(phone, "/import")
  const save = async (tap: () => Promise<unknown>) => {
    const [file] = await Promise.all([phone.page.waitForEvent("download"), tap()])
    return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) }
  }
  const csv = await save(() => phone.page.getByText("Logbook as CSV").click())
  expect(csv.name).toMatch(/\.csv$/)
  expect(csv.bytes.toString("utf8").trim().split("\r\n")).toHaveLength(3)
  const pdf = await save(async () => {
    await phone.page.getByText("Logbook as PDF").click()
    await phone.page.getByText("Whole Logbook").click()
  })
  expect(pdf.bytes.subarray(0, 5).toString()).toBe("%PDF-")
  const backup = await save(() => phone.page.getByText("Full Backup").click())
  expect(JSON.parse(backup.bytes.toString("utf8")).data.flights).toHaveLength(2)
  // Said on every device, not this one alone.
  await until(() => account.rows("settings")[0]?.backupAt, (v) => typeof v === "number", "when it was made, on the account")
  expect(phone.errors).toEqual([])
})

it("a flight is signed, and reads as sealed afterwards", async () => {
  await account.put("flights", [flown("a", "TR452", -3)])
  const phone = await device()
  await open(phone, "/logbook?selected=a")
  await phone.page.getByText("Tap to sign").click()
  const pad = phone.page.locator("canvas").first()
  const box = (await pad.boundingBox())!
  await phone.page.mouse.move(box.x + 40, box.y + 40)
  await phone.page.mouse.down()
  for (let i = 1; i < 12; i++) await phone.page.mouse.move(box.x + 40 + i * 12, box.y + 40 + (i % 2) * 30)
  await phone.page.mouse.up()
  await phone.page.getByLabel("Licence #").fill("SG-12345")
  await phone.page.getByRole("button", { name: "Save Signature" }).click()
  const [f] = await until(() => account.rows("flights"), (r) => !!r[0]?.signature, "the signature on the server")
  expect(f.signature).toMatchObject({ signerName: "Alan Sample", certified: { flightNumber: "TR452", inTime: "02:00" } })
  // Still the pilot's to finish while it is open; a page to read the next time, its form a tap away.
  await open(phone, "/logbook?selected=a")
  await phone.page.getByText("Alan Sample").last().waitFor()
  expect(await phone.page.getByText("Read Times from Photo").count()).toBe(0)
  await phone.page.getByRole("button", { name: "Edit", exact: true }).click()
  await phone.page.getByText("Scheduled Out").first().waitFor()
  expect(phone.errors).toEqual([])
})
