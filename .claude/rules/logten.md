---
paths:
  - "lib/utils/parsers/logten/**"
  - "components/import/logten-*.tsx"
---

# The LogTen Pro migration

## LogTen Pro Migration (`lib/utils/parsers/logten/`)

A pilot arriving from LogTen Pro brings up to three tab-separated exports —
**Flights**, **Aircraft**, **Address Book** — and they are cross-dependent, so
they are parsed in that dependency order and the earlier results feed the
later:

```
Address Book ─▶ crew, which the flight rows' PIC/SIC columns resolve against
Aircraft ────▶ the fleet, which supplies a type for a flight row that has none
Flights ─────▶ the logbook
```

Any subset works. `parseLogtenExport` plans, `executeLogtenImport` writes, and
`UnifiedImportButton` routes to them off `detectReportType` — one import
button, because a second one in that header grows the action group into the
centred nav pill.

**It does NOT go through `reconcileRoster`.** That reconciler is for the
recurring eCrew import: it forces flight numbers into the `TR…` house style,
files anything else as `skip_non_airline`, and arbitrates field ownership
between a pilot and their company. A migration is the opposite situation — a
one-time bulk load of a logbook the pilot already owns outright, possibly
across several carriers — so the only question per row is "do I already have
this flight?" and the ops are `create` / `skip_duplicate` / `update_fill`.
`update_fill` only ever writes fields the existing record leaves **blank**.

**Everything is addressed by NAME, never by column index** (`header-map.ts`).
The Flights tab is ~280 columns and the set depends on which fields the user
enabled, LogTen ships two naming styles (`flight_totalTime` in the Flights tab,
`Aircraft ID` elsewhere), and the header itself is dirty — several columns
arrive with a leading space. Every name reduces to a key (lowercase,
alphanumerics only) and a field is looked up through aliases in both styles.
Duplicate labels are real: the Aircraft export has **two** "Notes" columns, so
the second keeps the bare key suffixed (`notes#2`) rather than being lost.

**The clock-time zone is DETECTED, not assumed** (`time-reference.ts`). LogTen
writes no marker — it exports whatever the app was set to display — and reading
local times as UTC files a whole logbook hours out, with night time, day/night
landings and FDP all computed off the wrong instants. The file already holds
the evidence: it records the out/in times AND the block time it derived from
them, and on a sector between two DIFFERENT timezones only one reading
reproduces that block time. The whole file votes. A single-timezone operation
gives it nothing, so the verdict comes back `assumed` and the review dialog
puts a UTC/Local switch in front of the pilot before anything is written — the
sample export is entirely inside UTC+8 and lands exactly there. Converting also
moves the **date** when the out time wraps (03:40 at UTC+8 is 19:40 the
previous day), and the app keys a flight on the UTC date of its out time.

**The pilot's own figures are pinned, not recomputed.** Everything LogTen
populated — night, the role times, day/night takeoffs and landings — is written
with a matching `manualOverrides` flag, so `recalculateFlightFields` fills in
only what the file left blank. The file IS their existing legal record;
recomputing night time from sun position would quietly restate totals they have
already certified. (`preserveSourceValues`, on by default.) The day/night
TO/LDG override is set only for a NON-ZERO count — a blank is LogTen not
recording the split, where the sun calculation is a better answer than a hard
zero.

The OOOI mapping is one-to-one, because LogTen keeps the four times in four
columns the way the app does:

| LogTen | app |
|---|---|
| `flight_actualDepartureTime` | `outTime` |
| `flight_takeoffTime` | `offTime` |
| `flight_landingTime` | `onTime` |
| `flight_actualArrivalTime` | `inTime` |
| `flight_totalTime` | `blockTime` (out→in) |
| `flight_duration` | `flightTime` (off→on) |
| `flight_pic`/`sic`/`p1us`/`dualReceived`/`dualGiven` | the role times, and `pilotRole` |
| `flight_selectedApproach1-10` | `approaches[]` — `"1;ILS;20R;WSSS"`, count first |

The seat comes from the role TIME column, not a capacity flag: LogTen fills
exactly one per flight and it is the column a licence authority reads. A
**simulator is recognised structurally** (no registration, no route), the same
rule the rest of the app uses — LogTen's `flight_type` is an unlabelled enum
index and `flight_simulator` is *blank* on the sim row of a real export, so
neither is safe to key on. Its duration goes to `simulatedInstrumentTime` with
`blockTime` left at 00:00, and the executor skips the recalculation pass for
sims outright, or the recomputed block would put the session into flight-hour
totals.

Two smaller rules that came straight off the real files: LogTen keeps
placeholder aircraft whose registration is literally **"New"** (skipped, and
reported rather than silently dropped), and it zero-pads numeric crew ids
(`00009766`), which would never match the unpadded form the eCrew reports
carry.

**No row can take down the import.** `values.ts` never throws — a corrupt cell
degrades to a blank and the row-level parser decides whether that blank is
fatal — and the plan carries `skipped` / `warnings` / `errors` separately, so a
file with a few bad lines still imports the rest. Only a file-level failure (no
header, no rows, no pilot profile) is fatal.

**The aircraft loop closes from either end.** Both files' registrations go
through the SHARED enrichment chain (local reference DB → server batch → FR24)
in one call, before either file is parsed — the same chain the schedule and
crew-logbook imports use. Which file arrives first does not matter:

| | what happens | what closes it |
|---|---|---|
| **Flights first** | the chain types each tail; anything it can't answer for is listed in `untypedRegistrations` and its flights import UNTYPED | importing the Aircraft export **back-tags** them (`backTagFlights` — only flights with a blank type) |
| **Aircraft first** | the chain types the fleet; an unresolvable tail is taken wholesale from the file AND seeded into the **reference** DB (`seedReferenceDatabase`) | a later flight import now resolves it LOCALLY, first step of the chain |

**A RESOLVED lookup outranks the file, on both the type and the registration's
spelling.** If the chain answers for 9V-SKU it knows that tail is an A388, and
a LogTen table pairing it with an A21N is stale data worth correcting. The file
supplies whatever the chain could not answer for. The one case this reads wrong
is a registration RE-ISSUED to a different type during a career — the lookup
describes the airframe flying under that mark today, not the one logged in 2011
— and `preferFileType` is the escape hatch for it. The canonical SPELLING
follows the lookup either way: that is punctuation, not a claim about the
aeroplane.

That spelling matters as much as the code. A LogTen user writes a tail however
they like — `9VSKU`, `9vnca`, `9V NCA` — and a flight card reading "9VSKU,
A21N" beside an aircraft list reading "9V-SKU, A388" is two different
aeroplanes as far as anyone can tell.

**`batchGetAircraftByRegistrations` resolves a dashless input to a DASHED
stored key**, which is what makes any of that work. A `bulkGet` matches the
primary key exactly; trying the input plus a dashless copy of it covers "input
has a dash, stored has none" and NOT the reverse — and the reverse is the
common case for a migrated logbook. Misses now fall back to one pass over the
table's PRIMARY KEYS (Dexie walks those off the index without deserialising a
record), matched on `normalizeRegistration`. `matchRegistrationKeys` is the
pure half, so the rule is tested without IndexedDB.

**A soft-deleted reference aircraft must not answer a lookup — or a search.**
`searchAircraftFromDB` walked every row and showed a binned aircraft in the
aircraft page's search, where tapping it opened nothing (the list it is
selected from leaves it out). Neither the
single nor the batch lookup filtered `deletedAt`, so a deleted aircraft read as
a live local hit: it stayed invisible in the list AND the enrichment chain
never asked the network for it again, which made it impossible to re-import.

LogTen's per-airframe detail (serial number, operator, owner, year, notes) has
nowhere to go in the app's `Aircraft`, so the type carries five OPTIONAL,
non-indexed fields for it — no Dexie migration, and nothing is populated unless
a source supplies it. `normalizeAircraftFromServer` had to stop being an
explicit allowlist for them to survive a round trip (the same trap
`normalizeFlightFromServer` was rebuilt to avoid).

## Things to avoid

- Do not route a LogTen migration through `reconcileRoster` — that reconciler rewrites flight numbers into the `TR…` house style and files everything else as `skip_non_airline`, which is right for one airline's recurring roster and wrong for a career's logbook. The migration has its own three ops (`create` / `skip_duplicate` / `update_fill`), and `update_fill` writes only fields the existing record leaves BLANK
- Do not address a LogTen column by index — the Flights tab is ~280 columns whose set depends on which fields the user enabled, and LogTen ships two naming styles. Go through `header-map.ts`'s aliases, and keep the duplicate-label suffixing (`notes#2`) — the Aircraft export really does have two "Notes" columns
- Do not assume a LogTen export's clock times are UTC. It carries no marker and exports whatever the app was set to display; `detectTimeReference` votes across the file's cross-timezone sectors, and when it comes back `assumed` the pilot has to be asked before anything is written. Converting a local time must move the DATE too when it wraps — the app keys a flight on the UTC date of its out time
- Do not let the migration recompute what LogTen already recorded — set the matching `manualOverrides` flag for every field the file populated (`preserveSourceValues`), or first save silently restates totals the pilot has already certified. Only a NON-ZERO day/night TO/LDG count is pinned; a blank means LogTen didn't record the split and the sun calculation is the better answer
- Do not recognise a LogTen simulator from `flight_simulator` or `flight_type` — the first is blank on the sim row of a real export and the second is an unlabelled enum index. It is structural (no registration, no route), the same rule as everywhere else, and the executor must skip the recalculation pass for sims or the recomputed block time reaches flight-hour totals
- Do not store a LogTen registration as the file spelled it once the lookup has resolved it — `9VSKU`, `9vnca` and `9V NCA` all mean the record the chain returned, and its punctuation is what the app stores. A flight card reading "9VSKU, A21N" beside an aircraft list reading "9V-SKU, A388" is two different aeroplanes as far as the reader can tell. A resolved lookup outranks the file on the TYPE too (`preferFileType` is the escape hatch for a re-issued registration)
- Do not break either half of the aircraft loop: an unresolvable tail is seeded into the reference DB so a later flight import finds it locally, and a fleet import back-tags flights that have a registration and no type
- Do not write a migrated pilot's own name into a crew seat — the app's convention is `"Self"` (what `deriveSectorCrew` writes on every eCrew import, and what the flight card renders verbatim). Their own name in the seat reads as though somebody else was flying
- Do not make `values.ts` throw. A corrupt cell degrades to a blank and the row parser decides whether that is fatal — that is what stops one bad line taking down a 4,000-flight migration. Keep `toDuration` and `toClock` separate too: a duration may exceed 24h, a clock time may not, and a four-figure totals row wrapping into a plausible departure time is a silent error
