---
paths:
  - "public/sw.js"
  - "public/offline.html"
  - "lib/pwa/**"
  - "app/api/manifest/**"
  - "components/service-worker-register.tsx"
  - "components/pwa-install-prompt.tsx"
  - "hooks/use-service-worker.ts"
  - "lib/storage/**"
  - "lib/utils/chunk-recovery.ts"
  - "scripts/generate-startup-images.mjs"
---

# Offline, the service worker, updates, install

## PWA Details

**Offline and update rules (Oct 2026 audit):**

- **A new service worker WAITS.** `install` no longer calls `skipWaiting()`:
  it activated under every open tab and the page reloads on
  `controllerchange`, so a deploy reloaded the app mid-edit. The page reloads
  only for an update the user asked for (`applyServiceWorkerUpdate`'s own
  listener), never on the FIRST install's `clients.claim` — that
  restarted a new user's registration or passkey ceremony once the OCR models
  had downloaded. A worker already waiting at load shows the update banner.
- **An app left open is told of a newer BUILD** (`NEWER_BUILD`, 2 Jan 2027). Most
  deploys leave `sw.js` alone, so no new worker installs, and an iPad never closed
  ran last week's version until it was. On the hourly check, or coming back after
  an hour, the worker fetches the page it is on, and if another build answers, keeps
  that page with its files and says so: the same banner, and Update starts from the
  page already kept.
- **Update answers the TAP** (`applyServiceWorkerUpdate`; the owner, Dec 2026:
  "clicking update doesn't collapse the banner and not sure if there's any
  update"). The banner goes at once and a toast says "Updating…"; the new
  worker is told to take over and the page reloads on `controllerchange`, on
  its `activated`, or after 4s, whichever is first — and straight away when
  no worker is waiting (another tab already activated it, which is what left
  the tap doing nothing). After the reload, "Updated to the latest version"
  (`announceUpdated`, a sessionStorage flag). The reload takes the screen with
  it (31 Dec 2026), so a form not saved or a signature drawn is asked about
  first, "Medical not saved · Update Anyway" (`holdUnsaved` / `unsavedNow`,
  `lib/utils/unsaved.ts`), and it never comes within a second of the tap: a
  flight edited just before has saved itself.
- **The update banner MOVES the whole app down** (31 Dec 2026, the owner: "with
  the "upgrade" banner flight deck expanded card "broke""). Opening a card
  measured how far the timeline was from where it sticks down the SCREEN, so
  under the banner it scrolled the deck down by the banner's height each time
  and grew the card from the wrong place. A position is compared within the
  scroller (its own rect taken off), never with the screen's top. An open card
  follows the banner in the same frame: the page's box and the deck's probe are
  observed as well as the deck (`flushSync(remeasure)`), and the surface's box is
  motion values set by `jump` (`WidgetSheet`; left to `animate` it was over the
  timeline for two frames). Check: a page drawn under the banner on a screen that
  much taller is the page without it, pixel for pixel (23 phone screens were).
- **`/_next/static` chunks live in `ASSET_CACHE`, apart from the 150-entry
  dynamic FIFO.** A hit never re-puts, so the oldest entries were the
  framework and main-app chunks, and a month of per-flight pages evicted them:
  an offline cold start then got cached HTML and a 503 for main-app.js.
  It holds about three builds (600 entries; a build is ~160 files), trimmed
  oldest first to 90% — but never a file a cached page names
  (`trimAssetCache`): a file unchanged across deploys keeps its FIRST entry,
  so plain FIFO would drop exactly the files every page still starts from.
- **A cached page is served only with ALL its files** (`assetsOf`,
  `missingAssets`, `storePage` in `sw.js`, Dec 2026). Pages are cache-first
  and Vercel's production domain serves only the CURRENT deploy's
  `/_next/static` files, so a cached page whose scripts the worker did not hold
  opened BLANK after two deploys between launches (measured: five core chunks
  404, nothing on screen). Now a page is served from the cache only when every
  script and stylesheet it names is cached; otherwise the network is asked
  first (4s), the cached page the fallback. A page is STORED — the background
  refresh, `CACHE_PAGES` — only after its files are, so the cache never holds
  a page it cannot start. The page also hands the worker the files it started
  from (`CACHE_ASSETS`, at idle): on a first visit, before the worker
  controlled it, none of them passed through the worker.
- **A page's own code counts among its files** (25 Dec 2026). `ASSET_RE` stopped
  at a ")", and every signed-in page's code is under `app/(app)/`, so no page was
  ever stored or checked with its own chunk: with no signal, a page not yet
  opened on that build died, the recovery then dropped its cached copy, and the
  Flight Deck opened at its address. `healCaches` now also fetches a page of this
  build whose files are missing, the flight shell is stored with its own, and
  `recoverFromChunkError` drops nothing when the server does not answer
  (`NEEDS_CONNECTION`). Tested by a fresh profile that opened only the Flight
  Deck, then cold-started every route offline
  (`PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1`, so stubs reach the worker).
- **The PDF reader is fetched ahead** (`lib/utils/pdf-reader.ts`): two chunks,
  ~530KB gzipped, at idle on the Briefing and Import pages, once per build,
  mobile data included, not with Data Saver. A PDF saved to the phone at the gate
  is then read in the air.
- **A launch that ran an older build moves to the new one before first use.**
  The router answers a page payload from another build with a full RELOAD, so
  after a deploy the first tab tap reloaded the app. When the background
  refresh stores a page of a NEWER build, the worker says so (`CACHED_BUILD`,
  also the answer to the page's `WHICH_BUILD` as it starts), and the page
  reloads onto it — only before anything has been touched, in the first 30s,
  at most once a minute (`ooo:sw-build-reload-at`). Measured: the move lands
  inside the first second, and no tap reloads after it.
- **A network that is there but does not answer is treated as DOWN**
  (`netLooksDown`, `sw.js`; the owner, Dec 2026: in the air out of airplane
  mode "many of the functions stopped working until I turn airplane mode on
  and restart the PWA"). The phone says online — a far-off cell tower, an
  in-flight Wi-Fi with no plan — so the page never treated it as offline,
  and the worker waited on the network: a flight's page and an uncached
  file with no time limit, each page payload 4s. Every network read is
  timed now (`fetchWithin`, the HEADERS only, so a slow link that has
  started answering streams its body); a timeout or a failed connection
  marks the network down for a window that GROWS while the failures go on
  (`NET_DOWN_STEPS_MS`: 45s, then 2 min, then 5 min; the audit, 21 Dec 2026:
  a fixed 45s brought the 4s stall back every 45s of a flight), during which whatever
  has a cached answer gets it AT ONCE and the rest get a short wait
  (`patienceMs`: 4s, an API read 8s, else 30s); the first answer marks it up.
  An abort by the page says nothing about the network. The SYNC reads the
  same state: a cycle whose request failed or got the worker's offline stub
  (`X-SW-Offline`) ends "offline", not "error" — "Sync failed" for a whole
  flight was the badge calling no internet a fault (`unreachable` in
  `sync-service.ts`) — and the Flight Deck's re-checks (gates, weather) are
  greyed while the sync says offline (`WidgetAction.online`).
- **Weather is kept on the device** (`hooks/use-airport-weather.ts`,
  localStorage, 60 stations, 36h): `/api/` stays network-only, so before this
  an offline reload left the Weather section and the wind card empty. The
  copy shows as "Saved copy · checked 3h 12m ago" once an ask has failed.
- **Page payloads (RSC requests) are NETWORK-FIRST** (4s, the cache the
  offline fallback). Served cache-first, a payload from an earlier deploy
  turned the first tap into that reload. The router keeps what it fetched for
  the life of the page (`staleTimes`), so this is about one request per page
  per launch, mostly the idle prefetch.
- **The catch-all caches SAME-ORIGIN only.**
- **Inter is the app's own** (`public/fonts/inter/`, Dec 2026): the Latin
  faces are precached, the rest cached on first use like any same-origin file.
- **The OCR files are NOT fetched by the worker's install** (Muse audit, Dec
  2026): it downloaded ~27MB for every visitor, the sign-in page's included.
  The SIGNED-IN app asks (`OCRModelsPreloader` in the `(app)` layout →
  `CACHE_OCR_MODELS`; `checkStorageOnLaunch` → `HEAL_CACHES` with `models:
  true`) at idle, only when `mayFetchOfflineOcr` (`lib/ocr/offline-download.ts`)
  says the network is not metered or data-saving and the storage has room
  four times over. Settings › Storage & Offline says whether offline photo
  reading is ready and downloads it by hand. An install that already holds
  the files still refreshes a changed one (`refreshModel`).
- **The caches are named `oooi-*`** (were `skylog-*`). The install COPIES each
  old cache into its new name (`adoptOldCaches`) before the activate deletes
  the old ones, so the rename re-downloads nothing.
- **Security headers** (`next.config.mjs`): nosniff, never framed
  (`X-Frame-Options: DENY` + `frame-ancestors 'none'`), `Referrer-Policy`,
  a `Permissions-Policy` off the microphone and location, and the full
  CSP, ENFORCED since Jan 2027 (`CONTENT_SECURITY_POLICY`; report-only before).
  Everything is same-origin, so a script, a picture or a request from anywhere
  else is refused: nineteen pages, a PDF import, a photo read on the device and
  the three exports ran under it with nothing blocked. A new outside source has
  to be added there, and tried in the BUILT app (development alone allows `eval`).
  The fixed models and keys (`ch_PP-OCRv4_*`, `ppocr_keys_v1.txt`) and the
  fonts are cached for a year (a new one is a new name); the ONNX runtime is
  not — it follows `onnxruntime-web` at the same URL.
- **The manifest** is not orientation-locked (`"any"`; iOS never read it, and
  "portrait-primary" held Android tablets upright), has a SOLID square
  maskable icon (`icon-maskable-*.png` — the rounded one's corners showed
  through on Android launchers) and Android shortcuts: Capture Times
  (`/logbook?capture=1`, the re-audit, Dec 2026 — see Camera OCR), New Flight
  (`/logbook?new=flight`, the logbook's own Add) and Logbook. It takes a
  shared photo (`share_target`). No `window-controls-overlay` and no
  `edge_side_panel` (the re-audit): nothing lays out around
  `titlebar-area-*`, so a desktop install put the header under the window's
  own controls — a desktop install is a plain standalone window. iOS gets a solid
  180px `apple-touch-icon.png`; `/favicon.ico` exists.
- **Every route is cached for an offline cold start** (`OFFLINE_PAGES` in
  `auth-provider.tsx`), not just the five list tabs.
- **`navigator.storage.persist()` is requested** at sign-in and boot. Without
  it IndexedDB — and the sync queue in it — is best-effort and evictable.
- **A launch CHECKS the offline cache instead of re-filling it**
  (`checkStorageOnLaunch`, `lib/storage/durability.ts`, at idle a few
  seconds in, online only): persistence asked, the storage estimate logged,
  and `HEAL_CACHES` to the worker (`healCaches`) — it puts back a precache
  file, an OCR model, a page or a shell only when MISSING (the browser may
  have evicted part of the storage) or, for a page, of another build than
  the one running, and trims the caches when storage is at 80% of the quota.
  A signed-in launch used to send `CACHE_PAGES`: every offline page and the
  shells over the network on every start. `CACHE_PAGES` is still sent once
  after a sign-in. A wiped IndexedDB heals by itself (no cursors → a full
  pull).
- **An OCR model is re-downloaded only when it CHANGED** (`refreshModel` in
  sw.js, asked with the cached copy's ETag). The install ran on every worker
  update and fetched all five files (~16MB) whatever the cache held; the
  runtime files must still follow a new onnxruntime-web, which is why they
  are re-asked rather than skipped.
- **iOS launch screens** (`apple-touch-startup-image`,
  `scripts/generate-startup-images.mjs` → `public/splash/`,
  `lib/pwa/startup-images.ts`, `appleWebApp.startupImage`): the app's EMPTY
  FRAME per device — the header band (`#090a0d`, `--chrome`, the status
  bar's colour) down to where the bar ends (the top inset + `--bar-h`) and
  the sheet (`#17191c`, `--background`) with its rounded top corners — so
  the first paint lands on the same picture rather than after a white
  screen. 22 devices × 2 orientations, ~187KB. The default palette's dark
  half: regenerate after changing it, and add a new iPhone's size to the
  table (one missing gets the white screen). Android's splash and its
  navigation bar are the manifest's `background_color` / `theme_color`, both
  the SHEET of the theme on screen (below). The stale `#05080B` (the tile colour, the global
  error page) is gone.
- **The offline OCR engine's code is fetched while online** (`warmBrowserOCR`,
  at idle, after a 3s floor — it starts the OCR worker, which pulls its own
  chunk and ONNX Runtime's JavaScript), and a failed load is retried rather
  than cached as the answer. The models and the WASM runtime are precached by
  the service worker at install.
- **The install banner sits ABOVE the edge-to-edge chrome, and the chrome
  knows it** (`pwa-install-prompt.tsx`, a browser tab only). It is in layout
  flow at the top of the shell, so the panels move down with it — but every
  VIEWPORT-fixed surface did not: the mobile flight overlay, the signature
  pad, the duty dialog and the import review were all anchored to the top of
  the screen, under the banner. While it is up it publishes
  `--install-banner-height` (fixed surfaces add it) and zeroes `--top-inset`:
  the banner is topmost, so IT clears the status bar, and `--chrome-top`,
  `.pt-chrome-bar`, `.pt-safe` and the nav pill read `--top-inset` instead of
  the raw `env(safe-area-inset-top)` so they do not clear it a second time.
  A new fixed surface under the banner reads those two variables, never the
  env() directly.
- **Chromium's install offer is captured at MODULE scope and spent on the
  first tap.** `beforeinstallprompt` can fire before hydration (a mount-effect
  listener missed it, so the banner never showed), and `prompt()` works ONCE
  per event — keeping the event after a declined dialog left an Install
  button that threw. A declined dialog counts as a dismissal (7 days). The
  "Open" button that appeared after `appinstalled` is gone: a tab cannot launch
  the installed app, so it only reloaded the page.
- **A database that fails to open is retried and SAID** (`retryDBOpen`,
  `StorageNotice`). It used to be final, and every page showed its EMPTY state
  — "NO FLIGHTS YET" over a full logbook.

- **Service worker** (`public/sw.js`): precaches static assets, login page, and OCR models; runtime caches app routes and CDN resources; versioned caches (v4)
- **Manifest** (`/manifest.json`, rewritten to `/api/manifest`, built by `lib/pwa/manifest.ts`): standalone display mode (no window controls overlay, Dec 2026) — answered PER DEVICE.
- **Android's navigation bar follows the theme** (the owner, Dec 2026: "mine is black while the other PWA … is light blue. Make it theme aware"). Chrome paints an installed app's navigation bar (the gesture area) with the manifest's `theme_color` and its window with `background_color` — the page's `<meta name="theme-color">` reaches the STATUS bar only. The static manifest carried the dark band (#090a0d), so a light theme sat over a black bar. Now the boot script keeps a cookie, `oooi-bar` (`BAR_COOKIE`), on the SHEET's colour (`--background`, `paletteSheetHex`, `DEFAULT_SHEET` #f8f9fb / #121417) of the mode on screen — the sheet is what meets the bar at the foot of the screen, as the band meets the status bar at the top — and `/api/manifest` answers `theme_color` and `background_color` with it (the dark sheet without one). The link is `crossOrigin="use-credentials"` (the root layout, not `metadata.manifest`): a manifest is fetched WITHOUT cookies otherwise. The worker serves it network-first. The URL stays `/manifest.json`, the one every installed app was made from. Chrome takes a changed manifest only when it next checks the installed app for updates (about daily; a reinstall at once), so a colour in the manifest follows a theme change then, not on the tap — the owner's dark deck over a LIGHT gesture bar (Dec 2026). So a device whose theme FOLLOWS THE PHONE ("System") keeps the cookie on `system` and its manifest names NO `theme_color`: Chrome then leaves the bar to the platform, which follows the phone's light or dark mode at once — the mode the app is drawn in. Only a theme forced against the phone carries its sheet's colour, and that changes when the pilot changes it. A manifest has one colour and no dark variant (the spec's override is implemented nowhere, Dec 2026; reports from other apps: Chrome 153–155 black, 156+ `theme_color` when present, else the phone's), so there is no third way. Appearance's mode buttons re-run the sync (`syncThemeColor`) because System ⇄ the same mode moves no class. Measured in Chromium: the light sheet in light, the dark sheet in dark, no `theme_color` in System.
- **Offline fallback**: full offline operation with cached data; `offline.html` as last resort
- **OCR models** (~16MB): cached by service worker after first load

## Things to avoid

- Do not put the OCR files back in the service worker's install, or fetch them for a signed-out visitor or on a metered network unasked — `mayFetchOfflineOcr` decides, and Settings › Storage & Offline is the pilot's own download (Muse audit, Dec 2026)
- Do not rename the caches without carrying the old ones over (`adoptOldCaches`) — a rename that drops them re-downloads every installed app's 27MB of OCR files
- Do not listen for `beforeinstallprompt` in a component — the install banner's module captures and spends it at page load, before any page mounts. Read the offer through `useInstallOffer()` (`pwa-install-prompt.tsx`); the account page's own listener never saw an offer, so its Install button only ever showed manual steps
- Do not narrow `ASSET_RE` in sw.js, or store a page or shell but through `storePage`; and do not call `import("unpdf")` anywhere but `loadPdfReader`
- Do not call `skipWaiting()` on install or reload on every `controllerchange` — a new worker waits for the user's "Update"; and do not put `/_next/static` back in the trimmed dynamic cache
- Do not serve a cached page whose files the worker does not hold, or store a page before its files — `missingAssets` / `storePage` in `sw.js`; after two deploys such a page opened blank. And do not serve a page payload (RSC) cache-first: one from another build makes the router reload the whole app
- Do not trim the worker's asset cache by age alone — `trimAssetCache` keeps every file a cached page names
- Do not re-fetch every offline page on launch, or an OCR model the cache holds unchanged — `HEAL_CACHES` puts back only what is missing or of another build, `refreshModel` asks with the ETag
- Do not reload the app on a tap without asking `unsavedNow()`; and a form with a Save of its own outside `DetailFormPanel` holds itself (`holdUnsaved`)
- Do not let the Update button wait silently on a worker that may never come — collapse the banner, toast, and reload on takeover, activation, a 4s fallback, or at once with nothing waiting
