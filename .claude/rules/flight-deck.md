---
paths:
  - "components/dashboard/flight-dashboard.tsx"
  - "components/dashboard/flight/**"
  - "lib/utils/dashboard/**"
  - "app/?app?/page.tsx"
  - "hooks/use-minute.ts"
  - "components/dashboard/alerts-dropdown.tsx"
---

# The Flight Deck: what it answers, dark cockpit, standbys, delays

## The Dashboard — TWO pages, two routes

The dashboard is two PAGES (the owner, Nov 2026: "summary will be one by
itself") — they were two views behind a segmented control in one header,
because it was being asked two questions that want opposite layouts:

| | Route | Answers | Shape |
|---|---|---|---|
| **Flight Deck** (the home; was "Flight", "Legal") | `/` (keep-alive) | am I fine, where am I in my duty, what is this or the next duty like | a phone's screen of tiles and a second under it — the page SCROLLS with NO large title (Dec 2026), its timeline sticky at the top with the tiles going under it |
| **Summary** | `/summary` | what have I flown and how does it add up | period-scoped, scrolls |

Serving both from one layout is what turns a dashboard into a spreadsheet. A
pilot about to report wants an instrument they can read in two seconds; a pilot
reviewing a month wants depth and is happy to scroll for it. They get different
containers: the flight page's cells are counted off ONE SCREEN (and its
tiles may reach a second, scrolled under a sticky timeline), the summary page
is an ordinary `PageContainer`.

The Summary has its header (`SummaryActions`, `dashboard-actions.tsx`); the
Flight Deck has the header too — the drawer and nothing else (the owner, Dec
2026: "flight deck also have drawer button … lower like the rest"): Return
to Now is a chip in its timeline (`NowChip`), and while arranging Add Widget
and Done take the timeline's place (`ArrangeBar`). Each has its own sidebar row (DASHBOARD › Flight Deck,
Summary) and tab choice (`summary`; on a bar without it, the Flight Deck tab
lights for `/summary`). `useDashboardView` and its toggle are gone.

**No large title on the Flight Deck** (the owner, Dec 2026, on an iPad:
"remove the header for flight deck - it is causing too much scroll
problems"). It had one for a round (the row below, "the header"), sliding
into the bar like every page's: the page scrolled to dock it, a card docked
it first, and the sticky timeline waited for it. Now the bar carries the
drawer and nothing else, and the deck is the page from under it:
`PageContainer` with `fill` and no `title` (a column the panel tall at
least), the timeline sticky at `--chrome-top` + 1rem from the start, the gap
over it always covered (`[data-deck-head]::before`).

### The Flight page — widgets in the order a pilot's day runs (Nov 2026)

The owner's rework of the legal page: "a smart dashboard that provides a great
overview in a chronological sense". `components/dashboard/flight-dashboard.tsx`
builds ONE model a minute (`FlightBrief`, `flight/model.ts`) and draws it as
tiles (`flight/widget.tsx`, a face a file, `flight/*-face.tsx`, bodies in
`flight/details.tsx`):

**The flights tile, the owner's round (Nov 2026).** A schedule delay is said
against what it delays — "OUT +0:33", never a bare "+0:33" beside the times
(it read as the flight running long); every delay is "+H:MM". A leg whose
aeroplane is not yet assigned but follows a turnaround carries the previous
leg's tail as EXPECTED (`legAircraft`: "9V-NCK · expected"; the card says
"Expected · after TR274, not yet confirmed") rather than "TBA". Before that,
the CONNECTING flights name it (the owner, Nov 2026: "we already know the
connecting flight TR537, we can do a lookup on TR537 aircraft in use … even a
further traceback"): a leg no source has a registration for asks
`flight/suggest` for that day's scheduled registration of the flight its
record names as its inbound, then that inbound's OUTBOUND (an odd TR537 is flown by
the aeroplane of TR536 — `outboundOf`, tested), then the onward flight
(`DutyLookups.viaConnection`; "Expected · as TR536, the connecting flight").
The order is the logbook, the leg's own lookup, the leg's briefing, the
connection, the turnaround. The aeroplane asked after for the inbound line is
the next leg still to go that the pilot TAKES OVER (`inboundLeg(legs, regOf, gone)`:
the first, or one on another aeroplane than the leg before). On a turn it is the
one they are sitting in: the return said "TR536 · Landed 0055Z" to the crew that
had landed it (the owner, 27 Dec 2026: "I'd want to know the next flight taking
over my aircraft … unless there is a change in aircraft for a 4 sector flight"). No terminal is
shown at all any more (the owner, Nov 2026: "gate number is good enough").
An amber edge points to its reason: the late leg's
DOT is amber too (`Pager`'s `dotTone`). The crew panel is drawn only when
there is flight crew to list — "No crew yet" was dead space. "N ago" is read
off the page's one minute clock in tile and card alike; two screenshots taken
five minutes apart differ by five minutes.

**What a pilot asks, before, during and after** (round 51 — the owner: "do
thorough research on what are the information that pilots want or are
concerned about before, during and after a flight"). Read across briefing /
EFB vendors (Jeppesen, Bytron, Aviobook), the crew-app market (RosterBuster,
CrewZApp, Aircrew FlightMate, APDL, BeCrew), the FAA and NASA fatigue
material, and line pilots' own accounts. Each question has its place:

| | The question | Where |
|---|---|---|
| before | when do I report, and how long have I got (to sleep, to leave) | Duty: report clock, "2:55 to go" within the day (`reportCaption`) |
| before | am I legal for it — rest, FDP, limits, currencies | Duty, Limits, Currency |
| before | what does it ask of my body — early start, late finish, the WOCL (the strongest fatigue predictors are the sleep before a duty and its overlap with the circadian low) | Duty: "EARLY / LATE / WOCL" muted beside the state |
| before | which aeroplane, which gate, is it here yet, who am I flying with | Flight & Crew |
| before | weather, NOTAMs, alternates | Airport, Briefing |
| during | how is the FDP going, when must I be on blocks, is a delay eating it | Duty (FDP left, latest IN, the estimate) |
| during | how long is the turn | Flight card: Turn ("0:45 · At WIII", amber under `MIN_TURN_MIN`, `turnBefore`) |
| during | the next airport's weather and runway | Airport |
| after | have I logged it | Flight card: IN "Not logged" amber an hour past its due (`unloggedLeg`); Logbook tile |
| after | rest until legal, the next report | Duty |

Not built, and why: a fatigue SELF-rating (KSS / Samn-Perelli) and sleep
tracking need input the app does not hold; hotel and transport are not in
the company reports.

**A tile is a SUMMARY of its section** (the owner, Nov 2026: "bringing what is
important to the table so the user doesn't have to go to the other tab"); its
card brings what that section holds that matters for the flight. The currency
card is the Currencies page (`currencySummary`, `lib/utils/dashboard/currency-summary.ts`,
tested) — the same names, figure and order — plus the one thing the page
cannot say: a document valid now that LAPSES BEFORE the chosen duty reports
("before this duty", amber; `lapseOf`). The legality model gives EVERY
document its own requirement: it used to fold all but the nearest three into
one "7 more" cell, which the card then drew as a document (the owner's report).

**The questions the tiles answer** (the owner, Nov 2026: a widget answers
without being opened, in few words, and grabs attention only when there is
cause): before a duty — will I be legal for it, and when is the earliest an
addition could start, and where does its FDP stand against its maximum (Duty
& FDP's line and strip); what are my limits, how much is left, and how much
close does the closest limit come, and which one is it (the limits tile's
ONE combined chart, `headroomAt`, in hours left; "how much later can this duty run" —
`delayMargin`, still in `lib/utils/dashboard/delay-margin.ts` — is no longer
shown: the owner, Dec 2026, found it "not very value adding");
are my currencies good FOR THIS DUTY, recency first; who is the crew and
how often I have flown with them; where am I going, what time is it there
and how far; what is the weather there ±1h of the duty's times there, and at
the aerodromes near it and along the way.

**ONE CARD PER SECTION, no fact in two places** (the owner, Nov 2026). The
Status tile is gone: its annunciator led with whatever was most pressing —
"Rest until" over "Tightest 90-Day Recency 0/3" — and the duty tile and the
currency tile then said both again. Now the DUTY & REST card says duty and rest
only, in their own verdict (`PilotStatus.dutyState` / `dutyAction` —
`deriveDutyAction`: FDP exceeded, rest short, rest until, sector n of m,
standby, legal now), and a lapsed currency or a limit is ITS card's to say.
EVERY tile with cause for concern takes a red / amber EDGE (`Widget`'s
`tone`, a full-strength border with an inset ring — `tileTones`: the duty's
state or a later duty's short rest / FDP over its maximum; an airport of the
duty IFR / LIFR or with a hazard, or a destination whose favoured runway has
a tailwind; the currencies; the limits), and its REASON inside is in the same colour (the
owner: "instead of just an alert icon … the specific reason should be amber
or red").
The next duty's FDP moved from the duty card to the flight card (it is a fact
about that duty); the aeroplane's registration is named once, in the line
under the chain; the leg rows in the flights card carry no times (the chain
does), and the per-leg circles went (each leg's row opens it).

**Dark cockpit** (the owner, Nov 2026: "Airbus concept of dark cockpit. No
lights means it is good"). Nominal lights NOTHING on the flight page: no green
tick, no green wash, no green bar — a met requirement draws no icon (its row
keeps the icon's room), the tally shows only amber and red counts, a duty
that is fine has no state icon, a bar with room is ink (`RAMP.ok`), VFR is
muted text and draws no dot, the sector chain's progress is ink. Amber is
attention and red is action — and NO ALERT ICON anywhere on the page (the
owner, Nov 2026: "no need for alert icon … just highlight area of concern
with color change in border of widget together with the font color change"):
the tile's edge and the reason's own text carry it. The currency tile says
what is flagged past its rows as "+2" in the worst one's colour; the limits
tile has no tally (its bars and figures are coloured); a hazard in the sky is
the weather's own picture (fog, rain, snow, thunder) in amber.

**A STANDBY can be the duty** (the owner, Nov 2026: on standby "it is still
showing the other widgets that are not applicable"). The default duty is the
flight duty in progress, else a standby in progress (not called out), else a
standby before the next flight duty's report, else that duty; the header lists
standbys too ("SBY", "From …"). With a standby chosen the flight, Sun & Night
and Briefing tiles are not drawn (`STANDBY_HIDDEN` — no legs, no OFP, no
sunrise to fly through), no flight lookups are asked, the airport tile reads
HOME BASE (`DEFAULT_HOME_BASE`, the airport a call-out flies from; its TAF
lit over the standby and an hour past it, tagged "SBY") — as it does with
NOTHING rostered (it read "No duty ahead" over an empty cell; its METAR is
now whatever the roster holds — Dec 2026 audit) —, and the duty tile reads the
standby (`dutyClockView`'s standby branch: On / Next / Later Standby, "Not
called", its window on the strip filled to now; From / Left / Until), its card
adding Counts Toward Limits (para 6(7)'s 20%) and the 18-hour cap (6(2)(a)).
The tiles left out leave NO GAPS (the owner, round 52: "ugly gaps in the
grid"): `fillLayout` (`bento.ts`, tested) works the standby's deck out of the
pilot's OWN arrangement, never stored — the duty takes the flights' place
(the standby IS the duty) and every gap is filled by the tiles round it
GROWING into it, a whole row or column along an edge at a time; no tile moves
away or shrinks. Arrange shows the stored arrangement as it is (the empty
cells included) — it is the flight duty's home screen being arranged.

**A SIMULATOR day is a duty with no flying in it** (Dec 2026, the pilot's
audit), so it goes through the same field (`brief.duty.standby`, with its
`sessions`): the duty tile takes the flights' place and says "Simulator in
15:45", "2:57 left in sim", Start and End; the card adds the session, where
and the instructor, and **Open ›** to its entry. It was taken for a flight
duty: an empty "SIM" tile, an "FDP" of 4:00 it has none of, and "Off Duty"
while in it. A positioning-only duty's figure is "Duty", not "FDP".

**The Flight Deck REACTS to a delay** (the owner, Nov 2026: "look for
opportunities to be more reactive to realtime changes … but do not crowd the
widget or card", "attention to the right place"). `flight/gates` now carries
the flight's LIVE times (`FlightGates.times`: the flight's own record's
estimated and actual times at any airport, else the tracker's), and `estimateDutyIn`
(`lib/utils/dashboard/estimated-in.ts`, tested) walks the legs in order — the
logbook's OUT / IN, else the source's actual, else its estimate, else the
schedule moved by the delay the leg before hands on or by the INBOUND
aeroplane's landing and its turn (`turnAt`) — to the duty's ESTIMATED IN.
What an estimate is worth (26 Dec 2026, the owner's TR537: "flight yet to be
flown but showing +24mins and giving me an amber caution"):

| | Rule |
|---|---|
| how long it takes (`lib/utils/flying-time.ts`, 27 Dec 2026; the owner: "late off blocks could result in arriving on time. We can use our flight time from brief along with estimated taxi time of previous flights … block time is an even more 'ballpark' estimate") | off blocks, the IN is the OUT + the taxi seen at that airport (the median of the last ten, leaning on 15 out / 6 in) + the OFP's flight time (else the route's last five in the logbook) + the taxi in; airborne, from the OFF; down, from the ON. The planned block only where neither is known. On the 16 flights with an OFP the typical miss went from 12.5 minutes to 6 (4 from the OFF); a hold is not in it (TR289, 47 more than planned). TR536 left 10 late and was in 10 early. A source's own arrival estimate still comes first once it has the flight airborne: on four Scoot flights of that morning it was within 2 minutes of the IN an hour or less out, this within 8, the block within 9. ONE answer: `flying` is laid on the flights not in yet by `useDeckFlights` (never stored; not on a diverted leg, nor a plan over an hour from the block) and read by `expectedIn` and `estimateDutyIn`, so the deck, the timeline, the FDP, the brief and Share Roster agree |
| before it has left | its schedule while the flying can still make it, never early, never past the block (`plannedArrivalMs`). A source's arrival then is its guess at the flying time, not a delay: TR536 was estimated out ON TIME and "in" 24 late, eight hours before it left. Off on the pilot's stamp alone, a source may only put the IN later |
| a leg off blocks (`legInLate`) | says "+0:12" beside its STA, and has the amber edge, only where it will be IN ten minutes late or more: a late OUT that makes its time up is no concern |
| an ARRIVAL that is the schedule over again | says nothing either (27 Dec 2026): TR536 had left 11 late and was still "in at 0105". On the owner's 44 flights 20 to 40 minutes late the schedule is 24 minutes out, the OUT and even the block 10 |
| a DEPARTURE estimated at the schedule | says nothing: it hid TR537's 45 minutes with TR536 in the air. Any other is believed, never before the aeroplane is in |
| a source's "actual" times (`liveTimes`, `lib/lookup/live-times.ts`; 26 Dec 2026, all 73 Scoot flights that had gone) | the trackers and the flight's record give the TAKE-OFF, never the OUT: read as one, 69 of the 73 were ten minutes late or more, where 35 were. The flight-status page has the OUT from pushback on (73 of 73, and within 5 minutes of the owner's own on nine flights), so `flight/gates` asks it for every flight due out: `times.actualDeparture` is an OUT, `takeOff` the OFF, `landing` the ON, `actualArrival` an IN. Without it, the OUT is the take-off less 15 minutes and the IN the landing and 6 (`taxi.ts`, the medians of the owner's 173 flights). A landing with no IN is shown as "ON" |
| still at the gate | due out, and the status page has not seen it go: no earlier than now (`times.atGateAt`) — TR435, 72 minutes past its time, was "estimated" on schedule by every source |
| CANCELLED (`saysCancelled`, `FlightGates.cancelled`) | only where a source says so and none has it going: "Live: cancelled" in amber on the leg's line and card, the tile's edge with it; **Record** (`CancelledPanel`) once the duty has begun, before that nothing to tap — the next roster says it. Never recorded by itself |
| the card's strip (`OooiNow`) | a time a source already has is muted in its place and takes no tap ("OUT Now" was lit two hours after TR536 had left); Divert is offered on it as on a logged OUT, "not going?" is not |
| what a late leg hands on (`delayHandedOn`, `running-duty.ts`, the timeline's too) | all of it across a turn of up to 75 minutes (51 of the owner's late arrivals left as late as they came in); ground time past that absorbs it |
| read at (`dutyEstimate`, `brief.duty.expected`) | the TAF's lit lines, alternates and the sun, at the hours the legs are now EXPECTED; `times` stay what is shown. The brief the same (`useExpectedTimes` → `atTimes`): weather, NOTAMs, SIGMETs, taxiways closed, the time there, engines off, "+0:50" on its card |
| RETIMED (`retimedTo`, `live-schedule.ts`) | the live schedule is not the logbook's: 18 of 18 of the owner's flights agreed at both ends, a week back to three weeks ahead, so a difference is a retime. "−0:30" on the tile, "Retimed 2220–0035Z · **Use**" on the card (`takeSchedule`, Undo); never taken by itself |

 It is said in four places, each only when it
matters: the flights tile's number line ("+0:35" in amber, `legDelay`, from 10
minutes) and its inbound line (amber when the inbound lands too late to turn
round, `inboundLate`), with the flights tile's EDGE amber; the duty tile's
strip (the unflown legs and the FDP drawn where they are now expected) and its
line ("Est. IN 0:40 to max" amber within the hour, "Est. IN 0:20 past max"
red — only a LIVE estimate speaks, `estimateConcern`); the duty card's
Estimated IN row. Lookups are
asked every 5 minutes within 3 hours of the duty and on it
(`useDutyLookups`'s `fast`), every 15 otherwise.

**A leg off blocks cannot land in the past** (`estimateDutyIn`'s `nowMs`,
Dec 2026 audit): on the duty IN PROGRESS only, a leg with an actual OUT and
nothing heard of a landing, whose estimate has gone by, is held at NOW
(`overdue`) and the legs after it pushed on — it read "Estimated IN 11:02Z ·
0:30 late" at 11:32 with the aeroplane still flying. The Estimated IN row
then says "Not down yet". Off the duty in progress no clock is passed: a past
duty not logged is not "landing now". The duty card's IN pair says **"Sch"
only of the SCHEDULE** — the last leg's scheduled IN, the STA the flight tile
prints (`dutyCore`); it read the OUT + the planned block once off blocks
("Sch 11:02Z" beside an STA of 10:32Z). The FDP BAR (`FdpBar`) draws the legs
still to land and the FDP where they are now EXPECTED, as the timeline draws
a duty running late; the figures stay the schedule's.

**The period controls belong to the summary page only.** The calendar button and
the period are meaningless on the legal page, so they are not rendered there at
all. On the summary page the period is a MENU that grows out of its button
(`ChoicePicker` with `morph`, the same surface as the + menu) — it used to be
pills that EXPANDED inline, and the left action group, anchored to the
viewport edge, then grew under the centred nav pill (the owner's iPad
screenshot: 7d / 28d / 1y running into Dashboard). A menu keeps the bar one
width whatever is open. The windows are also ON the page since 31 Dec 2026
(the hero's strip).

## Files that matter most here

- `hooks/use-dashboard-view.ts` — which page is showing; a module store, persisted, hydrated in `subscribe`
- `components/dashboard/flight-dashboard.tsx` — page 1: the flight page's model and tiles; `flight/` holds the widget + sheet, a file a tile (`*-face.tsx`), what a leg is (`leg-facts.ts`), details, weather and the instruments
- `lib/utils/dashboard/pilot-status.ts` — the annunciator, the governing constraint and the NEXT ACTION
- `lib/utils/dashboard/duty-status.ts` — duty phase + the per-duty FDP maximum (read, never invented)
- `lib/utils/dashboard/legality.ts` — the requirement model (currency vs limits); the verdict is the worst requirement
- `components/experience/experience-summary.tsx` — page 2: the Summary's blocks, one column
- `lib/utils/experience.ts` — every figure of it, in the period and in all
- `lib/utils/dashboard-aggregate.ts` — the 90-day recency, a flight's type and engine class

## Things to avoid

- Do not merge the dashboard's two pages back into one, or behind a toggle again. The Flight Deck (`/`) and the Summary (`/summary`) want opposite layouts — an instrument read in two seconds versus a month's review — and one layout serving both is what makes a dashboard a spreadsheet. The Flight Deck is laid out TO the height (no scroll), the Summary is an ordinary scrolling page
- Do not light the flight page for something that is FINE — no green tick, wash, bar or dot (dark cockpit: `TONE.current`, `REQ_TONE.ok`, `RAMP.ok` are neutral); only amber and red, each with its icon
- Do not read a currency's days left off the stored `daysRemaining` on the Flight Deck — it is as of when the currencies were READ; pass today to `currencySummary` (`todayMs`), and read them as of the timeline pointer's day once it is away from today
- Do not put an alert icon (⚠, an octagon, a state glyph) back on the Flight Deck — concern is the tile's edge and the reason's colour; a tally is "+2" in colour. And do not mark a menu's chosen row with a tick: it is lit like the nav's tab
- Do not call a flight "not logged" flatly, nor "not synced", on a device that has not synced since it was due in: either may be so (`useUnheardSince`)
- Do not offer "not going?" on a leg an hour past its landing (`unloggedAt`): the flight form still records it
- Do not judge a tile's or an open card's EDGE where the strip comes to rest when it can be read as it scrolls — `LiveTone` (the pointer's day for currency and logbook, its minute for limits)
- Do not let a leg off blocks and not down carry an estimated IN in the past on the duty in progress — `estimateDutyIn` holds it at now (`nowMs`, passed only for the duty in progress); and do not label a duty IN "Sch" unless it IS the schedule (the last leg's scheduled IN)
- Do not write a Flight Deck time with a hard "Z" or off a stored `HH:MM` — go through `brief.clock` at the instant (`legEndTime`, `scheduleRange`), so the leg card follows the pilot's clock (Zulu or local, 12 or 24 hours) as the duty card does; it wrote "11:16Z" beside a duty card in local time. A 12-hour time in a figure or a leg sets its AM / PM small (`ClockText`)
- Do not light a rest that will be done before the next report — "Legal from 22:00Z" is nominal (dark cockpit); only a report inside the rest is red
- Do not merge the duty back into the flight tile, or draw a strip inside either again — the page's timeline (`DeckTimeline`) is the ONE picture of the duties; the duty tile is its line and figures, the flight tile its legs with the crew on the right. And draw the timeline's ticks as whole-pixel lines, never a repeating gradient (a fractional period blurs them)
- Do not read the Flight Deck's limits off the continuous 14 × 24h window — `limitsAt` reads the regulation's whole UTC days up to the pointer (`rollingDaysAt`), so hours the day rule has freed never read as an exceedance; and never show a limit's figure without saying it is what is LEFT
- Do not write a day on the Flight Deck in two conventions — the currency tile's day is the display clock's (`displayDayKey`, UTC under Zulu), the limits tile's
- Do not key a live landing on the duty CHOSEN — the lookups follow the choice, so the landing ended the duty, the choice moved on and the duty ran on again (the bar flashed). It is remembered by flight, add-only (`recordLiveLanding`), and read by the timeline, the duty status and the rest alike
- Do not leave a tile with cause for concern on an ordinary edge — `tileTones` gives every tile its amber / red border, and the reason inside it takes the colour (dark cockpit: nothing when all is well)
- Do not fold documents into a "+N more" requirement or line — the dashboard's currency card lists every document (`currencySummary`), by the name the Currencies page uses
- Do not put a fact on two dashboard cards — one card per section. The duty and rest card speaks from `dutyState` / `dutyAction` (never the overall `state` / `nextAction`, which lead with a currency), a currency or limit is its own card's, and a later duty's figures are the flights card's
- Do not re-gate the dashboard's meters / FDP chart behind a deferred-animation flag — the blob is compositor-driven now, so they can animate freely
- Do not write a date beside times on another clock: the Flight Deck's leg takes its day from its OUT on the display clock (`displayDayKey`) — "26 DEC" over "06:50 AM" was the 27th at Changi
- Do not write a clock on the Flight Deck with a `clockSeparator` and a "Z" — pass `brief.clock`; and do not print a raw `pilotRole`: `roleLabel`
- Do not tick the page clock (`usePageTick`, `useTick`) on a 60-second interval — it drifts, and a firing a hair early reads the old minute and leaves it a whole minute more. Each tick is a timeout aimed at the next minute's boundary
- Do not give a report time on Zulu alone, or on a layover in Zulu and Singapore alone — `reportLocal` says where it is and which day
- Do not show the pilot their own last sector as the aeroplane coming in — on a turn say who takes it on after them; an inbound is for an aeroplane they take over (`inboundLeg` / `handsOver`), the second pair of a four-sector day included
