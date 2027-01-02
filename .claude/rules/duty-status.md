---
paths:
  - "lib/utils/dashboard/pilot-status.ts"
  - "lib/utils/dashboard/duty-status.ts"
  - "lib/utils/dashboard/legality.ts"
  - "lib/utils/dashboard/currency-*.ts"
  - "lib/utils/dashboard-aggregate.ts"
  - "components/dashboard/flight/instruments.tsx"
  - "app/?app?/currencies/**"
  - "components/roster/currency*.tsx"
  - "hooks/data/use-pilot-status.ts"
---

# The pilot's status: duty phase, requirements, the verdict

### The legal page is ONE CONTINUOUS SURFACE

Not a stack of cards. Six glass cards with their own borders, radii and 12px
margins spend roughly 120px of a phone's height on separation alone, which is
the difference between this fitting and not. Sections are hairline `divide-y`
rules inside one surface — what an EFB page does, and why it can be dense
without being noisy.

Measured, with zero page scroll and zero internal overflow: **390×844 phone,
360×780 phone, and a 1180 desktop.** The surface is `max-h-full`, NOT `h-full` —
stretching it makes the one `flex-1` section absorb every spare pixel, which
left ~200px of empty grid under the last requirement on a tall phone.

The timeline redesign that replaced the ring gauge is **strictly shorter** than
what was measured (duty band ~152px → ~146px; the annunciator lost 2px of
padding), so the fit holds by construction. Any change that ADDS a row to the
duty band has to be re-measured on a 360×780 phone before it lands.

Four bands, in the order a pilot asks. There was a fifth — a header strip
carrying the date, a live clock and the phase word — and it is gone: a pilot has
a watch, and the annunciator below already carries the state.

```
⚠ CAUTION                                               ← master annunciator
  Rest short by 3:00                                    ← what to DO (the imperative)
  Tightest T/O 90d · 8d left                            ← the governing constraint (or "Also …")
OFF DUTY                            Last WSSS-VVNB-WSSS ← the duty band's eyebrow
  ▬▬▬▬▬▬▬▬▬▬▬▬▬▮░░░░░░▓▓▓▓▓                            ← ONE picture, a scale in TIME
  09:26          9:24            21:50                    (▮ = report, ▓ = rest still owed)
  REST FROM 16 AUG  SHORT 3:00   REPORT 17 AUG
  Next duty · FDP 10:35 of 12:15
  ●━━━━●━━━━○   WSSS   VVNB   WSSS                      ← the chain: this duty, or the next
CURRENCY                                                ← days that EXPIRE, urgent first
  ┌ ⚠ 8d ──────────┐ ┌ ✓ 118d ────────┐                  a GRID: figure over caption,
  │ T/O + LDG 90D  │ │ MEDICAL        │                  tinted only when flagged
  │ ▓▓▓▓▓▓░░░░░░   │ │                │
  └────────────────┘ └────────────────┘
LIMITS                                                  ← hours that REFILL, paired
  Duty  14d [▓▓▓ 74 ░░] 90h   28d [▓▓ 121 ░░] 180h
```

### The FDP maximum is NEVER hardcoded

This is the one number on that screen where a wrong answer could put someone
over a limit. Under CAAS Reg 14 (Fifth Schedule) the maximum daily FDP moves
with report time, sector count, crew complement, acclimatisation and the
long-sector adjustment — a fixed "13:00" is wrong for most duties.

`DutyPeriod` **already carries** `maxFdpMinutes` and the `fdpTableUsed` that
produced it, computed by `calculateMaxFDP` when the duty period was built.
`duty-status.ts` READS that number; it does not invent one, and the panel prints
the table beside it so the figure can be checked rather than trusted. A duty
carrying no computed maximum shows a dash and "No FDP limit computed" — a
default is a number somebody might fly to.

**There is deliberately no 7-day duty figure.** CAAS imposes 14-day and 28-day
duty caps (Reg 12) and 28-day/12-month flight caps (Reg 107). Printing a 7-day
limit the regulation does not contain is worse than printing none.

### Adaptive: the panel changes with the duty phase

`deriveDutyStatus` classifies `off` / `on_duty` / `post_duty` from the duty
periods' absolute UTC windows (with the past-midnight wrap), and the duty band
answers a different question in each:

| Phase | Leads with |
|---|---|
| `on_duty` | elapsed, FDP remaining against this duty's max, the meter |
| `post_duty` (≤3h after debrief) | the duty just flown, and time to next report |
| `off` | not on duty, and time to next report |

When two windows contain the instant, the LATER-starting one wins (a merged
overnight and a sector inside it; the pilot is in the inner one).

### A PART-FLOWN duty is still a duty — read the plan, not just the record

This is the subtlest thing on the page and it was wrong. `mergeDutyPeriods`
prefers the LOGBOOK for any date that is not in the future, which is right for
the rolling and cumulative calculations — flown hours are the truth. It is wrong
for "am I still on duty": mid-duty the logbook holds only the sectors already
flown, so a two-sector day with sector one in the book produced a duty that
"ended" on arrival, and the panel fell straight through to a rest countdown
while the pilot was in the cruise on sector two. A four-sector day did it three
times.

So `deriveDutyStatus` takes the PLAN alongside the merged duty periods, and
where a plan duty overlaps a logbook duty and runs LATER, the duty is still in
progress. There are TWO sources of a plan and a pilot may have either or both:

| Source | Where it comes from |
|---|---|
| `FDPResult.scheduleDutyPeriods` | a roster import (`scheduleEntries`) |
| `FDPResult.plannedDutyPeriods` | **the flight rows themselves** (`buildPlannedDuties`) |

The second one is the load-bearing case and it was missed first time round.
`computeFDPResult` filters to `isFlownFlight` before building duty periods — so
unflown placeholders cannot inflate the cumulative totals, which is right — but
that also means a sector sitting in the logbook as `scheduledOut`/`scheduledIn`
with no OOOI contributes NOTHING. On a two-sector day with sector one flown and
no roster imported, there was no plan anywhere: the panel read "Roster Clear"
and counted down rest between sectors. `buildPlannedDuties` rebuilds the day
from the flight rows with each sector falling back to its scheduled times, and
it is used for duty shape and FDP only, never for cumulative limits.

The effective duty then takes:

| From the PLAN | From the RECORD |
|---|---|
| debrief, `sectorCount`, `route` | `flightMinutes` (what has actually been flown) |
| `maxFdpMinutes`, `fdpTableUsed` | `flightIds` (which legs are on blocks) |

The maximum comes from the plan because **Reg 14 sets the FDP maximum by the
sectors PLANNED, not the sectors flown so far** — a one-sector logbook duty
carries a one-sector maximum, and flying to that number would be flying to the
wrong limit. The sector chain comes from the plan for the same reason: it is
what makes a four-sector day show four legs with one complete, instead of one
leg and a finished duty.

A plan duty with NO logbook counterpart at all is also picked up, which is
every duty's first hour — the pilot has reported and nothing has landed yet.

**The duties AHEAD join the pipeline from the flight rows**
(`upcomingPlannedDuties`): every planned duty none of whose sectors has flown
and whose planned END is still to come — or, past it, that is still RUNNING
(reported, and before `runningUntilMs` — the next duty's report, else a day
past its plan, `lib/utils/roster/running-duty.ts`: a delayed sector, or a
scheduled IN corrected to an earlier time, made the duty vanish half an hour
after the planned end, and then, bounded at the FDP maximum + 3 hours, jump
to the next duty with nothing logged — the owner's reports, Nov 2026) — marked `isFuture` — a duty already
reported for with nothing logged yet is one of them (every duty's first
hours: with the REPORT as the cut-off, the FDP page dropped the duty in
progress and read "Rest · Next Duty 24 Nov" beside a dashboard reading ON
DUTY). Rostered flights are
scheduled LOGBOOK rows (`scheduleEntries` holds non-flight duties only), and
the pipeline builds duties from flown flights, so nothing past today reached
it: the FDP page read "Next · None scheduled" over a week of rostered
sectors, and the forecast, the chart's projection and para 4's look-ahead saw
no duty ahead. Future duties never reach the cumulative limits (those read
`!isFuture`). A date an older import put a schedule FLIGHT duty on keeps that
one.

**A PART-flown duty takes its plan in the pipeline itself**
(`completePartFlownDuties`). It was left to the dashboard's own plan — so on
the FDP page, the Legality Check and para 5, the duty ended at the first arrival:
the owner's WSSS–WBKK–WSSS on 7 Nov 26, between the sectors, drew one leg,
started a rest at BKI with a one-sector FDP maximum (13:00 for 12:15), and with
the next duty a week away read "18h at base after 9 days away" — a para 5(5)
violation on a turnaround. The record's duty takes the plan's shape (report,
debrief, sectors, route, maximum, flight ids — the timeline draws the rest as
scheduled) and keeps the record's flight minutes.

**The pipeline is ONE pure function, `runFDPPipeline`**
(`lib/utils/roster/fdp-pipeline.ts`): flights + roster + `nowMs` in, the whole
`FDPResult` out. `useFDPData` only caches it. It lived inside the hook and the
scenario suites assembled their own copy, which is how the part-flown gap got
past them; `fdp-pipeline.test.ts` runs the real one on the owner's day.

### The FDP ends at the last ON-BLOCKS, not at the debrief

A duty period runs to being free of all duties, so its window carries para
7(2)'s 30 minutes of post-flight checks. The FDP does not. Keying the panel off
the duty window left it reading "Sector 2 of 2 · 2:58 FDP left" for half an
hour after the aeroplane was parked and both sectors logged.

`fdpEndOf` closes the active window at the last arrival once EVERY sector of
the duty is on blocks. Until then the duty is still running however far past
its planned debrief it goes — an unlogged sector is not a finished one, which
is what keeps a delayed duty from falling out of the panel early. That was
written here long before the code did it: `fdpEndOf` returned the PLANNED end,
so a late last leg still airborne read "Duty complete · Rest until …". It now
runs to now — the CLOCK never ends it (the owner, Nov 2026: "it should not
assume unless logged by user or gate in can be derived from fr24"; capped at
the FDP maximum + 3 hours it jumped to the next duty with the flight still
unlogged). Only the IN, a landing a live source reported (`useLiveLandings`,
merged into `flightArrivals`), the next duty's report or a day past the plan
(`runningUntilMs`) end it.

### What the duty band says, and what it does not

The band is ONE INSTRUMENT reading a different scale per phase — eyebrow,
timeline, three captions, footnote, chain — not four layouts. `DutyBand` decides
the whole thing once into a `view` object; the JSX below it is flat.

| Phase | The question | The bar runs from … to | Caret |
|---|---|---|---|
| on duty | how much FDP is left | FDP window open → its Reg 14 maximum | — |
| off duty, duty ahead | will the rest reach the report | rest commenced → the later of legal / report | the REPORT |
| off duty, nothing ahead | when may I go again | rest commenced → legal | — |
| standby | how long am I committed for | window start → window end | — |

| | eyebrow (right) | the three captions | footnote | chain |
|---|---|---|---|---|
| on duty | `Table A · Max 12:15` | reported / flight / **FDP left** | — | THIS duty |
| off duty | `Last WSSS-VVNB` | rest from + date / **rest, min** / report + date | next duty's FDP of max | the NEXT duty |
| standby | activated or not | from / **left** / until | the rest clock, still running | the next duty |

**The second row is the one that needed a picture.** The off-duty question is a
COMPARISON between two instants on one axis — when the rest becomes legal and
when the next duty reports — and a ring has nowhere to put the second one. On a
line they are two marks, and a report landing inside the rest still owed is a
red band you see before reading a word. That is why the ring is gone.

**The gauges' hero number went with them.** `DutyGauge`/`RestGauge` printed the
rest countdown inside the ring while the annunciator printed it as the hero and
the lines printed "N to go" — three copies. The annunciator owns the one hero
line now, and it is `nextAction.headline`, which is the CONTEXTUAL form ("Rest
short by 3:00", "Rest until 04:36") rather than a bare countdown. Do not put a
raw countdown back in the annunciator.

Three readouts were removed earlier for the same reason and stay removed:

- **Elapsed** — a bare figure with no denominator, next to an FDP line that
  carries `of 12:15` and a bar drawing the same ratio.
- **"N to go"** beside "Legal from" — see above.
- **The last duty's LENGTH.** How long yesterday ran says nothing about whether
  today is legal. Its ROUTE is worth a glance (the eyebrow) and its END TIME is
  (the first caption); its duration is not.

**`RAMP.info` is not on the status ramp, deliberately.** A standby window
filling up is a magnitude, not a verdict — amber there would teach the reader
that the colour means the same thing as on a requirement cell, where it means
whether they can legally fly. `idle` is "there is no limit to draw".

**Next FDP** is what the next duty ASKS of you — its FLIGHT duty period, report
to last on-blocks, against its own Reg 14 maximum. Measured to the DEBRIEF it
would carry para 7(2)'s 30 minutes of post-flight checks and overstate the very
figure the maximum is compared against, so `DutyPeriod.fdpEndTime` records the
last on-blocks and `plannedFdpMinutes` is measured to it.

**A rest's minimum is said as its RULE — "10:00 + night", "12:00" — never as
the span to the instant it is met** (`restMinimumText`, from
`earliestLegalRestEnd`'s `minimumMinutes` / `withNight`). They differ whenever
the wait is for the local night: rest from 10:04Z needs 10 hours AND a night,
which is not in until 06:00 SGT (22:00Z), so the span is 11:56. Printed as
"Min 11:56" the owner read it as the rule taking 4 minutes off 12 hours (18 Nov
26). The dashboard's duty band and card, and the FDP page's state row, rest
labels and details all say the rule; Legal From says when.

**Rest is worked BACKWARDS from the next duty.** "Legal from 04:36" on its own
says little: what a rest period has to be depends on the duty AHEAD as much as
the one behind — para 4 asks for 24 hours inclusive of a local night before a
duty that touches the window of circadian low, and 3(1)(c)/(d) scale it with the
duty just flown. So the comparison shown is the rest AVAILABLE before that duty
against what THAT duty needs. "Legal from" survives only for the case with no
next duty, where there is nothing to work backwards from.

**A Zulu clock shown BESIDE the pilot's own, or read off a Zulu document**
(the timelines' second clock, a NOTAM's validity) goes through
`formatZulu`: 24-hour with its Z whatever the 12-hour setting. `formatInstant`
in 12-hour form carries no Z, so "07:38 PM | 11:38 AM" read as two local
times (Dec 2026 audit).

**Every point in time goes through `formatInstant`** (`lib/utils/tz-format.ts`),
which joins the display settings that govern a clock: `useZuluTime`,
`timeFormat` and `clockSeparator`. The page cannot disagree with the rest of the
app about what time it is — **including the annunciator**, whose headlines name
clocks ("Rest until 04:36", "Report 21:50", "On standby to 18:00"). Those are
built in `pilot-status.ts`, which is PURE, so the formatter is **injected**:
`buildPilotStatus({ formatClock })`, wired by `usePilotStatus(recency, now,
display)`. It used to build its own `Intl.DateTimeFormat` in device-local
24-hour with a colon, so a Zulu-configured pilot read one convention in the hero
line and another two lines below it.

**Nothing is shown to the second.** The tick aligns to the minute boundary and
holds there — a 1Hz clock re-rendered the whole panel sixty times for every
change a reader could see, and seconds on a rest clock with hours to run are
motion for its own sake.

**A STANDBY gets the off-duty card, not its own.** It is a duty, so it must
never read as off duty — but the question it raises is the same one off duty
raises, "am I legal and for what", so it keeps the rest clock running beneath
it as the band's footnote. Its own window IS what the bar draws — the standby is
the thing in progress — but on `RAMP.info` rather than the status ramp, because
how full a standby window is says nothing about whether the pilot is legal.

### Annunciator, governing constraint, next action

`pilot-status.ts` joins the standing requirements with the duty phase. Three
states on the ECAM vocabulary the reader already has — `CURRENT` / `CAUTION` /
`ACTION REQUIRED`, each with its own icon, never colour alone. An `unknown`
requirement is a caution, not a fourth colour. **An exceeded FDP outranks every
standing requirement** — it is the only thing on the page happening right now
rather than being true today. Outstanding REST also raises an otherwise-clear
pilot to CAUTION: rest lives in the duty state, so it is not one of the
requirements the verdict is drawn from and the annunciator has to fold it in.
Not while ON DUTY: the rest clock then counts the rest owed AFTER the duty in
progress, nothing to act on yet, and it used to lead the panel mid-duty ("Rest
until 20:05Z" over a duty with a sector still to fly).

The state also tints the surface (`TONE.glow`) — a soft wash bled into the top
of the panel, so it takes on the mood of its own state before a word is read.

- **The governing constraint, not a count.** "12 / 12 current" is noise: a pilot
  does not need telling about the eleven that are fine. When something is
  flagged this is the most pressing flagged requirement; when nothing is, it is
  **the nearest EXPIRY**. It must NOT fall back to the fullest rolling limit —
  that was the first version's rule and it reported "Flight 1y 604 / 1000h",
  41% used with roughly six months of headroom, as the tightest constraint on an
  otherwise clear pilot. A limit REFILLS; a currency EXPIRES. That is why only
  `currency` requirements carry `daysUntil`.
- **The second line never repeats the headline** (`PilotStatus.also`). When
  the headline IS the governing requirement's remedy ("3 takeoffs required"),
  "Tightest 90-Day Recency 0/3" under it and a cell reading 0/3 below was one
  fact three times — while a second problem (an expired document) showed only
  as a cell to be found. The line then reads "Also DG expired — renew · +1
  More", most pressing first; with one problem it names the requirement
  without its figure; "Tightest …" is for a headline about something else
  (rest, the duty, a clear pilot).
- **The next action states the REMEDY, not the reading** — "2 landings
  required", not "landings 1 / 3". Phrased in `legality.ts` where the shortfall
  is actually in hand (`Requirement.action`). Triage order: something wrong with
  the duty in progress → rest → the binding requirement → the next report →
  nothing required.

### An EMPTY logbook is not a lapsed pilot

With nothing logged, 0 / 3 recency raised ACTION REQUIRED on the very first
screen a new user saw. Recency is not ASSESSED then (`logbookEmpty` in
`buildLegalityModel` leaves the cell out), and a clear verdict becomes the
NEUTRAL `getting_started` state — "NO FLIGHTS YET · Add your first flights" —
off the status ramp like an `unknown` cell, because nothing has passed either.
Anything that can be judged still is: an expired document on a fresh install
is ACTION REQUIRED. `logbookEmpty` is only true once the flight read has
LANDED, or a pilot with thousands would see it flash while it loads.

### A FAILED read is not a clear one

The other half of that rule. When the FDP pipeline throws (`useFDPData`
returns `failed: true`) or the flight read errors, the panel used to see empty
duty periods and no flights and read **CURRENT** — the most dangerous wrong
answer on the page. `buildLegalityModel` takes `unavailable: ("duty" |
"logbook")[]` and adds an `unknown` requirement for each ("Duty limits
unavailable — check manually"), which the annunciator reads as CAUTION. A
logbook read that errored is also never `logbookEmpty`.

### Nothing on this page navigates by default

A cell opens its detail in the DETAIL panel (`RequirementDetailPanel`, as
`req:<id>`) — the owner's main / detail rule — beside the page on a tablet and
as the overlay on a phone. Either way the dashboard stays where it was: no
route change, nothing to navigate back to. The deep link lives INSIDE the
panel, a deliberate second step rather than the accidental result of a tap.
The detail used to unfold under the currency grid, inside the one surface that
has to fit a phone's height.

### CURRENCY and LIMITS are separate bands

They are two different kinds of thing and sorting them into one urgency-ordered
grid is what made the first version unreadable:

| Band | Question | Unit | Behaviour | Form |
|---|---|---|---|---|
| Currency | am I qualified and recent | DAYS | expires | a GRID of cells |
| Limits | how much have I used | HOURS | refills | a BAR per window |

They take the shape their content asks for. A currency is a name and a number
of days — one small fact, so a set of them reads as a grid at a glance. A limit
is a fraction of something, which is a bar. Forcing one form on both is what the
separation exists to avoid.

- **Recency is ONE requirement, not two.** Takeoffs and landings are two halves
  of one question, and as separate urgency-sorted cells they did not even end up
  beside each other. The cell answers with the binding half; expanding shows
  both counts and the lapse date.
- **A currency cell is a FIGURE over its CAPTION** — the duty band's `Scale`
  vocabulary, so the two bands read the same way instead of each inventing an
  arrangement. Two-up on a phone, three at 26rem, four at 44rem: this is the one
  `flexible` band, so every row it does not spend is headroom on a short phone
  (measured: ~92px against the old column of rows' ~104px, and far more legible).
- **Only a FLAGGED cell is tinted.** The ramp means met / close / not met, so
  tinting the met ones green too paints the whole band and leaves the one thing
  needing attention nothing to stand out against. The icon still carries the
  state — colour is never the only carrier.
- **Beside the page, the panel opens the cell that matters by itself.** On a
  tablet with nothing chosen, the legal page selects the most pressing
  currency cell (flagged first, else the nearest expiry) programmatically
  (`explicit: false`, as Settings does) — the panel said "Select a
  requirement" beside a page that already knew which one. A phone opens
  nothing by itself.
- **A requirement's "To Do" is a REMEDY or it is not shown**
  (`RequirementDetailPanel`): "SEP expires in 5d" under "Now 5d" over
  "Expires 15 Nov 26" was the figure three times. "DG expired — renew" and
  "2 landings required" stay.
- **ONE cell is open at a time, in the detail panel**, with a ring left on the
  cell it belongs to where the panel is beside it. The open requirement's ID is
  held (the selection), not the requirement, so the model rebuilding every
  minute refreshes the panel rather than closing it.
- **(The legal page's band.)** On the Flight Deck's limits tile the bars are TIGHTEST FIRST instead.
- **Limits are PAIRED by what they limit** — Duty over its 14d and 28d windows,
  then Flight over 28d and 1y. That is how the regulation is written and how a
  pilot holds it; four independent rows sorted by urgency scattered the pairs.
- **Hours LEFT are rounded DOWN** (`hoursLeft`, legality's "Remaining"): the
  tile read 452h where the card read 451h (it truncates); headroom is never
  overstated, and both now agree.
- **A limit with room in it is NEUTRAL** (`LIMIT_WITH_ROOM`). All four bars
  were status green, 3% used and 60% used alike — the met cells' rule broken
  one band down. A bar is grey until its state is caution (amber) or fail
  (red), and the icon arrives with the colour.
- **Rest is NOT a currency.** It is a property of the duty just flown, so it
  lives in the duty band (`DutyStatus.rest`). Among a column of expiry dates a
  live countdown read as a different kind of thing — because it is one.

### The duty band and the sector chain

The band shows the timeline and its three captions. The chain of stops it
used to carry (`SectorChain`) is GONE (removed Nov 2026, dead since the
Flight Deck's tiles): where the pilot is in a duty is the flights tile's day
bar and its leg pages. `deriveSectorLegs` survives as the active duty's
`legs`, which the flights tile reads when the logbook has none.

**The bar's tone is STATED by the caller, never derived from how full it is.** A
nearly full FDP bar is a warning; a nearly full REST bar is good news. Deriving
the colour from the fraction painted a fully-rested pilot amber.

**The rolling limits are NOT repeated in the duty band.** They were printed
there and again in the limits band — the duplication the rework removed.

### The live clock and hydration

Everything the 1Hz tick drives — the header clock, the rest countdown, the duty
figures — is marked `suppressHydrationWarning`, **on every text-bearing node,
because the attribute does not inherit.** The offset name is the one that
actually bites: Node's ICU renders `GMT` where the browser renders `GMT+0` for
the same zone, so it mismatches in production even when the clock value agrees.
The tick is gated on `usePageActive` — the dashboard is keep-alive, so an
ungated interval re-renders this panel every second for the rest of the session
while the user is somewhere else.

`usePilotStatus` buckets `now` to the MINUTE before rebuilding the model: the
model changes state on minute boundaries, so rebuilding it 60 times a minute
computes an identical answer 59 times, while the seconds are read straight off
the clock by the component.

## Things to avoid

- Do not let a standby into the dashboard's active-duty search — it would become the ACTIVE duty carrying `maxFdpMinutes: 0`, so the panel reads as a flight duty whose limit failed to compute. `DutyStatus.standby` is its own band
- Do not add a 7-day duty figure to the dashboard. CAAS imposes 14-day and 28-day duty caps (Reg 12) and 28-day/12-month flight caps (Reg 107); a 7-day limit is not in the regulation and printing one is worse than printing none
- Do not turn the legal page back into a stack of glass cards — six cards' borders, radii and margins cost ~120px of a phone's height, which is the difference between it fitting and not. One surface, hairline `divide-y` rules. And keep it `max-h-full`, not `h-full`: stretching makes the one `flex-1` section absorb every spare pixel and leaves a hole under the last requirement
- Do not fall back to the fullest rolling limit for the "tightest" constraint — a limit REFILLS, so 41% of a 12-month flight allowance is not tight, and reporting it named the least urgent thing on the page. With nothing flagged the answer is the nearest EXPIRY, which is why only `currency` requirements carry `daysUntil`
- Do not sort currencies and rolling limits into one grid. They are different kinds of thing (days that expire vs hours that refill) and mixing them is what made the panel unreadable at a glance — separate bands, and keep the limits PAIRED (Duty 14d/28d, then Flight 28d/1y) rather than four rows sorted by urgency
- Do not split 90-day recency back into separate takeoff and landing cells — they are two halves of one question, and urgency-sorted they did not even sit beside each other. One cell answers with the binding half; expanding shows both
- Do not turn the currency band back into a column of full-width rows, and do not give a currency cell a bar. A currency is a name and a number of DAYS — one small fact — so it is a figure over a caption in a grid read at a glance; a bar belongs to the limits band, where the number really is a fraction of something. And do not expand a cell IN PLACE: one cell opens at a time, in the detail panel, with a ring left on the cell it describes
- Do not tint the currency cells that are MET. The status ramp means met / close / not met, so tinting all of them paints the whole band and leaves the one flagged cell nothing to stand out against
- Do not put rest back in the currency band — it is a property of the duty just flown, not a standing qualification, and a live countdown among expiry dates reads as a different kind of thing. It lives in the duty band, and the annunciator has to fold it into the verdict itself since it is no longer one of the requirements
- Do not print the rolling limits in the duty band as well as the limits band — that was the duplication the rework removed. The duty band carries FDP and flight time for THIS duty only
- Do not derive the duty band's bar colour from how full it is — state the tone. A nearly-full FDP bar is a warning and a nearly-full REST bar is good news; deriving it painted a fully-rested pilot amber. And do not put a standby's window on the status ramp: how full it is is a magnitude, not a verdict (`RAMP.info`)
- Do not print a rest's span to legality as its minimum — "Min 11:56" read as a miscount; it is "10:00 + night" (`restMinimumText`), with Legal From saying when
- Do not put the duty band's ring back. The off-duty question is a COMPARISON of two instants on one axis — when the rest becomes legal, and when the next duty reports — and an arc has nowhere to put the second one. It is a timeline with the report as a CARET and the rest still owed as a red band, so a duty rostered inside the rest period is visible before a word is read
- Do not let the annunciator's second line repeat its headline — when the headline is the governing requirement's own remedy, the line is `status.also` (the NEXT flagged requirement, "+N More"), never "Tightest <the same requirement> <its figure>". And do not paint a limit bar green: a limit with room is neutral, colour arrives with caution or fail
- Do not print a bare rest countdown in the annunciator. The hero is `nextAction.headline`, which is the CONTEXTUAL form of the same fact ("Rest short by 3:00", "Rest until 04:36"); a raw countdown there, a copy inside the ring and an "N to go" line beside "Legal from" were three printings of one number
- Do not let `pilot-status.ts` format its own clocks — it is pure, so the formatter is INJECTED (`buildPilotStatus({ formatClock })`, wired by `usePilotStatus(recency, now, display)`). Its own `Intl.DateTimeFormat` was device-local 24-hour with a colon, so a Zulu-configured pilot read one convention in the hero line and another two lines below it
- Do not make the legal page's cells navigate on tap — they open their detail in the detail panel, with the dashboard still in place. The reader came to check a status, and a route change loses the screen they came for. The deep link belongs inside the panel
- Do not replace the sector chain with a list of recent flights — that list showed history, not THIS duty, and could not answer "where am I in a four-sector day". The chain comes from `deriveSectorLegs` off the duty's own route
- Do not read an in-progress duty from the logbook alone. `mergeDutyPeriods` prefers the logbook for today, and mid-duty the logbook holds only the sectors already flown — so a two-sector day with one sector logged reads as a duty that ended at lunchtime and the panel falls through to a rest countdown. Pass `scheduleDutyPeriods` into `deriveDutyStatus`; where the roster runs later, the duty is still on
- Do not show "legal from" as the whole answer when a next duty is known. What a rest period has to be depends on the duty AHEAD as much as the one behind (para 4's 24 hours before a duty touching the window of circadian low), so the useful comparison is the rest AVAILABLE before that duty against what THAT duty needs. "Legal from" is the fallback for when nothing is rostered
- Do not format a point in time on the legal page by hand — `formatInstant` joins `useZuluTime`, `timeFormat` and `clockSeparator`, and a page that formats its own clocks disagrees with the rest of the app about what time it is
- Do not tick this page at 1Hz. Nothing on it is shown to the second, so the clock aligns to the minute boundary and holds there; a per-second tick re-rendered the whole panel sixty times for every visible change. Keep the immediate catch-up in a timeout CALLBACK, not a synchronous effect write
- Do not print a figure the gauge already draws, or a countdown the annunciator already runs. "Elapsed" had no denominator beside an FDP line carrying one; "N to go" beside "Legal from" was the third copy of the same number. And the last duty's LENGTH says nothing about whether the next one is legal — its route does
- Do not give a standby its own card shape. It is a duty and must never read as off duty, but the question it raises is the off-duty question — am I legal, and for what — so it takes the same rest gauge and lines with its window added
- Do not format a clock on the legal page without `clockSeparator` — `formatClockDisplay` governs every point in time in the app and this page is not exempt. The view takes it as a prop so the presentational half stays free of the database
- Do not take the FDP maximum, sector count or route from the logbook half of a part-flown duty — Reg 14 sets the maximum by the sectors PLANNED, so a one-sector logbook duty carries a one-sector limit that nobody should fly to. Plan supplies the shape and the limit; the record supplies what has been flown
- Do not put a number inside a meter's fill without checking it fits — below `LABEL_FITS_INSIDE` it goes outside the fill instead. A figure clipped by its own bar is worse than no figure
- Do not print "12 / 12 currencies current" — a pilot does not need telling about the eleven that are fine. The panel names the TIGHTEST constraint, and falls back to the fullest rolling limit only when nothing is flagged
- Do not state a problem without its remedy on the legal page. The next-action line is the imperative ("2 landings required"), phrased in `legality.ts` where the shortfall is in hand — not the reading ("landings 1 / 3"), which the requirement cell already shows
- Do not let a FAILED duty computation or flight read reach the legality model as empty data — it reads CURRENT. Pass `unavailable` to `buildLegalityModel`, and never treat an errored read as `logbookEmpty`
- Do not alarm on an empty logbook — 0 / 3 recency there is an app that has not been told anything, not a pilot who lapsed. `logbookEmpty` drops the recency cell and turns a clear verdict into the neutral `getting_started`; it must never mask a real failure (an expired document still raises ACTION REQUIRED)
- Do not let a standing requirement outrank an exceeded FDP — that one is happening right now rather than being true today, and it is the only thing that overrides the legality verdict for the annunciator
- Do not group the legal page's requirements under headings — they are sorted most-pressing-first so the top-left cell is always the thing closest to stopping the pilot. Headings cost four rules and ~56px to impose an order nobody is reading for on a no-scroll page
- Do not put the period controls (calendar, period pills) on the legal page — they do nothing there, and the action bar is the one thing that can push a button under the centred nav pill
- Do not drop `suppressHydrationWarning` from the legal page's clock nodes, and do not assume it inherits — it applies only to the element it is on. Node's ICU renders `GMT` where the browser renders `GMT+0` for the same zone, so the offset mismatches in production even when the clock value agrees
- Do not rebuild the pilot-status model on every clock tick — `usePilotStatus` buckets `now` to the MINUTE, because the model changes state on minute boundaries and the seconds are read straight off the clock by the component
- Do not reduce the legal page's requirement grid to a banner, and do not compute its verdict any way but the WORST requirement — an average or a majority reads one expired medical as legal. The requirements are the content; the verdict is derived from them and they stay visible
- Do not answer recency with a current/not-current chip — it must carry the LAPSE DATE, and that is 90 days after the flight supplying the THIRD event, not the newest. Takeoffs and landings lapse independently and the EARLIER one wins (a sector flown as PM lands without taking off). The fortnight before it lapses is the only window in which a pilot can still do something about it
- Do not fail a document that is merely inside its warning window — expired FAILS, warning/critical CAUTION. That is the whole reason a currency carries two thresholds. Meter it against its own `warningDays`, never its full validity, or every document sits near empty for a year and the meter says nothing
- Do not paint a magnitude with the status ramp. Green/amber/red is RESERVED for requirement state (met / close / not met); role and type hours are quantities with no status. And never let a state be carried by colour alone
- Do not compute the whole period (`experienceOf`) to read one figure off it — the legal page needs only recency, which is `ninetyDayRecency`. And keep `usePilotStatus`'s duty and legality halves in separate memos: one memo rebuilt the duty model (a pass over every duty window) each time an input it never reads landed
- Do not turn the currencies page back into a card per currency or put filter chips over it — it is ONE grouped list (`CurrencyCard` is a row), "Needs Attention" then "Current", soonest first, and a pilot's ten documents fit one phone screen (measured: 0px overflow at 390×844 and 360×780). A card each was ~210px and five screens of scrolling to learn what runs out next. Thresholds, notes and the auto-update switch are settings OF a currency and live in its editor; past a year the figure is years ("7.9y"), not "2888d". The code under the name is shown only when it says something the name does not (`describesMoreThanCode`, `lib/utils/string.ts` — the dashboard's rule): "Passport / PASSPORT" and "CRM / CRM" were the same word twice
- Do not let a select show blank for a stored value it has no option for — the currency Type row read empty for any company code an import brought in. Offer the record's own value as an option (`typeOptions`); mapping it to "Custom" would rewrite the stored code on the next save
- Do not let recency read as met on or after its lapse date, whatever the counts say, and do not count a flight exactly 90 days back — `lapseIso` is the first day NOT current
