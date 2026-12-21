"use client"

import { useEffect } from "react"
import { checkOCRModelsCached, ensureOCRModelsCached } from "@/lib/ocr"
import { warmBrowserOCR } from "@/lib/ocr/ocr-service"
import { mayFetchOfflineOcr } from "@/lib/ocr/offline-download"
import { useAuth } from "@/components/providers/auth-provider"

/**
 * Fetches the offline photo reader into the service worker's cache — for a
 * SIGNED-IN pilot only, at idle, on a network the browser does not call
 * metered and with room in the storage (`mayFetchOfflineOcr`). It sat in the
 * root layout and ran for signed-out visitors too, beside a worker install
 * that downloaded the same 27MB for everyone (Muse audit, Dec 2026). Lives in
 * the signed-in layout now; Settings › Storage & Offline offers the download
 * by hand and says whether it is done.
 */
export function OCRModelsPreloader() {
  const { user } = useAuth()
  const signedIn = !!user
  useEffect(() => {
    if (!signedIn) return
    // Only preload when online
    if (!navigator.onLine) {
      console.log("[OCR Preloader] Offline - skipping model preload")
      return
    }

    const preloadModels = async () => {
      try {
        // Check if already cached
        const { allCached } = await checkOCRModelsCached()
        if (allCached) {
          // The engine's code as well: no use offline unless fetched online.
          warmBrowserOCR()
          console.log("[OCR Preloader] Models already cached for offline use")
          return
        }
        if (!(await mayFetchOfflineOcr())) {
          console.log("[OCR Preloader] Metered network or tight storage - waiting")
          return
        }
        warmBrowserOCR()

        // Cache models in background
        console.log("[OCR Preloader] Starting background model caching...")
        const result = await ensureOCRModelsCached()
        if (result.success) {
          console.log("[OCR Preloader] Models cached successfully for offline use")
        } else {
          console.warn("[OCR Preloader] Some models failed to cache:", result.details)
        }
      } catch (error) {
        console.error("[OCR Preloader] Failed to preload models:", error)
      }
    }

    // Not before 3s (let the first render and the SW registration go first),
    // and then only when the main thread is idle — a fixed timer landed on
    // the user's first interactions. The idle deadline guarantees it runs.
    let idle: number | undefined
    const timer = setTimeout(() => {
      if (typeof window.requestIdleCallback === "function") {
        idle = window.requestIdleCallback(() => void preloadModels(), { timeout: 5000 })
      } else {
        void preloadModels()
      }
    }, 3000)
    return () => {
      clearTimeout(timer)
      if (idle !== undefined) window.cancelIdleCallback?.(idle)
    }
  }, [signedIn])

  return null
}
