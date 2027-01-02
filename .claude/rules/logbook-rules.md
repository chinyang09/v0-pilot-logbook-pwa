---
paths:
  - "lib/utils/logbook-rules.ts"
  - "lib/utils/roster/pilot-role.ts"
  - "lib/utils/flight-calculations.ts"
  - "lib/utils/flight-evidence.ts"
  - "lib/utils/crew-complement.ts"
  - "lib/utils/as-logged.ts"
  - "lib/utils/night-time.ts"
  - "lib/utils/entry-type.ts"
  - "lib/utils/flight-check.ts"
  - "lib/utils/auto-fill-gaps.ts"
  - "components/flight-form/figures.ts"
  - "components/flight-form/use-form-figures.ts"
  - "components/flight-checks.tsx"
  - "components/settings/**"
  - "hooks/use-set-pilot-flying.ts"
  - "lib/utils/self-card.ts"
  - "lib/utils/clashing-flight.ts"
  - "lib/utils/field-labels.ts"
---

# What a flight's hours are, who flew it, and what looks wrong in one

## The Pilot's Seat (`lib/utils/roster/pilot-role.ts`)

What a pilot logs follows from ONE fact about them — are they a captain — and
it is a USER SETTING: **Settings › Logging** (synced, so every device logs the
same way). The "This is me" crew card is where it lived before; each value the
settings leave unset (null) still falls back to the card
(`withLoggingPreferences`), and the card's own Logging section is now a link
to Settings. Everything that decides a role reads the card THROUGH the settings
— `getLoggingProfile()` for the stores, `withLoggingPreferences(card,
preferences.logging)` in the flight form:

| seat | monitoring | flying |
|---|---|---|
| captain | PIC | PIC |
| first officer | SIC | SIC, or PICUS (**When pilot flying, log as**) — never PICUS unless the pilot chose it |

A captain is PIC whoever has the controls; a first officer is never PIC.
PICUS is co-pilot duties performed as PIC under the PIC's supervision, and is
creditable only where the authority accepts the operator's supervision method
(EASA states also want each entry countersigned) — so it is the pilot's own
convention, never the default.

- New flights (`useCreateFlight`) start in the seat's role with the pilot
  written into that crew seat as "Self". With no seat on the card, the most
  recent real flight's role is the fallback.
- The flight form's **Pilot Flying** switch carries the role with it
  (`reconcilePilotRole`): PICUS falls back to SIC when monitoring, a plain SIC
  is promoted to the card's convention when flying, PIC never moves.
- Imports read the same card (`nonPicPfRoleOf`, `seatOf`). The old Settings ›
  Import Defaults section is gone; its stored value is only a fallback for a
  card that never set its own.
- The seat is stored as `defaultPIC`/`defaultSIC` on the SELF card only — on
  anyone else's card those toggles never did anything and are no longer shown.
  `seatOf` falls back to the card's `roles` for profiles created by an import.
- **The convention is DATED** (`pfRoleFrom`, **PICUS from** on the card). PICUS
  is creditable only from the pilot's check-out, so a leg flown before it is
  SIC whatever the card says today. Every caller resolves the convention FOR
  THE FLIGHT'S DATE (`nonPicPfRoleOf(card, fallback, date)` / `pfRoleOn`) —
  new flights, the PF switch, both imports.
- **A schedule report carries no PF/PM, and its sectors are created PF** —
  so the role follows the convention for the leg's date
  (`importedSectorRole`), never the seat alone. It took the seat alone, and
  every rostered leg of a first officer who logs PICUS came in "PF, P2". A
  re-import offers to put such a flight right, judging the role against the
  PF the flight already holds (the report has none to offer).
- **An import keeps PF and role a PAIR.** Audited against the owner's eCrew
  report, 13 flights carried a role that contradicted their own PF/PM: a PF/PM
  change turned down at one import was remembered and withheld at the next,
  but the role change that came WITH it was not, so it went through alone and
  left a PM leg logged PICUS. The reconciler now withholds the role half with
  the PF half, judges the role against the PF the flight KEEPS, and offers
  `settledRole`'s correction on a flight whose PF already agrees with the
  report (PM + PICUS, a flown SIC leg for a pilot who logs PICUS, PICUS before
  the check-out). A one-off PICUS by a pilot whose convention is SIC is theirs.

## Logbook Rules — what the hours are called (`lib/utils/logbook-rules.ts`)

The same hour is named differently by each authority — FAA "Dual given" is
CAAS "Instructor", FAA "SIC" is CAAS "P2" — so the pilot picks the rules they
log under (**Settings › Logging › Logbook rules**; synced, default CAAS) and
every screen that names a category reads ONE table, `TIME_CATEGORIES`:

| Column | What it holds |
|---|---|
| `field` | the STORED time field — changing the rules never changes a logged figure, only its name |
| `names` | per authority: the column `label`, the role `designation` where it differs (CAAS P/UT → the Dual column), a `note` that always shows (CAAS PIC U/S "Counts in P1 once the PIC certifies it"), and the `full` name. The flight form's TIME rows show the label and the `note` ONLY — the other authorities' names and the `full` definition put a second line under all thirteen rows, and the one rule that matters read as more of the same |
| `autoFill` | the Settings › Auto-fill switch that fills it — the switch list and the dashboard's totals map are both derived from the table |
| `recognisedBy` | the authorities whose logbook keeps it; the flight form offers any other only once it holds time (`showsCategory`), so nothing logged is ever hidden |

**CAAS is transcribed from SASP Part 1 Appendix B** (Issue 9, Amendment 8):
Case A PIC → the **P1** column; B co-pilot doing PIC duties under supervision
→ **PIC U/S**, entered in P1 subject to the PIC's certification; C co-pilot →
**P2**; G pilot under instruction → **P/UT**, in the **Dual** column; L a
student as sole occupant → P1 (so solo also counts in P1). "Instructor" and
"Multi-crew" are not in Appendix B and are unconfirmed. Appendix B's **SNY**
(Case F(iii) — other flying duties, e.g. a relief pilot out of the seat; not
counted toward licence experience) has no field yet.

**EASA is TODO** (`available: false`): its names are in the table but it is not
offered in Settings and never named in a helper until AMC1 FCL.050 has been
read from the source. FAA is from 14 CFR 61.51 search excerpts.

Readers: the flight form's TIME rows and role picker, Settings › Auto-fill,
the dashboard breakdown, the import review card. A category is added in the
table and nowhere else.

**Crew complement** (`lib/utils/crew-complement.ts`) — `minimumPilots(type)`
reads the ICAO designator the flight already carries: 2 for the transport and
large business types (a LIST, because wake category and engine type both have
exceptions — the CJ4 is single-pilot, the Dash 8 needs two), `null` = unknown,
and then the record's own crew decides. Two things turn on it:

| | Rule (`flight-evidence.ts`) |
|---|---|
| **Multi-pilot time** (`multiPilotTime`, schema 4) | `isMultiPilotFlight`: a two-pilot TYPE (every airline sector, even imported without its co-pilot), a co-pilot role, both seats named, or a relief pilot aboard. A flight stored before the field takes it by the same rule on server and client (`inferMultiPilotTime`; `SYNC_PROTOCOL` 3 re-pulls once) |
| **Solo** (`soloTime`, schema 5) | auto-fill is OPT-IN (`isSoloFlight`: PIC, not multi-pilot, nobody else recorded — a record cannot see passengers). Solo on a two-pilot type, or with another pilot aboard, is FLAGGED in the form (`soloConflict`), never silently zeroed, and the form offers no USE button for it on such a type |

**Simulator time is an EVENT, not a field.** A simulator entry keeps its
session length in `simulatedInstrumentTime`, the field a FLIGHT uses for hood
time; the entry type tells the two apart, so an export can separate training-
device hours from simulated-instrument flight time without a second field. The
form shows a simulator's TIME as one "Session" row.

**Night is not split by role.** A night-PIC (or night-anything) figure, where
an export needs one, is the role time × night ÷ block for that flight. It is a
derivation, not a field a pilot has to log.

**The form shows the RECORD** (`asLogged`, `lib/utils/as-logged.ts`, 27 Dec
2026). It worked a flight's hours out afresh on opening and wrote nothing, so
it showed figures the logbook does not hold: a flight signed before IFR's rule
was turned on read IFR 4:27 on the form and 0:00 in the totals and the export.
While what the figures come from is as the row has it (times, airports, crew,
who flew, type, pins), the form's figures are the ROW's; change one and it is
all worked out by today's rules and written with the change. A flight worked
out with an airport not placed yet is finished once it is (`unfinishedRef`).

**One copy of the Auto-fill rules** (`autoCategoryTimes`). The form had its own,
without IFR or instrument time in it: with IFR on, a flight confirmed in the form
had IFR 0:00 until it was put in by hand (TR536, 27 Dec 2026), and a role or
night whose switch was off was shown as zero. `recalculateFlightFields` takes
the switches as a REQUIRED argument: three background passes had left them out,
and filled what the pilot had turned off.

**"USE x:xx" is not a lock** (`categoryState`, `lib/utils/flight-calculations.ts`).
An hour category is in one of three states, read off the record itself:

| | Stored as | Recalculation |
|---|---|---|
| `auto` | no override | its Auto-fill rule |
| `block` | override + a figure EQUAL to the block — what USE writes | follows the block when OUT/IN move |
| `pinned` | override + any other figure (typed into the row's duration picker) | left alone; a pinned ROLE time freezes the whole split |

**A pin is a figure of the pilot's, never an empty one put there early** (27 Dec
2026, the owner's TR536: + then − on Day Takeoffs the night before left it "set
by hand" at 0, and the morning's takeoff would never have counted). A count
tapped back to what the app works out is the app's again (`pinsAfterCount`), and
the flight's first OUT or IN lets go of every pin on an empty figure
(`pinsOnceBegun`, in `updateFlight` and in the form). A pilot flying with a
landing and no takeoff, or the other way round, is a flight check now.

**A time taken off again takes what it made** (`unflownPatch`, in
`updateFlight`). A recalculation only ever works figures OUT, so Undo after IN
on the Flight Deck left the block, night and role time in the logbook with no
IN, and after ON the flight time and the landing. `undo.test.ts` runs each Undo
through the stores and compares the whole record.

No extra field: equality is what makes a reopened flight still read as "USE".
Every writer carries `block` categories along — the form's apply effect,
`recalculateFlightFields`, and `updateFlight` itself (`blockFollowersPatch`),
because an eCrew import rewrites the block as a company-owned field and a
category left at the old figure would then read as a pin. Only a `pinned`
category makes an import treat the flight as hand-edited (`detectEditReasons`).
A lock icon on the row marks `pinned`; nothing marks `block`.

The breakdown shows every category that HOLDS time (a hand-logged IFR hour
used to vanish when its Auto-fill switch was off). The role picker no longer
offers "Examiner": it was never a role a flight can hold.

**More than two crew.** `additionalCrew` (any number) is shown in the SEAT
rows' own structure (`AdditionalCrewRow`): the ROLE is the label on the left
and opens the role menu, the NAME is the value on the right (person icon,
chevron) and opens the crew picker for THAT row, and a swipe clears it. Both
halves are editable on a filled row as on an empty one. "Add Crew" adds the
row first; the role travels with the pick (`additionalCrewField(role, at?)` —
`additionalCrew:<role>` appends, `additionalCrew:<role>:<index>` replaces that
row). The empty row is the form's own state — `crewSlot` remembers the crew
count it was opened at, so it is DERIVED away when the pick lands, and an
abandoned row writes nothing. Rows are addressed by INDEX, not crew-card id:
an imported member may carry no id, and such a row could be neither re-roled
nor removed. Never the same person twice (`withAdditionalCrew`), a role per member; "Relief Pilot" is the augmented-crew role and
makes a flight multi-pilot by itself. `assignCrewToFlight` is the one way a
picker puts a crew card on a flight — choosing an existing card, or creating
one in the picker (which used to save the card and assign nobody). An eCrew
schedule import seats the COMMANDER ("CPT - PIC - …", `commander`) as PIC and
this pilot in their own seat, and lists every other CPT/FO as a relief pilot
on a CREATED flight (`deriveSectorCrew`). Taking the first CPT and FO blindly
dropped a second-listed first officer from their own flight. A re-import gives an
EXISTING flight the report's relief pilots (`mergeReliefCrew` — by crew-card
id, else by name; never one already in a seat): one it lacks is added (the
owner's 18 Nov TR696), and one the report no longer lists comes OFF (29 Dec
2026: a training pilot dropped from TR134 stayed through every later report,
unsaid), where it lists a captain and a first officer. By itself ahead of the
flight, and after it where a report put them on (`AdditionalCrew.byReport`);
else, flown, it is asked. An observer or check airman is never touched. The diff is an `additionalCrew` change whose `to` is the list as the
review reads it ("Joe Chin Jia Hao (Relief Pilot)") and whose `value` is the
list the executor writes (`FieldDiff.value`).

## Entry Type (flight, simulator, positioning)

`FlightLog.entryType: "flight" | "simulator" | "positioning"` — a union rather
than another boolean per kind. Only a `flight` carries flight time
(`isOperatedFlight`).

**Positioning** (deadheading) is DUTY but no flight time. Its OUT/IN stay — the
FDP pipeline reads them, so the duty window covers it — but `positioningPatch`
zeroes every hour, count and PF, and every recalculation returns that patch
(pins included: there is no figure to own on a flight you did not operate).
`createDutyPeriodFromFlightGroup` leaves it out of the sector count, the sector
lengths and the flight minutes (Fifth Schedule para 8: not an operating
sector); the dashboard does not count it as a flight; the card shows its
OUT→IN as "pos" with a ticket icon; the form hides the role, landings and
approaches; and a report re-import never proposes PF, role, landings or hours
for it (`NOT_FOR_POSITIONING`), which would otherwise file tracked
discrepancies against a flight the pilot was carried on. Neither eCrew report
marks a positioning sector in the files seen so far, so it is set by hand. Rows written before it
exists carry only the legacy `isSimulator` flag, so **read through
`getEntryType()`** (`lib/utils/entry-type.ts`) and **write through
`entryTypePatch()`**, which sets both — the dashboard aggregate and the FDP
pipeline still branch on `isSimulator`.

A simulator carries its duration in `simulatedInstrumentTime`, NOT `blockTime`
(which stays `00:00`), so it never reaches flight-hour totals;
`entryDuration()` is what a card should display. The flight form's **Type** row
sits above the date and moves the duration across when the type changes.

## Flight details that look wrong (`lib/utils/flight-check.ts`, 26 Dec 2026)

A stray edit had made TR553 "TR533" on a signed flight, and nothing said so (the
owner: "an algo to lookout from possible incorrect flight details will be
great"). Each check says what it is measured AGAINST, off the pilot's own
logbook, and nothing is changed but by a tap.

| | |
|---|---|
| looks at | the number (a return is the outbound plus one; the number every other flight on this route has), the route (leaves from where the last landed), the aeroplane (a registration one slip from the one flown either side; a type every other flight disagrees with), the block against the route's others, the times against the schedule and each other, PF without a takeoff or landing, one name in both seats, an approach at another airport |
| conventions | LEARNED before used: "plus one" only where this logbook's turnarounds are so numbered, "leaves from where it landed" across rests only where it always has |
| runway | an approach on "20" at an airport where three or more others are on 20L, C or R, and no other is bare (`sided`): one in the owner's 65, TR395 into Changi. The ends are a tap under it (`nameRunway`) |
| approaches | a leg flown with none logged where the legs flown round it have one (17 of the 20 nearest), or one logged as monitoring where the others have none (`approachesOutOfHabit`, 27 Dec 2026). Read off the legs AROUND it, a habit having a beginning: the owner logs them since March 2026. Never the last leg, still being finished. Nine real gaps in the owner's logbook |
| tuned on | the owner's 363 flights: ONE hit beside those, the true one. A new kind or a looser threshold is run over them before it is kept: a check that cries wolf is switched off in the head |
| says | at the top of the flight form, over the sealed rows (`FlightCheckBar`): the words, **It's Right**, and the correction where the evidence names one ("Use TR553", Undo; a signed flight asks first, a locked one is only told), and under "no approach logged" the airport's runways, one tap for the ILS (`addMissingApproach`); Discrepancies › **To Check** (the first tab; it was the third, "Notes", which is also the pilot's route notes' page), a row swiped for Right; the sidebar's count; Import & Export; the Summary's bell, each opening its flight |
| settled | "It's Right" is a resolved `detail_check` note under the check's own id (`check:<flight>:<kind>:<value>`), kept for good and on every device; the same flight is asked about again only for ANOTHER value |

## The logbook run through the app (the audit of 24 Dec 2026, second round)

The owner's own logbook and January's roster in the built app, at eleven
moments of it: a duty in progress, a turnaround, a layover, New Year in the
air, a four-sector day. What reads wrong only with real data:

| Was | Is |
|---|---|
| a leg down and not logged: "FDP exceeded" in red, all night on a layover with no signal | what the app knows is that an IN is MISSING. An hour past the landing as last estimated (a source's, the OUT and the planned block, the schedule — `unloggedLegIndex`, `UNLOGGED_AFTER_MIN`) the duty tile says **Not Logged · Log TR134's IN** in amber, its card has Open and no FDP Over or Estimated IN; the FDP page says "Not logged" for the FDP and draws no breach (`DutyBlock.unlogged`). The duty still never ends by the clock. No NOW strip on such a leg: it led with "OUT Now" twelve hours late |
| "Recent" crew, airports and aircraft led by the furthest rostered flight | what has been FLOWN (`recentlyFlownKeys`) |
| IFR filled on 312 flights and blank on 51: the switch had fallen back to its default when settings moved to the account, and nothing said so | Settings › Auto-Fill leads with **Blank in the Logbook**: a category on, or kept on some flights and blank on others, counted, with Fill and an Undo (`auto-fill-gaps.ts`; never a signed, locked or pinned one; Fill turns the switch on). IFR is the BLOCK, as the column already held. A figure a rule wrote as the whole block follows the block with its switch off (`WHOLE_FLIGHT_FIELDS`) |
| 137 PIC U/S sectors unsigned, each to be opened and signed alone | the captain signs their list in one go (Summary › Not Signed Yet › **Sign 9 Sectors**, `signFlights`): the signing screen says what it covers (`covers`), a sector already signed or locked is left, Undo takes the same signature off again |
| the return leg's Report an hour before its own Scheduled Out ("1505" where the crew reported at 0915) | "Reported for TR124" (`ReportRow`, `dutySectorsOf`) |
| the CSV export held the month's roster as blank entries | only what is logged (`isLogged`), and the row says how many unflown were left out |

## Things to avoid

- Do not bypass `recalculateFlightFields()` `manualOverrides` — users' manually entered field values must never be overwritten by enrichment
- Do not give a flight's `pilotFlying`/`pilotRole` or an aircraft's `engineType` a constant default — not in the schema, a normalizer or a form. A missing PF/PM or role is filled from the record's own figures (`lib/utils/flight-evidence.ts`: takeoffs/landings, role times, a simulator, the "Self" seat), the same rule on server and client; a NEW flight starts as Settings › Logging says (`newFlightPilotFlying`, the seat); an engine type the type data cannot classify stays UNKNOWN, because the dashboard then reads it off the DOC 8643 description, where a constant "SEP" would have counted an airliner as a piston single
- Do not read `FlightLog.entryType` directly — go through `getEntryType()`, and write through `entryTypePatch()` so the legacy `isSimulator` flag stays in step for the dashboard and FDP pipeline
- Do not count a positioning sector anywhere hours, landings or sectors are counted — read the entry through `isOperatedFlight` / `isPositioningEntry`, never `!isSimulator`. It is duty (keep its OUT/IN in the duty window) and nothing else
- Do not let solo time on a two-pilot type pass silently, and do not zero it either — `soloConflict` flags it in the form; the figure is the pilot's to correct. And keep solo auto-fill OFF by default: a record cannot see passengers
- Do not name EASA in Settings or a helper until its wording is verified (`available: false`), and do not add a CAAS name that Appendix B does not give without marking it unconfirmed
- Do not hardcode an hour category's name — the flight form, Auto-fill, the dashboard and the import card all read `TIME_CATEGORIES` (`lib/utils/logbook-rules.ts`) through the pilot's chosen rules. And do not hide a category's figure because the rules or an Auto-fill switch say so: a category the rules do not keep is still shown once it holds time
- Do not resolve the pilot's PF convention without the flight's DATE — `pfRoleFrom` is the PICUS check-out, and a flown leg before it is SIC. And do not let an import apply a `pilotRole` change whose `pilotFlying` half was withheld or declined: the role follows the PF the flight ends up with (`settledRole`), or a PM leg is logged PICUS
- Do not read an OFF or ON on the flight's own date when it is earlier in the day than OUT — the flight is keyed on OUT's UTC date, so it is the NEXT day (`instantOnFlight`; pass `outTime` to `calculateTakeoffsLandings`). And civil twilight is GEOMETRIC: the sun's centre 6° below the horizon with no refraction term, which moved every dusk ~13 seconds and called a −6.02° takeoff "day"
- Do not leave a simulator's pins on an entry that becomes a FLIGHT — a sim pins `simulatedInstrumentTime` and its 00:00 `nightTime`, and carried into a flight the night pin holds night at zero through every recalculation (four production flights carried them). `withoutSimulatorPins` drops both on the switch, keeping a night pin only when it holds a real figure
- Do not let a simulator's duration reach `blockTime` — it belongs in `simulatedInstrumentTime`, which is what keeps sims out of flight-hour totals — and do not let any RECALCULATION put it there. `recalculateFlightFields` returns `simulatorRepairPatch` for a simulator instead of deriving anything, and the flight form's `calculatedFields` returns zeros for one; both used to compute a block time from the session's OUT/IN and a role time from that block. Production carried seven sessions at 4–6h of block and two at 4h of SIC from exactly that (the form on every open, the roster import's `postWriteRecalculate`). `repairSimulatorEntries` puts such rows right once per launch, AFTER the initial sync and through `updateFlight`, so the fix is an ordinary field patch every device pulls — never correct synced data by writing to MongoDB directly, which skips the sequence the devices pull from
- Do not show, print, search or judge a flight's `remarks` raw — `pilotRemarks`; and never strip the bookkeeping from the stored record (some of them are signed)
- Do not read a flight's stored `dayTime` for a total — it is the block less the night
- Do not compute night time against an airport without `hasCoordinates` — a blank custom airport is 0°N 0°E — and do not write 00:00 over a stored night when the position is missing
- Do not hardcode PICUS for a first officer's flown leg — it is the pilot's own setting (Settings › Logging), dated by the check-out, with SIC when unset. Read the role convention through `getLoggingProfile()` / `withLoggingPreferences`, never the bare crew card
- Do not ask the sun at a gate time — `wheelsTimes`; and do not show or store what it estimates
- Do not leave a flight with no OFF/ON at a flight time of 00:00 or without takeoffs and landings — `airborneTimes` falls back to OUT/IN for both (the owner's rule: OUT/IN are the next best evidence of when it flew), in `recalculateFlightFields` and the form alike
- Do not recompute any role time once one of the five (PIC, SIC, PICUS, Dual, Instructor) is pinned
- Do not treat an hour category set with USE as a pin — an override whose figure equals the block FOLLOWS the block (`categoryState` "block"); only a different figure is the pilot's. And do not write a new block time except through `updateFlight`, or the categories following it are left behind and read as pins
- Do not fill or change a logbook's past figures because a switch or a rule changed — count the gap and let the pilot fill it, with an Undo (`autoFillGaps`)
- Do not count a takeoff or landing against an airport with no position without passing what is logged — a gap in the airport table is not a flight nobody landed
- Do not write a check's correction by itself, add one off a rule of thumb, or loosen one without running it over the owner's real flights (`flight-check.ts`)
- Do not pin a figure for having been touched — only for differing from what the app works out
- Do not leave a flight worked out while an airport was still being written to a new phone: `recalculateStoredFlight` works it out again once the table is in
- Do not ask `isFlownFlight` (OUT and IN) whether something is an ENTRY: `isLoggedFlight`, which takes one kept as a total alone; only what needs the times (duty, rest, limits) asks the other
