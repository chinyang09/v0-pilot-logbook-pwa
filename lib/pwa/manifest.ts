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
 * for updates, so the bar follows a theme change on that check, not at once.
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

/** The cookie's value as #rrggbb, or null when it is not one. */
export function barColourOf(cookie: string | undefined | null): string | null {
  return cookie && /^[0-9a-f]{6}$/i.test(cookie) ? `#${cookie.toLowerCase()}` : null
}

/** The manifest for a device whose sheet is `bar` (the default dark sheet when unknown). */
export function buildManifest(bar: string | null) {
  const colour = bar ?? DEFAULT_SHEET.dark
  return {
    name: "OOOI",
    short_name: "OOOI",
    description: "Professional pilot logbook with offline capability",
    start_url: "/",
    display: "standalone",
    display_override: ["window-controls-overlay", "standalone"],
    background_color: colour,
    theme_color: colour,
    orientation: "portrait-primary",
    scope: "/",
    id: "/",
    categories: ["productivity", "utilities"],
    edge_side_panel: { preferred_width: 400 },
    icons: ICONS,
  }
}
