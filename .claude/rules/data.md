---
paths:
  - "lib/db/**"
  - "lib/mongodb/**"
  - "lib/backup/**"
  - "lib/import-undo/**"
  - "lib/storage/**"
  - "hooks/data/use-db.ts"
  - "hooks/data/use-backup.ts"
  - "app/?app?/recently-deleted/**"
  - "types/db/**"
  - "types/entities/**"
  - "lib/utils/retention.ts"
  - "lib/utils/undo-toast.ts"
  - "lib/utils/swr-trim.ts"
  - "lib/utils/structural-share.ts"
  - "lib/utils/refresh-keys.ts"
  - "components/undo-toast.tsx"
  - "components/storage-notice.tsx"
  - "components/blank-flight-janitor.tsx"
  - "components/cache-janitor.tsx"
  - "hooks/data/index.ts"
  - "hooks/data/use-flights.ts"
  - "hooks/data/use-crew.ts"
  - "hooks/data/use-schedule.ts"
  - "hooks/data/use-currencies.ts"
  - "lib/utils/blank-flight.ts"
  - "lib/utils/idle.ts"
  - "lib/utils/visible-interval.ts"
---

# The databases, the stores, deleting and keeping, backup and import undo

## Data Hooks

Data hooks in `hooks/data/` use SWR backed by Dexie:

```typescript
// Pattern: hook reads from Dexie, mutations write to Dexie + enqueue sync
const { flights, isLoading } = useFlights();
```

**`useDBReady` is a MODULE STORE**, read through `useSyncExternalStore` — the
same shape as `useIsDesktop`, and for the same reason. It used to be a
`useState(false)` plus an effect in every consumer, so every page that reads
data rendered once as "not ready" and again as ready, *even when the database
had been open since the first page*. That first render is what put a skeleton
on screen for a frame on every mount of every list, and five of them mount at
once. With one process-wide answer a page mounting after init has it on its
FIRST render and paints its data straight away. Its snapshot object is cached
and rebuilt only on a real transition (`useSyncExternalStore` compares by
identity and will loop forever on a fresh object).

## State Management

| State Type | Mechanism |
|---|---|
| Persistent user data | Dexie (IndexedDB) |
| Server cache | SWR with Dexie fetcher |
| Auth & sync status | React Context API |
| Transient UI state | React useState |
| URL-driven state | URL search params |

## User Database (Dexie — `userDb`)

| Table | Purpose | Key Indexes |
|---|---|---|
| `flights` | Flight log entries | id, date, syncStatus, aircraftReg, userId |
| ↳ | Non-indexed additions need no migration: `entryType`, `isSimulator`, `simSessionCode`, `importDecisions`, `scheduleReportAt`, `logbookReportAt`, `toLdgDecidedAt`, `deletedAt` (recycle bin) | |
| `aircraft` | Aircraft records | id, registration, type, userId |
| `personnel` | Crew members | id, name, userId, crewId |
| `preferences` | User settings | key |
| `syncQueue` | Pending sync items | id, collection, timestamp |
| `syncMeta` | Sync metadata | key |
| `userSession` | Local session mirror | id |
| `scheduleEntries` | Roster schedule | id, date, dutyType |
| `currencies` | Certificate tracking | id, code, expiryDate, syncStatus |
| `discrepancies` | Comparisons + import notes (`holding`, `acceptedAt`) | id, type, resolved |
| `briefings` / `notams` / `briefingNotes` | Briefing packages, the NOTAM register, route + airport notes (`lib/briefing/`) | id, date, dep, arr / id, location / id |

`scheduleEntries` holds **non-flight duties only** — standby, ground, leave,
off. Flights live in `flights` and nowhere else. It is server-synced like every
other user collection.

## Reference Database (Dexie — `referenceDb`)

| Table | Purpose | Key Indexes |
|---|---|---|
| `airports` | Airport reference data (~10k) | icao, iata, [icao+iata] |
| `aircraftDatabase` | Unified aircraft DB (FR24 + custom + MongoDB-synced enriched) | icao24, registration |
| `aircraftTypes` | ICAO DOC 8643 type designators | designator |
| `metadata` | Version tracking for cache invalidation | key |

## MongoDB Collections (server-side)

| Collection | Purpose |
|---|---|
| `aircraftSubmissions` | User-submitted aircraft with enrichment status (pending/enriched/failed) |
| `airportSubmissions` | User-submitted airports with enrichment status |
| `sessions` | User sessions with TTL |
| `deletions` | Tombstones (TTL 30d) for propagating deletes across devices |
| `briefings`, `notams`, `briefingNotes` | Synced like every user collection (derived ids, recreatable): a parsed briefing package whole in `data`; the NOTAM register `{key, notamId, location, …, flagged, firstBriefingId, firstSeenAt, lastSeenAt}`; route / airport notes `{scope, ref, procedures, frequencies[{fir, wp, freq}], company, community, notes}` |
| `signatureRequests` | Flights sent for signature by link (`lib/signing/`): `{id, userId, tokenHash, checkHash, checkKind, pilot, signer, flightIds, signedIds, notes[{flightId, text, at}], amended[{at, signature, flights[{flightId, entry, base, changes}]}], roles, tries, createdAt, expiresAt, openedAt, signedAt, signedAs, closed, purgeAt}`; gone 90 days after it runs out (TTL on `purgeAt`) |
| `pushSubscriptions`, `alertLog`, `appSecrets` | Notifications (`lib/alerts/server.ts`): `{userId, deviceId, endpoint, keys, createdAt}`; what was told of a flight, gone a week after it (TTL on `purgeAt`); the push signing key |
| `feedback` | In-app bug / feature / tweak reports: `{userId, callsign, id, kind, area, title, details, context{route, build, userAgent, viewport, standalone, online}, writtenAt, status, createdAt, updatedAt, messages[{id, from: "pilot"\|"team", text, at, event?}], response? (legacy)}`. The pilot writes follow-ups and done / reopen; triage (`planned` / `wontfix`, replies) is written on the collection and shows in the report's conversation |
| `runways` | OurAirports' runway geometry, one document per airport: `{_id: ICAO, h: fingerprint, runways: [{id, lengthFt, widthFt, surface, lighted, ends: [{ident, lat, lon, elevFt?, headingDeg, approx?, displacedFt?}, …]}]}`; `~meta` (ETag, Last-Modified, checkedAt, loadedAt, airports, readBy, per-airport fingerprints), `~lock`, and `~listed:<ICAO>` (`{at, ends: [{ident, lengthFt}] \| null}`, what the live source lists) beside them. Refreshed weekly by a conditional GET (`lib/runways/server.ts`) |
| `weatherCache` | `{_id: "metar" \| "taf", fetchedAt, stations: {ICAO: report}}` — the whole world's current reports (the `taf` one also carries `geo: [[icao, lat, lon]]`, the TAF aerodromes' positions), replaced on demand at most every 10 minutes; `lock:<kind>` rows hold a refresh |
| `flights`, `aircraft`, `personnel`, etc. | Synced user data collections |

**Indexes:** `lib/mongodb/client.ts` runs an idempotent, best-effort
`ensureIndexes()` once per warm process after `connect()` — `{userId,id}` (unique)
and `{userId,syncedAt}` on the data collections, the `deletions` TTL/dedup/delta
indexes, and unique dedup indexes on the submission collections. Index
creation is fire-and-forget and never blocks a query; a failure (e.g. a
pre-existing duplicate blocking a unique index) is logged, not thrown.

## The backup file (`lib/backup/`, 26 Dec 2026)

The server runs on MongoDB's free tier, which keeps NO backups, and neither the
CSV nor the PDF brings back a signature, a crew card or a route's notes.
**Full Backup** (Import & Export, under Discrepancies: it stood below the exports, out of sight) saves
everything as one JSON file (`makeBackup`: live records, less the sync's
bookkeeping). When is the account's (`backupAt`, schema 17: it was each
device's). Ninety days on, or with twenty flights and none ever made (`backupDue`),
its row is amber and Import & Export has an amber dot in the sidebar; nothing else
asks. Dropped on the import zone it is put back:

| | Rule |
|---|---|
| adds | only what is missing, under its own id, after `appConfirm` has said what ("Adds 20 flights, 3 crew cards"). Nothing here is changed; what differs is counted and stays, what is in the Bin stays there |
| not twice | the same flight, aeroplane, captain or document under another id is not added, and what pointed at it points at the one here; a roster day that says something else by now is left; one card stays the pilot's own |
| filled | a note since emptied (a note is in no Bin) and a setting never made here |
| destroyed | a purged id is refused by the server for 30 days: a restored row carries `restored` on its queue item, and `decidePush` inserts it over the tombstone |
| refused | on a device that has never finished a sync (`readyRestore`: `knownSeq`, or `getLastSyncTime` on an account with nothing in it); a file cut short, or from a newer version |

## What is kept, and pages under pages (25 Dec 2026)

The owner, on all three proposals: "Yes … imagine you're a pilot you have a
better idea how far back you need things".

| | Rule |
|---|---|
| kept | `letGoOfExpired` (`lib/db/housekeeping.ts`), once a launch, after a pull that SUCCEEDED: the Bin 30 days, an accepted company figure and a handled import note 90, a briefing package 90 days from its flight or its import, and **the newest on each route for good** (`expiredBriefings`: it is what the next flight there is prepared from). Never the pilot's notes, flagged NOTAMs, an open note, a standing comparison, or a note raised once (`airport-code:`). Each window was swept only by the page that shows it, so a Bin never opened was never emptied. Said in Settings › Storage & Offline |
| a flown flight with no brief | the page is its notes: nothing to "prepare" from (`flown`, `briefing/page.tsx`) |
| Account, Discrepancies | `useParentBack`: Back goes to the page they were opened FROM (`pushedFrom` — the Summary's bell too), else the parent; Discrepancies, opened from the sidebar, keeps the drawer (`arrivedByPush`). The Discrepancies row says what is there (`discrepancyLine`); amber only for an open note |
| Notes › Coming Up | a place with nothing written only where it is flown within 14 days (`listedPlaces`); the search finds the rest. Named by `placeName` |
| a report's times on a flight with a remark | into BLANKS they are no conflict (`fillsBlank`): it waited unticked in the review and went unlogged. Over a figure that is there it is still asked, and a signed or locked flight always |

## Things to avoid

- Do not modify the Dexie schema without considering IndexedDB migration implications
- Do not delete a user record outright — `deleteEntity` is a **soft delete** into Recently Deleted (30 days) and pushes an UPDATE; only `purgeEntity` writes a tombstone. Push a real delete when the user merely binned it and the row is gone on every device with nothing to restore. The one exception is discrepancies, which are import bookkeeping regenerated by the next report and stay hard. Schedule entries USED to be — that reversed when duties became hand-editable
- Do not hard-delete a roster duty, and do not let a binned one be matched by `bulkUpsertScheduleEntries` — updating a deleted row silently resurrects a duty the user deleted, the same rule the flight reconciler follows. Every read filters `isLiveEntity`
- Do not drop a Bin row by its id alone — ids from different tables can collide; key by `binKey` (kind and id), and put a row back when its restore or destroy fails
- Do not read a user table for a list, a total or an import match without filtering deleted rows (`isLiveFlight` for flights, `isLiveEntity` for the rest) — a binned row reaching the reconciler silently updates, and so resurrects, something the user deleted. The store's own `getAllX` already filters; go through it rather than hitting the table
- Do not use `RETENTION_MS` for a deletion sweep or `DELETED_RETENTION_MS` for a decision — they are 90 and 30 days and the helpers take the window as an argument precisely so a caller has to say which
- Do not clear a retention stamp (`deletedAt`, `acceptedAt`) by setting it `undefined` — `/api/sync/bulk` `$set`s only the keys the payload carries and `JSON.stringify` drops undefined ones, so the server's stamp survives and the next pull undoes the undo. Write `null` and test with `== null`
- Do not write over, or take out of the Bin, anything a backup differs from; and do not restore with a bare `create` — without `restored` the server deletes it again
- Do not let SWR keys made from what is on screen grow without a bound — a new family of them takes one of `swr-trim.ts`'s prefixes; and never drop a key a mounted hook reads
- Do not read a record, wait, and write it back outside ONE transaction — a store write goes through `inOneWrite`; anything between the read and the put is another writer's edit lost
- Do not leave an expiry to the page that shows it — add it to `letGoOfExpired`; and never purge a route's newest briefing
- Do not let the airport and aircraft database decide whether the logbook opens (`initializeDB`): it is opened beside, said in the notice when it cannot be, and made anew on the second launch it fails
