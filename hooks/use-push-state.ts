"use client"

import { useCallback, useEffect, useState } from "react"
import useSWR from "swr"
import { useHiddenPause } from "@/hooks/use-page-active"
import { isWatched, pushState, type PushState } from "@/lib/alerts/client"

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

/** True once the server says it has STOPPED looking (`isWatched`); never for a question it could not be asked. */
export function usePushStopped(asked: boolean): boolean {
  const pause = useHiddenPause()
  const { data } = useSWR(asked ? "lookup:alerts" : null, isWatched, { refreshInterval: 5 * 60_000, dedupingInterval: 60_000, ...pause.swr })
  return data === false
}
