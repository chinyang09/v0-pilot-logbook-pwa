"use client"

import type React from "react"
import { useEffect, useRef } from "react"
import { syncService } from "@/lib/sync"
import { refreshAllData, refreshChangedData } from "@/hooks/data"
import {
  migrateLegacyPreferences,
  applyFavoriteAirports,
  repairFlightTimezones,
  repairMissingFlightTimes,
  repairReassignedAirports,
  repairSimulatorEntries,
  getUserPreferences,
} from "@/lib/db"
import { letGoOfExpired } from "@/lib/db/housekeeping"
import { applyRecentBriefingAircraft } from "@/lib/briefing/apply-aircraft"
import { fillTrackedTimes, onTrackedTimesRequest } from "@/lib/lookup/fill-tracked-times"
import { useAuth } from "@/components/providers/auth-provider"
import { everyWhileVisible } from "@/lib/utils/visible-interval"
import { whenIdle } from "@/lib/utils/idle"

/** One pass per sign-in or launch; each repair is idempotent and never fatal. */
async function repairStoredFlights(): Promise<number> {
  let repaired = 0
  try {
    const sims = await repairSimulatorEntries()
    if (sims > 0) console.warn(`[Sync] repaired ${sims} simulator entries carrying block or role time`)
    repaired += sims
  } catch (error) {
    console.error("[Sync] simulator repair failed:", error)
  }
  try {
    const zones = await repairFlightTimezones()
    if (zones > 0) console.warn(`[Sync] repaired ${zones} flights carrying a wrong UTC offset`)
    repaired += zones
  } catch (error) {
    console.error("[Sync] timezone repair failed:", error)
  }
  try {
    const planned = await applyRecentBriefingAircraft()
    if (planned > 0) console.warn(`[Sync] gave ${planned} flights the aeroplane their briefing names`)
    repaired += planned
  } catch (error) {
    console.error("[Sync] briefing aircraft failed:", error)
  }
  try {
    const times = await repairMissingFlightTimes()
    if (times > 0) console.warn(`[Sync] gave ${times} flights without OFF/ON their OUT→IN flight time`)
    repaired += times
  } catch (error) {
    console.error("[Sync] flight time repair failed:", error)
  }
  return repaired
}

/** How often flights waiting for their times are asked about while the app is on screen. */
const TRACKED_EVERY_MS = 5 * 60_000

/** Close the flights that have arrived without being logged (`fill-tracked-times.ts`). */
async function closeTrackedFlights(force = false): Promise<void> {
  const written = await fillTrackedTimes(Date.now(), force)
  if (written > 0) {
    console.warn(`[Sync] held the tracked times of ${written} arrived flights for confirmation`)
    await refreshAllData()
  }
}

async function learnAirports(): Promise<void> {
  const { learnUnknownAirports } = await import("@/lib/airports/unknown-airports")
  const learnt = await learnUnknownAirports()
  if (learnt.length > 0) console.warn(`[Sync] added ${learnt.length} airports this logbook names`)
}

/**
 * The moved-airport-code repair, apart from the rest: it waits for the airport
 * table, and after a data change that is a reseed of ~29k rows (~15s) — not
 * something the launch's other repairs and cache refresh should queue behind.
 */
async function repairAirportCodes(): Promise<void> {
  try {
    const { corrected, flagged } = await repairReassignedAirports((await getUserPreferences().catch(() => null))?.autoFill)
    if (corrected > 0) console.warn(`[Sync] moved ${corrected} flights to the airport their code meant on the day`)
    if (flagged > 0) console.warn(`[Sync] noted ${flagged} signed or locked flights at a moved airport code`)
    if (corrected + flagged > 0) await refreshAllData()
    await applyFavoriteAirports()
    await learnAirports()
  } catch (error) {
    console.error("[Sync] airport code repair failed:", error)
  }
}

/**
 * Carry this device's pre-sync settings row up into the account's settings,
 * once. It waits for a complete pull by itself (see the store), so calling it
 * after every cycle is safe and cheap — one keyed read when there is nothing
 * left to carry.
 */
async function migrateSettings(): Promise<boolean> {
  try {
    if (await migrateLegacyPreferences()) {
      console.warn("[Sync] carried this device's settings up to the account")
      return true
    }
  } catch (error) {
    console.error("[Sync] settings migration failed:", error)
  }
  return false
}

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  const userId = user?.userId ?? null

  // Tracks which user the trigger manager + initial sync are currently set up
  // for, so we only (re)initialize on an actual auth transition — not on every
  // render, and not on same-user updates (callsign change, silent reauth).
  const syncedUserId = useRef<string | null>(null)

  // Initialization is driven by auth state, not by mount: the provider is the
  // signed-in (app) layout's, but a session can still arrive after it mounts
  // (a cold open whose session is read a beat later, a silent reauth). So a
  // login that happens after mount must (re)initialize here.
  useEffect(() => {
    // Logged out (or not yet authenticated) — tear down any running triggers
    // so a stale session's listeners can't keep firing, and reset so the next
    // login re-initializes from scratch.
    if (!userId) {
      if (syncedUserId.current) {
        console.log("[App] User signed out - tearing down sync triggers")
        syncService.destroyTriggers()
        syncedUserId.current = null
      }
      return
    }

    // Already initialized for this user — nothing to do.
    if (syncedUserId.current === userId) return
    syncedUserId.current = userId

    console.log("[App] Initializing intelligent sync system for user:", userId)

    // Initialize trigger manager (idempotent) with intelligent sync logic.
    syncService.initializeTriggers()

    // Do an initial sync immediately if online so a fresh login pulls data
    // without needing a manual sync tap.
    if (navigator.onLine) {
      void (async () => {
        // Nothing past its time is let go of on a copy that has not caught up.
        let synced = false
        try {
          console.log("[App] Performing initial sync")
          // Guard against indefinite hangs; fullSync also has per-request timeouts.
          const syncPromise = syncService.fullSync()
          const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error("Sync timeout after 30s")), 30000),
          )

          const result = await Promise.race([syncPromise, timeoutPromise])
          synced = (result as { ok?: boolean }).ok === true
          console.log("[App] Initial sync complete:", result)
        } catch (error) {
          console.error("[App] Initial sync failed:", error)
          // Continue regardless - offline mode still works.
        }
        // After the pull, so the rows patched are the ones the server has.
        // The caches are refreshed only when a repair or the migration wrote
        // something: the pull refreshes them itself when it brought anything
        // (`onDataChanged`), and an unconditional pass here re-read every
        // table in the busiest seconds of a launch — exactly when the pilot
        // taps their first tab.
        const migrated = await migrateSettings()
        const repaired = (await repairStoredFlights()) + (synced ? await letGoOfExpired() : 0)
        if (migrated || repaired > 0) await refreshAllData()
        void repairAirportCodes()
        void closeTrackedFlights()
      })()
    } else {
      console.log("[App] Offline - skipping initial sync, triggers will handle it when online")
      void repairStoredFlights().then((n) => (n > 0 ? refreshAllData() : undefined))
      void repairAirportCodes()
    }
  }, [userId])

  // Keep app caches in sync with background pulls, independent of auth state.
  useEffect(() => {
    const unsubscribe = syncService.onDataChanged((changed, ids) => {
      console.log("[App] Data changed - refreshing", changed ? [...changed].join(", ") || "nothing" : "all caches")
      void refreshChangedData(changed, ids)
      void migrateSettings()
      if (!changed || changed.has("settings")) void applyFavoriteAirports().catch(() => {})
      if (!changed || changed.has("flights")) whenIdle(() => void learnAirports().catch(() => {}))
    })
    return unsubscribe
  }, [])

  // Flights that have arrived without being logged: asked every few minutes
  // while the app is on screen and online, on coming back to it, and at once
  // when the Flight Deck sees a leg land. Signed in only — the door needs it.
  useEffect(() => {
    if (!userId) return
    const tick = () => {
      if (document.visibilityState === "visible" && navigator.onLine) void closeTrackedFlights()
    }
    const stopTimer = everyWhileVisible(tick, TRACKED_EVERY_MS)
    document.addEventListener("visibilitychange", tick)
    window.addEventListener("online", tick)
    const off = onTrackedTimesRequest(() => void closeTrackedFlights(true))
    return () => {
      stopTimer()
      document.removeEventListener("visibilitychange", tick)
      window.removeEventListener("online", tick)
      off()
    }
  }, [userId])

  // On full provider unmount (app teardown), stop the triggers.
  useEffect(() => {
    return () => {
      syncService.destroyTriggers()
      syncedUserId.current = null
    }
  }, [])

  return <>{children}</>
}
