"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useRegisterHeaderBack } from "@/lib/layout/header-chrome"
import { arrivedByPush, pushedFrom, setNextPageTransition } from "@/lib/layout/page-transition"

/**
 * The Back of a page that sits under another (`PAGE_PARENT`): the account under
 * Settings. It goes to the page the pilot came from, else to `parent`. A page
 * with a sidebar row of its own passes none: a note opened off the Summary's
 * bell goes back to the Summary, and opened from the sidebar it keeps the
 * drawer. An installed iPhone app has no back of its own,
 * so without one the only way out was the tabs.
 *
 * Popped when that page is straight behind; where this page has pushed
 * entries of its own since (a section opened), it is navigated to instead, so
 * Back never just closes a section.
 */
export function useParentBack(path: string, parent?: string): void {
  const router = useRouter()
  const lengthAtArrival = useRef(0)
  const [pushed] = useState(() => arrivedByPush(path))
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
        else router.push(from ?? parent ?? "/", { scroll: false })
      },
    },
    pushed || !!parent,
  )
}
