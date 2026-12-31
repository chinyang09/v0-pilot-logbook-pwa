"use client"

import { useEffect } from "react"
import { whenIdle } from "@/lib/utils/idle"

/** Keeps this device's notifications registered (`keepPush`), out of the launch's way. */
export function PushKeeper() {
  useEffect(() => {
    const timer = setTimeout(() => whenIdle(() => void import("@/lib/alerts/client").then((m) => m.keepPush()).catch(() => undefined)), 8000)
    return () => clearTimeout(timer)
  }, [])
  return null
}
