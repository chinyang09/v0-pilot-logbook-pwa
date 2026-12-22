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

  it("turns with the device, and has a solid icon for the launcher's mask (Muse audit)", () => {
    const m = buildManifest(null)
    expect(m.orientation).toBe("any")
    const maskable = m.icons.filter((i) => i.purpose === "maskable").map((i) => i.src)
    expect(maskable).toEqual(["/icon-maskable-192.png", "/icon-maskable-512.png"])
    expect(m.shortcuts.map((s) => s.url)).toEqual(["/logbook?capture=1", "/logbook?new=flight", "/logbook"])
  })

  it("takes a shared photo, and opens as a plain window on a desktop (the re-audit)", () => {
    const m = buildManifest(null)
    expect(m.share_target).toEqual({
      action: "/share-photo",
      method: "POST",
      enctype: "multipart/form-data",
      params: { files: [{ name: "photo", accept: ["image/*"] }] },
    })
    expect(m.display).toBe("standalone")
    expect("display_override" in m).toBe(false)
    expect("edge_side_panel" in m).toBe(false)
  })
})
