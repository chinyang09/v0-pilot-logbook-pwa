"use client"

import * as React from "react"
import { everyWhileVisible } from "@/lib/utils/visible-interval"

/** The wall clock, to the minute, while the app is on screen. */
export function useMinute(): number {
  const [now, setNow] = React.useState(Date.now)
  React.useEffect(() => everyWhileVisible(() => setNow(Date.now()), 60_000), [])
  return now
}
