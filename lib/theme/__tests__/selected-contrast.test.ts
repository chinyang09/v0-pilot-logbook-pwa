import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { PALETTE_PRESETS, contrast, generatePalette, sanitizeSeed, type Oklch, type PaletteSeed, type ThemeMode } from "@/lib/theme/palette"

/**
 * The selected-thing fill and the words on it (the tab bar, a menu's chosen
 * row, the segmented tabs, a primary button) are MIXED in globals.css, past
 * the generator's own contrast checks: in the dark the chosen tab's label was
 * 4.39:1 (the Jan 2027 audit). Read here as the stylesheet writes them.
 */
const CSS = readFileSync(join(process.cwd(), "app/globals.css"), "utf8")

type Lab = [number, number, number]
const lab = ({ l, c, h }: Oklch): Lab => [l, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)]
const lch = ([l, a, b]: Lab): Oklch => ({ l, c: Math.hypot(a, b), h: (Math.atan2(b, a) * 180) / Math.PI })
/** `color-mix(in oklab, x p%, y)`. */
const mix = (x: Oklch, p: number, y: Oklch): Oklch => lch(lab(x).map((v, i) => (v * p + lab(y)[i] * (100 - p)) / 100) as Lab)
const WHITE: Oklch = { l: 1, c: 0, h: 0 }
const BLACK: Oklch = { l: 0, c: 0, h: 0 }

/** The percentages in force: `:root` is the light theme, `.dark` the dark. */
function percent(token: string, mode?: ThemeMode): number {
  const found = [...CSS.matchAll(new RegExp(`--${token}: color-mix\\(in oklab, var\\(--[a-z-]+\\)(?: (\\d+)%)?, [a-z(-]+\\)?(?: (\\d+)%)?\\)`, "g"))]
  const at = found[mode === "dark" ? 1 : 0]
  if (!at) throw new Error(`--${token} is not in globals.css as it was`)
  return at[1] ? Number(at[1]) : 100 - Number(at[2])
}

const SWEEP: PaletteSeed[] = (["dim", "deep", "black"] as const).flatMap((depth) =>
  [0.05, 0.13, 0.2].flatMap((accentChroma) =>
    Array.from({ length: 24 }, (_, i) => sanitizeSeed({ accentHue: i * 15, accentChroma, groundHue: i * 15, groundTint: 0.5, depth })),
  ),
)

describe("the words on a selected thing", () => {
  for (const mode of ["light", "dark"] as ThemeMode[]) {
    it(`reach 4.5:1 in every palette, ${mode}`, () => {
      for (const seed of [...PALETTE_PRESETS.map((p) => p.seed), ...SWEEP]) {
        const { card, primary } = generatePalette(seed, mode).colors
        const surface = mix(card, percent("on-surface", mode), WHITE)
        const words = mix(primary, percent("on-surface-active-fg", mode), mode === "dark" ? WHITE : BLACK)
        for (const fill of ["on-surface-active", "on-surface-accent"]) {
          const on = mix(primary, percent(fill), surface)
          expect(contrast(words, on), `${fill} ${mode} ${JSON.stringify(seed)}`).toBeGreaterThanOrEqual(4.5)
        }
      }
    })
  }
})

describe("quiet words on a raised surface and on a lit row", () => {
  for (const mode of ["light", "dark"] as ThemeMode[]) {
    it(`reach 4.5:1 in every palette, ${mode}`, () => {
      for (const seed of [...PALETTE_PRESETS.map((p) => p.seed), ...SWEEP]) {
        const { card, background, primary, muted, foreground } = generatePalette(seed, mode).colors
        const surface = mix(card, percent("on-surface", mode), WHITE)
        const at = `${mode} ${JSON.stringify(seed)}`
        // The sidebar's headings; the calendar's, whose face is the sheet.
        for (const face of [surface, background]) {
          expect(contrast(mix(muted, percent("on-surface-muted"), face), face), `muted ${at}`).toBeGreaterThanOrEqual(4.5)
        }
        // `on-selected`: the row open beside the list.
        const lit = mix(card, percent("selected"), primary)
        expect(contrast(mix(foreground, percent("muted-foreground"), card), lit), `row ${at}`).toBeGreaterThanOrEqual(4.5)
      }
    })
  }
})
