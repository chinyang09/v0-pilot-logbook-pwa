"use client"

import useSWR from "swr"
import { getLastRosterRead } from "@/lib/utils/roster/report-tracking"
import { useDBReady } from "./use-db"

/** The newest schedule report this device read, and what it changed. */
export function useLastRoster() {
  const { isReady } = useDBReady()
  const { data } = useSWR(isReady ? "idb:roster-read" : null, getLastRosterRead)
  return data ?? null
}
