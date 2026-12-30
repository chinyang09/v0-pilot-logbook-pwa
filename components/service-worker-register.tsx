"use client"

import { useEffect } from "react"
import { initServiceWorker } from "@/hooks/use-service-worker"
import { isSignPath } from "@/lib/signing/public-path"

/**
 * Headless service worker registration component.
 * Update UI is now handled by PWAInstallPrompt.
 * This component only handles SW lifecycle.
 */
export function ServiceWorkerRegister() {
  useEffect(() => {
    // Not on a visitor's phone, for one page (`lib/signing/public-path.ts`).
    if (!isSignPath(window.location.pathname)) initServiceWorker()
  }, [])
  return null
}
