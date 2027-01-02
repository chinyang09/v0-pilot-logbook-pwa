"use client"

import { useSyncExternalStore } from "react"
import { everyWhileVisible } from "@/lib/utils/visible-interval"
import { unsavedNow } from "@/lib/utils/unsaved"

// Module-level singleton state
let updateAvailable = false
let registration: ServiceWorkerRegistration | null = null
let listeners = new Set<() => void>()
let initialized = false

function notify() {
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot() {
  return updateAvailable
}

function getServerSnapshot() {
  return false
}

const AUTO_RELOAD_KEY = "ooo:sw-build-reload-at"

/**
 * The build this page is running — the router's `"b"` in its inline payload.
 * Read off the inline script tags: the payload array itself (`__next_f`) is
 * emptied once the page has started.
 */
export function runningBuildId(): string | null {
  for (const sc of Array.from(document.scripts)) {
    if (sc.src) continue
    const m = /\\?"b\\?":\\?"([A-Za-z0-9_-]+)\\?"/.exec(sc.textContent ?? "")
    if (m) return m[1]
  }
  return null
}

/** Call once from ServiceWorkerRegister to initialize SW lifecycle */
export function initServiceWorker() {
  if (initialized || typeof window === "undefined" || !("serviceWorker" in navigator)) return
  initialized = true
  announceUpdated()

  navigator.serviceWorker
    .register("/sw.js")
    .then((reg) => {
      // A browser that blocks workers (a privacy mode, an automation harness)
      // can resolve with nothing rather than reject.
      if (!reg) return
      console.log("[SW] Registered:", reg.scope)
      registration = reg
      // A worker that finished installing in an EARLIER visit is already
      // waiting; `updatefound` will not fire for it again.
      if (reg.waiting && navigator.serviceWorker.controller) {
        updateAvailable = true
        notify()
      }

      reg.addEventListener("updatefound", () => {
        const newWorker = reg.installing
        if (newWorker) {
          newWorker.addEventListener("statechange", () => {
            if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
              updateAvailable = true
              notify()
            }
          })
        }
      })

      // Hourly, and only while the app is on screen — a hidden tab gains
      // nothing from the request. A check missed while hidden runs when the
      // app comes back. Twice over: a new worker, and a new BUILD, which most
      // deploys are without one (`NEWER_BUILD` in sw.js).
      const HOUR = 60 * 60 * 1000
      let lastCheck = Date.now()
      const check = () => {
        if (document.visibilityState !== "visible" || Date.now() - lastCheck < HOUR) return
        lastCheck = Date.now()
        void reg.update()
        const build = runningBuildId()
        if (!updateAvailable && build) reg.active?.postMessage({ type: "NEWER_BUILD", path: location.pathname, build })
      }
      everyWhileVisible(check, HOUR)
      document.addEventListener("visibilitychange", check)
    })
    .catch((error) => {
      console.error("[SW] Registration failed:", error)
    })

  // Hand the worker the files this page started from. On a first visit (no
  // worker yet) and whenever the browser's own cache answered, they never
  // passed through it — and a cached page is served only while every file it
  // names is held (`storePage` in sw.js), so without this the next launch
  // could not start from the cache. Once, at idle, after the worker is ready.
  void navigator.serviceWorker.ready.then((reg) => {
    const send = () => {
      const urls = new Set<string>()
      for (const e of performance.getEntriesByType("resource")) {
        const u = new URL(e.name, location.href)
        if (u.origin === location.origin && u.pathname.startsWith("/_next/static/") && /\.(js|css)$/.test(u.pathname)) urls.add(u.pathname)
      }
      document.querySelectorAll<HTMLScriptElement>("script[src]").forEach((sc) => {
        const u = new URL(sc.src, location.href)
        if (u.origin === location.origin && u.pathname.startsWith("/_next/static/")) urls.add(u.pathname)
      })
      if (urls.size) reg.active?.postMessage({ type: "CACHE_ASSETS", urls: [...urls] })
    }
    if ("requestIdleCallback" in window) window.requestIdleCallback(send, { timeout: 10_000 })
    else setTimeout(send, 5_000)
  })

  // A launch served from the cache runs the build the cache held, while the
  // worker fetches the current one behind it. The router answers the first
  // page payload of a newer build with a full RELOAD, so the pilot's first tab
  // tap after a deploy was a reload. Once the worker holds a complete newer
  // build, take that reload NOW — only while nothing has been touched yet, in
  // the first seconds of a launch, and at most once a minute.
  let touched = false
  const markTouched = () => {
    touched = true
  }
  window.addEventListener("pointerdown", markTouched, { capture: true, once: true })
  window.addEventListener("keydown", markTouched, { capture: true, once: true })
  const running = runningBuildId()
  const onCachedBuild = (build: unknown) => {
    if (typeof build !== "string" || !running || build === running) return
    if (touched || performance.now() > 30_000) return
    try {
      const last = Number(sessionStorage.getItem(AUTO_RELOAD_KEY) || 0)
      if (Date.now() - last < 60_000) return
      sessionStorage.setItem(AUTO_RELOAD_KEY, String(Date.now()))
    } catch {
      return
    }
    console.warn("[SW] a newer build is cached — moving to it before first use")
    window.location.reload()
  }
  void navigator.serviceWorker.ready.then((reg) => {
    reg.active?.postMessage({ type: "WHICH_BUILD", path: location.pathname })
  })

  // Listen for sync messages from service worker
  navigator.serviceWorker.addEventListener("message", async (event) => {
    if (event.data?.type === "CACHED_BUILD") onCachedBuild(event.data.build)
    if (event.data?.type === "NEWER_BUILD" && !updateAvailable) {
      updateAvailable = true
      notify()
    }
    if (event.data?.type === "SYNC_REQUIRED") {
      const { syncService } = await import("@/lib/sync")
      await syncService.forceSyncNow()
    }
  })

  // A takeover the pilot did not ask for (the first install, a worker activated
  // by another tab) keeps this page as it is: a reload here lands mid-edit with
  // no warning. The one they ask for is `applyServiceWorkerUpdate`'s own.

  // Note: Online event handling is now primarily managed by SyncTriggerManager
  // This is kept for backward compatibility with background sync registration
  const handleOnline = async () => {
    if ("serviceWorker" in navigator && "sync" in window.ServiceWorkerRegistration.prototype) {
      const reg = await navigator.serviceWorker.ready
      try {
        await (reg as any).sync.register("sync-flights")
      } catch (e) {
        // Background sync not supported - trigger manager will handle it
        console.log("[SW] Background sync registration failed, trigger manager will handle sync")
      }
    }
  }

  window.addEventListener("online", handleOnline)
}

const UPDATED_KEY = "ooo:sw-updated"
/** How long a tapped Update waits for the new worker before reloading anyway. */
const UPDATE_FALLBACK_MS = 4000
/** A flight's own auto-save (half a second) and its write, before the reload. */
const SETTLE_MS = 1000

function reloadIntoUpdate() {
  try {
    sessionStorage.setItem(UPDATED_KEY, "1")
  } catch {
    /* the reload still happens; only the toast after it is lost */
  }
  window.location.reload()
}

/**
 * The pilot tapped Update. The banner goes AT ONCE and a toast says what is
 * happening — the tap used to do nothing visible when there was no waiting
 * worker to hand over to (another tab had already activated it), or until
 * the new worker took control (the owner, Dec 2026: "clicking update doesn't
 * collapse the banner and not sure if there's any update"). The new worker
 * is told to take over and the page reloads when it does, when it reports
 * itself activated, or after `UPDATE_FALLBACK_MS` whichever comes first; with
 * no worker waiting the page reloads straight away — the newer build is the
 * one the active worker already serves. After the reload a toast says it is
 * done (`announceUpdated`).
 *
 * The reload takes the screen with it: a form not saved, or a signature drawn,
 * is asked about first, with the banner still there; and it never comes within
 * `SETTLE_MS` of the tap, so a flight edited just before has saved itself.
 */
export async function applyServiceWorkerUpdate() {
  const what = unsavedNow()
  if (what) {
    const { appConfirm } = await import("@/lib/utils/app-alert")
    if (!(await appConfirm({ title: `${what} not saved`, message: "Updating reloads the app.", confirmLabel: "Update Anyway", destructive: true }))) return
  }
  updateAvailable = false
  notify()
  const settled = new Promise<void>((resolve) => setTimeout(resolve, SETTLE_MS))
  const { showToast } = await import("@/lib/utils/undo-toast")
  showToast("Updating…")
  let reg = registration
  try {
    reg ??= (await navigator.serviceWorker?.getRegistration()) ?? null
  } catch {
    reg = null
  }
  const waiting = reg?.waiting ?? reg?.installing ?? null
  if (!waiting) {
    await settled
    reloadIntoUpdate()
    return
  }
  let done = false
  const finish = () => {
    if (done) return
    done = true
    void settled.then(reloadIntoUpdate)
  }
  navigator.serviceWorker.addEventListener("controllerchange", finish, { once: true })
  waiting.addEventListener("statechange", () => {
    if (waiting.state === "activated" || waiting.state === "redundant") finish()
  })
  waiting.postMessage({ type: "SKIP_WAITING" })
  setTimeout(finish, UPDATE_FALLBACK_MS)
}

/** Once, after the reload an Update tap asked for: say it is done. */
function announceUpdated() {
  try {
    if (sessionStorage.getItem(UPDATED_KEY) !== "1") return
    sessionStorage.removeItem(UPDATED_KEY)
  } catch {
    return
  }
  void import("@/lib/utils/undo-toast").then(({ showToast }) => {
    setTimeout(() => showToast("Updated to the latest version"), 600)
  })
}

/** React hook to subscribe to update availability */
export function useServiceWorkerUpdate() {
  const hasUpdate = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  return { updateAvailable: hasUpdate, applyUpdate: applyServiceWorkerUpdate }
}
