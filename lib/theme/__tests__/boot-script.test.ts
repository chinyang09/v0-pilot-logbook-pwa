import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { BAR_COOKIE, DEFAULT_GROUND, DEFAULT_SHEET, PALETTE_BOOT_SCRIPT, PALETTE_STORAGE_KEY } from "@/lib/theme/apply"
import { DEFAULT_PALETTE_ID, paletteGroundHex, paletteSheetHex, resolveSeed } from "@/lib/theme/palette"

/**
 * The boot script runs in `<head>` before anything else, so it is exercised
 * here against a hand-built stand-in for the handful of DOM calls it makes.
 */
function boot(opts: { storage?: Record<string, string>; osDark?: boolean } = {}) {
  const storage = opts.storage ?? {}
  const head: { children: Record<string, unknown>[] } = { children: [] }
  const root = { className: "" }
  let observer: (() => void) | null = null
  const win: Record<string, unknown> = {
    matchMedia: () => ({ matches: !!opts.osDark }),
  }
  const jar: Record<string, string> = {}
  const doc = {
    get cookie() {
      return Object.entries(jar)
        .map(([k, v]) => `${k}=${v}`)
        .join("; ")
    },
    set cookie(line: string) {
      const [pair] = line.split(";")
      const [k, v] = pair.split("=")
      jar[k] = v
    },
    head: { appendChild: (el: Record<string, unknown>) => head.children.push(el) },
    documentElement: root,
    createElement: (tag: string) => ({ tag }),
  }
  const localStorage = { getItem: (k: string) => storage[k] ?? null }
  class MutationObserver {
    constructor(cb: () => void) {
      observer = cb
    }
    observe() {}
  }
  new Function("document", "window", "localStorage", "MutationObserver", PALETTE_BOOT_SCRIPT)(
    doc,
    win,
    localStorage,
    MutationObserver
  )
  const meta = () => head.children.find((c) => c.name === "theme-color") as { content?: string }
  const setClass = (c: string) => {
    root.className = c
    observer?.()
  }
  const bar = () => jar[BAR_COOKIE]
  return { meta, setClass, win, bar }
}

describe("PALETTE_BOOT_SCRIPT — the status bar colour", () => {
  it("defaults to the default palette's grounds", () => {
    expect(DEFAULT_GROUND).toEqual(paletteGroundHex(resolveSeed(DEFAULT_PALETTE_ID, undefined)))
  })

  it("reads the stored theme before next-themes has set a class", () => {
    expect(boot().meta().content).toBe(DEFAULT_GROUND.dark) // next-themes' default is dark
    expect(boot({ storage: { theme: "light" } }).meta().content).toBe(DEFAULT_GROUND.light)
    expect(boot({ storage: { theme: "system" }, osDark: false }).meta().content).toBe(DEFAULT_GROUND.light)
  })

  it("follows the class on screen, whatever the OS prefers", () => {
    const b = boot({ osDark: true })
    b.setClass("light")
    expect(b.meta().content).toBe(DEFAULT_GROUND.light)
    b.setClass("dark")
    expect(b.meta().content).toBe(DEFAULT_GROUND.dark)
  })

  it("uses the stored palette's grounds", () => {
    const ground = { light: "#ffffff", dark: "#000000" }
    const b = boot({ storage: { [PALETTE_STORAGE_KEY]: JSON.stringify({ css: "", ground }), theme: "light" } })
    expect(b.meta().content).toBe("#ffffff")
    b.setClass("dark")
    expect(b.meta().content).toBe("#000000")
  })

  it("exposes the sync for a new palette", () => {
    const b = boot()
    b.win.__oooiGround = { light: "#111111", dark: "#222222" }
    ;(b.win.__oooiSyncThemeColor as () => void)()
    expect(b.meta().content).toBe("#222222")
  })
})

describe("PALETTE_BOOT_SCRIPT — the navigation bar's cookie", () => {
  it("defaults to the default palette's sheets", () => {
    expect(DEFAULT_SHEET).toEqual(paletteSheetHex(resolveSeed(DEFAULT_PALETTE_ID, undefined)))
    // The pages that render without the stylesheet carry it as a plain value.
    const offline = readFileSync(join(process.cwd(), "public/offline.html"), "utf8")
    expect([...offline.matchAll(/--bg: (#[0-9a-f]{6})/g)].map((m) => m[1])).toEqual([DEFAULT_SHEET.dark, DEFAULT_SHEET.light])
    expect(readFileSync(join(process.cwd(), "app/global-error.tsx"), "utf8")).toContain(DEFAULT_SHEET.dark)
    expect(readFileSync(join(process.cwd(), "scripts/generate-startup-images.mjs"), "utf8")).toContain(`SHEET = "${DEFAULT_SHEET.dark}"`)
  })

  it("keeps the cookie on the sheet of the mode on screen", () => {
    const b = boot({ storage: { theme: "light" } })
    expect(b.bar()).toBe(DEFAULT_SHEET.light.slice(1))
    b.setClass("dark")
    expect(b.bar()).toBe(DEFAULT_SHEET.dark.slice(1))
  })

  it("uses the stored palette's sheets", () => {
    const sheet = { light: "#fafafa", dark: "#0b0b0b" }
    const b = boot({
      storage: { [PALETTE_STORAGE_KEY]: JSON.stringify({ css: "", ground: DEFAULT_GROUND, sheet }), theme: "dark" },
    })
    expect(b.bar()).toBe("0b0b0b")
  })

  it("says 'system' while the theme follows the phone, whatever the mode on screen", () => {
    const b = boot({ storage: { theme: "system" }, osDark: false })
    expect(b.bar()).toBe("system")
    b.setClass("dark")
    expect(b.bar()).toBe("system")
  })
})
