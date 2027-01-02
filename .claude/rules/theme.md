---
paths:
  - "lib/theme/**"
  - "app/globals.css"
  - "app/api/manifest/**"
  - "lib/pwa/manifest.ts"
  - "components/appearance-settings.tsx"
  - "components/providers/theme-provider.tsx"
---

# Palettes, generated

## Palettes (`lib/theme/`)

The colour is DATA, and the pilot chooses it: six presets (**Graphite** —
the default — **Horizon**, **Night Ops**, **Classic**, **Evergreen**, **Dusk**)
plus **Custom**, all in Settings › Appearance beside the light/dark/system mode.
The two are orthogonal: a palette has a light and a dark half.

**ONE generator.** A palette is a `PaletteSeed` — accent hue + vividness, the
hue the greys lean toward + how far, and how deep the dark ground is
(`dim`/`deep`/`black`). `generatePalette(seed, mode)` builds every surface and
text token from it. Presets are named seeds and Custom is a seed the pilot
edits, so none of them can come out unreadable: the generator moves the
accent's lightness until it clears 4.5:1 on every surface it lands on, keeps
muted text at 4.5:1 and body text at 7:1, and pulls out-of-gamut colours in
by CHROMA rather than letting the browser clip a channel.
`palette.test.ts` pins all of that for every preset in both modes AND for a
sweep of custom seeds across the whole hue circle at every depth.

| What a palette owns | What it does not |
|---|---|
| background, cards, `--tile` (a card on a flat page), popovers, secondary/muted/input/border, the sidebar, foregrounds, `--primary`, `--ring`, `--chart-1` | the status ramp (met/close/caution/not met mean the same in every palette), `--destructive`, the other chart series |
| | the raised surfaces: `--on-surface` / `--on-surface-active-fg` are DERIVED from `--card` / `--primary` with `color-mix`, so they follow any palette |

**The header band is a step DARKER than the sheet in both themes, and its
buttons a step LIGHTER than the band** (`--chrome`, `--chrome-control`;
`palette.test.ts` pins both, light at the Claude app's 0.951 / 0.982 /
white).

**Every dark half is night-adapted**: a header band (the status bar's
colour) at or below L 0.19, a ground (the sheet) at or below L 0.23, and text a
dimmed off-white (never `#fff`) — a large bright field is what costs a pilot
their dark adaptation. Night Ops is the extreme: a `black` ground and a red
accent.

**Offline by construction — nothing is fetched.** `applyPalette`
(`lib/theme/apply.ts`) writes the generated CSS into ONE
`<style id="oooi-palette">` and into localStorage; `PALETTE_BOOT_SCRIPT`,
inlined in the root layout's `<head>`, puts it back before the first paint on
the next launch, so a cold start shows the chosen palette rather than
flashing Graphite. localStorage holds the RESULT (CSS + the grounds' hex), so
the boot script needs no generator. The preference itself (`display.palette`,
`display.customPalette`) lives in the preferences row in IndexedDB, per
device.

- **The stylesheet wins on SPECIFICITY, not order** — `html:root` /
  `html.dark` against globals.css's `:root` / `.dark` — so it does not matter
  where the `<style>` lands.
- **globals.css carries the DEFAULT palette, generated.** The two blocks
  marked `palette:light` / `palette:dark` are Graphite exactly as the
  generator builds it, and `palette.test.ts` fails if they drift: they are what
  renders before a palette is applied, so a mismatch is a first frame in a
  different colour. Change a colour in the generator or a seed, then
  regenerate those blocks — never hand-edit them.
- **The provider applies the palette only once preferences have LOADED.**
  Before that the boot script has already painted the last palette; applying
  the in-memory default over it flashed Graphite on every launch.
- **Choosing a palette moves nothing.** The chosen card's tick rides on its
  swatch's corner; in the text column it took the words' width, wrapped the
  description and shifted the grid.
- **The custom editor previews LIVE on the whole app** — rAF-batched
  `applyPalette` while a slider moves — and commits to the preference 400ms
  after it settles. Committing per step re-rendered every consumer of the
  preferences context at slider rate.
- **The status bar follows the mode actually on screen, live.** The boot
  script creates the ONE `<meta name="theme-color">` and keeps it on the
  current mode's ground through a MutationObserver on `<html>`'s class
  (`DEFAULT_GROUND` before any palette is stored; `syncThemeColor` re-runs it
  for a new palette). Two bugs it replaces: the tag came from the layout's
  `viewport.themeColor`, and Next put that static pair (keyed to the OS's
  dark/light) back on every client navigation, so a light-theme pilot on a
  dark-mode phone got a dark bar on every page after the first; and the sync
  ran in the preferences provider's effect on `resolvedTheme`, which runs
  BEFORE next-themes' own effect sets the class, so it read the old mode and
  the bar only changed on the next launch. `public/offline.html` still
  carries Graphite's values. (An installed iOS app
  ignores theme-color: `black-translucent` draws white status-bar text over
  the page, read once at launch.)
- **A preferences row with no mode in it is NOT "dark".** The provider takes
  the mode next-themes is actually showing; holding the in-memory default meant
  the first unrelated setting saved (choosing a palette, say) wrote "dark" into
  the row and the next launch flipped a light-mode pilot to dark.

Scheduled (unflown) flights are drawn in the accent (`text-primary` on the
logbook card and the calendar bar): planned is the accent, whatever it is. The
text says it; the card carries no accent BORDER as well (the owner: a flight
still to fly does not need one). Their SECONDARY text
(month, aircraft, flight number) is `.text-primary-muted`, the accent mixed
toward `--muted-foreground` — never the accent at a fraction of its opacity,
which let the card through at 3.6:1.

## Things to avoid

- Do not hardcode a surface or accent colour, and do not hand-edit the `palette:light` / `palette:dark` blocks in globals.css — colour is generated from a `PaletteSeed` (`lib/theme/palette.ts`), and those blocks are the default palette's output, pinned by `palette.test.ts`. A new preset is a new SEED; a rule about colour goes into the generator, where every preset and every custom palette gets it. Keep every dark half night-adapted (the band ≤ L 0.19 and the ground ≤ 0.23, text never `#fff`), and the band a visible step under the ground (`CHROME_STEP`, ≥ 0.045 — at 0.07 on 0.13 a phone showed one black), do not give a card on a flat page and one on the sheet the same dark tone (`--tile`), check the status inks on `--control` as well as the cards when a surface gets lighter, keep the palette off the status ramp and `--destructive`, and keep a scheduled (unflown) flight in the accent
- Do not fetch anything to choose, edit or restore a palette, and do not apply the stored palette before the preferences row has loaded — the boot script has already painted it from localStorage, and applying the in-memory default first flashes Graphite on every launch
- Do not put `themeColor` back in the layout's `viewport` export, and do not sync the status bar from an effect keyed on `resolvedTheme` — Next re-renders the static tags on every client navigation (the bar went dark again on the second page), and the effect runs before next-themes sets the class (the bar lagged a launch behind). The boot script owns the tag and follows the class
- Do not tell the layers apart with shadows and rims — ground, card and control are generated tones (`--background` / `--card` / `--control`), each a visible step from the one under it; a rim and a shadow belong only to a surface that floats. Do not put `bg-card/70` or a `shadow-sm` on a card
- Do not put a header button on `--control` — buttons on the band are `--chrome-control`, a step LIGHTER than the band (white in the light), where `--control` is the grey of a button on a card
- Do not change the default dark palette's band or sheet without regenerating the iOS launch images (`scripts/generate-startup-images.mjs`)
- Do not give the manifest a `theme_color` while the theme follows the phone — Chrome takes it only at its daily update check, and a phone switched dark kept a light bar under a dark app until then; without one the phone colours the bar at once. And do not put a static manifest back in `public/`, give it a fixed `theme_color`, change its URL, or drop `crossOrigin="use-credentials"` from its link — `/api/manifest` answers each device's sheet colour from the boot script's `oooi-bar` cookie, which is what colours Android's navigation bar; and keep the worker's manifest network-first
- Do not render a `<meta name="color-scheme">` (Next's `viewport.colorScheme`) — Next re-inserts metadata on client navigations and Chrome restyles the whole document for it; `color-scheme` is set on <html> by next-themes and by globals.css
- Do not put `--primary` on `--on-surface-active` — a 32% tint of a colour is the same hue at a similar lightness, which is exactly why the active action button read as barely selected. The label is `--on-surface-active-fg`, the primary pushed AWAY from the fill (lighter on dark, darker on light) so it still reads as the accent
