/**
 * Currency/Expiry store operations
 */

import { userDb } from "../../user-db"
import type {
  Currency,
  CurrencyCreate,
  CurrencyStatus,
  CurrencyWithStatus,
} from "@/types/entities/roster.types"
import { addToSyncQueue, getDeviceId } from "./sync-queue.store"
import {
  updateEntity,
  deleteEntity,
  silentDeleteEntity,
  restoreEntity,
  purgeEntity,
  purgeExpiredEntities,
  isLiveEntity,
} from "./crud-helpers";

/**
 * Calculate currency status based on expiry date
 */
export function getCurrencyStatus(currency: Currency): CurrencyWithStatus {
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  // From its parts, in LOCAL time. `new Date("YYYY-MM-DD")` is UTC midnight,
  // which west of UTC is the PREVIOUS local day — so a document read as
  // expired on its last valid day, and every count was a day short.
  const [ey, em, ed] = String(currency.expiryDate).slice(0, 10).split("-").map(Number)
  const expiryDate = [ey, em, ed].every(Number.isFinite)
    ? new Date(ey, em - 1, ed)
    : new Date(currency.expiryDate)
  expiryDate.setHours(0, 0, 0, 0)

  const diffTime = expiryDate.getTime() - today.getTime()
  // ROUNDED, not ceiled: both ends are local midnights, and a summer-time
  // change between them makes the span 23 or 25 hours a day — ceiled, 25 read
  // as one more day left than the document has.
  const daysRemaining = Math.round(diffTime / (1000 * 60 * 60 * 24))

  let status: CurrencyStatus
  if (daysRemaining < 0) {
    status = "expired"
  } else if (daysRemaining <= currency.criticalDays) {
    status = "critical"
  } else if (daysRemaining <= currency.warningDays) {
    status = "warning"
  } else {
    status = "valid"
  }

  return {
    ...currency,
    status,
    daysRemaining,
  }
}

/**
 * Add new currency
 */
export async function addCurrency(currency: CurrencyCreate): Promise<Currency> {
  const newCurrency: Currency = {
    ...currency,
    id: crypto.randomUUID(),
    warningDays: currency.warningDays ?? 30,
    criticalDays: currency.criticalDays ?? 7,
    autoUpdate: currency.autoUpdate ?? true,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    deviceId: await getDeviceId(),
    syncStatus: "pending",
  }

  await userDb.currencies.put(newCurrency)
  await addToSyncQueue("create", "currencies", newCurrency, { changedFields: [] })

  return newCurrency
}

/**
 * Update existing currency
 */
export async function updateCurrency(
  id: string,
  updates: Partial<Currency>
): Promise<Currency | null> {
  return updateEntity<Currency>(userDb.currencies, "currencies", id, updates)
}

/**
 * Delete currency
 */
export async function deleteCurrency(id: string): Promise<boolean> {
  return deleteEntity<Currency>(userDb.currencies, "currencies", id)
}

/**
 * Delete currency without enqueuing (server-initiated)
 */
export async function silentDeleteCurrency(id: string): Promise<boolean> {
  return silentDeleteEntity<Currency>(userDb.currencies, id)
}

/**
 * Put a soft-deleted currency back — see `deleteCurrency`.
 */
export async function restoreCurrency(id: string): Promise<boolean> {
  return restoreEntity<Currency>(userDb.currencies, "currencies", id);
}

/** Destroy it now rather than in 30 days. Writes a tombstone. */
export async function permanentlyDeleteCurrency(id: string): Promise<boolean> {
  return purgeEntity<Currency>(userDb.currencies, "currencies", id);
}

/** Sweep whatever has run out its 30 days. */
export async function purgeExpiredDeletedCurrency(): Promise<number> {
  return purgeExpiredEntities<Currency>(userDb.currencies, "currencies");
}

/** Everything currently in Recently Deleted, newest first. */
export async function getDeletedCurrency(): Promise<Currency[]> {
  const all = await userDb.currencies.toArray();
  return all
    .filter((e) => e.deletedAt != null)
    .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0));
}


/**
 * Get all currencies
 */
export async function getAllCurrencies(): Promise<Currency[]> {
  // LIVE rows only — see isLiveEntity.
  return (await userDb.currencies.toArray()).filter(isLiveEntity)
}

/**
 * Get all currencies with status
 */
export async function getAllCurrenciesWithStatus(): Promise<CurrencyWithStatus[]> {
  return (await getAllCurrencies()).map(getCurrencyStatus)
}

/**
 * Get expiring currencies (warning or critical)
 */
export async function getExpiringCurrencies(): Promise<CurrencyWithStatus[]> {
  const all = await getAllCurrenciesWithStatus()
  return all.filter((c) => c.status === "warning" || c.status === "critical")
}

/**
 * Normalize a server currency record (fill required defaults).
 */
export function normalizeCurrencyFromServer(server: Currency): Currency {
  return {
    ...server,
    warningDays: server.warningDays ?? 30,
    criticalDays: server.criticalDays ?? 7,
    autoUpdate: server.autoUpdate ?? true,
    createdAt: server.createdAt || Date.now(),
    updatedAt: server.updatedAt,
    syncStatus: "synced",
  }
}
