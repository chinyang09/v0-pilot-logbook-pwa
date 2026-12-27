/**
 * Data hooks barrel export
 *
 * Domain-specific hooks for accessing IndexedDB data with SWR caching
 */

// Core utilities
export { CACHE_KEYS, useDBReady, refreshAllData, refreshChangedData, checkDBReady } from "./use-db"

// Domain hooks
export { useFlights } from "./use-flights"
export { useAircraft } from "./use-aircraft"
export { useReferenceAircraft } from "./use-reference-aircraft"
export { useAirportDatabase, useAirportByIcao, useAirportSeedProgress, prefetchAirports } from "./use-airports"
export { usePersonnel } from "./use-crew"
export { useCrewHistory } from "./use-crew-history"
export { useDiscrepanciesAsking, useFlightChecks } from "./use-flight-checks"

// Roster hooks
export { useScheduleEntries } from "./use-schedule"
export { useCurrencies } from "./use-currencies"
export {
  useDiscrepancies,
  useUnresolvedDiscrepancies,
} from "./use-discrepancies"
