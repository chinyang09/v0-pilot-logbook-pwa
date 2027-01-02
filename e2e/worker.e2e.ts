/** What the service worker is for: no network, and a newer version. */
import { afterAll, afterEach, beforeEach, expect, it } from "vitest"
import { CAPTAIN, closeAll, closeBrowser, device, flown, ME, newAccount, open } from "./app"

beforeEach(async () => {
  const account = newAccount()
  await account.put("personnel", [ME, CAPTAIN])
  await account.put("flights", [flown("f1", "TR452", -3)])
})
afterEach(closeAll)
afterAll(closeBrowser)

it("opens with no network, straight onto a page never opened here before", async () => {
  const phone = await device({ worker: true })
  // What a sign-in asks the worker for, and how long it takes to have it.
  await phone.page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready
    reg.active!.postMessage({ type: "CACHE_PAGES", pages: ["/", "/logbook", "/crew"] })
    for (let i = 0; i < 100; i++) {
      if (await caches.match("/crew")) return
      await new Promise((r) => setTimeout(r, 200))
    }
    throw new Error("never cached")
  })
  await phone.offline(true)
  const again = await phone.context.newPage()
  const errors: string[] = []
  again.on("pageerror", (e) => errors.push(e.message))
  await phone.page.close()
  await open({ page: again }, "/crew")
  await again.getByText("Alan Sample").waitFor()
  await open({ page: again }, "/logbook")
  // And into a flight, whose form is fetched apart from every page (`lazy-panels.tsx`).
  await again.getByText("TR452").first().click()
  await again.getByRole("textbox", { name: "Remarks" }).waitFor()
  expect(errors).toEqual([])
})

it("an app left open is told of a newer version, and Update moves to it", async () => {
  const phone = await device({ worker: true })
  await open(phone, "/logbook")
  await phone.page.waitForFunction(() => !!navigator.serviceWorker.controller)
  const build = await phone.page.evaluate(() => /\\?"b\\?":\\?"([A-Za-z0-9_-]+)\\?"/.exec(document.documentElement.innerHTML)![1])
  // The same build is nothing new.
  const ask = () => phone.page.evaluate((b) => navigator.serviceWorker.controller!.postMessage({ type: "NEWER_BUILD", path: "/logbook", build: b }), build)
  await ask()
  await phone.page.waitForTimeout(1500)
  expect(await phone.page.getByText("A new version is available").count()).toBe(0)
  // A deploy: the page the server answers with is another build's.
  await phone.context.route("**/logbook", async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, body: (await res.text()).replaceAll(build, "anewerbuild") })
  })
  await ask()
  await phone.page.getByText("A new version is available").waitFor()
  await phone.page.getByRole("button", { name: "Update" }).click()
  await phone.page.getByText("Updated to the latest version").waitFor({ timeout: 15_000 })
  expect(await phone.page.evaluate(() => document.documentElement.innerHTML.includes("anewerbuild"))).toBe(true)
})
