"use client"

/**
 * Keeps the long-lived in-memory caches bounded over a session that runs for
 * days, and renders nothing. Every few minutes, and when the app goes to the
 * background, the answers SWR holds for keys nobody is showing are trimmed
 * (`trimIdleSWRCache`).
 */

import { useEffect } from "react"
import { trimIdleSWRCache } from "@/lib/utils/swr-trim"
import { everyWhileVisible } from "@/lib/utils/visible-interval"

const EVERY_MS = 5 * 60_000

export function CacheJanitor() {
  useEffect(() => {
    const trim = () => {
      trimIdleSWRCache()
    }
    const onHide = () => {
      if (document.visibilityState === "hidden") trim()
    }
    const stopTimer = everyWhileVisible(trim, EVERY_MS)
    document.addEventListener("visibilitychange", onHide)
    return () => {
      stopTimer()
      document.removeEventListener("visibilitychange", onHide)
    }
  }, [])
  return null
}
