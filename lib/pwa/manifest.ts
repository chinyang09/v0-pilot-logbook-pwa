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

/**
 * The rounded icon for "any", and a SOLID square one for "maskable" (Muse
 * audit, Dec 2026): the launcher cuts its own shape out of a maskable icon,
 * and the rounded icon's see-through corners showed through on some Android
 * launchers. Same mark, same place — well inside the maskable safe zone.
 */
const ICONS = [
  {
    "src": "/icon-192.png",
    "sizes": "192x192",
    "type": "image/png",
    "purpose": "any"
  },
  {
    "src": "/icon-maskable-192.png",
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
    "src": "/icon-maskable-512.png",
    "sizes": "512x512",
    "type": "image/png",
    "purpose": "maskable"
  }
]

/**
 * Long-press the installed icon (Android): straight to the photo of the times,
 * a new flight or the logbook. Capture Times (the re-audit, 22 Dec 2026) opens
 * the sector just flown with its photo row lit (`?capture=1`,
 * `flightToComplete`) — a new flight when there is none. New Flight is the
 * logbook's own Add (`?new=flight`), so a blank left untouched is taken back
 * as one made with + is.
 */
const SHORTCUTS = [
  {
    name: "Capture Times",
    short_name: "Capture Times",
    description: "Read the times of the flight just flown from a photo",
    url: "/logbook?capture=1",
    icons: [{ src: "/icon-maskable-192.png", sizes: "192x192", type: "image/png" }],
  },
  {
    name: "New Flight",
    short_name: "New Flight",
    url: "/logbook?new=flight",
    icons: [{ src: "/icon-maskable-192.png", sizes: "192x192", type: "image/png" }],
  },
  {
    name: "Logbook",
    short_name: "Logbook",
    url: "/logbook",
    icons: [{ src: "/icon-maskable-192.png", sizes: "192x192", type: "image/png" }],
  },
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
    // No `window-controls-overlay` (the re-audit, 22 Dec 2026): it puts the
    // page under a desktop window's title bar, and nothing here lays out
    // around `titlebar-area-*` — the header's controls sat under the
    // window's own. Nor `edge_side_panel`: the app is not made for Edge's
    // sidebar. A desktop install is a plain standalone window.
    display: "standalone",
    // The splash and the window under the page; the dark sheet when the
    // phone decides (the app's default theme is dark).
    background_color: colour,
    ...(system ? {} : { theme_color: colour }),
    // Not locked (Muse audit, Dec 2026). "portrait-primary" held Android
    // tablets upright against the landscape iPad layout; iPadOS and iOS never
    // read the field, so an iPhone already turns, and the app is laid out for
    // both. One look on every platform.
    orientation: "any",
    scope: "/",
    id: "/",
    categories: ["productivity", "utilities"],
    icons: ICONS,
    shortcuts: SHORTCUTS,
    // A photo shared from the camera or the gallery lands in the app
    // (Android; iOS has no share target for web apps): the service worker
    // keeps it and the logbook reads it on the sector just flown
    // (`receiveSharedPhoto` in sw.js, `/logbook?capture=shared`).
    share_target: {
      action: "/share-photo",
      method: "POST",
      enctype: "multipart/form-data",
      params: { files: [{ name: "photo", accept: ["image/*"] }] },
    },
  }
}
