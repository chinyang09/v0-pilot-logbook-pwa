/**
 * Applying a palette in the browser — the DOM half of `palette.ts`.
 *
 * The generated stylesheet goes into ONE `<style id="oooi-palette">` and into
 * localStorage, so the next launch can put it back before the first paint
 * (`PALETTE_BOOT_SCRIPT`, inlined into the root layout's `<head>`). Everything
 * is local: no request is made to pick, edit or restore a palette, which is
 * what keeps it working offline and in an installed PWA cold-started with no
 * network.
 *
 * localStorage holds the RESULT (the CSS text and the two ground colours), not
 * the seed, so the boot script stays a few lines with no generator in it. The
 * preference itself — which palette, and the custom seed — lives in the
 * user's preferences row in IndexedDB; this is a paint cache in front of it.
 */

import { paletteGroundHex, paletteSheetHex, paletteStylesheet, type PaletteSeed, type ThemeMode } from "@/lib/theme/palette"

export const PALETTE_STORAGE_KEY = "oooi-palette"
const STYLE_ID = "oooi-palette"

interface StoredPalette {
  css: string
  ground: Record<ThemeMode, string>
  /** The sheet's colour per mode — what the manifest gives Android's navigation bar. */
  sheet?: Record<ThemeMode, string>
}

/**
 * The default (Graphite) header band colours (`--chrome`, the status bar's),
 * for a launch with no stored palette yet.
 * `palette.test.ts` pins them to what the generator builds for the default.
 */
export const DEFAULT_GROUND: Record<ThemeMode, string> = { light: "#eeeff0", dark: "#090a0d" }

/**
 * The default palette's SHEET colours (`--background`), for a launch with no
 * stored palette yet — what the manifest paints the navigation bar with.
 * `boot-script.test.ts` pins them to the generator.
 */
export const DEFAULT_SHEET: Record<ThemeMode, string> = { light: "#f8f9fb", dark: "#121417" }

/**
 * The cookie the boot script keeps on the sheet colour of the mode on screen
 * (hex, no "#"), or "system" while the theme follows the phone's, for
 * `/api/manifest`. Android paints an installed app's
 * NAVIGATION BAR with the manifest's `theme_color` — not the page's
 * `<meta name="theme-color">`, which reaches only the status bar — and a
 * manifest has one colour, so the manifest is answered per device from this.
 */
export const BAR_COOKIE = "oooi-bar"

/**
 * Inlined into `<head>` (see `app/layout.tsx`): re-applies the last palette
 * before anything paints, so a cold start does not flash the default colours
 * first. Plain ES5, never throws — storage can be unavailable (private mode,
 * cleared site data), and then the default palette in globals.css stands.
 *
 * It also OWNS `<meta name="theme-color">` — the colour Android paints the
 * status bar with — and keeps it on the header band's colour (`--chrome`) of
 * the mode on screen:
 *
 * - The tag is created here, outside React. When Next rendered it from the
 *   layout's `viewport.themeColor`, a client navigation put the static pair
 *   back (keyed to the OS's dark/light, not the app's), so a light-theme
 *   pilot on a dark-mode phone got a dark bar again on every page after the
 *   first.
 * - It also keeps the `oooi-bar` cookie (`BAR_COOKIE`) on the SHEET's colour
 *   of that mode, which the manifest reads for Android's navigation bar — or
 *   on "system" while the app's theme follows the phone's, and the manifest
 *   then names NO `theme_color`, so Chrome leaves the bar to the phone, which
 *   changes it the moment the phone changes (lib/pwa/manifest.ts).
 * - It follows the `dark` class through a MutationObserver. next-themes sets
 *   that class in its own effect, which runs AFTER the effects of everything
 *   inside it — so the preferences provider's sync read the OLD class on a
 *   theme change and the bar only caught up on the next launch.
 */
export const PALETTE_BOOT_SCRIPT = `(function(){var d=document,w=window;try{var p=JSON.parse(localStorage.getItem(${JSON.stringify(
  PALETTE_STORAGE_KEY
)})||"null");if(p&&typeof p.css==="string"){var s=d.createElement("style");s.id=${JSON.stringify(
  STYLE_ID
)};s.textContent=p.css;d.head.appendChild(s);w.__oooiGround=p.ground;w.__oooiSheet=p.sheet}}catch(e){}try{var m=d.createElement("meta");m.name="theme-color";d.head.appendChild(m);var mode=function(){var t=null;try{t=localStorage.getItem("theme")}catch(e){}if(t==="system")t=w.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";return t==="light"?"light":"dark"};var sync=function(){var g=w.__oooiGround||${JSON.stringify(
  DEFAULT_GROUND
)};var c=d.documentElement.className;var k=/(^|\\s)dark(\\s|$)/.test(c)?"dark":/(^|\\s)light(\\s|$)/.test(c)?"light":mode();if(m.content!==g[k])m.content=g[k];var b=(w.__oooiSheet||${JSON.stringify(
  DEFAULT_SHEET
)})[k],tv=null;try{tv=localStorage.getItem("theme")}catch(e){}if(tv==="system")b="#system";if(b)try{var v=${JSON.stringify(BAR_COOKIE)}+"="+b.slice(1);if((";"+String(d.cookie).replace(/ /g,"")+";").indexOf(";"+v+";")<0)d.cookie=v+";path=/;max-age=31536000;samesite=lax"}catch(e){}};w.__oooiSyncThemeColor=sync;sync();new MutationObserver(sync).observe(d.documentElement,{attributes:true,attributeFilter:["class"]})}catch(e){}})()`

let lastCss: string | null = null

/** Put a palette on the page and remember it for the next launch. */
export function applyPalette(seed: PaletteSeed) {
  if (typeof document === "undefined") return
  const css = paletteStylesheet(seed)
  const ground = paletteGroundHex(seed)
  const sheet = paletteSheetHex(seed)
  if (css !== lastCss) {
    lastCss = css
    let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null
    if (!style) {
      style = document.createElement("style")
      style.id = STYLE_ID
      document.head.appendChild(style)
    }
    if (style.textContent !== css) style.textContent = css
  }
  const w = window as Window & { __oooiGround?: Record<ThemeMode, string>; __oooiSheet?: Record<ThemeMode, string> }
  w.__oooiGround = ground
  w.__oooiSheet = sheet
  try {
    const stored: StoredPalette = { css, ground, sheet }
    localStorage.setItem(PALETTE_STORAGE_KEY, JSON.stringify(stored))
  } catch {
    // Storage unavailable: the palette still applies for this session.
  }
  syncThemeColor()
}

/**
 * Point `<meta name="theme-color">` at the ground of the mode actually on
 * screen — the `dark` class next-themes sets, not the OS preference (a pilot
 * who chose Light on a dark-mode phone would otherwise get a dark status bar
 * over a light page). The boot script's observer does this on every class
 * change; this is the call for a new PALETTE, where the class has not moved.
 */
export function syncThemeColor() {
  if (typeof window === "undefined") return
  ;(window as Window & { __oooiSyncThemeColor?: () => void }).__oooiSyncThemeColor?.()
}
