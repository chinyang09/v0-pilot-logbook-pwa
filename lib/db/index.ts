/**
 * Database exports
 *
 * This module provides access to both databases:
 * - userDb: User-specific data (cleared on logout)
 * - referenceDb: Reference data (persists across sessions)
 */

export { userDb } from "./user-db";
export { referenceDb } from "./reference-db";

// Re-export types
export type {
  FlightLog,
  FlightLogCreate,
  Approach,
  AdditionalCrew,
  SyncStatus,
  SignaturePoint,
  SignatureStroke,
  SignatureBounds,
  SignerRole,
  FlightSignature,
} from "@/types/entities/flight.types";
export type {
  Aircraft,
  AircraftCreate,
  AircraftReference,
  AircraftRecord,
} from "@/types/entities/aircraft.types";
export type { Airport } from "@/types/entities/airport.types";
export type {
  AircraftTypeRaw,
  AircraftType,
} from "@/types/entities/aircraft-type.types";
export type { Personnel, PersonnelCreate } from "@/types/entities/crew.types";
export type { UserSession } from "@/types/entities/user.types";
export type { UserPreferences, DisplayPreferences, AutoFillPreferences, DutyTimeDefaults, NavigationPreferences, BottomNavTab, ThemePreference } from "@/types/db/stores.types";
export { DEFAULT_DISPLAY_PREFERENCES, DEFAULT_AUTO_FILL_PREFERENCES, DEFAULT_DUTY_TIME_DEFAULTS, DEFAULT_NAVIGATION_PREFERENCES, DEFAULT_IMPORT_DEFAULTS } from "@/types/db/stores.types";
export type { SyncQueueItem, SyncMeta } from "@/types/sync/sync.types";
export type {
  ScheduleEntry,
  ScheduleEntryCreate,
  Currency,
  CurrencyCreate,
  CurrencyWithStatus,
  CurrencyStatus,
  Discrepancy,
  DiscrepancyCreate,
  DiscrepancyType,
  DutyType,
  ScheduledSector,
  ScheduledCrewMember,
} from "@/types/entities/roster.types";

// Re-export user stores
export {
  addFlight,
  updateFlight,
  deleteFlight,
  restoreFlight,
  permanentlyDeleteFlight,
  discardUntouchedFlight,
  purgeExpiredDeletedFlights,
  repairSimulatorEntries,
  repairFlightTimezones,
  repairReassignedAirports,
  repairMissingFlightTimes,
  signFlights,
  unsignFlights,
  getDeletedFlights,
  isLiveFlight,
  silentDeleteFlight,
  getAllFlights,
  getFlightById,
  assignCrewToFlight,
} from "./stores/user/flights.store";

export {
  addAircraft,
  updateAircraft,
  silentDeleteAircraft,
  getAllAircraft,
} from "./stores/user/aircraft.store";

export {
  addPersonnel,
  updatePersonnel,
  deletePersonnel,
  restorePersonnel,
  permanentlyDeletePersonnel,
  purgeExpiredDeletedPersonnel,
  getDeletedPersonnel,
  silentDeletePersonnel,
  getAllPersonnel,
  getPersonnelById,
  getCurrentUserPersonnel,
  getLoggingProfile,
} from "./stores/user/crew.store";

export {
  saveUserSession,
  getUserSession,
} from "./stores/user/sessions.store";

export {
  getUserPreferences,
  saveUserPreferences,
  getSyncedPreferences,
  getDevicePreferences,
  migrateLegacyPreferences,
  toggleFavoriteAircraft,
} from "./stores/user/preferences.store";

export {
  getSettingsRow,
  writeSettings,
  normalizeSettingsFromServer,
  silentDeleteSettings,
} from "./stores/user/settings.store";

export {
  getBriefing,
  getFlightBriefing,
  getRouteBriefings,
  getBriefingsDated,
  getBriefTrips,
  saveBriefing,
  getNotamRegister,
  getNotamsAt,
  setNotamFlag,
  getBriefingNote,
  getBriefingNotesByIds,
  getRouteNotes,
  getPlaceNotes,
  saveBriefingNote,
  saveProcedureNote,
  saveFrequencyNote,
} from "./stores/user/briefings.store";

export { toggleAirportFavorite, applyFavoriteAirports } from "./stores/user/favorite-airports";

export {
  addToSyncQueue,
  getSyncQueue,
  getSyncQueueCount,
  clearSyncQueueItem,
  incrementRetryCount,
  setLastSyncTime,
  getLastSyncTime,
  getResyncSeen,
  setResyncSeen,
  type ResyncSeen,
  hasWholeLogbook,
  enqueueMany,
  getDeviceId,
  getMetaValue,
  setMetaValue,
  setCollectionCursor,
  resetAllCollectionCursors,
  bumpSyncAudit,
  reconcilePushedRecords,
  getRoundTripSyncState,
  setRoundTripSyncState,
  requeueOrphanedRecords,
  readSyncSnapshot,
} from "./stores/user/sync-queue.store";

// Re-export roster stores - schedule entries
export {
  addScheduleEntry,
  updateScheduleEntry,
  deleteScheduleEntry,
  restoreScheduleEntry,
  purgeScheduleEntry,
  purgeExpiredDeletedScheduleEntries,
  getDeletedScheduleEntries,
  getAllScheduleEntries,
  getScheduleEntriesByDateRange,
  bulkUpsertScheduleEntries,
  silentDeleteScheduleEntry,
} from "./stores/user/schedule.store";

// Re-export roster stores - currencies
export {
  getCurrencyStatus,
  addCurrency,
  updateCurrency,
  deleteCurrency,
  restoreCurrency,
  permanentlyDeleteCurrency,
  purgeExpiredDeletedCurrency,
  getDeletedCurrency,
  getAllCurrencies,
  getAllCurrenciesWithStatus,
  getExpiringCurrencies,
  silentDeleteCurrency,
} from "./stores/user/currencies.store";

// Re-export roster stores - discrepancies
export {
  ensureDiscrepancy,
  resolveDiscrepancy,
  unresolveDiscrepancy,
  setDiscrepancyHolding,
  purgeExpiredAcceptedDiscrepancies,
  getAllDiscrepancies,
  getUnresolvedDiscrepancies,
  getDiscrepanciesCount,
  silentDeleteDiscrepancy,
} from "./stores/user/discrepancies.store";

// Re-export reference stores - airports
export {
  getAllAirports,
  getAirportByIcao,
  getAirportByIata,
  addCustomAirport,
  getAirportList,
  toAirportListRow,
  type AirportListRow,
  ensureAirportDatabase,
  isAirportTableSeeded,
  onAirportSeedProgress,
  searchAirports,
  hasExactAirportCodeMatch,
  getAirportTimeInfo,
  getAirportsRevision,
  getAirportByICAO,
  getAirportByIATA,
} from "./stores/reference/airports.store";

// Re-export reference stores - aircraft database
export {
  // Types
  type NormalizedAircraft,
  // Search
  searchAircraftFromDB,
  getAircraftByRegistrationFromDB,
  batchGetAircraftByRegistrations,
  // Helpers
  normalizeAircraft,
  // CRUD
  deleteAircraftFromDatabase,
  restoreAircraftInDatabase,
  permanentlyDeleteAircraftFromDatabase,
  purgeExpiredDeletedAircraftReferences,
  getDeletedAircraftReferences,
  getAllAircraftFromDatabase,
  // Custom entries & sync
  addCustomAircraftToDatabase,
  bulkUpsertAircraftReferences,
  addFleetAircraftToDatabase,
} from "./stores/reference/aircraft.store";

// Re-export reference stores - aircraft types
export {
  loadAircraftTypes,
  getAircraftType,
  searchAircraftTypes,
} from "./stores/reference/aircraft-types.store";

// Re-export metadata stores
export {
  getFlightStats,
  type FlightStats,
} from "./stores/metadata/stats.store";

// Import userDb for clearAllUserData
import { userDb } from "./user-db";

/**
 * Clear all user data (called on logout)
 */
export async function clearAllUserData(): Promise<void> {
  await userDb.clearAllUserData();
}

/**
 * Initialize both databases
 */
export async function initializeDB(): Promise<boolean> {
  const { initializeUserDB } = await import("./user-db");
  const { initializeReferenceDB } = await import("./reference-db");

  const [userReady, refReady] = await Promise.all([
    initializeUserDB(),
    initializeReferenceDB(),
  ]);

  return userReady && refReady;
}
