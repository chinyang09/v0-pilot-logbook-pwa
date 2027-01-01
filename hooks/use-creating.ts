"use client"

import { useCallback, useRef, useState } from "react"

/**
 * A NEW record's form is in the detail panel, beside the list it will join.
 *
 * The row open before stays SELECTED, so a cancel goes back to it, but it must
 * not stay LIT: on a tablet "New Crew Member" stood beside a highlighted
 * captain, as if it were theirs being edited. The ref is read by the page's
 * panel sync (which runs while hidden), the boolean by its rows.
 */
export function useCreating() {
  const creatingRef = useRef<false | { sel: string | null }>(false)
  const [creating, setLit] = useState(false)
  const setCreating = useCallback((next: false | { sel: string | null }) => {
    creatingRef.current = next
    setLit(next !== false)
  }, [])
  return { creatingRef, creating, setCreating }
}
