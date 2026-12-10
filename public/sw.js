const CACHE_VERSION = "v7"
const STATIC_CACHE = `skylog-static-${CACHE_VERSION}`
const DYNAMIC_CACHE = `skylog-dynamic-${CACHE_VERSION}`
const CDN_CACHE = `skylog-cdn-${CACHE_VERSION}`
const MODELS_CACHE = `skylog-models-${CACHE_VERSION}`
// Hashed /_next/static chunks, kept APART from the dynamic cache. They shared
// it once, under a 150-entry FIFO: a hit never re-puts, so the oldest entries
// were exactly the framework and main-app chunks loaded first, and a month of
// per-flight pages and RSC payloads pushed them out — after which an offline
// cold start got cached HTML and a 503 for main-app.js, i.e. a blank app.
const ASSET_CACHE = `skylog-assets-${CACHE_VERSION}`
// Generous: one build is a few hundred chunks at most, and FIFO drops older
// builds' chunks first because the current build's were inserted after them.
const ASSET_CACHE_MAX_ENTRIES = 1200

// OCR model files for offline support (critical for offline OCR functionality)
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
const trimAssetCache = () => trimCache(ASSET_CACHE, ASSET_CACHE_MAX_ENTRIES)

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

      // Cache OCR models for offline support (non-blocking)
      console.log("[SW] Starting OCR models precache...")
      for (const modelPath of OCR_MODEL_FILES) {
        try {
          const response = await fetch(modelPath, { credentials: "same-origin" })
          if (response.ok) {
            await modelsCache.put(modelPath, response)
            console.log("[SW] Cached OCR model:", modelPath)
          } else {
            console.warn("[SW] Failed to fetch OCR model:", modelPath, response.status)
          }
        } catch (e) {
          console.warn("[SW] Failed to precache OCR model:", modelPath, e)
        }
      }

      console.log("[SW] Install complete - static assets and models cached")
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
      const validCaches = [STATIC_CACHE, DYNAMIC_CACHE, CDN_CACHE, MODELS_CACHE, ASSET_CACHE]
      await Promise.all(
        cacheNames
          .filter((name) => {
            return name.startsWith("skylog-") && !validCaches.includes(name)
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
    fetch(request)
      .then(async (r) => {
        if (r.ok) {
          await dynamicCache.put(request, r)
          trimDynamicCache()
        }
      })
      .catch(() => {})
    return exactMatch
  }

  // 2. Try network
  try {
    const networkResponse = await fetch(request)
    if (networkResponse.ok) {
      // Cache exact URL for future revisits
      dynamicCache.put(request, networkResponse.clone()).then(() => trimDynamicCache())
      // Also update the generic shell cache (strip Vary for universal matching)
      cloneWithoutVary(networkResponse.clone()).then((clean) => {
        staticCache.put(shellKey, clean)
      })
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

// Fetch event - handle different request types with appropriate strategies
self.addEventListener("fetch", (event) => {
  const { request } = event
  const url = request.url

  // Skip non-GET requests
  if (request.method !== "GET") {
    return
  }

  // Skip chrome-extension and other non-http(s) requests
  if (!url.startsWith("http")) {
    return
  }

  // Strategy 1: CDN resources - Cache first with background update
  if (isCDNRequest(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CDN_CACHE)
        const cachedResponse = await cache.match(request)

        if (cachedResponse) {
          // Return cached, update in background
          fetch(request)
            .then((response) => {
              if (response.ok) {
                cache.put(request, response)
              }
            })
            .catch(() => {})
          return cachedResponse
        }

        try {
          const response = await fetch(request)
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
          const response = await fetch(request)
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
          const response = await fetch(request)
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
  if (isNavigationRequest(request)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE)
        const urlObj = new URL(request.url)
        const pathname = urlObj.pathname

        // Try to get from cache first
        let cachedResponse = await cache.match(request)

        // Also try matching by pathname (for different URL formats)
        if (!cachedResponse) {
          cachedResponse = await cache.match(pathname)
        }

        // If we have a cached response, return it immediately
        // and update the cache in the background
        if (cachedResponse) {
          // Background update (stale-while-revalidate)
          fetch(request)
            .then(async (networkResponse) => {
              if (networkResponse.ok && !networkResponse.redirected) {
                // Only cache successful, non-redirect responses
                await cache.put(request, networkResponse.clone())
                // Also cache by pathname for easier matching
                if (pathname !== request.url) {
                  await cache.put(pathname, networkResponse)
                }
              }
            })
            .catch(() => {
              // Network failed, but we already returned cached version
            })

          return cachedResponse
        }

        // No cache - try network
        try {
          const networkResponse = await fetch(request)

          // Cache successful HTML responses for future offline use
          if (networkResponse.ok && !networkResponse.redirected) {
            const responseToCache = networkResponse.clone()
            // Cache both by full URL and pathname
            cache.put(request, responseToCache.clone())
            if (pathname !== request.url) {
              cache.put(pathname, responseToCache)
            }
            console.log("[SW] Cached page:", pathname)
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

  // Strategy 6: Other requests - Stale while revalidate. SAME-ORIGIN only:
  // a cross-origin GET is passed straight through rather than cached, so a
  // third-party response can never be stored and replayed from here.
  if (new URL(url).origin !== self.location.origin) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(DYNAMIC_CACHE)
      const cachedResponse = await cache.match(request)

      const fetchPromise = fetch(request)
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

// Listen for messages from clients
self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") {
    self.skipWaiting()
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

// Function to cache pages (called after successful auth)
async function cachePages(pages) {
  const cache = await caches.open(STATIC_CACHE)

  for (const page of pages) {
    try {
      const response = await fetch(page, {
        credentials: "same-origin",
        headers: { Accept: "text/html" },
      })
      if (response.ok && !response.redirected) {
        await cache.put(page, response)
        console.log("[SW] Runtime cached:", page)
      }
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
        await cache.put(route.htmlCacheKey, await cloneWithoutVary(htmlResp))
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
