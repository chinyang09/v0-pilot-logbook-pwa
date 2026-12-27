import * as h from "./harness.mjs"
import * as f from "./flows.mjs"
await h.resetDb(); await h.launch()
const B = await h.device("B")
const id = await f.createFlight(B)
await h.sleep(4000)
await B.page.goto(`${h.BASE}/account`)
await h.sleep(4000)
// The server becomes unreachable for sync (a dead network, a cold start that fails)…
await B.context.route("**/api/sync", (r) => r.abort())
// …and an edit is made that therefore cannot be pushed.
await f.openFlight(B, id)
await f.setFlightNumber(B, "UNSYNCED1")
await h.sleep(2500)
console.log("queue before:", (await h.local(B, "syncQueue")).length)
await B.page.goto(`${h.BASE}/account`)
await h.sleep(4000)
// The app asks with its own dialog (`appConfirm`), twice: every device, then what is unsynced.
await B.page.locator("button", { hasText: /sign out of all devices/i }).first().click()
let dialogMsg = null
for (let i = 0; i < 12; i++) {
  const box = B.page.locator('[role="alertdialog"]').last()
  const text = (await box.count()) ? await box.innerText().catch(() => "") : ""
  if (/sync/i.test(text)) { dialogMsg = text; await box.locator("button", { hasText: "Cancel" }).click(); break }
  if (/all devices/i.test(text)) await box.locator("button", { hasText: "Sign Out" }).click().catch(() => {})
  await h.sleep(1500)
}
await h.sleep(1500)
console.log("dialog:", dialogMsg)
console.log("url:", B.page.url())
const kept = (await f.getLocal(B, "flights", id))?.flightNumber
const ok = !!dialogMsg && kept === "UNSYNCED1" && (await h.local(B, "syncQueue")).length === 1
console.log(`${ok ? "PASS" : "FAIL"}  sign-out with an unsynced edit asks first, and cancelling keeps the edit (kept=${kept})`)
await h.close()
