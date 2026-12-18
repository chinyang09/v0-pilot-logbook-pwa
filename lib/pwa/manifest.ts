/**
 * The web app manifest, answered per device (`/manifest.json`, rewritten to
 * `/api/manifest`).
 *
 * Android paints an installed app's NAVIGATION BAR (the gesture area under
 * the page) with the manifest's `theme_color`, and its window with
 * `background_color` — not with the page's `<meta name="theme-color">`, which
 * reaches only the status bar. A static manifest is one colour, so it was the
 * dark band's (#090a0d) and a light-theme pilot got a black bar under a light
 * page. The boot script keeps a cookie (`BAR_COOKIE`) on the SHEET's colour of
 * the mode on screen (`--background`, what meets the bar at the foot of the
 * screen), and the manifest is built from it.
 *
 * Chrome reads a changed manifest only when it next checks the installed app
 * for updates (about daily), so a colour in the manifest follows a theme
 * change on that check, not at once — the owner's dark deck over a light
 * gesture bar (Dec 2026). So a device whose theme FOLLOWS THE PHONE (the
 * cookie says "system") gets NO `theme_color`: Chrome then leaves the bar to
 * the platform, which follows the phone's light or dark mode at once, the
 * same mode the app is drawn in. Only a theme forced against the phone needs
 * the colour, and that changes when the pilot changes it — rarely. A
 * manifest has one colour and no dark variant (the spec's override is
 * implemented nowhere yet), so there is no third way.
 */

import { DEFAULT_SHEET } from "@/lib/theme/apply"

const ICONS = [
  {
    "src": "/icon-192.png",
    "sizes": "192x192",
    "type": "image/png",
    "purpose": "any"
  },
  {
    "src": "/icon-192.png",
    "sizes": "192x192",
    "type": "image/png",
    "purpose": "maskable"
  },
  {
    "src": "/icon-512.png",
    "sizes": "512x512",
    "type": "image/png",
    "purpose": "any"
  },
  {
    "src": "/icon-512.png",
    "sizes": "512x512",
    "type": "image/png",
    "purpose": "maskable"
  }
]

/** What the cookie says: a #rrggbb sheet, "system" (the theme follows the phone), or null. */
export function barColourOf(cookie: string | undefined | null): string | null {
  if (cookie === "system") return "system"
  return cookie && /^[0-9a-f]{6}$/i.test(cookie) ? `#${cookie.toLowerCase()}` : null
}

/** The manifest for a device whose sheet is `bar` (the default dark sheet when unknown; no theme colour for "system"). */
export function buildManifest(bar: string | null) {
  const system = bar === "system"
  const colour = bar && !system ? bar : DEFAULT_SHEET.dark
  return {
    name: "OOOI",
    short_name: "OOOI",
    description: "Professional pilot logbook with offline capability",
    start_url: "/",
    display: "standalone",
    display_override: ["window-controls-overlay", "standalone"],
    // The splash and the window under the page; the dark sheet when the
    // phone decides (the app's default theme is dark).
    background_color: colour,
    ...(system ? {} : { theme_color: colour }),
    orientation: "portrait-primary",
    scope: "/",
    id: "/",
    categories: ["productivity", "utilities"],
    edge_side_panel: { preferred_width: 400 },
    icons: ICONS,
  }
}
