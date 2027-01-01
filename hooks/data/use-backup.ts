"use client"

import useSWR, { mutate } from "swr"
import { backupDue } from "@/lib/backup/due"
import { getUserPreferences, saveUserPreferences, userDb } from "@/lib/db"
import { useDBReady } from "./use-db"

const KEY = "idb:backup"
/** Where a device kept its own before it was the account's (Jan 2027). */
const LEGACY = "ooo:backup-at"

async function read(): Promise<{ at: number | null; due: boolean }> {
  let here = 0
  try {
    here = Number(localStorage.getItem(LEGACY)) || 0
  } catch {}
  const [prefs, flights] = await Promise.all([getUserPreferences(), userDb.flights.count()])
  const at = Math.max(here, prefs?.backupAt ?? 0) || null
  return { at, due: backupDue(at, flights, Date.now()) }
}

/** When the last full backup was saved, on whichever device, and whether it is time for another. */
export function useBackup(): { at: number | null; due: boolean } {
  const { isReady } = useDBReady()
  const { data } = useSWR(isReady ? KEY : null, read)
  return data ?? { at: null, due: false }
}

export async function recordBackup(at: number): Promise<void> {
  await saveUserPreferences({ backupAt: at })
  await mutate(KEY)
}
