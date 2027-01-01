const CACHE_VERSION = "v7"
// The caches carry the app's name. They carried its OLD one ("skylog") until
// Dec 2026 (Muse audit); the rename COPIES each old cache into its new name
// on install (`adoptOldCaches`), so no installed app downloads anything again
// for it — the OCR files above all.
const CACHE_PREFIX = "oooi-"
const OLD_CACHE_PREFIX = "skylog-"
const STATIC_CACHE = `${CACHE_PREFIX}static-${CACHE_VERSION}`
const DYNAMIC_CACHE = `${CACHE_PREFIX}dynamic-${CACHE_VERSION}`
const CDN_CACHE = `${CACHE_PREFIX}cdn-${CACHE_VERSION}`
const MODELS_CACHE = `${CACHE_PREFIX}models-${CACHE_VERSION}`
// Hashed /_next/static chunks, kept APART from the dynamic cache. They shared
// it once, under a 150-entry FIFO: a hit never re-puts, so the oldest entries
// were exactly the framework and main-app chunks loaded first, and a month of
// per-flight pages and RSC payloads pushed them out — after which an offline
// cold start got cached HTML and a 503 for main-app.js, i.e. a blank app.
const ASSET_CACHE = `${CACHE_PREFIX}assets-${CACHE_VERSION}`
// A build is ~160 files (Dec 2026), so this holds about three builds' worth.
// It was 1200: seven builds of stale chunks, ~35MB of the storage quota, kept
// for no page that could ask for them. The trim never drops a file a cached
// PAGE names (`trimAssetCache`), so the current build's start-up files stay
// however old their entries are — a hashed file that did not change between
// deploys keeps its FIRST entry, and plain FIFO would drop it first.
const ASSET_CACHE_MAX_ENTRIES = 600
// A photo SHARED into the installed app (the manifest's `share_target`, the
// re-audit, 22 Dec 2026), held for the page to take (`takeSharedPhoto`,
// lib/ocr/photo-intent.ts — the same names). One entry, replaced by the next
// share and deleted as the page reads it. Unversioned: an update must not
// drop a photo shared a moment before it.
const SHARE_CACHE = `${CACHE_PREFIX}share`
const SHARED_PHOTO_KEY = "/__shared-photo"
const SHARE_PATH = "/share-photo"

// OCR model files for offline support (critical for offline OCR functionality).
// NOT fetched by the install (Muse audit, Dec 2026): that downloaded ~27MB
// for every visitor, the sign-in page's included. The signed-in app asks for
// them (`CACHE_OCR_MODELS`, `HEAL_CACHES` with `models: true`) at idle, on a
// network the browser does not call metered, with room in the storage — or
// when the pilot asks in Settings › Storage & Offline. An install that
// already holds them keeps them, and refreshes a file that changed.
const OCR_MODEL_FILES = [
  "/models/ch_PP-OCRv4_det_infer.onnx",
  "/models/ch_PP-OCRv4_rec_infer.onnx",
  "/models/ppocr_keys_v1.txt",
  // The in-browser engine's runtime (copied in at build time by
  // scripts/copy-ort-wasm.mjs). Without it precached, the first OCR made
  // offline asked the network for 12MB and failed.
  "/models/ort-wasm-simd-threaded.wasm",
  // Its JavaScript half — also the script every engine THREAD starts from,
  // so offline OCR needs it as much as the binary.
  "/models/ort-wasm-simd-threaded.mjs",
]

// Static assets to precache during install (these don't require auth)
const PRECACHE_ASSETS = [
  "/manifest.json",
  "/icon-192.png",
  "/icon-512.png",
  "/offline.html",
  "/login", // Login page can be cached during install
  "/images/cockpit-bg.webp", // Login page background (a 3000px WebP, 174KB — the 4600px JPEG was 1.25MB)
  // Inter, now served by the app (globals.css): the Latin faces offline from
  // the first launch. The other subsets are cached when a page first uses them.
  "/fonts/inter/inter-v21-latin.woff2",
  "/fonts/inter/inter-v21-latin-ext.woff2",
]

// CDN URLs to cache (will be cached on first use)
const CDN_PATTERNS = ["cdn.jsdelivr.net", "fonts.googleapis.com", "fonts.gstatic.com"]

// Routes that should be cached when visited (runtime caching)
const CACHEABLE_ROUTES = ["/", "/logbook", "/aircraft", "/airports", "/crew", "/roster", "/fdp", "/currencies", "/discrepancies"]

// Cap on DYNAMIC_CACHE entries. Per-flight shells, hashed /_next/static chunks
// from old deploys, and catch-all responses otherwise accumulate unbounded
// until a CACHE_VERSION bump — degrading cache lookups and eating the storage
// quota over months. Everything in this cache is re-fetchable, so evicting the
// oldest entries (Cache API keys() preserve insertion order) is safe: a miss
// just falls through to the network (or the shell/offline fallbacks).
const DYNAMIC_CACHE_MAX_ENTRIES = 150

// Fire-and-forget FIFO trim, called after DYNAMIC_CACHE writes. Never blocks
// or fails a response.
async function trimCache(name, max) {
  try {
    const cache = await caches.open(name)
    const keys = await cache.keys()
    if (keys.length <= max) return
    const excess = keys.slice(0, keys.length - max)
    await Promise.all(excess.map((key) => cache.delete(key)))
  } catch (e) {
    // Trimming is best-effort — never let it surface.
  }
}
const trimDynamicCache = () => trimCache(DYNAMIC_CACHE, DYNAMIC_CACHE_MAX_ENTRIES)

/**
 * Trim the asset cache, oldest first, to 90% of its cap (so the next few puts
 * do not each trim again) — never dropping a file a cached page names.
 */
async function trimAssetCache() {
  try {
    const cache = await caches.open(ASSET_CACHE)
    const keys = await cache.keys()
    if (keys.length <= ASSET_CACHE_MAX_ENTRIES) return
    const keep = new Set()
    const pages = await caches.open(STATIC_CACHE)
    for (const request of await pages.keys()) {
      const response = await pages.match(request)
      if (response && (response.headers.get("content-type") || "").includes("text/html")) {
        for (const asset of assetsOf(await response.text())) keep.add(asset)
      }
    }
    let excess = keys.length - Math.floor(ASSET_CACHE_MAX_ENTRIES * 0.9)
    for (const request of keys) {
      if (excess <= 0) break
      if (keep.has(new URL(request.url).pathname)) continue
      await cache.delete(request)
      excess--
    }
  } catch (e) {
    // Trimming is best-effort — never let it surface.
  }
}

// ---------------------------------------------------------------------------
// A cached PAGE is only as good as the files it names.
//
// Pages are served cache-first, and Vercel's production domain serves only the
// CURRENT deploy's /_next/static files. A cached page whose scripts this worker
// does not hold names files that have gone: after two deploys between launches
// the app opened blank (measured: five core chunks 404, nothing on screen for
// over a minute), and a route chunk missing later turned a tab switch into a
// chunk error and a reload. So a page is served from the cache only when every
// script and stylesheet it names is cached too, and a new page is stored only
// once its files are — a cached page and its files always belong together.
// ---------------------------------------------------------------------------
// A ")" is part of a name: every signed-in page's own code is under "app/(app)/".
// Stopped at one, this never saw a page's own file, so no page was ever checked
// or stored with it: offline, a page not opened on this build died on its code
// (the audit, 25 Dec 2026 — `sw-assets.test.ts`).
const ASSET_RE = /(?:\/_next\/)?static\/(?:chunks|css)\/[^"'\\\s?#]+?\.(?:js|css)(?![\w.])/g

/** Every script and stylesheet a page (or a page payload) names, as /_next/ paths. */
function assetsOf(text) {
  const out = new Set()
  // As the page will ask for it: "[id]" is written both ways in one page, requested one.
  for (const m of text.matchAll(ASSET_RE)) out.add("/_next/" + m[0].replace(/^\/_next\//, "").replaceAll("[", "%5B").replaceAll("]", "%5D"))
  return [...out]
}

/** Those of `urls` this worker cannot serve. */
async function missingAssets(urls) {
  const assets = await caches.open(ASSET_CACHE)
  const dynamic = await caches.open(DYNAMIC_CACHE)
  const held = await Promise.all(urls.map(async (u) => !!((await assets.match(u)) || (await dynamic.match(u)))))
  return urls.filter((_, i) => !held[i])
}

/** Fetch the files of `urls` not yet cached, four at a time. True when all are cached. */
async function cacheAssets(urls) {
  const missing = await missingAssets(urls)
  if (missing.length === 0) return true
  const cache = await caches.open(ASSET_CACHE)
  let next = 0
  let ok = true
  const worker = async () => {
    while (next < missing.length) {
      const url = missing[next++]
      try {
        const response = await fetch(url, { credentials: "same-origin" })
        if (response.ok) await cache.put(url, response)
        else ok = false
      } catch {
        ok = false
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
  trimAssetCache()
  return ok
}

/**
 * Store a fetched page — its files FIRST, and the page only if every one of
 * them arrived, so the cache never holds a page it cannot start.
 */
async function storePage(keys, response) {
  if (!response.ok || response.redirected) return null
  const html = await response.text()
  if (!(await cacheAssets(assetsOf(html)))) return null
  const headers = new Headers(response.headers)
  headers.delete("Vary")
  const cache = await caches.open(STATIC_CACHE)
  for (const key of keys) {
    await cache.put(key, new Response(html, { status: response.status, statusText: response.statusText, headers }))
  }
  return html
}

/** The build a page belongs to — the router's `"b"` in its inline payload. */
function buildIdOf(html) {
  return /\\?"b\\?":\\?"([A-Za-z0-9_-]+)\\?"/.exec(html)?.[1] ?? null
}

/*
 * A network that is THERE but does not answer (the owner, Dec 2026: in the
 * air with the phone out of airplane mode, "many of the functions stopped
 * working until I turn airplane mode on and restart the PWA"). The phone
 * reports itself online — a cell tower at the edge of its reach, an in-flight
 * Wi-Fi with no plan bought — so nothing in the page treats it as offline,
 * and every request the worker sent to the network waited on it: a flight's
 * page and an uncached file with no time limit at all, each page payload 4s.
 * In airplane mode the same requests fail at once and the cache answers.
 *
 * So the worker remembers that the network just failed it: a request that
 * timed out or could not connect marks it DOWN for a while, and while
 * it is down every request that has a cached answer gets it straight away,
 * and those that have none are given a short time. The first answer from the
 * network marks it up again. Only a worker's lifetime: a restarted worker
 * starts by trusting the network, and finds out within one request.
 *
 * The window GROWS while the failures go on — 45 s, then 2 min, then 5 min —
 * and the first answer resets it. A fixed 45 s brought the stall back every
 * 45 s for the whole of a flight with no airplane mode: each page change
 * after the window lapsed waited its 4 s again (the audit, 21 Dec 2026).
 */
const NET_DOWN_STEPS_MS = [45_000, 120_000, 300_000]
let netDownUntil = 0
/** Failures in a row since the network last answered. */
let netDownStreak = 0
/** The network is failing: trust it less, for longer, each time in a row. */
function markNetDown() {
  netDownUntil = Date.now() + NET_DOWN_STEPS_MS[Math.min(netDownStreak, NET_DOWN_STEPS_MS.length - 1)]
  netDownStreak++
}
/** The network answered. */
function markNetUp() {
  netDownUntil = 0
  netDownStreak = 0
}
/** The network failed a request inside the current down window. */
function netLooksDown() {
  return Date.now() < netDownUntil
}

/**
 * `fetch`, abandoned after `ms` — and what it found out about the network
 * noted: an answer marks it up, a timeout or a failed connection down.
 */
function fetchWithin(request, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      markNetDown()
      reject(new Error("timeout"))
    }, ms)
    fetch(request).then(
      (r) => {
        clearTimeout(timer)
        markNetUp()
        resolve(r)
      },
      (e) => {
        clearTimeout(timer)
        // A fetch the PAGE aborted says nothing about the network.
        if (e?.name !== "AbortError") markNetDown()
        reject(e)
      },
    )
  })
}

/**
 * How long a request with NO cached answer is given: less while the network
 * is known to be failing. Only the wait for the HEADERS is timed — a slow but
 * working link that has started answering streams its body in its own time.
 */
function patienceMs(normal, down = 4000) {
  return netLooksDown() ? Math.min(normal, down) : normal
}

// Dynamic routes whose page shell is identical for all IDs (client-rendered).
// We cache one shell instance and serve it for any matching request.
const DYNAMIC_SHELL_ROUTES = [
  {
    prefix: "/flights/",
    shellUrl: "/flights/__SHELL__",
    placeholderId: "__SHELL__",
    htmlCacheKey: "/_shells/flights/html",
    rscCacheKey: "/_shells/flights/rsc",
  },
]

/**
 * Each cache under its old name ("skylog-…") copied into its new one, once —
 * what the old name held is already on the device, so the rename costs no
 * download. The activate step deletes the old caches after.
 */
async function adoptOldCaches() {
  const names = await caches.keys()
  for (const name of [STATIC_CACHE, DYNAMIC_CACHE, CDN_CACHE, MODELS_CACHE, ASSET_CACHE]) {
    const old = OLD_CACHE_PREFIX + name.slice(CACHE_PREFIX.length)
    if (!names.includes(old) || names.includes(name)) continue
    try {
      const from = await caches.open(old)
      const to = await caches.open(name)
      for (const request of await from.keys()) {
        const response = await from.match(request)
        if (response) await to.put(request, response)
      }
      console.log("[SW] Adopted cache:", old, "→", name)
    } catch (e) {
      console.warn("[SW] Could not adopt cache:", old, e)
    }
  }
}

// Install event - precache static assets only (not protected routes)
self.addEventListener("install", (event) => {
  console.log("[SW] Installing version:", CACHE_VERSION)
  // NO skipWaiting here. Taking over immediately activated the new worker
  // under every open tab, and the page reloads on `controllerchange` — so a
  // deploy reloaded the app mid-edit, mid-signature or mid-import. A new
  // worker now WAITS: the page offers "Update" (`applyServiceWorkerUpdate`
  // posts SKIP_WAITING), and otherwise it takes over on the next launch.
  event.waitUntil(
    (async () => {
      await adoptOldCaches()
      const staticCache = await caches.open(STATIC_CACHE)
      const modelsCache = await caches.open(MODELS_CACHE)
      // The login background was a 1.25MB JPEG; drop the old copy.
      await staticCache.delete("/images/cockpit-bg.jpg")

      // Cache static assets that don't require authentication
      for (const asset of PRECACHE_ASSETS) {
        try {
          // Use fetch with cache: 'reload' to ensure fresh copies
          const response = await fetch(asset, { cache: "reload" })
          if (response.ok) {
            await staticCache.put(asset, response)
            console.log("[SW] Precached:", asset)
          }
        } catch (e) {
          console.warn("[SW] Failed to precache:", asset, e)
        }
      }

      // The OCR files only where this install already has them: an unchanged
      // file is a 304 (`refreshModel`), a changed runtime is fetched. A device
      // that never had them is not sent 27MB by a worker update.
      for (const modelPath of OCR_MODEL_FILES) {
        try {
          if (!(await modelsCache.match(modelPath))) continue
          const outcome = await refreshModel(modelsCache, modelPath)
          if (outcome === "fetched") console.log("[SW] Refreshed OCR model:", modelPath)
          else if (outcome === "failed") console.warn("[SW] Failed to refresh OCR model:", modelPath)
        } catch (e) {
          console.warn("[SW] Failed to refresh OCR model:", modelPath, e)
        }
      }

      console.log("[SW] Install complete - static assets cached")
    })()
  )
})

// Activate event - clean up old caches and claim clients
self.addEventListener("activate", (event) => {
  console.log("[SW] Activating version:", CACHE_VERSION)
  event.waitUntil(
    (async () => {
      // Clean up old caches
      const cacheNames = await caches.keys()
      const validCaches = [STATIC_CACHE, DYNAMIC_CACHE, CDN_CACHE, MODELS_CACHE, ASSET_CACHE, SHARE_CACHE]
      await Promise.all(
        cacheNames
          .filter((name) => {
            return (name.startsWith(CACHE_PREFIX) || name.startsWith(OLD_CACHE_PREFIX)) && !validCaches.includes(name)
          })
          .map((name) => {
            console.log("[SW] Deleting old cache:", name)
            return caches.delete(name)
          })
      )

      // Take control of all clients immediately
      await self.clients.claim()
      console.log("[SW] Activation complete")
    })()
  )
})

// Helper: Check if URL is a CDN resource
function isCDNRequest(url) {
  return CDN_PATTERNS.some((pattern) => url.includes(pattern))
}

// Helper: Check if URL is an API request
function isAPIRequest(url) {
  return url.includes("/api/")
}

// Helper: Check if request is for a page navigation
function isNavigationRequest(request) {
  return request.mode === "navigate" || (request.method === "GET" && request.headers.get("accept")?.includes("text/html"))
}

// Helper: Check if URL is a Next.js static asset
function isNextStaticAsset(url) {
  return url.includes("/_next/static/") || url.includes("/_next/image")
}

// Helper: Check if URL is an OCR model file
function isOCRModelRequest(url) {
  return url.includes("/models/") && (url.endsWith(".onnx") || url.endsWith(".txt") || url.endsWith(".wasm") || url.endsWith(".mjs"))
}

// Helper: Check if this is a cacheable app route
function isCacheableRoute(url) {
  const urlObj = new URL(url)
  const pathname = urlObj.pathname
  return CACHEABLE_ROUTES.includes(pathname) || CACHEABLE_ROUTES.some((route) => pathname.startsWith(route + "/"))
}

// Helper: Check if request is an RSC (React Server Component) payload request
function isRSCRequest(request) {
  return request.headers.get("RSC") === "1"
}

// Helper: Check if URL matches a dynamic shell route
function getDynamicShellRoute(url) {
  const urlObj = new URL(url)
  const pathname = urlObj.pathname
  for (const route of DYNAMIC_SHELL_ROUTES) {
    if (pathname.startsWith(route.prefix) && pathname.length > route.prefix.length) {
      return route
    }
  }
  return null
}

// Helper: Clone a response without the Vary header (so cached shells match any request)
async function cloneWithoutVary(response) {
  const headers = new Headers(response.headers)
  headers.delete("Vary")
  const body = await response.arrayBuffer()
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

// Helper: Rewrite placeholder ID in a cached shell response to the actual ID from the URL.
// Only used in the offline fallback path (step 3) — a simple replaceAll, format-agnostic.
async function rewriteShellResponse(cachedResponse, shellRoute, requestUrl) {
  const urlObj = new URL(requestUrl)
  const actualId = urlObj.pathname.slice(shellRoute.prefix.length)
  const body = await cachedResponse.text()
  const rewritten = body.replaceAll(shellRoute.placeholderId, actualId)
  return new Response(rewritten, {
    status: cachedResponse.status,
    statusText: cachedResponse.statusText,
    headers: cachedResponse.headers,
  })
}

// Handler for dynamic shell routes (e.g. /flights/[id])
// Network-first with fallback to a generic cached shell (with param rewrite)
async function handleDynamicShellRequest(request, shellRoute) {
  const isRSC = isRSCRequest(request)
  const staticCache = await caches.open(STATIC_CACHE)
  const dynamicCache = await caches.open(DYNAMIC_CACHE)
  const shellKey = isRSC ? shellRoute.rscCacheKey : shellRoute.htmlCacheKey

  // 1. Check DYNAMIC_CACHE for exact URL match (previously visited this specific flight)
  const exactMatch = await dynamicCache.match(request)
  if (exactMatch) {
    // Stale-while-revalidate: return cached, update in background
    if (netLooksDown()) return exactMatch
    fetchWithin(request, 15000)
      .then(async (r) => {
        if (r.ok) {
          await dynamicCache.put(request, r)
          trimDynamicCache()
        }
      })
      .catch(() => {})
    return exactMatch
  }

  // 2. Try network — not while it is failing, and never for ever (a flight's
  // page waited on a network that did not answer, in the air).
  try {
    if (netLooksDown()) throw new Error("network down")
    const networkResponse = await fetchWithin(request, 4000)
    if (networkResponse.ok) {
      // Cached for THIS address only. It was stored as the generic shell too,
      // and a page for flight A holds "A", not the placeholder the shell is
      // rewritten by (the page takes its id off the address, or B had opened A).
      dynamicCache.put(request, networkResponse.clone()).then(() => trimDynamicCache())
    }
    return networkResponse
  } catch (e) {
    // 3. Offline — serve cached shell with placeholder ID rewritten to actual ID
    const shellResponse = await staticCache.match(shellKey)
    if (shellResponse) {
      console.log("[SW] Serving rewritten dynamic shell for:", new URL(request.url).pathname)
      return rewriteShellResponse(shellResponse, shellRoute, request.url)
    }

    // 4. No shell cached — fallback
    if (!isRSC) {
      const rootCache = await staticCache.match("/")
      if (rootCache) return rootCache
      return getOfflineFallback()
    }
    return new Response("Offline", { status: 503 })
  }
}

// Helper: Get the offline fallback page
async function getOfflineFallback() {
  const cache = await caches.open(STATIC_CACHE)
  const offlinePage = await cache.match("/offline.html")
  if (offlinePage) {
    return offlinePage
  }

  // If offline.html isn't cached, return a basic offline response
  return new Response(
    `<!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Offline - OOOI</title>
        <style>
          body {
            font-family: system-ui, sans-serif;
            display: flex;
            align-items: center;
            justify-content: center;
            height: 100vh;
            margin: 0;
            background: #05080B;
            color: white;
            text-align: center;
          }
          .container { padding: 20px; }
          h1 { font-size: 24px; margin-bottom: 16px; }
          p { color: #888; margin-bottom: 20px; }
          button {
            padding: 12px 24px;
            background: #3b82f6;
            color: white;
            border: none;
            border-radius: 8px;
            font-size: 16px;
            cursor: pointer;
          }
        </style>
      </head>
      <body>
        <div class="container">
          <h1>You're Offline</h1>
          <p>Please connect to the internet to continue.</p>
          <button onclick="location.reload()">Retry</button>
        </div>
      </body>
    </html>`,
    {
      status: 503,
      headers: { "Content-Type": "text/html" },
    }
  )
}

/** The share's photo kept for the page; the app opened on it either way. */
async function receiveSharedPhoto(request) {
  try {
    const form = await request.formData()
    const file = form.getAll("photo").find((f) => f && typeof f === "object" && String(f.type).startsWith("image/"))
    if (file) {
      const cache = await caches.open(SHARE_CACHE)
      await cache.put(
        SHARED_PHOTO_KEY,
        new Response(file, { headers: { "Content-Type": file.type, "X-File-Name": encodeURIComponent(file.name || "shared-photo") } }),
      )
      return Response.redirect("/logbook?capture=shared", 303)
    }
  } catch (e) {
    console.warn("[SW] Shared photo not kept:", e)
  }
  // Nothing readable came with it: the logbook, as the app opens.
  return Response.redirect("/logbook", 303)
}

// Fetch event - handle different request types with appropriate strategies
self.addEventListener("fetch", (event) => {
  const { request } = event
  const url = request.url

  // A photo shared into the app from the camera or the gallery (Android): the
  // share arrives as a POST of the form the manifest's `share_target` names.
  // The photo is kept for the page, which opens on the sector just flown and
  // reads it (`/logbook?capture=shared`). Answered with a redirect, so a
  // reload of the page does not post the share again.
  if (request.method === "POST" && new URL(url).pathname === SHARE_PATH) {
    event.respondWith(receiveSharedPhoto(request))
    return
  }

  // Skip non-GET requests
  if (request.method !== "GET") {
    return
  }

  // Skip chrome-extension and other non-http(s) requests
  if (!url.startsWith("http")) {
    return
  }

  // A signing link (`/sign/<secret>`) is the network's alone: never kept here.
  if (new URL(url).pathname.split("/")[1] === "sign") return

  // Strategy 1: CDN resources - Cache first with background update
  if (isCDNRequest(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CDN_CACHE)
        const cachedResponse = await cache.match(request)

        if (cachedResponse) {
          // Return cached, update in background
          if (!netLooksDown()) {
            fetchWithin(request, 15000)
              .then((response) => {
                if (response.ok) {
                  cache.put(request, response)
                }
              })
              .catch(() => {})
          }
          return cachedResponse
        }

        try {
          const response = await fetchWithin(request, patienceMs(8000))
          if (response.ok) {
            cache.put(request, response.clone())
          }
          return response
        } catch (e) {
          return new Response(JSON.stringify({ error: "Offline - CDN unavailable" }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          })
        }
      })()
    )
    return
  }

  // Strategy 2: API requests - Network only (let client handle offline state)
  if (isAPIRequest(url)) {
    event.respondWith(
      (async () => {
        try {
          // Network only, but not for ever: the page's own callers give up
          // at 15–30s (the sync's pull at 30s), and the stub below is what
          // tells them "offline".
          const response = await fetchWithin(request, patienceMs(30000, 8000))
          return response
        } catch (e) {
          // Return offline indicator for API calls.
          //
          // This synthetic response is a RESOLVED fetch, so a caller that only
          // inspects the parsed body cannot tell it apart from a real answer —
          // and a body with no `authenticated` key reads as "not authenticated"
          // to anything doing `!data.authenticated`. That is how going offline
          // used to bounce the user to /login. The `X-SW-Offline` header makes
          // the stub unambiguous even to a caller that ignores the status code;
          // see `probeSession` in components/providers/auth-provider.tsx.
          return new Response(
            JSON.stringify({
              error: "Offline",
              offline: true,
              message: "You are offline. Changes will sync when back online.",
            }),
            {
              status: 503,
              headers: {
                "Content-Type": "application/json",
                "X-SW-Offline": "1",
                "Cache-Control": "no-store",
              },
            }
          )
        }
      })()
    )
    return
  }

  // Strategy 3: Next.js static assets - Cache first, in their own cache
  if (isNextStaticAsset(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(ASSET_CACHE)
        // An install from before ASSET_CACHE kept chunks in the dynamic cache.
        const cachedResponse =
          (await cache.match(request)) || (await (await caches.open(DYNAMIC_CACHE)).match(request))

        if (cachedResponse) {
          return cachedResponse
        }

        try {
          const response = await fetchWithin(request, patienceMs(10000))
          if (response.ok) {
            cache.put(request, response.clone()).then(() => trimAssetCache())
          }
          return response
        } catch (e) {
          return new Response("Offline", { status: 503 })
        }
      })()
    )
    return
  }

  // Strategy 4: OCR model files - Cache first (critical for offline OCR)
  if (isOCRModelRequest(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(MODELS_CACHE)
        const cachedResponse = await cache.match(request)

        if (cachedResponse) {
          console.log("[SW] Serving OCR model from cache:", url)
          return cachedResponse
        }

        // Not in cache - try to fetch and cache
        try {
          console.log("[SW] Fetching OCR model from network:", url)
          const response = await fetch(request)
          if (response.ok) {
            cache.put(request, response.clone())
            console.log("[SW] Cached OCR model:", url)
          }
          return response
        } catch (e) {
          console.error("[SW] Failed to fetch OCR model offline:", url, e)
          return new Response(JSON.stringify({ error: "OCR model not available offline" }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          })
        }
      })()
    )
    return
  }

  // Strategy 4.5: Dynamic route shells (e.g. /flights/[id])
  // These are "use client" pages where the shell is identical for all IDs.
  // Handles both navigation requests (full page load) and RSC requests (router.push).
  const dynamicShellRoute = getDynamicShellRoute(url)
  if (dynamicShellRoute && (isNavigationRequest(request) || isRSCRequest(request))) {
    event.respondWith(handleDynamicShellRequest(request, dynamicShellRoute))
    return
  }

  // Strategy 5: Page navigations - CACHE FIRST with network update (offline-first!)
  // — but only for a cached page whose files are all here (see `storePage`).
  if (isNavigationRequest(request)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE)
        const urlObj = new URL(request.url)
        const pathname = urlObj.pathname
        const keys = pathname !== request.url ? [request, pathname] : [request]

        const cachedResponse = (await cache.match(request)) || (await cache.match(pathname))

        if (cachedResponse) {
          const cachedHtml = await cachedResponse.clone().text()
          const missing = await missingAssets(assetsOf(cachedHtml))
          if (missing.length === 0) {
            // Coherent: start from the cache, refresh it in the background.
            // A refresh that brings a NEWER build tells the page: this launch
            // runs the old one, and the router answers the first page payload
            // of the new build with a full reload — better taken now, before
            // the pilot has touched anything, than on their first tab tap.
            if (!netLooksDown()) event.waitUntil(
              (async () => {
                const html = await storePage(keys, await fetchWithin(request, 15000))
                const was = buildIdOf(cachedHtml)
                const now = html && buildIdOf(html)
                if (!was || !now || was === now) return
                const client = event.resultingClientId && (await self.clients.get(event.resultingClientId))
                const targets = client ? [client] : await self.clients.matchAll({ type: "window" })
                for (const c of targets) c.postMessage({ type: "CACHED_BUILD", build: now })
              })().catch(() => {}),
            )
            return cachedResponse
          }
          // The cached page names files this worker does not hold — after a
          // deploy, files the server no longer has either. Ask the network.
          try {
            if (netLooksDown()) throw new Error("network down")
            const networkResponse = await fetchWithin(request, 4000)
            if (networkResponse.ok && !networkResponse.redirected) {
              event.waitUntil(storePage(keys, networkResponse.clone()).catch(() => {}))
              return networkResponse
            }
          } catch {
            // Offline or slow: the cached page is the best there is.
          }
          return cachedResponse
        }

        // No cache - try network
        try {
          const networkResponse = await fetchWithin(request, patienceMs(10000))
          if (networkResponse.ok && !networkResponse.redirected) {
            event.waitUntil(storePage(keys, networkResponse.clone()).catch(() => {}))
          }
          return networkResponse
        } catch (e) {
          // Network failed, no cache - show offline page
          console.log("[SW] Network failed, no cache for:", pathname)

          // Try to serve root as fallback (app shell)
          const rootCache = await cache.match("/")
          if (rootCache) {
            return rootCache
          }

          // Last resort - offline page
          return getOfflineFallback()
        }
      })()
    )
    return
  }

  // Strategy 5.5: page payloads (the router's RSC requests) - NETWORK FIRST.
  // A payload carries its build's id, and the router answers one from another
  // build with a full page RELOAD — so a payload cached by an earlier deploy
  // and served first turned the first tap after an update into a reload.
  // The router keeps what it fetched for the life of the page (`staleTimes`),
  // so this is asked about once per page per launch, mostly at idle.
  if (isRSCRequest(request) && new URL(url).origin === self.location.origin) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(DYNAMIC_CACHE)
        // The network failing: the cached payload at once, rather than 4s on
        // every tap first.
        if (netLooksDown()) {
          const cached = await cache.match(request)
          if (cached) return cached
        }
        try {
          const response = await fetchWithin(request, 4000)
          if (response.ok) cache.put(request, response.clone()).then(() => trimDynamicCache())
          return response
        } catch {
          return (await cache.match(request)) || new Response("Offline", { status: 503 })
        }
      })()
    )
    return
  }

  // The manifest is NETWORK-FIRST: it is answered per device with the colour
  // of the theme on screen (Android's navigation bar), so a cached copy would
  // hand Chrome the previous theme's colour. Offline, the last one is kept.
  if (new URL(url).origin === self.location.origin && new URL(url).pathname === "/manifest.json") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE)
        try {
          if (netLooksDown()) throw new Error("network down")
          const response = await fetchWithin(request, 4000)
          if (response.ok) cache.put("/manifest.json", response.clone())
          return response
        } catch {
          return (await cache.match("/manifest.json")) || new Response("Offline", { status: 503 })
        }
      })()
    )
    return
  }

  // Strategy 6: Other requests - Stale while revalidate. SAME-ORIGIN only:
  // a cross-origin GET is passed straight through rather than cached, so a
  // third-party response can never be stored and replayed from here.
  if (new URL(url).origin !== self.location.origin) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(DYNAMIC_CACHE)
      const cachedResponse = await cache.match(request)

      // Cached and the network failing: the cache alone.
      if (cachedResponse && netLooksDown()) return cachedResponse
      const fetchPromise = fetchWithin(request, cachedResponse ? 15000 : patienceMs(10000))
        .then((response) => {
          if (response.ok) {
            cache.put(request, response.clone()).then(() => trimDynamicCache())
          }
          return response
        })
        .catch(() => null)

      return cachedResponse || (await fetchPromise) || new Response("Offline", { status: 503 })
    })()
  )
})

// Background sync for offline operations
self.addEventListener("sync", (event) => {
  if (event.tag === "sync-flights") {
    event.waitUntil(notifyClientsToSync())
  }
})

// Periodic sync for keeping data fresh
self.addEventListener("periodicsync", (event) => {
  if (event.tag === "sync-data") {
    event.waitUntil(notifyClientsToSync())
  }
})

async function notifyClientsToSync() {
  const clients = await self.clients.matchAll({ type: "window" })
  clients.forEach((client) => {
    client.postMessage({ type: "SYNC_REQUIRED" })
  })
}

// A notification from the server (lib/alerts/server.ts), the app open or not.
// The same tag takes the last one's place: "not landed", then "landed".
self.addEventListener("push", (event) => {
  // An iPhone or iPad is sent it declaratively: the event then carries the
  // notification itself, and the system shows that one if this never runs.
  let told = {}
  try {
    told = event.data?.json() ?? event.notification ?? {}
  } catch {
    // Shown all the same: a push with nothing shown costs the permission.
  }
  event.waitUntil(
    self.registration.showNotification(told.title || "OOOI", {
      body: told.body || "",
      tag: told.tag || "oooi",
      renotify: true,
      icon: "/icon-192.png",
      badge: "/badge-96.png",
    }),
  )
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
      // The app as it stands comes forward: a form half filled in is not navigated away from.
      const app = open.find((c) => c.visibilityState === "visible") || open[0]
      if (app) return app.focus()
      return self.clients.openWindow("/")
    })(),
  )
})

// Listen for messages from clients
self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") {
    self.skipWaiting()
  }

  // Asked before a device is registered: a build before these shows nothing of
  // ours. 2: it reads a declarative one as well.
  if (event.data?.type === "CAN_NOTIFY") event.ports[0]?.postMessage(2)

  // The files the page loaded before this worker controlled it (the first
  // visit) or from the browser's own cache: kept so its cached page can start.
  if (event.data?.type === "CACHE_ASSETS" && Array.isArray(event.data.urls)) {
    const urls = event.data.urls.filter((u) => typeof u === "string" && u.startsWith("/_next/static/"))
    event.waitUntil(cacheAssets(urls).catch(() => {}))
  }

  // Which build the page cached for `path` belongs to — asked by a page as it
  // starts, so a launch that ran an older build than the one now cached can
  // move to it before the pilot touches anything (see NEW_BUILD_CACHED).
  if (event.data?.type === "WHICH_BUILD" && typeof event.data.path === "string") {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(STATIC_CACHE)
        const cached = await cache.match(event.data.path)
        const build = cached ? buildIdOf(await cached.text()) : null
        event.source?.postMessage({ type: "CACHED_BUILD", build })
      })().catch(() => {}),
    )
  }

  // Is a newer build out than the one this page runs? Asked by an app left
  // open for hours or days: most deploys do not touch this file, so no new
  // worker installs and nothing said a new version was there. The new page is
  // kept WITH its files before it is answered, so Update starts from it.
  if (event.data?.type === "NEWER_BUILD" && typeof event.data.path === "string" && event.data.build) {
    event.waitUntil(
      (async () => {
        const response = await fetchWithin(new Request(event.data.path, { credentials: "same-origin", cache: "no-store", headers: { Accept: "text/html" } }), 15000)
        if (!response.ok || response.redirected) return
        const now = buildIdOf(await response.clone().text())
        if (!now || now === event.data.build) return
        if (await storePage([event.data.path], response)) event.source?.postMessage({ type: "NEWER_BUILD", build: now })
      })().catch(() => {}),
    )
  }

  // A launch's check of the offline cache, in place of re-fetching every
  // page each time (`CACHE_PAGES`, which a signed-in launch used to send:
  // fifteen pages and the shells over the network on every start). Puts back
  // only what is MISSING — the browser may have evicted part of the storage —
  // or a page of another build than the one the app is running, and answers
  // with what it found. `trim` also trims the caches now (storage is tight).
  if (event.data?.type === "HEAL_CACHES") {
    event.waitUntil(healCaches(event.data).then(
      (report) => event.source?.postMessage({ type: "CACHES_HEALED", ...report }),
      () => {},
    ))
  }

  // Allow clients to request cache updates
  if (event.data?.type === "CACHE_PAGES") {
    const pages = event.data.pages || CACHEABLE_ROUTES
    cachePages(pages)
  }

  // Check if OCR models are cached
  if (event.data?.type === "CHECK_OCR_MODELS_CACHED") {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(MODELS_CACHE)
        const results = await Promise.all(
          OCR_MODEL_FILES.map(async (modelPath) => {
            const response = await cache.match(modelPath)
            return { path: modelPath, cached: !!response }
          })
        )
        const allCached = results.every((r) => r.cached)
        event.source.postMessage({
          type: "OCR_MODELS_CACHE_STATUS",
          allCached,
          details: results,
        })
      })()
    )
  }

  // Manually trigger OCR models caching
  if (event.data?.type === "CACHE_OCR_MODELS") {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(MODELS_CACHE)
        const results = []

        for (const modelPath of OCR_MODEL_FILES) {
          try {
            // Check if already cached
            const existing = await cache.match(modelPath)
            if (existing) {
              results.push({ path: modelPath, success: true, cached: true })
              continue
            }

            // Fetch and cache
            const response = await fetch(modelPath, { credentials: "same-origin" })
            if (response.ok) {
              await cache.put(modelPath, response)
              results.push({ path: modelPath, success: true, cached: false })
            } else {
              results.push({ path: modelPath, success: false, error: `HTTP ${response.status}` })
            }
          } catch (e) {
            results.push({ path: modelPath, success: false, error: e.message })
          }
        }

        const allSuccess = results.every((r) => r.success)
        event.source.postMessage({
          type: "OCR_MODELS_CACHE_RESULT",
          success: allSuccess,
          details: results,
        })
      })()
    )
  }
})

/**
 * Fetch an OCR file into the models cache only when it CHANGED. Every update
 * of this worker ran the install again, and the install downloaded all five
 * files (~16MB) whatever the cache held: the server sends them with no
 * long-lived caching, and the browser's own HTTP cache rarely keeps 12MB.
 * Asked with the cached copy's ETag, an unchanged file is a 304 and costs
 * nothing; one that changed (a new onnxruntime-web build copies a new runtime
 * to the same URL, and it must match the code loading it) is fetched.
 */
async function refreshModel(cache, path) {
  const cached = await cache.match(path)
  const etag = cached?.headers.get("ETag")
  const response = await fetch(path, {
    credentials: "same-origin",
    cache: "no-store",
    headers: etag ? { "If-None-Match": etag } : {},
  })
  if (response.status === 304 && cached) return "unchanged"
  if (!response.ok) return "failed"
  await cache.put(path, response)
  return "fetched"
}

/** See HEAL_CACHES. Every step is best effort; a failure leaves the rest. */
async function healCaches({ pages, build, trim, models }) {
  const report = { precache: 0, models: 0, pages: 0, shells: 0, trimmed: false }
  if (trim) {
    await trimAssetCache()
    await trimDynamicCache()
    report.trimmed = true
  }
  const staticCache = await caches.open(STATIC_CACHE)
  for (const asset of PRECACHE_ASSETS) {
    if (await staticCache.match(asset)) continue
    try {
      const response = await fetch(asset, { cache: "reload" })
      if (response.ok) {
        await staticCache.put(asset, response)
        report.precache++
      }
    } catch {}
  }
  // The OCR files only when the page says this is a time to download them
  // (signed in, unmetered, room in the storage — `mayFetchOfflineOcr`).
  const modelsCache = await caches.open(MODELS_CACHE)
  for (const modelPath of models ? OCR_MODEL_FILES : []) {
    if (await modelsCache.match(modelPath)) continue
    try {
      const response = await fetch(modelPath, { credentials: "same-origin" })
      if (response.ok) {
        await modelsCache.put(modelPath, response)
        report.models++
      }
    } catch {}
  }
  const stale = []
  const named = new Map()
  for (const page of Array.isArray(pages) ? pages : []) {
    if (typeof page !== "string" || !page.startsWith("/")) continue
    const cached = await staticCache.match(page)
    const html = cached ? await cached.text() : ""
    if (!html || (build && buildIdOf(html) !== build)) stale.push(page)
    else named.set(page, assetsOf(html))
  }
  // A page of this build is only here if its files are: the browser may have
  // dropped one, or an earlier worker stored the page without it.
  const gone = new Set(await missingAssets([...new Set([...named.values()].flat())]))
  if (gone.size) for (const [page, files] of named) if (files.some((f) => gone.has(f))) stale.push(page)
  for (const page of stale) {
    try {
      const response = await fetch(page, { credentials: "same-origin", headers: { Accept: "text/html" } })
      if (await storePage([page], response)) report.pages++
    } catch {}
  }
  for (const route of DYNAMIC_SHELL_ROUTES) {
    const held = await staticCache.match(route.htmlCacheKey)
    const html = held ? await held.text() : ""
    const ready = html && (!build || buildIdOf(html) === build) && (await missingAssets(assetsOf(html))).length === 0
    if (ready && (await staticCache.match(route.rscCacheKey))) continue
    try {
      const htmlResp = await fetch(route.shellUrl, { credentials: "same-origin", headers: { Accept: "text/html" } })
      if (htmlResp.ok && !htmlResp.redirected) await storePage([route.htmlCacheKey], htmlResp)
      const rscResp = await fetch(route.shellUrl, { credentials: "same-origin", headers: { RSC: "1", "Next-Router-Prefetch": "1" } })
      if (rscResp.ok) await staticCache.put(route.rscCacheKey, await cloneWithoutVary(rscResp))
      report.shells++
    } catch {}
  }
  return report
}

// Function to cache pages (called after successful auth)
async function cachePages(pages) {
  const cache = await caches.open(STATIC_CACHE)

  for (const page of pages) {
    try {
      const response = await fetch(page, {
        credentials: "same-origin",
        headers: { Accept: "text/html" },
      })
      if (await storePage([page], response)) console.log("[SW] Runtime cached:", page)
    } catch (e) {
      console.warn("[SW] Failed to cache:", page, e)
    }
  }

  // Pre-cache dynamic route shells (HTML + RSC versions)
  for (const route of DYNAMIC_SHELL_ROUTES) {
    // HTML shell (for full page navigations / refresh while offline)
    try {
      const htmlResp = await fetch(route.shellUrl, {
        credentials: "same-origin",
        headers: { Accept: "text/html" },
      })
      if (htmlResp.ok && !htmlResp.redirected) {
        await storePage([route.htmlCacheKey], htmlResp)
        console.log("[SW] Cached dynamic HTML shell:", route.prefix)
      }
    } catch (e) {
      console.warn("[SW] Failed to cache HTML shell:", route.prefix, e)
    }

    // RSC shell (for client-side navigations via router.push while offline)
    try {
      const rscResp = await fetch(route.shellUrl, {
        credentials: "same-origin",
        headers: { RSC: "1", "Next-Router-Prefetch": "1" },
      })
      if (rscResp.ok) {
        await cache.put(route.rscCacheKey, await cloneWithoutVary(rscResp))
        console.log("[SW] Cached dynamic RSC shell:", route.prefix)
      }
    } catch (e) {
      console.warn("[SW] Failed to cache RSC shell:", route.prefix, e)
    }
  }
}
