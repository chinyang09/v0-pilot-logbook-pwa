---
paths:
  - "lib/airports/**"
  - "lib/submissions/**"
  - "lib/db/stores/reference/**"
  - "app/api/submissions/**"
  - "app/api/enrichment/**"
  - "app/api/timezone/**"
  - "app/?app?/aircraft/**"
  - "app/?app?/airports/**"
  - "components/aircraft-*.tsx"
  - "components/airport-*.tsx"
  - "scripts/update-airports.mjs"
  - "lib/utils/string.ts"
  - "lib/utils/aircraft-type-utils.ts"
  - "lib/utils/parsers/shared/airport-enricher.ts"
  - "lib/utils/parsers/shared/aircraft-enricher.ts"
  - "hooks/data/use-airports.ts"
  - "hooks/data/use-aircraft.ts"
  - "components/ui/suggestion-list.tsx"
  - "hooks/data/use-aircraft-records.ts"
  - "hooks/data/use-airports-by-icao.ts"
  - "hooks/data/use-reference-aircraft.ts"
  - "hooks/use-aircraft-type-search.ts"
  - "lib/icao-types/**"
  - "lib/reconciliation/**"
  - "lib/utils/flight-history.ts"
  - "components/flight-history-rows.tsx"
  - "lib/utils/recently-used.ts"
  - "lib/utils/country-name.ts"
  - "lib/utils/coordinates.ts"
---

# Aircraft and airport reference data, codes that moved, enrichment, their pages

**Lookup Chain (aircraft):**
1. Local IndexedDB (`referenceDb.aircraftDatabase`) — FR24 + custom + MongoDB-synced records in one unified table
2. The shared pool (`lookup.poolAircraft`, `/api/lookup/pool/aircraft`) — checks enriched submissions from other users
3. The door's `aircraft/candidates` (`lookup.aircraftCandidates`) — EDGE. It answers EVERY aircraft
   the text could be (`aircraftCandidates`, `lib/lookup/search-candidates.ts`),
   off the Worker's `/search`: airframe hits AND live flights flying a matching
   tail, exact first, then the registrations it begins, then those it is
   inside, each marked `exact`. The Worker's `/aircraft` chain keeps only
   `type: "aircraft"` hits, which is why "9VO" found nothing there while the
   search route listed many. When nothing is exact and the text could be a
   whole registration (5+ characters once the dash goes), the registration's
   flight history (`aircraft/flights`) is asked as well — search does not index
   every airframe. ONLY an exact candidate is ever taken without the pilot
   choosing it: the add-aircraft form and the aircraft page list the rest; the
   import enricher and the server enrichment ask with `exact=1`
   (`lookup.aircraftExact`), which answers that registration, 404 only when
   every source asked has answered, and 502 when one could not be asked
4. Manual entry (user types registration + type code)

**Lookup Chain (airport):**
1. Local IndexedDB (`referenceDb.airports`) — includes static + custom airports
2. Shared pool (`lookup.poolAirports`, `/api/lookup/pool/airport`, MongoDB,
   Node) — airports other users added; asked first, so they never cost a
   gateway call
3. The door's `airport` (`lookup.airport`, the Worker's chain) — EDGE. 2 and 3
   are one call from the browser, `lookupAirportOnline`
   (`lib/airports/online-lookup.ts`), which also derives a blank timezone
   through `/api/timezone`; `lookupAirportLive` is 3 alone, for the import
   enricher, which asks the pool for every code in one request
4. Manual entry (user types ICAO + details)

**An IATA code is not an airport for all time** (`lib/airports/code-changes.ts`).
VTZ moved from Visakhapatnam's old airport (VOVZ) to Bhogapuram (VOVI) at 00:01
IST on 17 Aug 2026, and the company reports name airports by IATA only, so the
question is always "which airport was this code WHEN THE FLIGHT FLEW":

| | Rule |
|---|---|
| the table | `IATA_REASSIGNMENTS` — code, from/to ICAO, the UTC instant, a source. A new move goes here AND its new airport into `airports.min.json` (bump `AIRPORT_DATA_VERSION`); the test checks both airports are bundled, in one zone |
| lookup | `getAirportByIata(iata, atMs?)` answers a moved code with the airport it meant at `atMs` (now when omitted) — and with nothing if that airport is not on the device, never the other row carrying the code |
| imports | all three resolve each END of a sector at its own instant (`flightInstantMs`, `pickAirportAt`); the enrichment chain fetches every airport a moved code has meant, never the bare code. Times are converted on the first answer, which is why both sides of a move must share a zone |
| stored flights | `repairReassignedAirports` (each launch, in the background — after a data bump it waits for the reseed) moves a flight holding one of the code's airports, the wrong one for its date, through `updateFlight`, with that airport's offset and its night / day-night TO-LDG recalculated (pins respected). A SIGNED or LOCKED flight is never changed: it gets a Discrepancies note (`airport-code:<flight>:<side>`, once) that resolves itself when the flight is right |
| an undated move | the chain asks the shared pool about every code it answered LOCALLY, in the same request, and a pool that gives another airport is an import WARNING (`codeConflicts`) — reported, never applied |

Offsets are taken at the flight's instant everywhere a report is read (the
eCrew executor and logbook parser, LogTen via `offsetAt`): today's offset
converted a summer-time flight an hour out. The bundled file is fetched at
`/airports.min.json?v=<version>` — the service worker serves the bare URL
stale-while-revalidate, which stamped the new version on the OLD file.

**Enrichment Pipeline:**
- Custom aircraft/airports are submitted in the background to `/api/submissions/aircraft` or `/api/submissions/airport`; what cannot go (no signal) waits in an outbox on the device (`lib/submissions/outbox.ts`) and goes at the next launch or reconnection — it was dropped, so one typed in the air never reached the iPad
- An airport the logbook names and the device lacks (added by hand on another one) is asked for as an import asks, at launch and when a sync brings flights, at most hourly (`learnUnknownAirports`)
- Favourite AIRPORTS are the account's (`favoriteAirports`, schema 15), as aeroplanes' are; the mark on the table's row is a copy (`favorite-airports.ts`)
- Server attempts real-time enrichment (FR24 for aircraft, geo-tz for airports)
- Failed enrichments are retried by `/api/enrichment/batch` (cron; a widening
  1/2/4/8/16/32-day backoff, because an unknown tail is usually an aeroplane not
  yet delivered — it rehydrates when FR24 lists it) —
  scheduled daily in `vercel.json`. Vercel Cron sends **GET** with
  `Authorization: Bearer $CRON_SECRET`; the route took POST only and there was
  no `vercel.json`, so for months nothing retried (9V-TNL sat `pending` from
  June). A re-submitted registration that never enriched is also looked up
  again inline, at most hourly (`dueForRetry`)
- Enriched data is shared across all users via batch lookup API

**Form UX Pattern:**
- User enters registration (aircraft) or ICAO code (airport)
- Debounced search (500ms) checks: local DB → FR24
- If found: auto-populates all fields, hides manual input fields (transparent to user)
- If not found: reveals manual input fields for user entry
- Duplicate detection prevents re-adding existing records

**Key Functions:**
- `addCustomAircraftToDatabase(record)` — writes to unified IndexedDB table
- `getAircraftByRegistrationFromDB(reg)` — O(1) lookup via registration map
- `batchGetAircraftByRegistrations(regs)` — bulk lookup for CSV imports
- `submitAircraftToServer()` / `submitAirportToServer()` — background enrichment, kept until sent
- `searchAircraftTypes(query, limit)` — ICAO DOC 8643 type code search
- `normalizeRegistration(reg)` (`lib/utils/string.ts`) — the **single canonical**
  registration key: uppercases and strips **all** non-alphanumeric characters.
  Used identically on the client (local matching) and server (the
  `registrationNormalized` dedup key). Do not reintroduce per-file copies.
- `recalculateFlightFields()` — respects `manualOverrides`, won't overwrite user's manual entries

## One name for an aeroplane and an airport

The Flight Deck said "Ho Chi Minh City" where the Airports page says "Tan Son
Nhat…" (the owner, Nov 2026). An airport is named by the AIRPORT DATABASE's
`name` wherever it is named — the Flight Deck's airport card, the briefing's
airport rows and headers (the WX list's or the weather source's name only
where the database has none). An aeroplane is named as the AIRCRAFT DATABASE
spells and types it — "9V-NCA A20N" as the Aircraft page lists it, whatever
"9VNCA A320" the logbook row or a live source carried
(`useAircraftRecords`, a primary-key lookup of the duty's few registrations,
`FlightBrief.fleet`, read in `legAircraft`).

## An airport and an aeroplane have pages of their own (25 Dec 2026)

The Airports page opened a name, a zone and coordinates; the Aircraft page a
hex address. What a pilot asks of either was on the Flight Deck, and only while
a duty went there, or in the briefing of some flight.

| | Holds |
|---|---|
| Airport (`airport-detail-panel.tsx`) | name, place and local time (ticking); METAR and TAF now (`WeatherSection`: `useAirportWeather` + `StationWeather`, a re-check icon, nothing where the source has no report); runways with their lengths; **Flown Here**; **Your Notes** (company and community); position |
| Aircraft | its details, Now, **Flown by You**, **Defects** |
| history | `lib/utils/flight-history.ts` (pure): an airport's flights are the ones that ARRIVED there, an aeroplane's are matched by `normalizeRegistration`; count, the last 12 months, landings, block, the last and the next, each opening its flight (`flight-history-rows.tsx`, whose `FlightLink` the crew card uses too) |
| notes | the briefing's own records (`note:airport:…`, `note:aircraft:…`) through ONE set of components, `components/briefing/own-notes.tsx` — keyed by the airport or aeroplane, so a draft lands on the one it was typed for |

**A report says the LOCAL clock and day** (`stationLocal`, `reportLocal`): on
Zulu, "2150Z" the day after a day off is 0550 the NEXT day at Changi, and on a
layover neither clock on the deck was the hotel's. The Report row of the duty
and flight cards, and a standby's or simulator's From / Until, carry "0550 SGT
· Sun, 27 Dec" / "0815 at ROAH · Sun, 24 Jan" — nothing where the pilot's own
clock already reads it.

**A document lists the days off before it goes** (`free-days.ts`, the currency
panel, within 90 days of its expiry): runs of days off and leave the roster
HOLDS — a month not out yet is unknown, not free.

## Files that matter most here

- `lib/db/reference-db.ts` — Dexie reference database schema (airports, aircraft, types)
- `lib/db/stores/reference/aircraft.store.ts` — unified aircraft reference store (FR24 + custom + MongoDB-synced; no CDN download)
- `lib/db/stores/reference/airports.store.ts` — Airport reference data, favorites, timezone utilities
- `lib/db/stores/reference/aircraft-types.store.ts` — ICAO DOC 8643 type designator lookup
- `lib/submissions/submit.ts` — Client→server submission, kept until sent, with flight reconciliation
- `lib/utils/aircraft-type-utils.ts` — ICAO type code parsing (description → category/engines)
- `components/aircraft-new-form.tsx` — Aircraft creation form with FR24 auto-populate
- `components/airport-new-form.tsx` — Airport creation form with FR24 auto-populate
- `lib/utils/string.ts` — `normalizeRegistration` canonical registration key (shared client/server)

## Things to avoid

- Do not drop what a pilot added by hand because it could not be sent (`addWaiting`), or star an airport on the row alone (`toggleAirportFavorite`)
- Do not say a thing was "not found" where nothing could be asked, keep the pilot from typing it in while a lookup runs out its time (`lookupPatience`), or store UTC for a timezone nobody answered for (`zoneAt`)
- Do not reintroduce per-file registration normalizers — use the canonical `normalizeRegistration` in `lib/utils/string.ts` on both client and server
- Do not resolve an IATA code without the flight's DATE where one is known — a code can move between airports (`IATA_REASSIGNMENTS`; VTZ went from VOVZ to VOVI on 17 Aug 2026), and the undated lookup took whichever row came first. Pass the instant to `getAirportByIata`, or pick from the enrichment map with `pickAirportAt`; resolve a stored flight by its ICAO first. And never correct a SIGNED or LOCKED flight's airport automatically — note it in Discrepancies
- Do not take a UTC offset at "now" for a flight — `getAirportTimeInfo(tz, at)` at the flight's instant. A whole-career import read with today's offset is an hour out on every flight in the other half of the year
- Do not re-add a bulk CDN aircraft download — the aircraft DB is populated from FR24, custom entries, and the MongoDB enriched pool only
- Do not add hexdb.io fallback for aircraft lookup — if FR24 fails, manual entry is the only option
- Do not let a `bulkGet` be the whole registration lookup — it matches the primary key exactly, so a dashless input never finds a dashed stored key, which is the common case for a migrated logbook. Keep the normalized fallback over the table's primary keys (`matchRegistrationKeys`), and keep it gated on the keys that actually missed
- Do not let a soft-deleted reference aircraft answer a lookup — it reads as a live local hit, so the entry stays invisible in the list AND the enrichment chain never asks the network for it again. That is what made a deleted aircraft impossible to re-import
- Do not print an airport's city or a source's name where the airport database has a name, or a registration and type as the logbook row spelled them where the aircraft database holds the aeroplane — one name each, everywhere
- Do not take the first result of an aircraft or airport search as THE answer — a partial registration ("9VB") is a question. Only a candidate marked `exact` fills a form, an import or a submission by itself; anything else is listed for the pilot to choose, or is no match
- Do not look a reference record up with `array.find(a => a.code.toUpperCase() === …)` — the airport table is ~10k rows and that allocates an uppercased string for every one of them, per lookup. `getAirportByICAO`/`getAirportByIATA` are backed by a `WeakMap` index keyed on the array itself (no invalidation to get wrong: a new array is a new key), and they must keep `find`'s FIRST-match rule, which `airport-code-index.test.ts` pins. The same shape appears wherever recents are resolved — build the Map once, then look up
- Do not seed a reference table in ONE transaction — Chromium serves every IndexedDB database on an origin from one backing store, so writing the ~29k bundled airports in a single transaction held every request on the origin (the user DB and the sync engine included) for ~26 seconds on a fresh profile. `seedAirportsTable` writes in chunks with a gap between, overwrites in place (no empty-table window), and stamps the version LAST — and do not pace the chunks with a bare `setTimeout(0)` either. Nothing in the app is ONE transaction: adding a flight is a chain of about eight, each started when the last finishes, and with no real gap the next chunk was always queued first, so the chain waited a whole chunk at EVERY step. At 1000-row chunks that made adding a flight take 2–6s for the ~15s after the first flight form opened on a new install (measured; it had been misread as "slow while sync is failing", because offline the seed's fetch fails and it never runs). `SEED_CHUNK` 250 with a `SEED_GAP_MS` 48 gap: adds 0.3–0.7s during the seed, and the seed itself finishes sooner
- Do not load the whole airport table to find one or two airports — `useAirportByIcao` is a primary-key `get` (answered from the in-memory list when something already loaded it at the current revision). `useAirportDatabase` is for screens that LIST or SEARCH airports; the flight form read all ~29k rows on its first open of every cold start to answer two lookups
- Do not let `useAirportByIcao` report a gap as "no airport". Three rules keep it honest, and the flight form depends on all of them because it computes night time and day/night takeoffs and landings from the two airports and SAVES the result: the effect is keyed on the airports REVISION as well as the code (keyed on the code alone, any write — a custom airport, a favourite, a seed — emptied the peek and nothing ever looked again, so an open form saved zeros); between a write and the re-read it answers with the LAST KNOWN airport, not `undefined`; and a miss before the seed has finished (`isAirportTableSeeded`) is `undefined`, not `null` — a new install writes ~29k rows over ~15s, and a flight opened in that window found VHHH "missing" and saved its landings as 0. The form in turn treats `undefined` as PENDING (`airportsPending`) and holds the stored night and takeoff/landing figures until both airports are known
- Do not parse or write the airport dataset on the main thread when a worker can — `seedFromSource` runs `airport-seed.worker.ts` (the 5.7MB `response.json()` alone was a ~500ms task on a new install's first flight open) and falls back to the page only when no worker starts. Keep `writeAirportRows` the ONE implementation both call, keep its chunking and its version-stamped-LAST rule, and keep the revision bump on the PAGE side when the worker reports done — the worker's module copy of the counter is not the one anything reads
- Do not put whole airport rows back in the airports list, or answer a lookup that needs a position or a zone from it — the list is `AirportListRow` (codes, name, city, country, favourite) and everything else asks the table by key. And do not build a code index over the whole list to find a handful of airports
- Do not reload a whole reference table on mount to notice a write — `useAirportDatabase` re-read all ~10k airports from IndexedDB every time it mounted, and the flight form mounts on every flight tap. Writers bump `getAirportsRevision()` and the hook reloads only on a mismatch. Every write to `referenceDb.airports` starts in `airports.store.ts` (the seed — which may run in `airport-seed.worker.ts` and bumps the revision when it reports done — addCustom and markAirportFavorites) — a NEW writer must bump it too, or a cached copy goes stale. Capture the revision BEFORE the read, so a write landing mid-load leaves the cache looking stale rather than falsely current
- Do not print an airport's `city` to a pilot — `placeName`
- Do not keep a name of our own for an airline airport: the script takes OurAirports' (Hong Kong was "Chek Lap Kok International"; 996 were old, 27 Dec 2026), less an air base it shares or a note in brackets; what a pilot still calls it goes in `otherNames`. And look at what it ADDS: the source holds a joke row (`XXXX`, North Pole Santa Airport)
- Do not edit `airports.min.json` by hand for an airport OurAirports has — run `scripts/update-airports.mjs`; and never leave one IATA code on two rows unless it moved on a date (`IATA_REASSIGNMENTS`)
- Do not let a form be saved while its lookup is out, or keep what one code's lookup filled in for another code
