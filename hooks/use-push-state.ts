"use client"

import { useCallback, useEffect, useState } from "react"
import { pushState, type PushState } from "@/lib/alerts/client"

/** Whether THIS device has notifications on; null until read. Read again on coming back: they are turned off in the device's own settings. */
export function usePushState(): [PushState | null, () => Promise<void>] {
  const [state, setState] = useState<PushState | null>(null)
  const read = useCallback(() => pushState().then(setState, () => setState("unsupported")), [])
  useEffect(() => {
    const again = () => void read()
    again()
    document.addEventListener("visibilitychange", again)
    return () => document.removeEventListener("visibilitychange", again)
  }, [read])
  return [state, read]
}
