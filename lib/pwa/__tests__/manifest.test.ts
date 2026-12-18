import { describe, expect, it } from "vitest"
import { barColourOf, buildManifest } from "@/lib/pwa/manifest"
import { DEFAULT_SHEET } from "@/lib/theme/apply"

describe("the per-device manifest", () => {
  it("reads only a six-digit hex from the cookie", () => {
    expect(barColourOf("F8F9FB")).toBe("#f8f9fb")
    expect(barColourOf("#f8f9fb")).toBeNull()
    expect(barColourOf("f8f9f")).toBeNull()
    expect(barColourOf("red;x")).toBeNull()
    expect(barColourOf(undefined)).toBeNull()
    expect(barColourOf("system")).toBe("system")
  })

  it("leaves the bar to the phone when the theme follows the phone", () => {
    const m = buildManifest("system")
    expect("theme_color" in m).toBe(false)
    expect(m.background_color).toBe(DEFAULT_SHEET.dark)
  })

  it("paints the navigation bar and the window with the sheet", () => {
    const m = buildManifest("#f8f9fb")
    expect(m.theme_color).toBe("#f8f9fb")
    expect(m.background_color).toBe("#f8f9fb")
  })

  it("falls back to the default dark sheet, and keeps the app's identity", () => {
    const m = buildManifest(null)
    expect(m.theme_color).toBe(DEFAULT_SHEET.dark)
    expect(m.id).toBe("/")
    expect(m.start_url).toBe("/")
    expect(m.icons.length).toBe(4)
  })
})
