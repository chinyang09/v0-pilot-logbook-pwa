---
paths:
  - "lib/utils/roster/fdp-*.ts"
  - "lib/utils/roster/regulation-definitions.ts"
  - "lib/utils/roster/standby*.ts"
  - "lib/utils/roster/days-off.ts"
  - "lib/utils/roster/legality-check.ts"
  - "lib/utils/roster/__tests__/fdp-*"
  - "hooks/data/use-fdp-data.ts"
  - "lib/utils/roster/rolling-*.ts"
---

# The Fifth and First Schedules as code: FDP, rest, standby, circadian, acclimatisation

## FDP / roster legality — audited against the regulation (14 Aug 2026)

The source is the **Air Navigation (121 — Commercial Air Transport by Large
Aeroplanes) Regulations**: the **FIFTH SCHEDULE (Regulation 178)** for the
limits, and the **FIRST SCHEDULE (Regulation 2)** for the words those limits
are written in. Everything below was checked cell by cell against those
documents.

**`lib/utils/roster/__tests__/fdp-tables.test.ts` transcribes the schedule's
own figures**, not the implementation's — it is the check ON the tables rather
than a copy of them. `rest-period.test.ts` does the same for paragraph 3,
`regulation-definitions.test.ts` for the First Schedule and
`circadian-rest.test.ts` for paragraph 4. If a table ever needs to change,
change the test from the regulation first.

### The FIRST SCHEDULE definitions are code, not assumptions

`lib/utils/roster/regulation-definitions.ts` holds them. They are not helper
utilities — they are the vocabulary the Fifth Schedule is written in, and every
one of them used to be an assumption scattered through the calculator. Three of
those assumptions were **wrong**, all in the permissive direction:

| Term | What the code assumed | What the schedule says |
|---|---|---|
| local night | a fixed 22:00–06:00 SGT band | an 8-hour period falling between **2200 and 0800** local |
| rest start | 30 minutes after gate-in | **one hour after the crew member is free of all duties** |
| acclimated | within 2 hours of home base | **3 consecutive local nights free of duty in a time zone** |

- **"When am I legal" is a SEARCH, not a lookup.** Para 3(1)(a)/(b) are
  conditions on the rest period AS PROVIDED, and whether it includes a local
  night grows as the crew member waits. `calculateRestUntilLegal` therefore
  takes the earlier of two ends: wait for the local night to complete and 10
  hours suffices, or don't and it is 12. Testing for a night ONCE over a
  hypothetical 10-hour rest and falling to 12 when that failed missed every
  case in between — rest starting in the evening reaches its eighth hour inside
  the 2200–0800 window around the eleventh hour of rest, and 3(1)(a) then asks
  for 10. Reported by the owner: 06:26 shown where 06:00 was legal.
  `earliestLocalNightCompletion` is the forward half of `containsLocalNight`.
- **A local night is any 8 contiguous hours inside a TEN-hour window.** Rest
  running 00:30 → 08:30 is a full local night and used to read as none, taking
  the requirement from 10 hours to 12. In the other direction, ANY overlap used
  to count, so rest that merely clipped 22:00 claimed 3(1)(a)'s 10 hours when
  3(1)(b)'s 12 applied. And it is read in **SINGAPORE time, wherever the rest
  is taken** (`LOCAL_NIGHT_ZONE_MINUTES`) — the owner's ruling, Nov 2026. It
  was the zone the previous duty arrived in, which on a layover moved the
  window by the zone difference. Acclimatisation's "3 local nights in a time
  zone" is a different question and is still read in that zone.
- **A duty period ends when the crew member is free of ALL duties.** Para 7(2)
  puts 90 minutes of checks around the flying with at least 60 before it, so at
  least 30 minutes of post-flight checks are still duty — and the rest period
  then commences an hour after THAT. The old model ended the duty at gate-in
  and let 30 minutes stand for both, over-counting rest by an hour.
- **Acclimatisation is a STATE built from history, not a property of the
  airport a duty starts at.** `applyAcclimatisation` walks the whole timeline,
  and each duty's FDP table is re-derived against the zone the crew member was
  acclimated to **as at that duty's report time** — so landing somewhere cannot
  retroactively justify its own table. A pilot who night-stops once in London
  is not acclimated to London (Table B); one who has been there a week is
  (Table A). It runs between `mergeDutyPeriods` and `calculateAllRestPeriods`,
  because the rest calculation reads the corrected figures.

### ONE derivation of the FDP maximum — `deriveMaxFDP`

Every stage goes through it: both duty-period producers, the overnight merge,
the acclimatisation pass, and the two hypothetical-duty builders. It exists
because the maximum used to be recomputed at each of those from whatever inputs
that stage happened to have, and they disagreed.

**A duty period carries TWO report times and they do different jobs.**

| | Field | Job |
|---|---|---|
| when the duty BEGAN | `reportTime` | `dutyMinutes`, the elapsed clock, the duty window |
| what Table A is ENTERED on | `fdpStartLocal` | para 14(1)'s "local time of start", in the DEPARTURE station's clock |

They differ whenever reporting slips, and para 10(a) is explicit about it:

> where the delay is less than 4 hours, the maximum permitted flight duty
> period is based on the **original** reporting time but the flight duty period
> **starts at the actual** reporting time

The reported bug was exactly this. TR566/567 on 12 Dec: scheduled out 14:50Z =
22:50 local, so report 21:50 local — Table A's **1500–2159** band, two sectors,
**12¼ hours**. The aircraft pushed back 23 minutes late, putting the ACTUAL
report at 22:13 local. The producer got it right; `applyAcclimatisation` then
re-derived the lookup from `reportTime`, landed in **2200–0559**, and reported a
maximum of **10:15** — below the 10:57 actually flown, so the pilot was shown an
exceedance they had not committed. `mergeAdjacentDutyPeriods` had the same
defect.

`deriveMaxFDP(dp, { acclimatedOffset })` takes the acclimatised zone as its ONLY
override, because that is the only thing a later stage knows that the producer
did not. Everything else — the band, the sectors, the sector lengths, the crew
complement — is read off the duty period. A duty carrying no `fdpStartLocal`
falls back to `reportTime`, which is the old behaviour and is wrong only for a
delayed report.

The report time also has to be moved into the **departure station's** clock: by the
departure's offset, since everything stored is UTC.

### TWO report times, and paragraph 10

`reportTime` is when the duty BEGAN. `fdpStartLocal` is what Table A is ENTERED
on. They are different questions and para 10 is explicit about it:

> (a) where the delay is less than 4 hours, the maximum permitted flight duty
> period is based on the **original** reporting time but the flight duty period
> **starts at the actual** reporting time;
> (b) where the delay is 4 hours or more, the maximum … is based on the
> **actual** reporting time but the flight duty period **starts 4 hours after**
> the original reporting time

**The report defaults to the ROSTERED time** — `scheduledOut − PRE_FLIGHT_CHECK_MIN`
— not to `actualOut − 1h`, which is what it used to be. Deriving it from the
actual gate-out is right only when the company moved the report by exactly the
pushback delay; in the ordinary case of a late aircraft under a crew who
reported on time it slid the duty's start forward with the delay and made the
duty look SHORTER than it was. On the owner's TR566/567 duty that hid 23
minutes (10:57 against 11:20 on duty); a three-hour technical delay hides three
hours, and the panel then offers FDP remaining that does not exist.

`FlightLog.reportTime` records an actual report when the company moved it —
told to stay at the place of rest because the inbound is late. Precedence:

1. an explicit `flight.reportTime` on any sector of the duty,
2. `scheduledOut − 1h`,
3. `actualOut − 1h` (a hand-entered flight with no schedule).

A report moved PAST the schedule before anything has flown (told at home: 0850
instead of 0550) is that day's, and the legs go an hour after it
(`reportMinutesOf`, `outAfterReportMs` in `flight-day.ts`, read by `pushedOn`,
`estimateDutyIn` and Share Roster). It was read as the evening before, a duty of
over a day, and the Flight Deck lost the first leg, "before" its own duty. The
schedule stays: the maximum is on the original report (10(a)). A report EARLIER
than the usual minutes is the original one and enters the table; one on a later
sector, after the duty's first OUT, is not the duty's (27 Dec 2026).

Under 10(b) the FDP window opens BEFORE the crew member reports, so part of it
is already spent when they walk in. `DutyPeriod.fdpElapsedAtReport` carries
that, and `ActiveDuty` therefore has TWO clocks: `elapsedMinutes` (the crew duty
period, from report) and `fdpElapsedMinutes` (the FDP). They are equal on every
ordinary duty and only para 10(b) separates them.

### Standby (paragraph 6)

**Standby is a DUTY period but not a FLIGHT duty period.** Paragraph 14's tables
never applied to it, so it carries `maxFdpMinutes: 0` and must never reach an
FDP gauge or an FDP exceedance check — read against a maximum of 0, a 12-hour
standby is a 12-hour exceedance of a limit that does not exist. Its own cap is
para 6(2)(a): **18 hours** for a flight crew member.

| | Field | Rule |
|---|---|---|
| what it really was | `dutyMinutes` | drives para 3 rest and the 18h cap |
| what reaches the limits | `countedDutyMinutes` | para 6(7) — **20%** of home standby |

`calculateRollingStats` sums `countedDutyMinutes ?? dutyMinutes`, so every
ordinary duty counts in full and only standby is discounted. Airport standby
counts **zero** separately, because para 6(3) folds it into the rest period or
the following FDP instead.

**A home standby is REST — called out or not.** The rest period runs straight
through it: it takes no rest requirement of its own and does not become the duty
the next one is measured against, so a flight after a standby rests from the
last duty actually flown. `isRestingStandby` is the test; `calculateAllRestPeriods`
and `calculateRestUntilLegal` are the two places that skip it. The 20% is
unaffected — "did you rest" and "how many hours have you worked" are different
questions and the schedule answers them in different paragraphs. A CALLED-OUT
standby is skipped too: it ends the moment the duty begins (6(6)), and treated as
the duty to rest from it put the gap between activation and report — less the
hour, so −1:00 — as the rest before the flight it became, and every called-out
standby read "rest short".

> **The OWNER'S RULING (Nov 2026), against the literal text.** The First
> Schedule's "duty" includes standby and a rest period is "free of all duties",
> so read literally a standby interrupts rest and a 12-hour one demands 12 hours
> after it under 3(1)(c). Both readings were put to the owner; the operator's
> practice is the one kept. It is the PERMISSIVE direction — written down, not
> assumed. For days off (para 5) a standby IS a duty: a day on standby is not a
> day "free of all duties".

**Para 6(6) — activation.** A standby that is called out ceases at the moment of
activation, so `truncateActivatedStandby` cuts it back to the following duty's
report before the 20% is taken. Left whole, those hours are counted twice: once
at 20% as standby and again in full as the duty they turned into.

Two callers need "was this called out": the FDP pipeline works in duty periods,
the roster page has schedule entries and flights. Both go through
`findActivationMinute` — `standby-activation.ts` is the roster's half — so the
rule cannot drift into two. It reads the ROSTERED report, so a pushback delay
does not move the activation and credit duty hours as standby.

**`mergeDutyPeriods` competes only on KIND.** It prefers the logbook for a date
and marks that date consumed, which is right for a schedule FLIGHT duty — an
alternative record of the same duty — and wrong for a standby, which is a
different duty that happens to share the day. And the day it shares with a
flight is exactly the day it was ACTIVATED on, so the one standby whose hours
needed accounting for was the one being dropped, and `truncateActivatedStandby`
never saw the pair.

**The dashboard gives standby its own band** (`DutyStatus.standby`), and RENDERS
it. Left in the flight-duty search it becomes the ACTIVE duty carrying
`maxFdpMinutes: 0`, so the panel reads as a flight duty whose limit failed to
compute — a dash where a pilot expects a number, on a duty paragraph 14 says
nothing about. But reading it as OFF DUTY is the worse error in the other
direction: the crew member is committed and contactable. The band gauges the
standby's own window, the rest clock keeps running beneath it (an un-called
standby is rest), and the annunciator says "On standby to HH:MM" rather than
"Nothing required".

`standbyKind()` is a code→`home`/`airport` lookup that currently returns `home`
for everything, which is what this operator rosters. It is a lookup rather than
a constant so the day airport standby appears it is a table entry, not a
rewrite.

Rest before a standby needs no special code: once the standby is a
`DutyPeriod` in the merged timeline, `calculateAllRestPeriods` checks it like
any other. That was the whole reason for tracking it.

### Paragraph 4 — duties around the window of circadian low

Three First Schedule terms, all defined in **acclimated time**:

| | Definition |
|---|---|
| early start | a SCHEDULED departure commencing 0500–0659 |
| late finish | a SCHEDULED arrival ending 0100–0159 |
| window of circadian low | a TAKE-OFF or LANDING in 0200–0459 |

The last one is defined *in relation to a take-off or landing* — not to a duty
period and not to the cruise. A sector airborne at 2310 and landing at 0650 is
over the window for its whole middle and touches neither end of it.

A duty encompassing any of the three is **disruptive**, and para 4 asks for a
rest period of **24 hours inclusive of a local night** in two places: 4(1)(a)
before the first FDP of a SERIES, and 4(2) before the next disruptive FDP once
two consecutive ones are complete. Inside a series, 4(1)(b) hands every rest to
paragraph 3.

**A series runs between DAYS OFF** (the owner's reading, Nov 2026, replacing
"one disruptive duty is a series"): it begins after a rest of 34 hours
inclusive of a local night — a day off, para 5(1) — so 4(1)(a)'s 24 hours is
met by construction and an early start after an ordinary duty mid-block is
paragraph 3's. Read the other way, every disruptive duty after an ordinary one
asked for 24 hours where the operator's legal roster gave 15–18 — the "24
hours every now and then". The text supports either reading ("a series of
flight duty periods that encompass …"); this one is the operator's practice.
**Tested against the owner's 18 months of rosters (May 2025 – Nov 2026, 154
FDPs, 47 disruptive) with no failure**, on scheduled and on actual times; the
older readings each failed rostered rests. Two of those rosters decide it:
17 Feb 2026 (disruptive, 118h off, disruptive, 15h, disruptive) is legal only
because the day off ends the series; 27 Nov 2026 (two disruptive, two
ordinary on short rests, then 25:30 before a disruptive one) is the owed 24
hours given past the ordinary duties. Both are pinned in
`circadian-rest.test.ts`.

- **The classification happens in `applyAcclimatisation`, not at construction.**
  The duty period producers store the raw instants (`departureMs`, `arrivalMs`,
  `takeoffLandingMs`); only the whole timeline knows what clock to read them in.
- **4(2) is a STATE carried until the next day off** (`CircadianState`,
  `stepCircadian`, in `calculateAllRestPeriods` and `calculateRestUntilLegal`),
  because neither duty in a pair can see it. Two consecutive disruptive FDPs
  make the 24 hours OWED, and from then on EVERY disruptive FDP needs 24 hours
  inclusive of a local night before it until a day off (`isDayOffRest`, 34h
  with a local night) ends the series. An ordinary FDP breaks the RUN but does
  not discharge it ("prior to … the next FDP that encompasses" one), and
  neither does a 24-hour rest short of a day off. Non-FDP duties neither
  extend the run nor break it.
- **Early start and late finish read the SCHEDULE, never the actual times.**
  The definitions say "scheduled departure" / "scheduled arrival", so a delay
  cannot make one — an arrival planned for 0030 that blocks in at 0115 is not
  a late finish. They read the actual times, so every delayed late-night
  arrival became a late finish and para 4 asked for 24 hours — the owner's
  "24 hours every now and then" (Nov 2026). A flight with no schedule recorded
  (hand-entered) is judged on what it did. The window of circadian low reads
  the take-off and landing that HAPPENED. Each sequence wraps its own day, so
  an actual time is never read against a scheduled one.
- **Where a flight records no wheels time, the gate time and a usual taxi from
  it BOTH count** (`wheelsInstants`: OUT and OUT + 15, IN − 6 and IN) — every
  planned sector and older logbook rows carry out/in only, and a BLANK time
  (`""`, the canonical default) counts as none (`||`, not `??`). By the gate alone
  TR135, off blocks 0155 local, "never touched" the window it takes off in at
  0210. On the owner's 193 flown duties the plan now misses 1 that did touch it,
  where it missed 7, and no rest changed from legal to not (27 Dec 2026).

### Verified correct

| | Source |
|---|---|
| Table A, all 32 cells | para 14(1)(a) |
| Table B, all 6 cells | para 14(1)(b) |
| Table C, all 20 cells | para 14(1A) |
| Long-sector count-as values | para 14(2) |
| Duty 90h/14d, 180h/28d — the FLIGHT crew figures | para 12(1) |
| Flight 100h/28d, 1000h/12mo | Reg 107 |
| 60 min pre-flight, 90 min pre+post | para 7(2) |
| Rest 10h / 12h / round-up / 24h and the ordering | para 3(1) |

Note para 12(2) gives CABIN crew 100h/14d and 200h/28d. The app is a FLIGHT
crew logbook and `DEFAULT_FTL_LIMITS` carries the flight-crew figures — do not
"correct" them to the cabin numbers.

### Known gaps — these need the OWNER's input, not a guess

- **Airport standby is written but inert.** Every code maps to `home`, which is
  what this operator rosters. Para 6(3) — airport standby is part of the rest
  period with adequate facilities and part of the following FDP without — is
  implemented as far as "counts zero separately"; the FDP-absorption half needs
  a real case to model against.
- **What the October report could NOT show** (checked for the ground-duty
  ruling): it carries two training days and no classroom course, so whether
  the company's Duty Hours count a course like LET3 is inferred from the
  training days. A re-import of a month with one (Feb 2026) says so by itself
  (`checkReportTotals`); whether it is one of their "Training Days" is unknown
  and is not counted as one.
- **Para 5(6)** (a disrupted flight may cut the ensuing day off by 4 hours if
  made up) is not modelled — whether a disruption was unforeseen is not in
  the record. Para 5(1)(b)'s "time taken to reach the accommodation" likewise.
- **Imports cannot mark positioning** — neither report seen so far flags it.
- **Para 13 / 3(2), the commander's discretion**, is recorded (see The
  Commander's Discretion). Its 3:00 and 2:00 are off the schedule text the
  owner supplied; the statute site refuses automated reads (24 Dec 2026), so
  what the paragraph asks to be REPORTED, and by when, is not quoted anywhere.
- **Para 4's "series" runs between days off** (owner's reading, Nov 2026,
  tested against 18 months of rosters — it replaced "one duty is a series"):
  see Paragraph 4 above. 4(1)(a) is then met by the day off that begins a
  series; only 4(2) can fail. The rosters could not tell whether a 24-hour rest
  short of a day off should end a series too; the stricter answer (it does not)
  is the one kept.
- **Acclimatisation is only as good as the roster's COVERAGE.**
  `acclimatisedOffsetMinutes` now walks the real duty history rather than
  assuming home base, but it reads a gap between two known duties as "free of
  duty" — so a period the app simply has no data for looks like three nights
  somewhere. With a complete roster loaded it is exact; with a partial one it
  can move a duty to Table A, which raises the maximum. It cannot be fixed
  without knowing where roster coverage begins and ends.
- **A rest period away from base may be over-reported.** The First Schedule's
  rest definition takes the SHORTER of "one hour after free of all duties" and
  "on reaching the designated accommodation". The app has no idea when a crew
  member reached their hotel, so it models the first limb only.

### Audited against the full text (Nov 2026) — what changed

The owner supplied the Fifth Schedule and the First Schedule in full; every
clause was read against the code and `fifth-schedule-scenarios.test.ts` now
walks them as worked scenarios through the REAL pipeline (flight rows in;
duty periods, maxima, rests and days off out). The tables were already exact.
What was wrong or missing:

| Clause | Was | Is |
|---|---|---|
| FDP definition — "the last flight on which he or she is a crew member" | the FDP closed at the last arrival of ANY kind, so positioning home after the flying was charged against the maximum | closes at the last OPERATED on-blocks; the positioning is duty |
| para 2(1)(b) — positioning "immediately precedes a flight" | across a date boundary it stayed a separate duty (merge only joined like kinds), so its rest to the flight read short | `mergeAdjacentDutyPeriods` joins positioning and simulator duties INTO a flight duty |
| para 8 — positioning only | given the one-sector FDP maximum | `dutyKind: "positioning"`, a duty period with no maximum |
| para 9 — simulator | counted as a sector, given a pre-flight hour, and a session alone was an FDP with a one-sector maximum | not a sector; its window is the detail itself; ahead of flying it opens the FDP (9(2)); alone it is `dutyKind: "training"`, a duty counted in full, no maximum; on the timeline it is hatched and adds no flight time (`TimelineSector.simulator`) |
| para 4 — "consecutive flight duty periods" | a simulator or called-out standby between two early starts broke the run | non-FDPs neither extend nor end it (`isFlightDutyPeriod`) |
| para 6(6) + the standby ruling | a called-out standby was the duty the flight rested from → rest −1:00 | skipped like an un-called one |
| "acclimated" — 3 consecutive local nights free of duty | only nights inside ONE duty-free gap counted, so three London nights with day duties between never acclimated | the run of nights is carried across duties (`stepNights`); a night with a duty in it, or one in another zone, restarts it |
| para 5 — days off | not computed | `days-off.ts`, below |

**Para 5 is read off the timeline's own blocks** (`analyseDaysOff`), so the
warning and the picture cannot disagree. A day off is 34 hours free of all
duties with a local night, from an hour after the duty; each next one 24 hours
with a local night (`daysOffIn`). Checked: 5(4)(a) more than 7 SGT dates
worked between days off; 5(4)(b) fewer than 2 days off in any 14 SGT days;
5(4)(c) fewer than 8 in any 28 — under 6 a violation, 6–7 a CAUTION unless the
4 weeks before or after make the shortfall good; 5(5) back from 7 days or more
away (the last sector's airport off home base, `DEFAULT_HOME_BASE`) without 82
hours and 3 local nights before the next FDP. **Days off are found only
BETWEEN known duties**, and windows are judged only inside the span the duties
cover — missing data reads as free time, so it can only ever produce a day off,
never a violation. Standby is a duty here; local nights are SGT. The FDP page
lists findings from four weeks back in the same list as the forecast breaches
(tap → pointer), and a rest's detail counts the days off it holds.

### Rolling windows are whole UTC DAYS (settled 31 Oct 2026)

**One closest limit** (Jan 2027): `limitPeaks` / `tightestOn`, for the deck,
the month ahead and the Legality Check. `delay-margin.ts` and the pipeline's
forecast still count by report date, as here.

`calculateRollingStats` and the timeline's index take the window as the
`days` UTC dates ending on the as-of instant's UTC date — the clock a duty's
`date` is keyed on. They compared each duty's LOCAL midnight against UTC-built
as-of instants, so in Singapore every 14/28/365-day window on the FDP chart
and in the Legality Check lost its oldest day (a duty 13 days back fell out of
the 14-day total), and west of UTC the forecast's local as-of gained one.
`rolling-windows.test.ts` runs them under six zones (`process.env.TZ`).

**An exceeded FDP is read through `isDutyExceedingLimits`** everywhere, and the
FDP through `fdpMinutesOf` (report → last on-blocks, plus para 10(b)'s spent
part). Its only other limit is a standby's 18 hours: it also read a "13-hour
single duty" (`maxSingleDutyHours`), which no paragraph contains — Table A
allows a 14-hour FDP —, so a legal long duty was drawn red on the timeline and
"over by" a negative figure (removed Dec 2026).

**Two standbys are one duty only where they overlap or meet**
(`mergeAdjacentDutyPeriods`): merged like flight duties under ten hours apart,
17 Jun 26's two read as one of 28 hours, with a 14-hour FDP maximum and only the
first one's 20% counted.

## Things to avoid

- Do not change a figure in `fdp-tables.ts` without changing `fdp-tables.test.ts` FROM THE REGULATION first — that test transcribes the Fifth Schedule's own numbers, so it is the check ON the tables rather than a copy of them. Same for `rest-period.test.ts` and paragraph 3
- Do not answer "when am I legal" with a single rest-rule lookup — para 3(1)(a)/(b) turn on whether the rest period AS PROVIDED includes a local night, and that grows as the crew member waits. `calculateRestUntilLegal` takes the earlier of "wait for the night, then 10 hours" and "don't, so 12"; a one-shot test at the 10-hour mark reported 12 hours for rest that was legal at 11½ (06:26 shown where 06:00 was legal)
- Do not present a standby as OFF DUTY. It is not a flight duty period and must never reach an FDP gauge, but the crew member is committed and contactable — the panel gauges the standby's own window with the rest clock running beneath it, and the annunciator names it
- Do not treat the rest sub-rules of para 3(1) as alternatives — they are joined by "and", so every applicable one must be met and the requirement is the LARGEST of them. As an if/else chain an 11-hour duty resting without a local night asked for 11 hours instead of 12. The same rule holds in `calculateRestUntilLegal`, which had the chain long after `calculateRestPeriod` lost it — that one is the countdown a pilot reads off the dashboard
- Do not reintroduce a definition the FIRST SCHEDULE already gives. `lib/utils/roster/regulation-definitions.ts` is the vocabulary the Fifth Schedule is written in, and the three terms that were assumed were all assumed WRONG: a local night is any 8 contiguous hours in the **2200–0800** window (not a fixed 22:00–06:00 band, and not any overlap with one), a rest period commences **one hour after free of all duties** (not 30 minutes after gate-in), and "acclimated" is **3 consecutive local nights free of duty in a zone** (not proximity to home base)
- Do not read a rest's local night in the arrival zone — the owner's ruling is 2200–0800 SINGAPORE time wherever the rest is taken (`LOCAL_NIGHT_ZONE_MINUTES`). Acclimatisation's own local nights stay in the zone being counted
- Do not classify an early start or a late finish from ACTUAL times — the First Schedule says scheduled departure / scheduled arrival, and a delayed arrival read as a late finish made para 4 ask for 24 hours
- Do not end a duty period at gate-in. Para 7(2) requires 90 minutes of checks around the flying with at least 60 before it, so at least 30 minutes of post-flight checks are still DUTY — and the rest period commences an hour after that, not 30 minutes after the aeroplane parks
- Do not decide an FDP table from the departure airport's offset alone. `applyAcclimatisation` re-derives each duty against the zone the crew member was acclimated to **as at that duty's report time**, from the duties before it — reading the duty's own arrival zone would let landing somewhere instantly justify its own table. It must run between `mergeDutyPeriods` and `calculateAllRestPeriods`, because the rest calculation reads the corrected figures
- Do not classify a duty's circadian state where the duty period is BUILT — early start, late finish and the window of circadian low are all defined in ACCLIMATED time, and acclimatisation is a property of the whole timeline. The producers store the raw instants (`departureMs`/`arrivalMs`/`takeoffLandingMs`) and `applyAcclimatisation` does the classifying. Carry all three through `mergeAdjacentDutyPeriods` too, or a merged overnight — precisely the shape that lands in the window — is classified against half of itself
- Do not read the window of circadian low against a duty period or a cruise — it is defined "in relation to a **take-off or landing**", 0200–0459. A sector airborne at 2310 and landing at 0650 is over the window for its whole middle and touches neither end of it
- Do not track paragraph 4 inside `calculateRestPeriod` — 4(2) reacts to the two duties BEFORE the one whose rest is being measured, so neither duty in a pair can see it. `calculateAllRestPeriods` carries a `CircadianState` (`stepCircadian`): two consecutive disruptive FDPs make 24 hours OWED before every disruptive one until a DAY OFF (34h with a local night) ends the series; an ordinary FDP breaks the run but does NOT discharge it, and neither does a 24-hour rest. And do not ask 24 hours before a disruptive duty merely because the one before was ordinary — a series runs between days off (the owner's reading, tested against the owner's rosters), so that rest is paragraph 3's
- Do not treat a flight with no wheels times as never touching the window of circadian low — every PLANNED sector and older logbook rows carry out/in only, so the gate time and a usual taxi from it both stand in for them (`wheelsInstants`). Silence there is the permissive way to be wrong.
- Do not count only the LONGEST sector for the para 14(2) adjustment — the schedule says long sectorS. Two 8-hour sectors are 4 effective sectors under Table A, not 3, and under-counting raises the FDP maximum. Pass `sectorMinutes: number[]`, and carry `DutyPeriod.sectorMinutes` through `mergeAdjacentDutyPeriods` or a merged overnight silently loses the adjustment
- Do not apply the para 14(2) long-sector adjustment to an augmented crew or to Table C — it applies where the crew "only consists of 2 pilots", and an augmented crew's ceiling comes from para 15 instead
- Do not grant the augmented-crew extension without `inFlightRestFacilities === true` — para 15(3)(b) forbids any extension without rest facilities, and UNKNOWN must withhold it rather than assume in favour of a longer duty
- Do not swap `DEFAULT_FTL_LIMITS` for the cabin-crew figures. Para 12(1) gives FLIGHT crew 90h/14d and 180h/28d; 12(2) gives cabin crew 100h and 200h. This is a flight-crew logbook
- Do not derive a duty's report time from the ACTUAL gate-out. It defaults to the ROSTERED report (`scheduledOut − PRE_FLIGHT_CHECK_MIN`), because a late aircraft under a crew who reported on time is the ordinary case and does not move the report — deriving from the actual OUT slid the duty's start forward with the delay and made the duty look SHORTER than it was (23 minutes hidden on the owner's TR566 duty; three hours on a three-hour delay, with the panel then offering FDP that does not exist). `FlightLog.reportTime` is how a genuinely moved report is recorded
- Do not treat para 10(b) as a variation on 10(a). Under 10(b) the FDP window opens **4 hours after the ORIGINAL report**, which is EARLIER than the actual one — so part of the FDP is already spent when the crew member walks in. `DutyPeriod.fdpElapsedAtReport` carries that, and `ActiveDuty` keeps two clocks (`elapsedMinutes` for the crew duty period, `fdpElapsedMinutes` for the FDP) because only that branch separates them
- Do not give a standby an FDP maximum, and do not let one reach an FDP exceedance check — it is a DUTY period but not a FLIGHT duty period, so paragraph 14's tables never applied to it. `maxFdpMinutes: 0` read as a limit makes every standby a full-length exceedance. Its cap is para 6(2)(a)'s 18 hours. `applyAcclimatisation` skips it (a lookup on 0 sectors would hand it the one-sector figure) and `mergeAdjacentDutyPeriods` will not merge it with a flight duty
- Do not treat a home standby as a duty to rest FROM, called out or not — by the owner's ruling it is rest, and the rest period runs straight through it. `isRestingStandby` is the test and `calculateAllRestPeriods` / `calculateRestUntilLegal` are the two places that skip it. Treated as the duty to rest from, a CALLED-OUT one gave the flight it became a rest of −1:00. It still contributes its 20%, and for days off (para 5) it is a duty
- Do not count a simulator session as a sector, give it para 7's pre-flight hour, or give a session-only duty an FDP maximum (para 9) — and do not let a positioning-only duty have one, or let positioning after the last flight extend the FDP. Read "is this an FDP" through `isFlightDutyPeriod`
- Do not count "3 consecutive local nights" inside one duty-free gap only — the run carries across duties in the same zone (`stepNights`)
- Do not evaluate a para 5 window outside the span the known duties cover, or count a day off anywhere but between two known duties — missing data must never produce a violation
- Do not let `mergeDutyPeriods` consume a date for a NON-FLIGHT duty. Only a schedule flight duty is an alternative record of a logbook duty; a standby is a different duty that happens to share the day — and the day it shares with a flight is the day it was ACTIVATED on, so consuming the date dropped the one standby whose hours needed accounting for and hid the pair from `truncateActivatedStandby`
- Do not answer "was this standby called out" in two places — `findActivationMinute` is the rule, with `truncateActivatedStandby` (duty periods) and `standbyActivation` (schedule entries + flights, for the roster page) as its two callers. And read the ROSTERED report when finding it, or a pushback delay moves the activation later and credits duty hours as standby
- Do not count a standby's full length toward the 90h/180h limits — para 6(7) counts **20%** of home standby, and para 6(3) folds AIRPORT standby into the rest period or the following FDP so it contributes nothing separately. `countedDutyMinutes` carries the discount and `calculateRollingStats` reads `countedDutyMinutes ?? dutyMinutes`, so every ordinary duty is untouched
- Do not leave an activated standby at its rostered length (para 6(6)) — `truncateActivatedStandby` cuts it back to the following duty's report before the 20% is taken, or the called-out hours are counted twice: once as standby and again in full as the duty they became
- Do not clamp a duty's report to midnight of its flights' date — a 00:30Z departure reports at 23:30Z the DAY BEFORE. Put the duty on the date it was reported for (`dutyDate` in `createDutyPeriodFromFlightGroup`), so every reader building an instant from `date` + `reportTime` gets the right one; keep its id on the flights' date
- Do not compute an FDP maximum anywhere but `deriveMaxFDP` — it is the ONE derivation, and every stage (both producers, the overnight merge, the acclimatisation pass, the hypothetical-duty builders) goes through it. Four sites recomputing it from whatever inputs each had is what put 10:15 on a duty the schedule allows 12:15 for
- Do not enter Table A on `reportTime`. That is when the duty STARTED; the table is entered on `fdpStartLocal`, which is the **original** (scheduled) reporting time in the DEPARTURE station's clock. Para 10(a) is explicit — a delay under 4 hours keeps the maximum on the original report while the FDP starts at the actual one — and a 23-minute pushback on a 2150 report crosses into the 2200–0559 band and takes an hour and a half off the maximum, which then reads as an exceedance the pilot never committed
- Do not HARDCODE an FDP maximum, ever. Under CAAS Reg 14 it moves with report time, sectors, crew complement, acclimatisation and the long-sector adjustment; `DutyPeriod.maxFdpMinutes` already holds the figure `calculateMaxFDP` computed for THAT duty, and `fdpTableUsed` is printed beside it so it can be checked. A duty with no computed maximum shows a dash, not a default — a default is a number somebody might fly to
- Do not key the FDP pipeline's cache on a count and a max timestamp — key it on the input arrays themselves (`computeFDPResult`); a timestamp the edit does not raise is a stale result
- Do not let a part-flown duty end at its first arrival in the pipeline — `completePartFlownDuties` gives it the plan's shape before rest, para 4 and para 5 see it, and the pipeline runs only through `runFDPPipeline` (one function, tested as the app runs it). And do not end an active duty at its planned end while a sector is still off blocks
- Do not treat the FDP pipeline's duty periods as the whole plan. `computeFDPResult` filters to `isFlownFlight`, so a sector sitting in the logbook as `scheduledOut`/`scheduledIn` contributes nothing — on a part-flown day with no roster imported there is no plan anywhere, and the panel reads "Roster Clear" and counts down rest between sectors. `buildPlannedDuties` rebuilds the day from the flight rows with scheduled fallbacks; it is for duty shape and FDP only, never cumulative limits
- Do not match a forecast breach to a limit row by exact string — `forecastExceedances` appends the regulation ("28-day flight (Reg 107a)") where `calculateCapacity` does not. The match is by PREFIX; exact binds every breach to no row and drops the warning silently
- Do not write 60 or 30 minutes (or `PRE_FLIGHT_CHECK_MIN` / `POST_FLIGHT_CHECK_MIN`) into a duty calculation — `checkTimesOf` by the duty's date, or the `DutyPeriod`'s own `preFlightMin` / `postFlightMin`; the constants are the regulation's minimum and the default. And do not apply a company change to duties before its date
- Do not compute something per DAY by filtering every duty period — the day-by-day timeline this was learnt on (removed with the old Quick Check) took ~40s at a 4× throttle on a long logbook. The same goes for `deriveDutyStatus` (`indexWindows`) and `applyAcclimatisation` (`acclimatisedOffsetsAtEachDuty`): a whole-timeline pass must be one pass, and each keeps the per-item definition as its test oracle
- Do not place a stated report on the clock by hand (`> out ? − a day`) — `reportMinutesOf`; and do not write a report time on an extra sector (`sectorFields`' `runsOn`)
- Do not read a rostered sector's length off its `blockTime`: it is "00:00" until flown, and para 14(2) then missed a long one
- Do not add a limit no paragraph contains (a "13-hour single duty"), and do not merge two standbys across the hours between them
- Do not move a rest (a late duty, an estimate) without judging it again — `restWhenReleased`; its minimum depends on how long the duty before it ran
- Do not take the minimum rest as the line between two duties — `DUTY_BREAK_MINUTES`; a rest too short has to exist to be said
- Do not date a day off by an instant of it, or in UTC — `DayOff.date`; and do not call `analyseDaysOff` without the pipeline's `heldDates`, or a Backup day is a day off again
