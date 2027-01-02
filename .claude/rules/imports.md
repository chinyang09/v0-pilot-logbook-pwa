---
paths:
  - "components/import/**"
  - "app/?app?/import/**"
  - "app/?app?/discrepancies/**"
  - "lib/utils/parsers/*.ts"
  - "lib/utils/parsers/shared/**"
  - "lib/utils/roster/reconciler.ts"
  - "lib/utils/roster/match-assign.ts"
  - "lib/utils/roster/executor.ts"
  - "lib/utils/roster/classification.ts"
  - "lib/utils/roster/import-*.ts"
  - "lib/utils/roster/plan-summary.ts"
  - "lib/utils/roster/roster-diff.ts"
  - "lib/utils/roster/report-*.ts"
  - "lib/utils/roster/sim-sessions.ts"
  - "lib/utils/roster/flight-window.ts"
  - "lib/utils/roster/flight-changes.ts"
  - "lib/utils/roster/logbook-compare.ts"
  - "lib/utils/roster/currency-import.ts"
  - "lib/utils/roster/note-choices.ts"
  - "lib/utils/roster/discrepancy-kinds.ts"
  - "components/roster/discrepancy*.tsx"
  - "components/roster/flight-mismatch-card.tsx"
  - "hooks/data/use-discrepancies.ts"
  - "hooks/data/use-last-roster.ts"
  - "hooks/data/use-flight-checks.ts"
  - "lib/utils/parsers/extractors/**"
  - "lib/utils/roster/aircraft-cross-check.ts"
  - "lib/utils/roster/flight-number.ts"
  - "lib/utils/remarks.ts"
  - "lib/utils/pdf-reader.ts"
---

# The company's two reports: matching, asking, what a new roster changes

## Report Import Pipeline (schedule + crew logbook)

The company issues two PDF/CSV reports — a **Personal Crew Schedule Report**
and a **Crew Logbook Report** — and both land through one entry point
(`components/import/unified-import-button.tsx` — `useImportPicker`, the
picker; the pipeline behind it, `import-flow.tsx`, loads once files are
chosen). The picker lives on the **Import & Export page** (`/import`, a nav
destination and a tab choice — the owner, Nov 2026: imports and future exports
in a tab of their own, not an action button; below Settings in the sidebar):
ONE drop zone — drop files on it or tap it to choose them (`useImportPicker`'s
`take` / `open`) — that says what it reads, then Export as a card of its own:
**Logbook as CSV** (`lib/utils/export/logbook-csv.ts`, Dec 2026) — every live
entry OLDEST first, times in UTC, each hour category named as the pilot's
logbook rules name it (`TIME_CATEGORIES`: "P1" / "P2" under CAAS), the figures
as stored (nothing recomputed), a UTF-8 BOM and CRLF so a spreadsheet opens it
right, and a cell a spreadsheet would read as a formula kept as text
(`csvCell`). No list of briefings there (the owner: not the right place —
a briefing is reached from its flight). The logbook's header no longer carries an import button; its
empty state links to the page. Uploading both together
cross-hydrates them into one plan.

```
extractDocuments → parseScheduleCSV / parseLogbookV2 → crossHydrate
  → reconcileRoster (classify)  → review modal (consent) → executeRosterImport
```

**Matching is decided globally, never row-by-row**
(`lib/utils/roster/match-assign.ts`). Every plausible (sector, flight) pair is
scored `tier × 10000 + |Δout| + |Δin|` and claimed cheapest-first. The tier
keeps the precedence flight number → full route → arrival+reg → departure+reg;
the time distance compares actual-vs-actual AND scheduled-vs-scheduled and
takes whichever agrees better, so an unflown leg still pairs on its schedule.

**The crew logbook report, read afresh** (27 Dec 2026, the owner's own of nineteen
months, every cell checked: 379 rows, nothing misread; "Not all is true,
specifically day night landings"). What went wrong was round the reading:

| | Rule |
|---|---|
| day or night | the company's columns are filled in by hand: 48 of 148 takeoffs and 41 of 147 landings are on the wrong side of night by the recorded OFF and ON. The sun is asked at the WHEELS (`wheelsTimes`, `flight-calculations.ts`): OFF / ON where logged, else the gate time and a usual taxi (`TAXI_OUT_MIN` 15, `TAXI_IN_MIN` 6). At the gate, SGN's 1133 pushback was a day takeoff ten minutes after dusk, over a company figure that was right. Every recalculation, the flight form, the parser and the deck's Sun tile ask it so; flight time still falls back to OUT and IN. A flight's own OFF / ON beats the taxi in the reconciler (`judgedAtTheWheels`). An answer given before stands (`toLdgDecidedAt`) unless the company and the sun now AGREE against the logbook: that is another question |
| whose it is | it NAMES its subject over each page's rows, "9766 Lim Chin Yang (SIN-318-FO)" (`report-subject.ts`, both reports): a colleague's is refused, a new pilot's asked "Is this you?". It was thought to name nobody, and both went the other way |
| its totals | the last line ("Totals :") is what every row in it comes to; rows that do not add up to it are said (`printedTotals`) |
| a return to ramp | listed as a flight from BKK to BKK with no number: numbered off the flight that then went ("TR627R", `nameReturnsToRamp`), so it is block and nothing else. With none to go by, a row of THIS report of 30 minutes or less is one (`isReturnToRamp`); three hours at JHB is base training, and a circuit logged by hand is a flight |
| an aeroplane | "9VTNL" is the 9V-TNL the logbook has (`known-fleet.ts`) where nothing can be looked up, and the fleet is matched as aeroplanes, not as spelled: offline it added a second of each |
| what the parsers warn of | is SHOWN, in the finished import's dialog: times converted from another clock, a code that moved, rows missing. None ever was |

**Company Logbook** (Import & Export, `logbook-compare.ts`,
`components/import/company-logbook.tsx`): what the last report said is kept
(`recordLogbookRead`, per device) and read against the logbook AS IT STANDS:
block, takeoffs and landings by day and night side by side, then the flights
where day or night, who flew, or a time differs, each opening its flight, and
those only one of the two has. **Share for Crew Records** sends the day and night
corrections as text. A licence office compares the two books; the import had put
the company's right and said nothing (2 of 89 were on record).

A card in the review says what it would change, a day or night the company and the
sun agree on included, and a new captain's two names run onto a second line.

**A time not logged is `""`, not a missing field** (26 Dec 2026): read with `??`
it was compared with nothing, so a repeated route nobody had logged was paired by
list order off the crew logbook report. And after claiming cheapest-first, two
pairs are exchanged wherever that agrees better overall (squared, never one
already within ten minutes at both ends): on a day running more than half a
turnaround late the first row is nearer the SECOND leg's schedule.

**A roster's crew member is found by STAFF NUMBER** (`cardForMember`, 29 Dec
2026), whatever name is on the card; then only a card with no number yet that is
this name, the name cut, or its first two words. By name first, two captains of
one name were one card, and a hand-made "Tan" was renamed to the first Tan. A
seat that changes hands takes the new person's card or NONE, never the old
one's (`diffCrewSeat`).

**An airport changes whole** (`settleAirports`, `executor.ts`): the reconciler
compares IATA codes, and a report landing a flight somewhere else changed SIN
and left WSSS and its offset, which the Flight Deck, weather, brief and night
time go by. One nobody can look up is blank, never the airport it is not.

**The crew logbook report cuts a name at 20 letters** (`crew-resolver.ts`): the
pilot's own as well, or a captain with a long one is a stranger in their own
logbook and every sector goes in P2; and where two cards could be meant it names
neither, where it took the longer and changed a flight's captain for the other.

**A flight number matches on its digits, leading zeros dropped, unless two
IATA designators disagree** (`sameFlightNumber`): `TR0288` is `TR288`, and a
logged `SQ288` (positioned on another carrier) is not the report's `TR288`
however well the day lines up. An ICAO callsign or a bare number names no
carrier and is let through (`flight-number-match.test.ts`).

> Do **not** go back to "first unclaimed flight on this route". The crew
> logbook report has **no flight-number column**, so on a day that repeats a
> route (SIN→PEN→SIN→PEN→SIN) the answer then depends purely on the order the
> two lists happen to be in — every leg paired with the wrong one and the
> import proposed swapping all their times. `repeat-route-day.test.ts` pins the
> real 12-Jul case, both list orders, and the scheduled-only variant.

**Who owns which field** (`lib/utils/roster/classification.ts`):

| | Fields | Behaviour |
|---|---|---|
| SAFE — company owns | OOOI (`outTime`/`offTime`/`onTime`/`inTime`), `scheduledOut`/`In`, `blockTime`, `flightTime`, crew names/ids, flight number, ICAO, timezones | applied without asking; the company's recorded times ARE the record of when the aircraft moved |
| CRITICAL — the pilot's account | `pilotFlying`, `pilotRole`, day/night takeoffs + landings, IATA, reg, type, role times | consulted, and the difference is kept on the record |
| `TRACKED_FIELDS` | `pilotFlying`, `pilotRole`, day/night TO/LDG | written as a `Discrepancy` whichever way the user decided — a licence submission is checked against these |

**What a report never changes without asking** (Dec 2026 audit; and, 29 Dec, PF / PM
and the role on a flight still AHEAD: a P2 set by hand on tomorrow's leg went back to
PIC U/S with every upload): a SIGNED or
LOCKED flight, whatever its date and whichever bucket the field is in
(`edited_conflict`, reason `is_locked`); a sector with an OUT or IN on it —
"not flown yet" is dated today or later AND holds neither, where it was the
date alone, so today's flown leg took the report's figures as if still ahead;
and the aeroplane a flight ahead already names (`update_consult`). A flight
whose proposed changes were all turned down is not recalculated either, and
what is recalculated follows the pilot's Auto-fill switches. A CURRENCY takes a
report's expiry only (`currency-import.ts`): never its name, warning days or
switch, nothing with "Update From Schedule" off, nothing from an older report,
never a binned one, and never over a LATER date the pilot typed
(`lastUpdatedFrom: "manual"`): they have renewed it and the company's record
is behind — the next report used to put a renewed medical back to its old
date, unsaid (Dec 2026). What it did about each document is SAID
(`documentChange`): the old expiry struck through beside the new, "Added", or
"Yours kept · report has 31 Jan 27", in the finished import's dialog and under
Last Roster (`RosterRead.documents`); a first import, which adds them all,
lists none.

**The tick answers only for what is the pilot's** (`takenAnyway`,
`classification.ts`, 26 Dec 2026). A flight with a question on it (who flew, the
landings, the aeroplane) was one tick for everything, so keeping your PF threw
away the report's OUT, IN, block and crew too, and remembered them as turned
down: the owner's TR302 of 27 Jun 2025 lost its report time and relief pilot.

| The flight | Unticked, the report still writes |
|---|---|
| untouched since its import | every SAFE field; no landings yet on a flight nobody logged is a blank |
| the pilot's own remark, pins or edits on it | its BLANKS only (a block only with the times it is the block of) |
| signed or locked | nothing |

The card says which ("Taken either way: OUT, IN, Block Time"), and they count as
updated. A blank an earlier build remembered as turned down is offered again.
Your PF kept keeps the landings with it, your OUT or IN kept the block. The
report's "A320" is its family code, no correction to an A21N on the same
aeroplane (`saysNoMore`), and a registration is compared as an aeroplane, not as
spelled.

`detectEditReasons` runs **before** classification, so anything the user
authored (signature, remarks, manual overrides, edited-after-sync) routes to
`edited_conflict` regardless of which bucket the field is in.

**What a report asks before adding** (`needsAnswer`, `plan-summary.ts`, Dec
2026, the pilot's-day audit). A flight the pilot DELETED (still in the Bin —
`binnedCopyOf`: same date, number and route) came back with the next upload
as an ordinary `create`, often with no review opened at all, so a cancelled
sector returned unsaid. And an op carrying `timesUncertain` was withheld by
the plan but applied by the review dialog, whose own copy of the rule left
that out. Both are now the review's **Check** tab: unticked, saying why ("You
deleted this 2 days ago"), and an import that has any always opens the review.
`isAutoApplied` is the ONE rule for the plan and the dialog. Simulator
sessions and roster days still come back: there the report is the authority.

**A new roster is read for what it no longer SAYS** (`lib/utils/roster/roster-diff.ts`,
Dec 2026, the pilot's audit). Roster duties were only ever ADDED: a standby
the company turned into leave stayed beside it for good (production held four
such days), counted toward the limits and could be the deck's next duty; and
an OLDER report put back what a newer one had withdrawn.

| | Rule |
|---|---|
| the days a report speaks for | `PlannedImport.rosterDays`: every day of its range with a row that was READ, and the day after a flight row with none of its own (an overnight has one row). A day whose row could not be read is never concluded from (`speaksFor`) |
| a duty it drops | binned, when an import wrote it (a `duty:` id or a `reportAt`) and nobody has touched it since (`isReportsOwn`). One the pilot added, changed or restored stays |
| an older report | says nothing about a day a newer one has spoken for — `ScheduleEntry.reportAt` (schema 12), binned rows included, and the flights' `scheduleReportAt`; an entry from before the stamp speaks from its `importedAt` (November's report read again took off the sick leave of the 24th). Nor does it offer a flight a newer report brought for removal. A flight the newest one repeated UNCHANGED keeps the stamp of the one that last changed it, so for a schedule the last roster read here speaks for every day of its range too (`ReconcileInput.heard`, 29 Dec 2026): a report made in between put back what had been undone. The flights left alone are counted in the summary, never a note each |
| a flight ahead only an OLDER report has | on a day a newer one has spoken for it was swapped or dropped since: under Check, unticked, "A newer roster has changed this day" (`markSuperseded`, 27 Dec 2026: October's report, read again beside a new crew logbook, put TR124 and TR125 back on the 16th, and OPC 320 back to its old date). One it lists as FLOWN is a fact, however old. Whether a report is the older one is read off the synced stamps as well as this device's watermark (`newestScheduleReport`): a new phone or the iPad has none |
| a flight ahead it drops | offered under Remove already TICKED (`isWithdrawnFlight`: unflown, rostered by an earlier report, no parse error); anything else missing is the pilot's to tick |
| a simulator session ahead | moves to the report's date and time, or is binned when dropped; one already past is a logbook record and never moves |
| said | `rosterChanges`: each changed day, what stood there struck through beside what does now, in the finished import's dialog and kept on the Import page as **Last Roster** with when the report was generated (`recordRosterRead`). Only days inside what was held: a new month is a new roster, not a list of changes |

Simulator sessions are paired with the logged ones ALL TOGETHER
(`pairSimSessions`): codes first, start times for what is left. One at a time,
EBT1 took EBT2 a day later at the same hour for a copy of itself and binned
it. A session's date is shifted to UTC with its time, as a ground duty's is.

**What a report changed on a flight already held is SAID** (`flight-changes.ts`,
29 Dec 2026: an OUT went from 1153 to 1154 under "1 updated"). **Flights
Changed** in the finished import's dialog, kept under Last Roster: each time,
seat, relief pilot, cabin crew, number or registration written over, the old one
struck through. A blank filled is no change, nor what the pilot was asked.

**Decision memory** (`lib/utils/roster/import-decisions.ts`). `FlightLog.importDecisions`
records both directions per field — `declined` (a report value turned down) and
`replaced` (a user value an accepted change overwrote) — with a **90-day**
retention window (`IMPORT_DECISION_RETENTION_MS`), pruned on every write. The
reconciler filters a diff whose `field`+`to` matches a live `declined`, so
re-uploading the same report stops re-asking; a *different* proposed value
still surfaces. When a flight's only remaining differences are already-answered
ones the reconciler emits `skip_decided` carrying `RevertOption[]`, which the
review modal shows under "Earlier decisions".

**Report tracking** (`lib/utils/roster/report-tracking.ts`). Per-source
watermarks — `scheduleReportAt` / `logbookReportAt` — gate an older report from
regressing newer data. A cross-hydrated import contributes two streams and is
only skipped when BOTH are stale.

**Simulator sessions** (`lib/utils/roster/sim-sessions.ts`). Sim rows are
excluded from `sectors` and applied separately. Recognition is **structural**
(no route, no registration — what every version has always written) rather than
by `simSessionCode`, and matching accepts the code OR the start time, ±1 day for
the UTC-vs-local-base shift. Rows a previous build duplicated are collapsed on
the next import (earliest kept, rest deleted, counted in the summary).

> The old `date|simSessionCode` key only recognised sims written by a build that
> stored both fields, so a sim logged by an earlier build was invisible to the
> check and duplicated on **every** upload.

**Op kinds** (`ReconcilerOperation`): `create`, `skip_identical`,
`skip_decided`, `skip_stale_report`, `skip_non_airline`, `update_safe`,
`update_consult`, `update_conflict` (legacy), `edited_conflict`,
`delete_missing`. `plan-summary.ts` owns the default-acceptance set and the
summary counts — one definition, not a switch per call site.

**What else the schedule report carries** (Nov 2026, from the owner's
October report):

| | Rule |
|---|---|
| SO / SFO | a second officer (cruise relief) is read from the crew column and goes on the flight as a RELIEF PILOT, never into a seat; an SFO is a first officer |
| cabin crew (CL, CC, CIC …) | read from the same column (`parseCabinCrew`) onto the flight's `cabinCrew` (schema 6) — company-owned (SAFE), replaced whole when the report's list differs, carried through cross-hydration; NEVER a seat, a crew card or a logbook figure. The Flight Deck's flights card lists them |
| return to ramp ("627R", BKK-BKK) | its own sector: the flight number keeps its letter (and is never the same leg as the "627" after it — `sameFlightNumber`), and it carries BLOCK time only: `isReturnToRamp` (an R, one airport, no OFF/ON) keeps `airborneTimes` from turning its OUT/IN into flight time, a takeoff and a landing. The company's Block Hours count it; its Landings do not |
| Report times | the duty's REPORT as the company recorded it — moved when a delay is notified at the place of rest — is read off the column onto the duty's FIRST sector (`ParsedSector.reportTime` → `FlightLog.reportTime`, a company-owned SAFE field). Without it the duty was taken from the actual pushback: 51 minutes of October's duty went missing. A report later in the day than the sector's OUT is the evening before |
| Total Hours and Statistics | read (`readReportTotals`, by label — the PDF merges cells) into `plan.reportTotals` with the range it covers, and checked once the import is written, as at the day the report was generated (what it had ahead then is planned duty in its totals; as at today, October's read in December was 33 hours "short") (`checkReportTotals`: the logbook's own figures through `runFDPPipeline`), shown under the import's summary. Actual + planned: flown sectors at their actual times, the rest at their schedule. Duty = flight duties report → debrief + training days; Time Away = report → debrief per trip off base; Off Days = days off and leave; Flight / Training Days = local-base days a duty of that kind REPORTED on; Landings = sectors that went somewhere. A report is the plan after the day it was generated, so a difference after that is said as such, not called an error |

Known, owner's call: production holds the October EBT sessions at 4 hours
(an older build took the schedule row's 10:30–14:30), where the current
parser takes the Training Details window (09:30–15:30, 6 hours) and the
report's Duty Hours count the 6; a re-import does not move an existing
simulator entry's times, so that month's duty reads 4 hours short of the
report until they are changed.

**An import can be taken back** (`lib/import-undo/`, 2 Jan 2027): Undo in the
dialog it finished in, and **Undo Last Import** on the Import page for 14 days, on
the device that ran it.

| | Rule |
|---|---|
| what it did | READ off the tables before and after (`undoable`, `readChanges`), not reported by each writer, so a writer added later is covered. Rows another device wrote meanwhile are not it. Kept even where the import failed half way; one that changed nothing leaves the one before |
| put back | a field that still holds what the import wrote; what it binned; what it destroyed. A record it made is PURGED if nobody has touched it (binned, the same report read again would ask about every flight, "You deleted this"), with the seq it was last seen at, so one changed on another device comes back (`purgeEntity`'s `asSeen`) |
| left | whatever was changed since, a flight signed or locked since; counted in the toast ("2 changed since kept"). A crew card or aeroplane it made stays while a flight that stays names it |
| beside the records | the newest-report watermarks, Last Roster and the company's logbook as read (`IMPORT_META_KEYS`) |
| first | `catchUpBeforeImport`: what the other device did since is heard, so that it stands |

## Files that matter most here

- `lib/utils/roster/reconciler.ts` — classification + the global match assignment
- `lib/utils/roster/match-assign.ts` — cost-ranked pairing shared with cross-hydrate
- `lib/utils/roster/flight-window.ts` — the MATCH window (widened by the sectors) vs the report's stated range (which still bounds deletion)
- `lib/utils/roster/classification.ts` — SAFE / CRITICAL / `TRACKED_FIELDS`
- `lib/utils/roster/executor.ts` — applies a confirmed plan (flights, sims, aircraft, discrepancies)
- `lib/utils/roster/import-decisions.ts` — decision memory, on the shared window
- `lib/utils/roster/report-tracking.ts` — per-source "generated on" watermarks
- `lib/utils/roster/sim-sessions.ts` — structural simulator recognition/dedup
- `lib/utils/parsers/cross-hydrate.ts` — merge a logbook plan with a schedule plan
- `components/import/import-review-modal-v2.tsx` — the consent surface
- `lib/utils/parsers/logten/` — the LogTen Pro migration: `header-map.ts` (name-addressed columns), `values.ts` (non-throwing coercion), `time-reference.ts` (UTC-vs-local detection + the date-shifting conversion), `flights.ts` / `aircraft.ts` / `address-book.ts`, `executor.ts`
- `components/import/logten-review-dialog.tsx` — the migration's consent surface, including the UTC/Local switch
- `lib/utils/parsers/shared/csv-split.ts` — `sniffDelimiter` + `splitDelimitedLine` (eCrew is comma, LogTen is tab)
- `lib/utils/history-markers.ts` — which overlay owns the top history marker, so a deferred release can't pop another dialog's entry
- `lib/db/stores/reference/aircraft.store.ts` — `matchRegistrationKeys` (dashless↔dashed key matching) + the `deletedAt` filter every lookup owes
- `components/flight-card-body.tsx` — the one flight-card definition
- `lib/utils/retention.ts` — the single 90-day undo window (decisions, accepted comparisons, recycle bin)
- `lib/utils/flight-sort.ts` — the one list order (date, out time, departure, id)
- `lib/db/stores/user/flights.store.ts` — soft delete / restore / purge + `isLiveFlight`

## Things to avoid

- Do not prefix a report's bare flight number with a fixed airline — `importedFlightNumber` with the pilot's airline (`resolvePilotAirline`: Settings › Logging, else the crew card's company); `REPORT_FORMAT_AIRLINE` stands in only when neither names one
- Do not drop a non-flight schedule row on the floor. `schedule-parser` used to offer every one to `tryExtractSimDuty` and skip whatever was not a simulator, which is why standby had NEVER been extracted; `tryExtractGroundDuty` runs after it. Normalise the window to UTC and remember the conversion can move the DATE — 06:00 SGT is 22:00 the previous day, and the app keys a duty on its UTC date
- Do not let a comparison's side be taken on a SIGNED or LOCKED flight — the Discrepancies page refuses with a toast as the flight form does; `updateFlight` itself does not check, so every caller that writes a pilot's figure from a list must
- Do not import a parser, the reconciler or a review dialog into the logbook page — the import pipeline is `import-flow.tsx`, loaded once files are chosen; `UnifiedImportButton` keeps only the button and the picker
- Do not add back a flight the pilot deleted, or take a sector with uncertain times, without asking — `needsAnswer` / `isAutoApplied` (`plan-summary.ts`) decide for the plan AND the review dialog; do not give the dialog a copy of the rule
- Do not concatenate the two parsers' new crew cards in a cross-hydrated import — each invents a card for a captain it cannot find (the logbook from a truncated name, the schedule from the full one), so the same person got two. `mergeImportPersonnel` keeps the schedule's card, points the logbook's sectors at it, and drops a logbook card nothing uses
- Do not create fleet records only for the flights an import TOUCHED — a sector the report repeated unchanged is never touched, so its aircraft never got one (9 registrations in production). The executor also covers the flights the report repeated unchanged (`skip_identical` / `skip_decided` / `skip_stale_report`)
- Do not write an imported record with a bare `table.put()` — it is a raw Dexie write with NO sync-queue entry behind it, so the row lives only on the device that ran the import. The importers reached for it because their rows already carry the ids the flight rows point at, which rules out `addPersonnel`/`addCurrency`; `putManyWithSync` (`crud-helpers.ts`) is the shape that keeps the id AND enqueues, in one `bulkPut` + one `enqueueMany` rather than 2N round trips. Crew, currencies and discrepancies were all silently local for exactly this reason
- Do not close the import status dialog when an execution finishes — it is the ONLY surface that renders the summary and the error message, and closing it in the `finally` meant every eCrew import ended in silence with the work done and nothing said. `onDone` closes it; a cancel closes it without setting a summary nobody will see
- Do not fan a per-item enrichment leg out with `Promise.allSettled(remaining.map(…))` — that is every unresolved registration or airport at once, each holding an 8s timeout through one proxy route. Go through `pooledForEach` (`shared/pooled-map.ts`); a roster's handful behaves identically and a career's logbook gets a queue instead of a stampede
- Do not let a schedule report be read without it STATING its time reference — `timeReference` defaults to UTC, and eCrew issues the same report in three frames that differ only by the "All times in …" header line, so a Local Base report read as UTC puts every time in the file eight hours out as an auto-applied `update_safe`. Missing line = refuse the import
- Do not refuse a new account's first import for want of a "This is me" card — both reports name their subject (`reportSubjects`), so the import ASKS "Is this you?" as soon as the files are read (before the airport seed) and creates the card from the header on yes: name, crew id, and the seat its rank states (FO → SIC, CPT → PIC).
- Do not import a report without checking WHOSE it is. Both name their subject (`notYours`); nothing was comparing it, so a colleague's PDF wrote their flights into this pilot's logbook as ordinary creates. Refuse only when BOTH crew ids are present and differ — a missing id is an unknown, not a mismatch
- Do not auto-accept an operation whose sector carries `timesUncertain`. It means a LOCAL_STATION row named an airport nothing could resolve, so the offset fell back to zero and the times may be a whole timezone out. `applyDefaultAcceptance` withholds acceptance regardless of kind — a silently wrong time is exactly the change nobody reviews
- Do not feed the reconciler sectors without deduping them (`dedupeSectors`) — a PDF page break that repeats a row pairs the first copy with the stored flight, leaves the second nothing to claim, and turns it into an auto-accepted `create` duplicating the flight matched a line earlier. The key is date + flight number + route + out time, so a genuine repeated-route day keeps all its legs
- Do not scope an import's MATCH pool to the date range the report's header states — eCrew includes the trailing leg of a duty that starts on the last day, so a `01/01 - 31/01` report carries a `01/02` row. Filtering candidates to the stated range left that flight out of the pool, the sector had nothing to pair with, and `create` fired — auto-accepted, so every re-upload added another copy of the same flight. Widen with `flightMatchWindow` (`roster/flight-window.ts`) and keep handing the reconciler the STATED range: its delete pass re-checks `csvDateRange`, which is what stops a spilled sector turning unrelated flights outside the window into deletion proposals
- Do not match an imported sector to a flight by "first unclaimed on this route" — pairing is decided globally in `match-assign.ts` with time as part of the key. The crew logbook report has no flight-number column, so on a repeated-route day the greedy version pairs every leg with the wrong one (see `repeat-route-day.test.ts`)
- Do not parse a report against an unseeded airport table. The bundled `airports.min.json` is otherwise only loaded when an airport LIST mounts, so a pilot who imported straight from the logbook resolved nothing: a Local Base report converted every time to null, dropped every sector as "no parseable OUT time", and offered the matching flights for DELETION. The import calls `ensureAirportDatabase()` first, the schedule parser reads the base AFTER enrichment, and a Local Base report whose base cannot be resolved is REFUSED rather than read
- Do not read the PDF's next-day marker as anything but +1 — it is a bare superscript one set apart by a space (`02:05 ¹`), not the CSV's `⁺¹`. Unrecognised on a DEPARTURE the range never matched and the return leg of every overnight turnaround was dropped
- Do not reclassify the company's OOOI/scheduled/block times as CRITICAL — they are the record of when the aircraft moved and apply without asking. Conversely do not make `pilotFlying`/`pilotRole`/day-night TO-LDG safe: they are the pilot's own account, and every difference is kept as a `Discrepancy` for the licence record
- Do not skip `detectEditReasons` before classification — it is what protects a signed/remarked/manually-overridden flight regardless of which fields changed
- Do not dedupe simulator sessions on `date|simSessionCode` alone — recognition must stay structural (no route, no registration), or sims written by an older build duplicate on every import
- Do not seat crew from an eCrew report by "first CPT, first FO" — the PIC seat is the commander, the SIC seat is this pilot when they are one of the FOs, and every other pilot is a relief pilot (`deriveSectorCrew`)
- Do not take an eCrew report's day/night takeoff and landing split as fact — audited against a real year it disagrees with the sun on 86 of 283 events (a "day" landing with the sun 78° down). The sun's answer is applied to creates (`suggested*` in `hydrateFlightFromSector`) as it already was to updates, and a PF sector carries BOTH a takeoff and a landing even where the report recorded only one (`suggestToLdg`)
- Do not resolve an import note as "schedule" without writing its value to the flight (`applyNoteValue`), and never onto a signed or locked one
- Do not say every entry matches a report before one has been read
- Do not put an import button back in a page header — imports (and exports) are the Import & Export page (`/import`, `useImportPicker`); a page that needs one links there
- Do not list the briefings on the Import & Export page or split its import into a row per kind — it is ONE drop zone that says what it reads, Export a card under it; a briefing is reached from its flight (the logbook card's right swipe, the Flight Deck's Briefing button and flights card)
- Do not take a report's warning no further than the plan — the finished import says it (`notes`)
- Do not call an unnumbered flight back to its own airport a return to ramp unless it came off the crew logbook report and is 30 minutes or less
- Do not decide a sector is unflown by its date alone in the import — an OUT or IN on it says it flew
- Do not only ADD what a schedule report holds — what it no longer carries is withdrawn (`planRosterDuties`), and never on a day it could not read, for a duty the pilot wrote or changed, or against a newer report
- Do not match a report's simulator sessions one at a time, or by start time before every code is paired (`pairSimSessions`)
- Do not finish an import that changed the roster with counts alone — the days are listed (`rosterChanges`)
- Do not add a report's duty beside the same one put on by hand (`isSameDutyByHand`)
- Do not write a report's document date over a later one the pilot typed, or move an expiry without saying so in the import (`documentChange`)
- Do not mark a document's date "typed by hand" (`lastUpdatedFrom: "manual"`) for an edit that did not change the DATE — a longer warning then kept the next report's date out
- Do not match an imported sector to a flight by an equal UTC date alone — midnight UTC is 0800 in Singapore (`acrossMidnight`); and write the report's `date` with its times, never let the store work one out from them
- Do not read a report's "Generated on" as UTC (it is Singapore's clock), or call a sector flown because its DATE is not after the report's (`isPlannedRow`)
- Do not let a report undo a roster entry imported after it was generated — an entry with no `reportAt` (all from before Dec 2026) is heard from at its `importedAt`
- Do not let one tick (or its absence) decide the company's times and the pilot's PF together, or remember as turned down what was no question — `takenAnyway`
- Do not pick between two crew cards a cut name could mean, or match the pilot's own name whole against the crew logbook report
- Do not match a roster's crew by name before staff number, or a card by a bare surname (`cardForMember`)
- Do not let a report change PF / PM or the role on a flight ahead unasked (`ASKED_AHEAD`): the schedule report says neither
- Do not file a note for a flight an older report left alone: nothing changed and there is nothing to do
- Do not only ADD the crew a report lists: who it no longer lists comes off (`mergeReliefCrew`), asked first on a flown flight where no report is known to have put them on
- Do not finish an import that wrote over a flight's times or crew with a count (`flightChange`); and write a list a diff carries from its `value`, never its words
- Do not write a new importer without `undoable` round it, or take an import back by binning what it made
- Do not count a Discrepancies tab, or choose which one opens, before the notes AND the flights are read: they said 0 and 0, then 2 and 15. And a note's line goes through `noteText` (its days as the app writes them) and wraps: cut at one line, it was never readable
