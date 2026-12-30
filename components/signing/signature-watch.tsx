"use client"

/**
 * Says so when flights sent for signature come back, and renders nothing. The
 * signatures themselves arrive as any change made on another device does; it
 * asks after a link only while this device knows of one that is out.
 */

import { useEffect } from "react"
import { useAuth } from "@/components/providers/auth-provider"
import { putSignRequests } from "@/hooks/data/use-sign-requests"
import { syncService } from "@/lib/sync"
import { fetchSignRequests, readSeen, settleNews } from "@/lib/signing/client"
import { showToast } from "@/lib/utils/undo-toast"
import { everyWhileVisible } from "@/lib/utils/visible-interval"

const EVERY_MS = 3 * 60_000

export function SignatureWatch() {
  const userId = useAuth().user?.userId ?? null
  useEffect(() => {
    if (!userId) return
    let busy = false
    const look = async () => {
      if (busy || !navigator.onLine || document.visibilityState !== "visible" || Object.keys(readSeen()).length === 0) return
      busy = true
      try {
        const requests = await fetchSignRequests()
        const news = settleNews(requests)
        void putSignRequests(requests)
        if (news.length === 0) return
        await syncService.fullSync().catch(() => {})
        showToast(news.join(" · "))
      } catch {
        // Not reached: asked again at the next look.
      } finally {
        busy = false
      }
    }
    const first = window.setTimeout(() => void look(), 6000)
    const stop = everyWhileVisible(() => void look(), EVERY_MS)
    const back = () => void look()
    document.addEventListener("visibilitychange", back)
    return () => {
      window.clearTimeout(first)
      stop()
      document.removeEventListener("visibilitychange", back)
    }
  }, [userId])
  return null
}
