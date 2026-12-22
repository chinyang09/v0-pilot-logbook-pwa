"use client"

/**
 * Keeps the window title on the page in view (`pageTitle`). The pages are
 * client components kept alive between visits, so none can carry its own
 * metadata; this reads the route once per navigation and renders nothing.
 *
 * And HOLDS it (the re-audit, 22 Dec 2026: the title still read "OOOI" after
 * moving between pages). The root layout's metadata title is written by the
 * router on a navigation — streamed, so it can land after this effect has run
 * — and puts the bare "OOOI" back. A watch on the head puts the page's title
 * back whenever something else writes one; it writes only on a difference, so
 * it never answers its own write.
 */

import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { pageTitle } from "@/lib/utils/page-title"

export function DocumentTitle() {
  const pathname = usePathname()
  useEffect(() => {
    const want = pageTitle(pathname)
    const hold = () => {
      if (document.title !== want) document.title = want
    }
    hold()
    if (typeof MutationObserver === "undefined") return
    const watch = new MutationObserver(hold)
    watch.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => watch.disconnect()
  }, [pathname])
  return null
}
