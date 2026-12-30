/**
 * The pilot's favourite airports: in their settings, so on every device. They
 * were a mark on this device's own airport table, where an aeroplane's star
 * went with the account (27 Dec 2026).
 *
 * `APPLIED` is what the table's rows are marked as, so a launch compares two
 * short lists instead of reading ~29k rows.
 */

import { referenceDb } from "../../reference-db"
import { markAirportFavorites, markedAirportFavorites } from "../reference/airports.store"
import { getSyncedPreferences, saveUserPreferences } from "./preferences.store"
import { hasWholeLogbook } from "./sync-queue.store"

const APPLIED = "favorite_airports"

const without = (a: readonly string[], b: readonly string[]) => a.filter((x) => !b.includes(x))

export async function toggleAirportFavorite(icao: string): Promise<boolean> {
  const code = icao.toUpperCase()
  const airport = await referenceDb.airports.get(code)
  if (!airport) return false
  await applyFavoriteAirports()
  if (!Array.isArray(await referenceDb.getMetadata(APPLIED))) {
    // The settings are not heard from yet: marked here, and carried up with the rest once they are.
    await markAirportFavorites(airport.isFavorite ? [] : [code], airport.isFavorite ? [code] : [])
    return !airport.isFavorite
  }
  const list = (await getSyncedPreferences()).favoriteAirports
  const on = !list.includes(code)
  const next = on ? [...list, code] : without(list, [code])
  await saveUserPreferences({ favoriteAirports: next })
  await markAirportFavorites(on ? [code] : [], on ? [] : [code])
  await referenceDb.setMetadata(APPLIED, next)
  return on
}

/**
 * Bring this device's marks in line with the settings. The first time, the
 * marks it already had are carried up, and only once the settings have been
 * heard from: another device may have stated them already.
 */
export async function applyFavoriteAirports(): Promise<boolean> {
  let applied = (await referenceDb.getMetadata(APPLIED)) as string[] | undefined
  if (!Array.isArray(applied)) {
    if (!(await hasWholeLogbook())) return false
    applied = await markedAirportFavorites()
    const { favoriteAirports } = await getSyncedPreferences()
    const mine = without(applied, favoriteAirports)
    if (mine.length > 0) await saveUserPreferences({ favoriteAirports: [...favoriteAirports, ...mine] })
  }
  const wanted = (await getSyncedPreferences()).favoriteAirports
  const [on, off] = [without(wanted, applied), without(applied, wanted)]
  await markAirportFavorites(on, off)
  await referenceDb.setMetadata(APPLIED, wanted)
  return on.length + off.length > 0
}
