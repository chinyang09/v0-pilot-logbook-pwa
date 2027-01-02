import { afterAll, afterEach, beforeEach, expect, it } from "vitest"
import { CAPTAIN, closeAll, closeBrowser, dayFromNow, device, flown, ME, newAccount, open, until } from "./app"

let account: ReturnType<typeof newAccount>
beforeEach(async () => {
  account = newAccount()
  await account.put("personnel", [ME, CAPTAIN])
})
afterEach(closeAll)
afterAll(closeBrowser)

it("every page opens, with nothing wrong on it", async () => {
  await account.put("flights", [flown("f1", "TR452", -3, { pilotRole: "PICUS", pilotFlying: true, picusTime: "01:00", sicTime: "00:00" }), flown("f2", "TR600", 4, { outTime: "", offTime: "", onTime: "", inTime: "", blockTime: "00:00", flightTime: "00:00" })])
  const phone = await device()
  for (const [path, says] of [
    ["/", "Duty"],
    ["/logbook", "TR452"],
    ["/summary", "Not Signed Yet"],
    ["/aircraft", "Aircraft"],
    ["/airports", "Airports"],
    ["/crew", "Alan Sample"],
    ["/notes", "Notes"],
    ["/currencies", "Currencies"],
    ["/fdp", "FDP"],
    ["/discrepancies", "To Check"],
    ["/import", "Full Backup"],
    ["/recently-deleted", "Bin"],
    ["/settings", "Logging"],
  ]) {
    await open(phone, path)
    await phone.page.getByText(says).filter({ visible: true }).first().waitFor({ timeout: 10_000 })
  }
  expect(phone.errors).toEqual([])
})

it("a flight added on the phone is on the iPad, and a later change comes back", async () => {
  const phone = await device()
  const ipad = await device({ ipad: true })
  await open(phone, "/logbook?new=flight")
  const number = phone.page.getByLabel("Flight number")
  await number.fill("TR777")
  await number.blur()
  await until(() => account.rows("flights"), (r) => r.some((f) => f.flightNumber === "TR777"), "the flight on the server")
  await open(ipad, "/logbook")
  await ipad.page.getByText("TR777").first().click()
  const remarks = ipad.page.getByRole("textbox", { name: "Remarks" })
  await remarks.fill("From the iPad")
  await remarks.blur()
  await until(() => phone.page.getByRole("textbox", { name: "Remarks" }).inputValue().catch(() => ""), (v) => v === "From the iPad", "the remark on the phone", 30_000)
  expect([...phone.errors, ...ipad.errors]).toEqual([])
})

it("the same field changed on two devices is said, and the other value can be taken", async () => {
  await account.put("flights", [flown("f1", "TR452", -3, { remarks: "As imported" })])
  const phone = await device()
  const ipad = await device({ ipad: true })
  const type = async (d: typeof phone, words: string) => {
    await open(d, "/logbook?selected=f1")
    const field = d.page.getByRole("textbox", { name: "Remarks" })
    await field.fill(words)
    await field.blur()
  }
  await open(phone, "/logbook?selected=f1")
  await phone.page.getByRole("textbox", { name: "Remarks" }).waitFor()
  await phone.offline(true)
  const field = phone.page.getByRole("textbox", { name: "Remarks" })
  await field.fill("Typed on the phone")
  await field.blur()
  await phone.page.waitForTimeout(1500)
  await type(ipad, "Typed on the iPad")
  await until(() => account.rows("flights")[0].remarks, (v) => v === "Typed on the iPad", "the iPad's words on the server")
  await phone.offline(false)
  await until(() => account.rows("syncConflicts").length, (n) => n > 0, "the conflict on the server")
  await open(ipad, "/discrepancies")
  await ipad.page.getByText("Remarks changed on two devices").waitFor()
  await ipad.page.getByRole("button", { name: "Use the Other" }).click()
  await until(() => account.rows("flights")[0].remarks, (v) => v === "Typed on the phone", "the other words in the record")
  await ipad.page.getByText("Remarks changed on two devices").waitFor({ state: "detached" })
})

it("a deleted flight is in the Bin, and comes back", async () => {
  await account.put("flights", [flown("f1", "TR452", -3)])
  const ipad = await device({ ipad: true })
  await open(ipad, "/logbook")
  const card = ipad.page.locator("[data-swipe-card]", { hasText: "TR452" }).first()
  await card.getByRole("button", { name: "Show actions" }).focus()
  await card.getByRole("button", { name: /delete/i }).click()
  await ipad.page.getByText(/TR452 deleted/).waitFor()
  await until(() => account.rows("flights").length, (n) => n === 0, "the flight in the Bin on the server")
  await ipad.page.getByRole("button", { name: "Undo" }).click()
  await until(() => account.rows("flights").length, (n) => n === 1, "the flight back")
  expect(account.rows("flights")[0].date).toBe(dayFromNow(-3))
})

it("the date wheels open on the flight's date, and a day past a month's end is its last", async () => {
  await account.put("flights", [flown("f1", "TR452", -3, { date: "2026-10-31" })])
  const phone = await device()
  await open(phone, "/logbook?selected=f1")
  await phone.page.getByText("31 Oct 26").first().click()
  const wheels = phone.page.getByRole("dialog")
  await wheels.getByText("Sat, 31 Oct 26").waitFor()
  await wheels.locator("[data-rwp]").nth(1).focus()
  await phone.page.keyboard.press("ArrowDown")
  await wheels.getByText("Mon, 30 Nov 26").waitFor()
  await wheels.getByRole("button", { name: "Save" }).click()
  await until(() => account.rows("flights")[0].date, (d) => d === "2026-11-30", "the date on the server")
})
