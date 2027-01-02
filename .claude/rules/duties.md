---
paths:
  - "lib/utils/diversion.ts"
  - "lib/utils/divert-key.ts"
  - "lib/utils/cancelled-duty.ts"
  - "lib/utils/cancel-flight.ts"
  - "lib/utils/add-to-roster.ts"
  - "lib/utils/sector-picks.ts"
  - "lib/utils/duty-period.ts"
  - "lib/utils/roster/discretion.ts"
  - "lib/utils/roster/ground-duty.ts"
  - "lib/utils/roster/legality-check.ts"
  - "lib/utils/roster/accepted-duty.ts"
  - "lib/utils/roster/stand-down.ts"
  - "lib/utils/roster/duty-times.ts"
  - "lib/utils/roster/duty-runs.ts"
  - "lib/utils/roster/month-ahead.ts"
  - "lib/utils/roster/roster-findings.ts"
  - "lib/utils/roster/days-off.ts"
  - "lib/briefing/warm-up.ts"
  - "components/roster/duty-detail-panel.tsx"
  - "components/roster/legality*.tsx"
  - "components/roster/*check*.tsx"
  - "components/roster/add-to-roster*.tsx"
  - "components/divert*.tsx"
  - "components/cancel*.tsx"
  - "components/discretion*.tsx"
  - "components/roster/logbook-duty-panel.tsx"
  - "lib/utils/divert-flight.ts"
  - "hooks/use-check-times.ts"
  - "lib/utils/roster/free-days.ts"
  - "lib/utils/station-local.ts"
  - "lib/utils/roster/roster-days.ts"
---

# Duties other than a plain flight: divert, cancel, discretion, backup, leave, the Legality Check

## A Diversion (`lib/utils/diversion.ts`, Dec 2026)

A flight that landed somewhere else had one way in: change its arrival. That
lost where it had been going, and the leg flown on had to be made by hand
before the duty, the FDP and the rest counted it.

| | Rule |
|---|---|
| stored | `FlightLog.diversion` (schema 11): `{icao, iata, timezone, at, onwardId?}` — where it was GOING; `arrivalIcao` is where it LANDED, so every reader of an arrival is right as it stands. The FIRST plan is kept through a second choice, and choosing the planned airport again clears it |
| offered | on the Flight Deck's leg itself, under Out / Off / On / In, only while a leg of the duty in progress is in the air ("Not landing at WSSS? **Divert ›**" — `DivertLeg`; in the card's title bar it cut the title to "F…" at 360px); in the flight form, once a begun flight's arrival has been changed ("Was WSSS. Did it divert?" — `DivertNote`, off `replaced-arrival.ts`) |
| the panel | `DivertPanel` in the detail panel, `divert:<flight>` (`divert-key.ts`, `FlightDetail`): Landed At (the OFP's alternates, aerodromes near, on the way, back to the departure, or any airport), then Fly On to the planned airport — number, expected OUT / IN in UTC, a first guess of an hour on the ground and the distance —, then the DUTY WITH IT: sectors, FDP against its maximum, latest IN (`diversionDuty`, the real pipeline). Undo in the toast; Not Diverted in the panel |
| the leg on | an ordinary flight with SCHEDULED times, so the timeline, FDP, lookups and Next Leg know it. A diverted leg hands no delay on (its schedule was to somewhere else — `estimateDutyIn`); a leg never leaves before the one ahead of it has landed and turned round |
| FDP | every sector counts, the one flown on included, against the ordinary maximum — the owner's reading (24 Dec 2026: "if FDP allows it will still fall under the same. It has to abide by fifth schedule"). Nothing special is allowed for a diversion; the schedule's own wording on one was never found |
| imports | a report still carrying the planned destination changes nothing, one naming a third airport is still heard; the leg flown on is never offered for deletion by a report that lacks it |

## The Commander's Discretion (`lib/utils/roster/discretion.ts`, 24 Dec 2026)

The owner's TR124 / TR125 of 23 Dec ran 12:19 against 12:15 and read as a
breach for ever ("Yes we need it").

| | Rule |
|---|---|
| stored | `FlightLog.discretion` (schema 13): `{fdp?, rest?}`, each `{reason, note?, at}` — a fact about the DUTY, kept on one of its flights (the last operated for an FDP, the first for a rest, or wherever it already is: `discretionHolder`). `DutyPeriod.discretion` is read off its flights as it is built and carried through every merge |
| covers | `isCovered`: recorded, and past the limit by no more than 3:00 (FDP) or 2:00 (rest). Then the duty is EXTENDED (`DutyBlock.extended`, `ActiveDuty.extended`), the rest REDUCED (`RestBefore.reduced`, `NextDuty.restReduced`): amber wherever it was red, the figures never changed. Past the cap it is still a breach; a schedule has none |
| recorded | `DiscretionPanel` in the detail panel (`extend:<flight>` / `shorten:<flight>`, `divert-key.ts`): what it came to, how much of the allowance, on a duty still being flown the latest IN with it; the REASON is all that is asked. Undo in the toast; Share Report (`discretionReport`: text, no names); Remove |
| offered | the Flight Deck's duty card, once the duty is past its maximum or a live estimate puts it there; the FDP page's duty and rest details. It may be recorded on a SIGNED flight — it is no figure the signature certifies — by the pilot, never by an import |
| found | the FDP page lists an FDP past its maximum and a rest too short (four weeks back, and ahead) until it is recorded: a short rest was red on the chart and in no list. A tap opens that duty or rest |

## Ground duties, and a flight cancelled after the report (24 Dec 2026)

The owner's rulings: "if I have reported then it counts as duty"; a ground
course "counts as duty but not flight duty. You can do a check with my schedule
report". The October report agrees: its 64:48 duty hours are 52:48 of flight
duties and the 12:00 of its two training days, in full. They were drawn on the
timeline and counted ZERO, and no rest was measured from them.

| | Rule |
|---|---|
| a ground duty | `lib/utils/roster/ground-duty.ts`: a roster entry of type ground, training or positioning WITH a window is a `DutyPeriod` of kind `ground` — whole toward the 14 and 28 days, rest checked before and after it (para 3), no FDP maximum. No times (an "Available Day") = no hours. A training or positioning entry the logbook already has (a simulator, a positioning sector over the same time) is left out |
| run into another duty | less than ten hours apart they are ONE duty period (`joinGroundDuties`, in the pipeline after the merge): before a flight, the FDP opens at the ground duty's report and the table is entered there (the stricter reading, as paras 2(1)(b) and 9(2) have it for positioning and a simulator); after one, the duty runs on and the FDP still ends at the last on-blocks. The joined duty keeps the FLIGHT duty's id. Never past a day in all — that is a rest too short, and is said so |
| cancelled after the report | `cancelled-duty.ts` (pure), `cancel-flight.ts` (writes): the sector(s) go to the Bin and a ground duty `CNX`, "Cancelled TR438 WSSS–WADD, TR439", keeps the hours from the report to the release. With a sector already flown it runs from that sector's IN, and joins it. The later sectors of the duty go with it unless switched off |
| offered | in the flight form under In, once the report has passed and no time is on it (`CancelledNote` — under the four times, never above: it goes when an Out is stamped); on the Flight Deck's leg from its STD while still on blocks (`CancelledLeg`, the Divert line's place). `cancel:<flight>` opens `CancelledPanel`: Reported, Released (now, while it is fresh), and what counts — duty, no FDP, legal from — before it is saved. Undo in the toast |
| the Flight Deck | a ground duty is chosen and read as a simulator day is (`brief.duty.standby` with `sessions: []` and `about`) |

## Backup is a free day (25 Dec 2026)

The owner: "Backup is not standby. It is a free day that could be changed into
something else … a backup that the company have in mind ready to assign
something but will not be activated last minute to go straight to the airport."

| | Rule |
|---|---|
| type | `DutyType` "backup". Every BKUP row held was stored as a standby: read as a backup by `asRostered` (`duty-runs.ts`) in every read of the store, nothing rewritten. A DATE, never a window (`isDateOnlyDuty`), like a day off |
| looks | quiet, as an Available Day is; "Backup Day" on the Flight Deck; "Free, may change" in the roster sent home |
| para 5 | the roster is judged with it FREE. What is wrong only with it used is a caution that says so, "… if Backup is used" (`analyseDaysOff`). Ahead, it is not counted on as a day off; once begun it is one |
| something put on it | takes its place: Add to Roster and New Duty take a Backup or Available Day off with the save, said, with Undo (`isOpenDay`). A ground or training day may be saved with no hours: an Available Day could not be edited at all |

**The same flight twice** (`clashing-flight.ts`, `ClashNote` under Flight #):
one typed by hand that the roster already had counted twice in the hours and
the limits, and nothing said so. The same number from the same place that day,
or another entry over the same time (flown against flown, plan against plan: a
late leg runs into the next one's schedule), said in amber with the other one
a tap away. Not after an air return.

**The other settings, and the hours before 0800** (25 Dec 2026). Every walk had
been on the owner's own settings; on 12-hour, local, IATA and FAA, and on Zulu
between midnight and 0800 in Singapore:

| Was | Is |
|---|---|
| on Zulu the calendar's days are UTC days, and "today" was the phone's: until 0800 it lit tomorrow's square and Today went there | today on the calendar's OWN clock (`useCalendarToday`), on the logbook's and the Summary's |
| Airport Codes: IATA was read by the cards and not by the calendar, the FDP page, the flight form, the histories, Divert or Cancelled | `useAirportCode` (`code` one airport, `route` a stored "WSSS-WIII-WSSS"), one code an airport in a title, a route or a calendar bar. |
| the duty tile's bar drew a red FDP breach over "Log TR983's IN" | no estimate is drawn while an IN is missing (`FdpBar`) |
| sixteen sectors not logged crushed their own name to "N." in the currency card, and a tap did nothing | "Not Logged · from TR536 · 26 Dec · 16 ›": one opens the flight, several the logbook's list of them ("not logged" is a search) |
| "1 Feb · MEDICAL expires · Last valid day" on a phone in Tokyo | dated by the middle of its last valid day at home |

**Larger display text**: a phone zoomed for reading is ~317px wide. Every page
was walked there: Import & Export ran off the screen, Positioning was cut off
the flight form, and maxima and the registration were cut on the Flight Deck.
`max-[350px]:` is the variant for it.

## The Legality Check (`lib/utils/roster/legality-check.ts`, Dec 2026)

Crewing is on the phone: "can you report at five on Saturday?" The calculator on
the FDP page (it was the Quick Check, `simulateScenario`).

| | Rule |
|---|---|
| read | the WHOLE roster the change leaves, through the pipeline's own steps (`joinGroundDuties`, `truncateActivatedStandby`, `applyAcclimatisation`, `calculateAllRestPeriods`) and `analyseDaysOff` on the timeline's blocks. It read the added day and the one after it, para 3 and the hours alone: nine days on in a row, and 110 hours of duty in 14 days that went over four days later, both came back "All Changes Legal" |
| reported | FDP (para 14), a standby over 18 hours, overlaps by the other duty's name, rest before it / before the next / wherever para 4 now asks more (with "Enough from 06:30" on its own), each hour limit on the FIRST day it goes over, days off (para 5), a document expired by then. Only what the change makes WORSE (`before`, `alreadyThere`); a stretch already over seven days it falls inside is a caution, "already so without it" — never a bare Legal |
| answered | per duty: FDP/max, Latest In, Rest Before, Rest to <the next duty>, Days On in a Row; then the closest hour limit with its day |
| asked | Type (Flight / Standby / Ground), Date, Report, Last In (never a debrief: the company's minutes are added), Sectors, Flight Time (estimated until typed), In Place Of (a duty ahead, whose day it takes unless a day was chosen) |
| clock | ONE for the form, SGT or UTC, kept on the device (`ooo:legality-clock`; first the display's); entries hold INSTANTS, and each time says what it is in the other clock, with its day where that differs |
| start | where the duty before it ended, in that clock (a layover), else SGT |
| after the first check | it answers every change at once ("and if I report at seven?") |
| another turn when you're back | sectors less than eight hours on the ground from a rostered duty are ONE duty with it (`runOn`, the calculator's own `mergeAdjacentDutyPeriods`): its first report, all the sectors against their lower maximum, "One Duty With TR536–537 · Sectors 4". It was read as a duty of its own: always "Rest before it 0:00", legal or not, and the FDP never said (27 Dec 2026). Added, it equals the FDP page's: 3,060 random cases, the verdict the same in every one |
| while a duty runs late | read off the duty as it is RUNNING (`dutiesAsRun`, the FDP page's `withRunningDuties` blocks), not its schedule; not where an IN is only missing |

`analyseDaysOff` gives the length of the whole stretch ("9 days on in a row" —
it said 8 of any), its `runs`, each finding's `excess`, and a second finding
where a 28-day caution (6–7 days off) becomes a violation, which the caution
used to hide.

## Add to Roster (from the Legality Check, 25 Dec 2026)

The owner: "which one would you like … do all three". A duty said yes to on the
phone was typed again as a duty or two flights. **Add to Roster** under the
answer (`AddToRosterPanel`; pure half `lib/utils/roster/accepted-duty.ts`, the
writes and their undo `lib/utils/add-to-roster.ts`):

| | Rule |
|---|---|
| standby, ground | one roster entry on its UTC date. The code is the company's own for those HOURS, off the roster held (`usualCode`: 06:00–18:00 is SBYC, 23:59 counts as midnight), else SBY / what the pilot types |
| a flight duty | a scheduled flight per sector, as this pilot logs one (`newFlightOn`, `lib/utils/new-flight.ts` — the logbook's Add starts there too). It leaves from where the duty before ended; every sector from where the last arrives; the return is numbered off the outbound (`returnNumber`) until typed |
| times | the first OUT and last IN are crewing's; what is between is spread evenly and SAID to be "A first guess". **Look Up Times** (on the tap only) writes the published ones, "Usual time" where that day is not out yet. With only the PLACE known the same button is **Find Flights**: the pilot's airline's flights there that leave inside the duty ("TR424 1450"), and one tap numbers the way out and back and brings the times of both (`withFlight`). A report the first OUT does not imply is kept as `reportTime` |
| the check | read again on the times as they stand in the form, its answer under them and "Not Legal" at the top. It never refuses: the pilot decides |
| in place of | the duty swapped out goes to the Bin in the same step, back on Undo; one flown, signed or locked meanwhile writes nothing |
| the next roster | brings the same standby under its own code: the report's copy takes the place of the one put on by hand — same kind, same date, overlapping hours (`isSameDutyByHand`, in `bulkUpsertScheduleEntries`) — never beside it, counted twice |

## Leave onto a rostered day, a change of captain, a calendar month (25 Dec 2026)

Walked on the owner's roster to 1 Jan 27. Sick, childcare and urgent leave are
over thirty days of it, and the leave went on BESIDE the duty: the Flight Deck
went on counting down to it, its hours stayed in the limits, and each sector was
binned by itself.

| | Rule |
|---|---|
| New Duty | the company's codes for the type as capsules, most used first (`knownCodes`, off the roster held): nobody remembers whether sick is PSL or CSL. One tap writes code, description and, for a standby, its window. "0600L" is 22:00Z the day before: the day chosen stays the day AT HOME (`utcDateFor`), and Start / End say theirs under them ("0600 SGT · Tue, 29 Dec") |
| Leave, Day Off | **Take Off the Roster** (`lib/utils/roster/stand-down.ts`): the duties that REPORT on those home days, each with its switch, on. A trip is one thing, out and back; one that only lands on the day is not its duty; never one begun, signed or locked. Binned as the leave is saved, back on Undo |
| Aircraft, PIC, SIC picked for one sector | the duty's others still on what it replaced are offered under the row, "TR425, TR434 have Wong Seng Loong · **Change Too**" (`sector-picks.ts`, `AlsoSectorsNote`; Undo). Later ones, or earlier ones not flown; the memory of the pick is the session's, nothing stored |
| Summary › period | this month and last, this year and last, by name ("Dec 26", "2026"), beside the rolling windows: a payslip and a form go by the calendar (`calendar-period.ts`, by UTC date). A month chosen stays that month once the next begins |
| Summary › Logbook Years | each year's sectors and block; its months open under it, and a month becomes the period. Not the hours from before this logbook: they have no dates. In the shared text too |
| Logbook as PDF | a part by year, by name: "This Year" was an empty book on 1 January |

## A late duty and the one after it, a call-out, an older report (25 Dec 2026)

Walked on the owner's roster with TR520 (14 Jan 27) three hours late: legal on
its FDP, and TR248 the next morning no longer was. Nothing said so.

| | Rule |
|---|---|
| the rest after | `restToNext` (`duty-timeline.ts`): the duty's last IN, as now expected, against the NEXT report. A delay costs twice: the rest starts later, and past ten hours on duty its minimum grows (para 3(1)(c)). The Flight Deck's duty says "Next rest 1:25 short" (after an FDP past its maximum, before one that is only close); its card has **Rest After** (with when the next duty becomes legal) while on duty, and **IN for Legal Rest**, the latest, once it is short or within the hour. Not where the next duty is over 48 hours on, nor while an IN is missing |
| read everywhere | a later duty chosen on the timeline shows its rest as the running duty leaves it (`period` in `flight-dashboard.tsx`); `withRunningDuties` judges the next rest AGAIN (`restWhenReleased`), where it only moved the bar |
| when a leg lands | `expectedIn` (`flight-day.ts`): the IN, else the OUT and the flying (`flying-time.ts`; the PLANNED BLOCK where that is not known), else the schedule. A leg gone later than its whole block (three hours late, SIN–CGK) was read against its scheduled IN, now before its OUT, so "arrived" the next day: a 23:55 flight on both timelines, and a rest of 24 hours asked for |
| the legs after it | `withRunningDuties` moves them by what each leg hands on, and the end of the duty with them, as `estimateDutyIn` does; nothing off a diverted leg, nothing past a leg whose IN is only missing |
| the phone rings on standby | **Called Out** on the standby's card opens the Legality Check (`/fdp?selected=legal-check`) on TODAY, a report two hours on; Back is the Flight Deck. The standby is not "In Place Of": it stays and is cut at the report (para 6(6)) |
| an older report after a command | a sector that lists this pilot as the FO is not logged PIC because they are a captain now (`isSelfFO` in the executor) |

## Company Rules (Settings, 24 Dec 2026)

The owner, on report and debrief: "I'd prefer it not be fixed … it can change
anytime or between companies" (`components/settings/company-rules-section.tsx`).

| | Rule |
|---|---|
| Report / Debrief | `lib/utils/roster/duty-times.ts`: minutes before the scheduled OUT and after the last IN, `duty_minutesBeforeOut` / `duty_minutesAfterIn`, then DATED changes (`duty_changes`: `{from, report, debrief}`, one field). `checkTimesOf(settings)` → `(date) => {report, debrief}`, by the flights' date: a new company's times never work last month's duties out again. "Add a Change" starts from today with the times in force |
| read by | `runFDPPipeline(…, timesOn)` → `createDutyPeriodsFromFlights` / `buildPlannedDuties`: report, debrief, FDP start, Table A entry, rest. Each `DutyPeriod` carries what it was built with (`preFlightMin` / `postFlightMin`) and every later reader takes it from there (the timeline, a duty running late, the FDP bar, a live landing's debrief). Also the standby activation, the Legality Check, the report-totals check and the flight form's muted Report. Components use `useCheckTimes()` — ONE function per settings object, which the FDP cache is keyed on |
| the regulation | under para 7(2)'s 60, or 90 for both, it is SAID in amber (`underRegulation`), never refused. A stated `FlightLog.reportTime` still comes first |
| Engine warm-up (27 Dec 2026) | `lib/briefing/warm-up.ts`, off the company manual's After Start page the owner sent ("make it editable, in case anything changes"): off over `duty_warmUpAfterMin` (2:00), "Idle or near idle at least 5 min before high power. Taxi at idle counts."; an A320ceo, always, "Last engine started at least 2 min before take-off (centre tank pumps test)." Both are REMARKS (`duty_warmUpRemark`, `duty_warmUpCeoRemark`, schema 14), edited where they are read — the brief's Aircraft card — or here; cleared, the manual's words again. The page puts no type on the five minutes, the owner takes it to be the neo's: **For** (`duty_warmUpFor`) is All A320 Family until they say neo Only. Another type has its own manual: only its time off is said. Within 15 minutes of the line it is "close to 2:00" with the remark |

## The month ahead (25 Dec 2026)

A new roster is read for the month before any one duty, and the import said only
what it had written. **Rest of December / January Roster** on Import & Export
(`lib/utils/roster/month-ahead.ts`, pure; `components/import/month-ahead.tsx`):
flying, days off with leave and standbys, layovers, early reports (0400–0659 at
home), overnight duties (through 0200–0459), first time to a place and with a
crew member, the closest limit and its day (`limitPeaks`, as the deck's), a document's last valid day, and
what is wrong with it. Months are HOME's, by the report. What is wrong is
`rosterFindings` (`roster-findings.ts`), the ONE list the FDP page draws too;
a row goes there.

## Where a duty ends, names, and half-empty screens (25 Dec 2026)

Random rosters through the real pipeline (800 months, five phone time zones) and
random reports through the real parser (11,202 sectors in three clocks). The
reports came back exact and nothing depended on the phone's zone. What was wrong:

| | Rule |
|---|---|
| one duty or two | `DUTY_BREAK_MINUTES` (`fdp-calculator.ts`): eight hours on the ground between sectors ends a duty, as `dutyFlights`, Share Roster and Add to Roster have it. It was TEN hours debrief to report, the minimum rest, so a rest a delay had cut to 9:30, or the commander to 8:00 (para 3(2)), was never a rest: the two duties read as one of twenty hours and more, and past a day its end wrapped onto the day before. Never a day long. The owner's history has nothing between 3 and 14 hours, so no past duty moved |
| when a flight gets in | `expectedInMs` (`flight-day.ts`): IN, else OUT and the flying, else the schedule. Next Leg's date, the roster sent home, leave over a trip and how long the engines were off read the SCHEDULED IN of a leg gone late |
| a place | `placeName` (`lib/airports/place-name.ts`): the database's city is the town the field stands in — Xianyang, Duong Dong, Angeles City, "Denpasar-Bali Island". Under the codes on the Flight Deck, in Share Roster and the month ahead; searched in the logbook too. An AIRPORT is still named by the database's `name` |
| a tablet | `useOpenBeside`: a list page opens on the row most likely wanted (the document soonest gone, the latest flight, the type most flown, the favourite or most recent aeroplane, airport, captain) as the logbook and Notes do; half the screen said "Select a …". Import & Export is two columns from 56rem |
| Aircraft | a row says "Flown 8× · 23 Dec 26" where it said WTC:M, WTG:D and L2J; its page leads with Flown by You, the register entry last; no rail for one letter |
| Currencies | a document in date is unlit (dark cockpit): ten green shields stood round the amber one |
| dark greys | `--muted-foreground` clears 4.5:1 on a control too; a selected row's second line is `text-foreground/80` |
| Legality Check | its clock follows the display's until one is chosen, read as it stands: at mount, from a cold start, the settings had not loaded and it asked in UTC |

## The whole logbook, replayed (25 Dec 2026)

All 378 entries, the roster, 105 crew and 21 briefings put into the app, and
the duty status run at 2,242 moments of nineteen months as they stood at the
time: phase, sector, FDP maximum and rest clock right at every one, and the
Summary, Experience and the CSV agreeing to the minute. What was wrong:

| Was | Is |
|---|---|
| a Backup day (BKUP) STILL TO COME counted as a day off | not counted on until midnight at home has passed into it (`heldDatesOf`, `days-off.ts`, carried on the pipeline's result as `heldDates`); an "Available Day", "a working day with nothing planned", never was duty. What a Backup IS: "Backup is a free day" below |
| a day off dated by the middle of its 34 hours: off the 1st for a landing at 0010 on it, where the roster has the 2nd | `DayOff.date`, the day free from midnight to midnight at home. December 2026 and January 2027 match the roster date for date |
| Days Off said the one AFTER the next duty: "Off 29 Nov" on the 20th, with the 21st and 22nd off | `daysOffAt`'s `coming`: the next RUN from the pointer, "21 – 22 Nov", "until 26 Dec" once in it |
| after landing, "Complete · 29 Jul" over "Next duty in 35:20" | the state is the duty shown: Off Duty before it. On a held date, **Backup Day** |
| TR135, 0055 to 0820 at home, carried no fatigue word: para 4 reads the take-off and landing alone | "Night" / "Through the night" (`isOvernight`, the month ahead's own rule) |
| the roster sent home said "Fri, 1 Jan · Nothing rostered" of the morning they land at 0215 | "Home from 0215" |
| a frequency kept with no waypoint was put at the next boundary into its FIR (WSJC's 133.8, written first, at EGOLO beside 134.9), or under Not on This Plan; "WSJC (SG)" matched nothing; editing EGOLO took 133.8 with it | `frequencyPlan`: by the ORDER it was written in, its FIR by its four letters (`firOf`), a row of its own where no waypoint is named, the arrival's own last. `withFrequency` takes off only what the row showed |

### The roster page is gone — its duties are logbook cards

See "The roster IS the logbook, with its duties on". The sticky month over a
day-by-day agenda (`RosterAgenda`) is retired; what it said survives on the
cards: a day off or leave reads "all day" (the report's 00:00–23:59 window was
two clocks for nothing), an activated standby says when it was called out, a
past sector with no times reads "not logged".

### The roster holds NON-FLIGHT duties only

`userDb.scheduleEntries` was never removed — the table, the store, the roster
page and its MongoDB sync were all intact. What was missing was a writer (all
imports go to the logbook) and, before that, a parser stage: `schedule-parser`
offered every non-flight row to `tryExtractSimDuty` and dropped whatever was
not a simulator, so **standby had never been extracted at all**.

**Duties are hand-editable.** `components/roster/duty-detail-panel.tsx` adds and
edits one, in the DETAIL panel — beside the month on a tablet, the full-screen
overlay on a phone — the way a flight opens in the logbook (owner's request,
Oct 2026: the roster is `hasDetailPanel: true` now). The card is
swipe-to-delete. The form holds a DRAFT over the live entry (`useDraft`), so a
sync write cannot clobber an edit in progress and every field the pilot has not
touched follows the record. Selecting, adding and the phone's `__new__`
sentinel follow the crew page's pattern.
Deleting is a **soft** delete into Recently Deleted, like everything else the
pilot can delete — the old hard-delete rule held while these were import
bookkeeping the next report regenerates, and stopped holding the moment the
pilot could author them.

It now holds standby / ground / leave / off — and nothing else. **Flights stay
logbook-only.** The old roster was a parallel record of flights that had to be
reconciled against the logbook, and that reconciliation is what made it heavy;
a standby has no logbook counterpart, so there is nothing to reconcile.
`classifyGroundDuty` maps the company's codes, `ParsedGroundDuty` carries the
window in UTC (converting can move the DATE — 06:00 SGT is 22:00 the previous
day), and the executor writes them through the existing sync-aware
`bulkUpsertScheduleEntries`, keyed on date + dutyCode so a re-import updates
rather than duplicates.

## Things to avoid

- Do not put the duty or currency form back in a sheet over the page — a selected duty or currency opens in the DETAIL panel (`DutyDetailPanel` / `CurrencyDetailPanel` on `DetailFormPanel`), beside its list on a tablet and as the overlay on a phone, like a flight or a crew member; a sheet covered the very list it was chosen from. And keep their forms a DRAFT over the live record (`useDraft`), never a copy seeded once — a copy goes stale at the next pull and saving it reverts another device's edit
- Do not put flights back into `scheduleEntries`. The roster holds NON-FLIGHT duties only — standby, ground, leave, off — precisely because they have no logbook counterpart and so nothing to reconcile. A parallel record of flights needing reconciliation against the logbook is what made the old roster heavy. And do not add standby as a `FlightLog.entryType` instead: it puts non-flight rows in the legal flight record and breaks the fixed-height card the virtualised list depends on
- Do not store a duty period as one record or edit a run day by day — the roster keeps one entry per day (imports, re-import matching, derived ids and para 5 all depend on it), and a run is edited as a PERIOD through `planDutyPeriod`, with its days listed for a one-day change
- Do not change the engine warm-up remarks' standard words but from the manual's page, or narrow them to the neo unasked (the page does not)
- Do not offer a regulation the FDP calculator does not apply whole — its tables, rest and definitions are CAAS's; a set of hour limits is not a regulation
- Do not record a diversion by overwriting the arrival alone, or give a diverted leg's delay to the leg after it — `diversion` keeps where it was going, and its schedule was to somewhere else
- Do not give a diversion's extra sector an allowance of its own — it counts like any other against the ordinary maximum (the owner's ruling), and the schedule's wording on a diversion has not been read, so do not quote it
- Do not give a simulator day an FDP, a flight tile or "Off Duty" while it runs — it is chosen like a standby, with its sessions
- Do not write a guessed sector time without saying it is one, look a flight up unasked, or let Add to Roster refuse a duty that is not legal — it says so, the pilot decides
- Do not take the commander's discretion off the FDP or the rest it covers, let it cover more than 3:00 / 2:00 or a duty still to be flown, or draw a covered duty red — amber, the figures as they are (`isCovered`)
- Do not count a ground duty with times as zero, or give it an FDP — it is duty in full (`groundDutyPeriods`); and do not leave one beside a flight it runs into as a duty of its own, or the gap reads as a rest too short (`joinGroundDuties`)
- Do not delete a flight that was cancelled after the report to record it — the duty goes with it; `cancelFlights` keeps the hours as a `CNX` ground duty
- Do not read sectors that run on from a duty as a duty of their own in the Legality Check, or ask it on the roster's schedule while a duty runs late (`runOn`, `dutiesAsRun`)
- Do not answer "legal" from the changed day alone — read the whole roster the change leaves (`checkLegality`), days off and para 4 included; and do not report a problem the roster already had as the change's
- Do not ask a pilot for a debrief, or for a time in a clock the form does not name — Report and Last In, SGT or UTC for the whole form, the other clock under each
- Do not put leave or a day off on the roster beside the duty it is instead of — say what is rostered then and take it off with it (`dutiesOnDays`), by the day at HOME, never silently
- Do not work out a roster's findings anywhere but `rosterFindings`
- Do not treat a Backup day as a standby anywhere — no standby colour, hours, activation or "On standby"; it is a free day (`dutyType: "backup"`), read through `asRostered`. And do not call a roster illegal because of one: a caution, "if Backup is used"
