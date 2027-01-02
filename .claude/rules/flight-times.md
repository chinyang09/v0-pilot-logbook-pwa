---
paths:
  - "lib/utils/flight-day.ts"
  - "lib/utils/leg-order.ts"
  - "lib/utils/tracked-times.ts"
  - "lib/lookup/fill-tracked-times.ts"
  - "lib/lookup/flightstats.ts"
  - "lib/lookup/flightaware.ts"
  - "lib/utils/retime.ts"
  - "lib/utils/flying-time.ts"
  - "lib/utils/time*.ts"
  - "lib/utils/oooi-*.ts"
  - "hooks/use-stamp-now.ts"
  - "lib/utils/recalculate-stored-flight.ts"
  - "components/time-picker.tsx"
  - "components/retime-note.tsx"
  - "lib/utils/replaced-arrival.ts"
  - "lib/utils/take-schedule.ts"
  - "hooks/use-live-landings.ts"
  - "lib/utils/flight-timezone.ts"
---

# Which day and clock a flight's times are on, tracked times, retimes, how long it takes

**A flight that has ARRIVED has its tracked times HELD BACK for the pilot to
confirm** (`lib/lookup/flightstats.ts`, `lib/utils/tracked-times.ts`,
`lib/lookup/fill-tracked-times.ts`). Nov 2026 they were WRITTEN into the
flight's blank times (the owner: "we can close the loop that the FDP has
indeed ended"); 22 Dec 2026 the owner: written as final they "defeat the
purpose of read times from photo as it will never appear" and cause
"downstream data issues" — "fr24 timings should not be automatically keyed
in … but muted … only after confirmation or change will the timings official
enter the flight form". So they go into `trackedTimes` ONLY; the Flight Deck
and the FDP lay them into a flight's blank times for themselves
(`withProvisionalTimes` / `useDeckFlights` — the duty closes, rest counts),
every other surface reads the record as logged. The trackers give a take-off
and a landing and nothing a few days on; a public flight-status page records
OUT, OFF, ON and IN once a flight has flown, with its aeroplane, and a
flight-tracking page its take-off and landing further back:

| | Rule |
|---|---|
| the status page (`flightstats.ts`) | `GET /v2/flight-details/<carrier>/<number>?year=&month=&date=` — the LOCAL date of the scheduled departure; no session; the page's own state in `window.__data` (`SingleFlightTracker.extendedData.schedule`: `actualGate*` = OUT / IN, `actualRunway*` = OFF / ON, UTC; the gate at each end; the tail). All four RECORDED. Reaches about THREE days back (then `flightTrackerOutOfDateRange`) |
| the tracking page (`flightaware.ts`) | `GET /live/flight/<ICAO callsign>` (`TGW561` — the IATA number is not recognised; the client resolves the designator off the airline list): the page's `trackpollBootstrap` state, the flight on show and its `activityLog`, about TWELVE days back. Its `takeoffTimes` / `landingTimes` `.actual` are TRACKED and agree with the status page to the minute; its GATE times are not — the "actual" gate departure is the take-off copied (dropped), the estimated OUT is the take-off less 30 minutes (replaced by the take-off less `TAXI_OUT_MIN`), the estimated IN the landing plus a taxi — so OUT / IN from it are ESTIMATES (`derived`). Its history permalinks (`/history/<UTC date of the schedule>/<scheduled OFF>Z/<dep>/<arr>` — the UTC date, not +1) reach further but answer a script challenge to anything not a browser: not used |
| both | read by name, never by position; a page without its state REJECTS — never read as "no flight". Pinned on real pages (`fixtures/flightstats/`, `fixtures/flightaware/`). Measured from a Vercel preview (`iad1`), 30 Nov 2026: the status page answers; the tracking page answers Vercel's servers **402**, so the door asks it directly and, on a refusal, through the gateway Worker's `/flight/track` (`trackedFlights`), which hands back the page's state as text for the app to parse — deployed 30 Nov 2026 (version 03e3bf36): the tracking page answers the Worker, and TR561 of 18 and 21 Nov came back landed with all four times through it (OUT / IN estimated) |
| route | the door's `flight/times?number=&date=&out=[&dep=][&tz=][&icao=]` (EDGE, composed, no-store): the status page within its reach (`tz`, the departure's offset in minutes, names the one local date; without it the dates either side), the tracking page when that has no IN or no longer reaches and `icao` is given; MERGED so a recorded time always beats an estimate (`mergeFlightTimes`); `pickFlightTimes` keeps the record from `dep` scheduled within 12h. 404 answered-and-none, 502 unreadable |
| gates | `flight/gates` asks the status page for a gate the trackers and boards leave blank at an end AWAY from Singapore (the owner: it "does at times provide useful gate number for non wsss airport"), within its reach; and, whatever the gates, for the OUT and the IN of a flight due out (`liveTimes`, below) |
| asked | `wantsTrackedTimes`: a flight or positioning sector with a number, no IN, not signed / locked / binned, due in (its scheduled IN less 30 min), within TWELVE days. By the sync provider at launch, every 5 min while the app is on screen and online, on coming back to it, and AT ONCE when the Flight Deck sees a leg of its duty land (`requestTrackedTimes`); each flight at most every 5 min, not for 6h after a 404 |
| held | only once the pages say it LANDED where this flight was going (`hasArrived`; a diverted flight is not), with OUT and IN, its ends matching, the OUT inside the actual-OUT window (`flight-day.ts`) and IN after it: all four into `FlightLog.trackedTimes` (schema 8 — each time, when, the UTC `date` of the OUT, which were ESTIMATES) through `updateFlight`, every device pulls it. The flight's OUT / OFF / ON / IN are NOT written; a blank registration is. Asked no more once a tracked IN is held |
| in force | `withProvisionalTimes` (one array per input array, the input itself when nothing is held, so memos key on identity): each BLANK time from the held one, the date of the tracked OUT where the OUT is one, a block and flight time where the record has none, `provisional` naming them. ONLY through `useDeckFlights` — the Flight Deck (`flight-dashboard.tsx`, its leg shows "TRK" for such an end), the FDP (`useFDPData`, the FDP page) |
| the form | a blank row shows the held time MUTED ("Tracked · not confirmed" / "Estimated · …"), its picker starts there; a row still equal to one WRITTEN by a build before 22 Dec 2026 (no `date` on what is held) says "Tracked · check" (`trackedStateOf`). A match since then is the pilot's own OUT and tracking agreeing, and says nothing. The photo row carries **Confirm** while any wait (`confirmTrackedPatch`: the blanks take the held times, `confirmedAt` ends every mark); a photo read the pilot checks also stamps `confirmedAt`. A logged time `TRACKED_AUDIT_MIN` (60) or more from the tracked one is said on its row, "Tracked 04:55 · 5:02 apart" (`trackedGap`) — never changed. An eCrew report later corrects them as company-owned times, as it would any |

## Which day a flight's times fall on (`lib/utils/flight-day.ts`)

A flight is keyed on the UTC date of its OUT — the ACTUAL once there is one
(the schedule parser's `anchor = actOut || schedOut`), the scheduled OUT
before. So a red-eye scheduled 23:55 and off blocks at 00:28 is dated the
NEXT day, and its schedule is the evening BEFORE its date (the owner's TR274,
Nov 2026). Two things got that wrong:

| | Was | Is |
|---|---|---|
| reading | the schedule read on the flight's date: the FDP's report came out 01:35 the next morning (Table A entered on 09:35 local), the Flight Deck's delay −23:27 | `scheduledOutMinutes` / `scheduledInMinutes` / `scheduledOutMs` / `scheduledInMs`: the schedule moved by whole days so the actual OUT lies between 6h BEFORE it and 18h after (`EARLY_OUT_MIN`; it was 2h and 22h until 23 Dec 2026, when an 11:09 OUT on a 16:05 schedule read as 19 hours late and moved the flight a day on — five hours early is a changed schedule or the wrong leg, on this day). The FDP calculator (report, the FDP's planned end, the circadian schedule), `estimateDutyIn` and the leg card's "(+0:33)" read through them |
| writing | an OUT typed by hand onto a row dated by its schedule left the date alone, so the red-eye read a day early everywhere — on the Flight Deck it joined the morning's duty, the "bar not updated" | `updateFlight` moves the date with the OUT (`dateForOut`, from the schedule when the row had no OUT, from the old OUT when it had one, back to the schedule's day when the OUT is cleared; against the schedule the SAME edit writes, where it writes one) unless the edit sets the date itself — what an import writes, for a hand entry |

**A leg late past the next one's schedule still comes first**
(`lib/utils/leg-order.ts`, 26 Dec 2026). A flown leg is placed by its OUT and an
unflown one by its schedule, so TR536 off blocks at 0530, six hours late, stood
AFTER TR537 (scheduled 0205): "Log TR537's IN", a turn at Changi, "TR125 landed
at WSSS" on the checks, and an FDP of "9:55 of 10:15" with a leg still to fly
that takes it to 13:00. Two hours' delay does it on a short sector.

| | |
|---|---|
| order | `inFlownOrder` (earliest first) / `inFlownOrderNewestFirst` (the logbook's list): a leg not flown yet, scheduled after one that has gone, comes after it. Run AFTER the sort by every reader of a duty's legs — `dutyFlights`, `dutySectorsOf`, the timeline, the list, `flightToComplete`, the flight checks, Share Roster, leave over a trip. Flown legs keep the order they were flown in |
| the plan | `pushedOn`: such a leg goes when the one before is in, moved by what it hands on (`delayHandedOn`) — `buildPlannedDuties` (the FDP, para 14) and Share Roster read it so |
| a rest down route | the way back retimed to that evening: `dateForRetime` takes when the leg ahead was in (`aheadInMs`), or 0205 to 2100 went to the evening BEFORE the way out; `retimeOffer` moves the rest by the dates as well as the clock (+18:55) |

Readers of a RECORDED time keep reading it on the flight's date; only a
schedule is read against it. `flight-day.test.ts`, `fdp-pipeline.test.ts` and
`estimated-in.test.ts` pin the red-eye.

## Everything stored is UTC (the owner, 25 Dec 2026)

"All date and time should uniformly be stored as UTC … report import and export
we can pre/post process the time so it stays as UTC date and time for data
integrity." Every record is; a report is converted as it is READ, a file or a
message says which clock it is in.

| | Rule |
|---|---|
| a roster duty | `ScheduleEntry.timeReference` is the type `"UTC"`: a duty in a local frame does not compile. The calculator's branches for one are gone |
| "Generated on" | the company's own clock, SINGAPORE, whatever clock the flights are in (`report-clock.ts` `COMPANY_CLOCK_OFFSET_MIN`; the owner's report of 18 Nov 26 prints 22:19, its file was made at 22:19+08:00). Read as UTC it stamped every import eight hours into the future. Stamps kept from before are 8h late: they are only ever compared with a newer report's, so they were left |
| the crew logbook report | never says which clock it is in. `logbookFrame`: what it states, else its own BLOCK times (between two zones only one reading adds up: station time), else the flights already logged (all exactly 8 hours away: the base's clock); three flights at least, else UTC. One in another clock is CONVERTED (`rowToUtc`, the date with the OUT) and the import says so |
| flown or still ahead | `isPlannedRow`: on blocks after the report was generated, to the minute. By the date alone the evening flight on a morning's report was logged as FLOWN, on its schedule |
| proof | `utc-storage.test.ts`: the same days printed in UTC, Local Base and Local Station, through both REAL parsers, store the same dates and times |
| periods | the Summary's "28 days" and "this month" are counted from the UTC date, as flights are dated; from the phone's date they were a day short each morning until 0800 |
| exports | the CSV's date column is "Date (UTC)"; the PDF says dates and times are UTC |
| not a time | a day off, leave and a document's last valid day are calendar DAYS at home, with no time to convert. `getCurrencyStatus` counts them on Singapore's calendar wherever the phone is |

## A retime, and midnight UTC at eight in the morning (25 Dec 2026)

0000Z is 0800 in Singapore, so a morning departure moved by an hour changes its
UTC date. Three places did not know:

| | Rule |
|---|---|
| the form | a new Scheduled Out takes the date with it, the short way round the clock (`dateForRetime`; not off blocks, not a first schedule), and says so, as a typed OUT across midnight now does. It stood a day EARLIER, and the duty with it. The store does not: a lookup writes a schedule for the date it asked about |
| what stayed behind | `RetimeNote` under Scheduled Out (`lib/utils/retime.ts`): "Report, Scheduled In and TR537 are on the old times · **Move +2:00**", Undo. Later sectors of the duty AS IT WAS, never one flown, signed, locked or moved since. The report had stood three hours before the departure, and the FDP ran from it |
| an import | `acrossMidnight` (`reconciler.ts`, tier 4 of `matchTier`): the day before or after, same number and route, schedules within six hours, is the same leg, and its `date` is a change like its OUT. A FLOWN row prints its actual times alone, so with no schedule on both sides it is judged by when it left; with no number (the crew logbook report), by its route within three hours. `crossHydrate` pairs the two reports the same way. By date alone a retimed flight, or a red-eye off blocks after midnight and not logged yet, came in as a second copy, the first left as never logged with the pilot's changes on it. The date is not taken off an OUT the pilot logged where the report has none. The match window is a day wider each side; the DELETE scope is not |
| Date (UTC) | the day on the other clock, under it, where that is another ("Sun, 27 Dec SGT") |

## An arrival on the next day says so (Jan 2027)

"+1" after the time (`NextDay`, `components/ui/next-day.tsx`), on the clock
SHOWN: the logbook card (`inIsNextDay`), the deck's leg, and Scheduled In in the
form, as In had. Not on a card showing an import's old and new times.

## Things to avoid

- Do not let the Flight Deck's NOW buttons (`OooiNow` in `flight-card.tsx`, the rules in `lib/utils/oooi-now.ts`, the write in `hooks/use-stamp-now.ts`) write over a time already in, onto a signed or locked flight or a simulator, or without its Undo — a filled time is corrected in the form. They show on the CURRENT leg of the duty in progress only, write the UTC minute, re-read the flight at the tap, and work out its block and night again (`recalculateStoredFlight`) (the owner, Dec 2026)
- Do not read whether a leg has LANDED off the stored flights on the Flight Deck: a flight with held tracked times has landed. `usePilotStatus`'s arrivals go through `withProvisionalTimes`, as the timeline and the FDP do — read off the record, a duty flown hours ago ran on as "on duty, FDP over" (the owner's recording, 22 Dec 2026)
- Do not write a tracked time into a flight's OUT / OFF / ON / IN by itself — `trackedTimesPatch` holds them in `trackedTimes` only, for an arrived flight whose ends match; they become the flight's own on the pilot's Confirm, a checked photo read, or their own times. Do not lay them in anywhere but the Flight Deck and the FDP (`useDeckFlights`) — the logbook, totals, exports and currencies read the record as logged. And do not name the source in the UI ("Tracked · not confirmed", "Tracked · check", "TRK")
- Do not sort a duty's legs by OUT-else-schedule and stop there — `inFlownOrder` after it, or a late first leg follows the way back and its FDP ends a sector early
- Do not work out when a flight gets in from its block where `flying` is on it, or in a second place — `expectedIn` / `estimateDutyIn` / `plannedArrivalMs`; and do not say a leg is late because it LEFT late once it is off blocks
- Do not take a source's estimated ARRIVAL as a delay before the flight has left, or its estimated departure as news where it repeats the schedule (`estimateDutyIn`); and do not read a forecast, a NOTAM or the sun at the schedule of a flight known to be late (`brief.duty.expected`, `useExpectedTimes`)
- Do not read a flight's SCHEDULED times on its date once it has an actual OUT — the date is the actual's, and a red-eye's schedule is the evening before; go through `lib/utils/flight-day.ts`. And do not write an OUT without its date following it: `updateFlight` does it (`dateForOut`), so a writer that bypasses it must too
- Do not stamp an OUT "now" without today's UTC date, and do not date a derived leg by the day its source LEFT
- Do not place a flight with no OUT and no schedule in a duty — `flightInstantMs` answers noon for a missing time
- Do not read a flight's IN as `inTime || scheduledIn` where it is off blocks — `expectedIn`: the scheduled IN can be before the OUT, and "the next day" then makes a 24-hour flight
- Do not move the rest of a duty because one flight was retimed — offer it (`RetimeNote`)
- Do not read `scheduledInMs` for when a flight gets in — `expectedInMs`; the scheduled IN is for the schedule
- Do not believe a source's arrival that is the schedule over again (`estimateDutyIn`): off blocks late, the IN is the OUT and the flying
- Do not ask a pilot to check a time they stamped because tracking agrees with it (`trackedStateOf`)
