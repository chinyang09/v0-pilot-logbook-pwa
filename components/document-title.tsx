"use client"

/**
 * Keeps the window title on the page in view (`pageTitle`). The pages are
 * client components kept alive between visits, so none can carry its own
 * metadata; this reads the route once per navigation and renders nothing.
 */

import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { pageTitle } from "@/lib/utils/page-title"

export function DocumentTitle() {
  const pathname = usePathname()
  useEffect(() => {
    document.title = pageTitle(pathname)
  }, [pathname])
  return null
}
