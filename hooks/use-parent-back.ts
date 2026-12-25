"use client"

import { useEffect, useRef } from "react"
import { useRouter } from "next/navigation"
import { useRegisterHeaderBack } from "@/lib/layout/header-chrome"
import { pushedFrom, setNextPageTransition } from "@/lib/layout/page-transition"

/**
 * The Back of a page that sits under another (`PAGE_PARENT`): the account under
 * Settings, the discrepancies under Import & Export. It goes to the page the
 * pilot came from — a note opened off the Summary's bell goes back to the
 * Summary — else to `parent`. An installed iPhone app has no back of its own,
 * so without one the only way out was the tabs.
 *
 * Popped when that page is straight behind; where this page has pushed
 * entries of its own since (a section opened), it is navigated to instead, so
 * Back never just closes a section.
 */
export function useParentBack(path: string, parent: string): void {
  const router = useRouter()
  const lengthAtArrival = useRef(0)
  useEffect(() => {
    lengthAtArrival.current = window.history.length
  }, [])
  useRegisterHeaderBack(
    {
      label: "Back",
      onBack: () => {
        const from = pushedFrom(path)
        setNextPageTransition("pop")
        if (from && window.history.length === lengthAtArrival.current) router.back()
        else router.push(from ?? parent, { scroll: false })
      },
    },
    true,
  )
}
