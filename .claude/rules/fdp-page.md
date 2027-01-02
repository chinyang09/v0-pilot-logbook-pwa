---
paths:
  - "app/?app?/fdp/**"
  - "components/roster/duty-timeline.tsx"
  - "components/roster/fdp-*"
  - "lib/utils/roster/duty-timeline.ts"
  - "lib/utils/roster/rolling-at.ts"
  - "lib/utils/roster/running-duty.ts"
  - "lib/utils/roster/currency-lapses.ts"
---

# The FDP page: one timeline, read at one pointer

## The FDP page — ONE timeline, read at ONE pointer (Nov 2026)

`components/roster/duty-timeline.tsx` (model: `lib/utils/roster/duty-timeline.ts`,
`lib/utils/roster/rolling-at.ts`). The rolling limits chart and the duty Gantt
used to be two charts with two zooms; the owner asked for them in sync "both in
period and where it is focused", so they are ONE scroller on ONE time axis:

| | Shows |
|---|---|
| the header | the POINTER's instant ("Nov 4 03:11Z", the other clock under it: "11:11 SGT") beside − / + / Now — no "Timeline" title, and no Next Duty card above it (the row below says the same) |
| the state row | THREE fixed cells, never prose (`PointerStateRow`, `stateCells`): on duty, the leg (WSSS-RPLL) under its state / FDP x/max / Flight (a duty that is not an FDP — standby, simulator, positioning, ground — its code / Elapsed / Flight —); at rest, Next Duty / Next FDP x/max, both DIMMED / Rest x/minimum (from 100 hours, "19d 21h" (`formatRestSpan`, which the dashboard's rest figure uses too) under "Rest · Min 12:00" — "477:23/11…" did not fit a phone's third). A line of prose wrapped as it changed and moved the card's height |
| the tabs | Duty 14d, Duty 28d, Flight 28d, Flight 12m AS AT THE POINTER (`rollingAt`) — the same names the dashboard's limits band and the Legality Check use; the chosen one is drawn |
| the rolling chart | that limit's running total — flown solid, scheduled dashed yellow from now, what-if orange — against the limit line and its 90% |
| the deck | each duty bar (sign-on → sign-off) the full row height with its sectors' block time INSIDE it, full height too; the rest directly under it with no gap |

- **The pointer is the centre of the view, to the minute, at any zoom.** It is a
  fixed line over the scroller, and it HOLDS its instant through anything that
  moves the axis without a gesture — new data shifting where the axis starts,
  a resize — so a sync never slides the view out from under the reader; the readouts subscribe to a small store
  (`createPointerStore`) written on each scroll frame, so the chart itself
  re-renders only when what is drawn has to move on (a quarter of the view).
  Nothing on the page is a total "over the period in view" any more — the
  owner found that not useful.
- **The rolling total is a CONTINUOUS window at an INSTANT** (`rollingAt`):
  the `days` × 24 hours ending at the instant, each duty counted by the part of
  it inside (duty pro rata, flight as its sectors' block time). It climbs
  through a duty and rolls off the far end minute by minute; it used to be the
  pipeline's whole UTC dates, which dropped a day's duty at a midnight — the
  owner's "it jumps". Every 14 consecutive calendar days lie inside some 14 ×
  24h window, so its peak is never below the day figure the dashboard and the
  forecast use (`calculateRollingStats`, unchanged). Linear between
  breakpoints (a mark, and the same mark `days` later), so `rollingSeries`
  draws it exactly; `rolling-at.test.ts` pins it to the overlap definition.
  Ground duties count whole, standby its `countedDutyMinutes`.
- **Zoom is continuous** — a pinch follows the fingers' spread and holds the
  time under them (so it pans too), ctrl-wheel on a trackpad, − / + for a
  keyboard; 3 hours out to the WHOLE logbook to now (at least 180 days, at
  most 30 years — the owner: "see the entire history till present"; it was
  capped at 180 days). There are no 24h / 7d / 28d presets. Gridlines run the
  FULL height at the finest step that leaves room for its label (`gridStep`):
  hours as "08" in 10px with 30px between them (room for a date centred between two) (":00" on every line said
  nothing and cost the finer steps — the owner), then days as "4 Nov"
  (`formatDayAt`, no weekday or year) with 42px, then calendar MONTHS as
  "Nov 26" once a fortnight is too tight; midnights and months stronger.
- **The page's colours are the PALETTE's** (`fdp-colors.ts`, Dec 2026 — it
  kept a steel blue, a sage and a yellow of its own whatever palette the pilot
  chose), read as the Flight Deck's timeline reads them: a duty and its FDP in
  ink tints (13% / 24%, scheduled lighter and dashed), the flying flown in ink
  and still to fly in the ACCENT, the rolling line ink to now and accent ahead,
  the near-limit line amber, a breach the status red, a what-if `--chart-3`.
  The tabs' bars are dark cockpit (ink with room, amber from 80%, red at the
  limit — they were green). SVG takes a token through `style`, never an
  attribute.
- **Duty and FDP are drawn apart.** The duty bar runs sign-on → sign-off; the
  FDP inside it, darker, runs sign-on → the last on-blocks (`fdpEndMs`); what is
  left after it is the post-flight half hour, duty but not FDP. The flying sits
  inside that, full height.
- **A limit is GEOMETRY, not a colour, and it is the FDP's.** A duty still to
  come carries its maximum as a DOTTED outline to the latest on-blocks it allows
  (`fdpLimitMs` = the FDP's end moved by the FDP still in hand); a FLOWN duty
  draws no maximum (`showMax`), only the FDP past it struck red, ending at the
  last on-blocks with a red edge — never at the sign-off (the owner's report: a
  2-minute FDP breach was drawn over the post-flight half hour). The rest row
  starts where rest COMMENCES (`RestBefore.startMs`, an hour after sign-off —
  that hour is neither, so nothing is drawn), then the minimum solid
  (`minimumEndMs`), then the rest beyond it; a minimum past the next sign-on is
  struck red under the duty that came too soon. The minimum ends where the
  rest FIRST BECAME LEGAL — `earliestLegalRestEnd`, the same function the
  dashboard's "legal from" uses — not at commencement plus the requirement of
  the rest as finally provided: rest commencing 01:27 SGT after an 11-hour
  duty holds a night by the time it is over (11h), but none by its eleventh
  hour, so it was legal at 12, and the timeline drew it an hour early.
  The FIGURE beside it is another question (Jan 2027: the chart said 12:00 and
  the deck 10:00 + night for one rest): `governingRest` gives the rule the rest
  was TAKEN under, `takenMinimum` its words, on both; `minimumEndMs` stays
  the instant it became legal. A rest's spoken label is `formatRestSpan`, as
  the one drawn.
- **The state row says WHERE, not that.** On a flight duty the first cell's
  caption is the state (On Duty / Scheduled / What-If) and its value the leg at
  the pointer (`legAt`: the one in progress, else the next, else the last); a
  standby or ground duty its code ("SBYC"). At rest, the next duty and its FDP
  are DIMMED — what it will ask, not a clock running now. The header carries
  the other clock under the pointer's: SGT beside Zulu, Zulu beside SGT (which
  the pointer names).
  Axis labels are centred ON their gridline, which starts as a tick under it. Labels are "used/limit" in the pilot's duration
  format — a duty its FDP against its maximum, a rest against its minimum —
  and only where the label FITS its own bar or rest (`fits`): zoomed out, one
  per duty was "x:xx/xx:xx" over every few pixels. The rolling chart's fill
  runs on, fainter, BEHIND the duty and rest rows to the chart's floor, so the
  chart does not stop in a hard edge above the duties. A rest's detail names
  the rule that set its minimum (`REST_RULE_LABEL`) and whether it holds a
  local night (SGT).
- **"Scheduled", never "planned"**, in anything a pilot reads, as everywhere
  else in the app.
- **The axis runs three years either side of the logbook** (capped at
  `MAX_INNER_PX` around now at the finest scale); only what is within a view
  either side is drawn. "Now" brings the pointer back; a jump of more than a
  few views is instant, a short one smooth. Tapping the rolling chart brings
  that time to the pointer.
- **ONE findings list under the chart, in date order** (`FindingRow`): a
  forecast breach of ANY of the four limits — the first date per limit; a
  breach hidden behind another tab was not shown at all, and the same breach
  repeated day after day — and the para 5 findings, each "date · what" with
  its rule ("Reg 12a", "Para 5(4)(a)") on the right. A breach row switches to
  its limit's tab and brings the date to the pointer.
- **The Legality Check draws on it** (below): the page takes its `blocks` and
  `removed` as the `TimelineScenario`, and its `roster` for the forecast rows
  under the chart. An added duty (`SCENARIO_DUTY_PREFIX`) is in
  `FDP_COLORS.scenario` (`--chart-3`) with its flying as one span from the end
  of the pre-flight checks; a removed one is a dashed outline; the rolling line
  ahead takes the what-if's colour over the original's dashed accent; a strip
  names the result with a Clear. Closing the check KEEPS the what-if until it is
  cleared, and the form as it was (`LegalityDraft`) — on a phone the check
  covers the chart.
- **The blocks come from the same duty periods the limits were computed from**
  (`allDutyPeriods`, flown + `upcomingPlannedDuties`), and a rest is the
  pipeline's own `restBefore` where it has one. Ground duties are among them
  (`ground-duty.ts`), hatched like a standby.
- **Para 5 findings and the commander's discretion are read here too.** In
  the findings list, the days-off findings (`analyseDaysOff`, four weeks back
  on); in a duty's detail, whether an FDP over its maximum lies within the
  PIC's 3:00 (para 13) — "none for a schedule"; in a rest's detail, within the
  PIC's 2:00 (para 3(2), the local night satisfied where required), its rule,
  and the days off it holds. A simulator or positioning duty is named ("SIM",
  "POS" → Simulator / Positioning) and reads "Not a flight duty period".
- **The pilot's documents are on the same axis** (`lib/utils/roster/currency-lapses.ts`,
  the owner, Nov 2026). A currency's `expiryDate` is its LAST VALID DAY, so it
  lapses at 00:00 SGT the day after (`lapseOf`), drawn as an amber marker
  ("MEDICAL EXP"; a name over 12 letters by its code, "DG EXP") — RED once it has gone (before now). In the findings list, the first duty that FLIES on or after
  a lapse is a violation ("TR438 after Medical expires"), and so is one that lands
  after it ("TR125 lands after …", `sectorPast`; the Legality Check and the Flight
  Deck's "in duty" the same); otherwise a lapse
  inside its own warning window is a caution. A simulator session or a ground
  duty never counts — it may be the renewal itself — and a standby only flies
  once called out.
- **The rest after the LAST duty is drawn too** (`DutyBlock.restAfter`, the
  owner's feedback). Every other rest is the `restBefore` of the duty that
  ends it, so after the last one the chart drew nothing. It commences an hour
  after sign-off with para 3's minimum after that duty solid (`earliestLegalRestEnd`;
  para 4 needs a disruptive duty AHEAD, and there is none), then runs on,
  faded at the edge of what is drawn. The pointer reads it as a rest with no
  next duty; a tap opens "Rest After the Last Duty".
- **A tapped duty or rest expands IN PLACE under the chart**, over the findings (under them a phone had it off the screen: the tap did nothing, 1 Jan 2027); a finding tapped with the chart scrolled away brings it back — sign-on,
  sign-off, FDP against its maximum, latest sign-off, sectors; a rest's length,
  minimum and when it ends, and the duties before and after it — an exception
  to Main / Detail, because the FDP page gives the detail panel to the Quick
  Check only. Every tap target is at least 28px wide (`hit`).

## Things to avoid

- Do not draw an FDP breach to the sign-off, or the FDP maximum round the whole duty — the FDP ends at the last on-blocks (`fdpEndMs`, `fdpLimitMs`), and the post-flight half hour after it is duty. And do not start the rest bar at the sign-off: rest commences an hour later (`RestBefore.startMs`)
- Do not open anything tapped on the FDP timeline in the detail panel — a tap on it is part of reading it, and on a phone the overlay covered the chart on every one. The page takes the full width instead (`useMainPanelFullWidth`) and gives the panel back only to the Legality Check
- Do not give the FDP page colours of its own — `fdp-colors.ts` is the palette's tokens (ink for what happened, the accent for what is scheduled, the status colours for limits), and an SVG takes a token through `style`, never a presentation attribute
- Do not end the ACTIVE duty at the debrief — the FDP ends at the last ON-BLOCKS, and the duty window carries para 7(2)'s 30 minutes of post-flight checks after it. Keyed off the window the panel kept counting an FDP down for half an hour after the aeroplane was parked. `fdpEndOf` closes it at the last arrival once EVERY sector is on blocks, and not before: an unlogged sector is not a finished one
- Do not measure a duty's FDP to the DEBRIEF — that carries para 7(2)'s 30 minutes of post-flight checks, which are duty but not FLIGHT duty. `DutyPeriod.fdpEndTime` is the last on-blocks and every FDP figure is measured to it
- Do not compute the FDP timeline's rolling line per DAY, or for the whole career — `rollingSeries` evaluates `rollingAt` only at the breakpoints inside what is drawn (a view either side of the screen), off a prefix-summed index (`createRollingIndex`). And do not split it into a second chart with its own zoom again: the owner asked for the limits and the duties in sync, and one scroller is what guarantees it
- Do not observe a chart's width in a passive effect, or set its first width as an ordinary state update — observe in a layout effect and render the first width with `flushSync` (`DutyTimeline`), or the page paints a frame of empty chart; and do not read the pointer's instant back off a whole-pixel `scrollLeft` after placing it (`placedRef`)
- Do not say or draw an FDP as exceeded when a leg's IN is missing — `duty.unlogged` / `DutyBlock.unlogged` first; and do not offer NOW on a leg an hour past its landing
- Do not let the Legality Check's panel, drawn once more as it leaves a phone's screen, put its what-if back on the chart (`takeResult`)
- Do not print an FDP past the moment a leg that was never logged was due (`unloggedFromMs`), or date a document's expiry by the day after its last valid one
- Do not judge a document by the duty's REPORT alone: a duty that lands after midnight at home on its last valid day is flown on an expired one (`sectorPast`)
- Do not zoom the FDP timeline about its `scrollLeft` — off `centreRef`: a whole pixel is hours of a zoomed-out chart, and nine presses of − read 1810 at 1520, "On Duty" in another leg
- Do not stop the FDP timeline on the whole pixel a tap's scroll ends at (`goalRef`): "8 Dec" stood at 2350Z on the 7th
