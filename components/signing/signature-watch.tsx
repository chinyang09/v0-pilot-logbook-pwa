"use client"

/**
 * Says so when flights sent for signature come back, and renders nothing. The
 * signatures themselves arrive as any change made on another device does.
 * Simply signed asks nothing of the pilot; amended, or left unsigned, it
 * leads to where that is settled. It asks after links while this device knows
 * of one that is out, and otherwise twice a day: they may be sent from the
 * phone and settled on the iPad.
 */

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/components/providers/auth-provider"
import { putSignRequests } from "@/hooks/data/use-sign-requests"
import { syncService } from "@/lib/sync"
import { fetchSignRequests, isWatching, readSeen, settleNews } from "@/lib/signing/client"
import { showActionToast, showToast } from "@/lib/utils/undo-toast"
import { everyWhileVisible } from "@/lib/utils/visible-interval"

const EVERY_MS = 3 * 60_000
const UNASKED_MS = 12 * 3_600_000
const ASKED_KEY = "ooo:sign-asked"
const askedLately = () => {
  try {
    return Date.now() - Number(localStorage.getItem(ASKED_KEY) ?? 0) < UNASKED_MS
  } catch {
    return true
  }
}

export function SignatureWatch() {
  const userId = useAuth().user?.userId ?? null
  const router = useRouter()
  useEffect(() => {
    if (!userId) return
    let busy = false
    const look = async () => {
      if (busy || !navigator.onLine || document.visibilityState !== "visible" || (!isWatching(readSeen()) && askedLately())) return
      busy = true
      try {
        const requests = await fetchSignRequests()
        try {
          localStorage.setItem(ASKED_KEY, String(Date.now()))
        } catch {}
        const { news, act } = settleNews(requests)
        void putSignRequests(requests)
        if (news.length === 0) return
        await syncService.fullSync().catch(() => {})
        const text = news.join(" · ")
        const openToCheck = () => {
          // On the tab they are under, whichever was last open there.
          sessionStorage.setItem("discrepancies:filter", '"notes"')
          router.push("/discrepancies")
        }
        if (act) showActionToast(text, "Review", openToCheck, "Open Discrepancies to review them.")
        else showToast(text)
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
  }, [userId, router])
  return null
}
