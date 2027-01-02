---
paths:
  - "components/dashboard/flight/deck-timeline.tsx"
  - "lib/utils/dashboard/deck-timeline.ts"
  - "hooks/use-deck-pointer.ts"
  - "hooks/use-dashboard-duty.ts"
  - "components/ui/rolling-text.tsx"
  - "components/dashboard/flight/at-day.ts"
  - "components/dashboard/flight/time-tap.tsx"
---

# The Flight Deck's timeline and its pointer

**The Flight Deck is read along a TIMELINE** (the owner, Nov 2026: "instead
of timeline being shown on a flight card, and selection of flights turning the
pop up … a working timeline, similar to that of FDP, but … the look of the
timeline we have now. So we can scroll and select a duty. And the widgets all
work around the scrollable timeline … Limits also changes as we scroll").
`DeckTimeline` (`flight/deck-timeline.tsx`, model in
`lib/utils/dashboard/deck-timeline.ts`, tested) is ONE strip over the tiles in
the duty strip's look — its marks behind the bars; each rest solid to
its minimum, a short one red; each duty in LAYERS (the owner, Nov 2026: "a
better rework of duty period, flight duty period, flight sectors and max
FDP"): the DUTY report → off duty a faint box, the FDP report → last
on-blocks a solid-edged box over it, the legs filled inside it (planned in the
accent, flown in ink), and on a duty still to fly the Reg 14 MAXIMUM carrying
the FDP's box on, DASHED, at the same height and edges to the latest
on-blocks (the owner: "both to line up nicely"); an FDP past its maximum red
from it. The chosen duty and its rest are LIT and every other DULLED (opacity
0.4 — no ring; the owner: "the colour lights up instead of a highlighted
border"); now — built off the FDP page's own blocks
(`buildDutyTimeline`), scrolled sideways under a FIXED POINTER at its centre.
It is ONE GRID ROW tall (round 50: "make the timeline taller"). Its ticks are
DOM lines at their EXACT place (round 50: a repeating gradient blurred some
into soft bands; rounded one by one they stepped 1px the wrong way through a
zoom — the owner's "vibration"), and a minor line FADES in as its spacing
opens from 20 to 40px rather than popping in. It ZOOMS
(round 50: "need to be able to expanded and contract") — a pinch, ctrl-wheel,
or + / − — between `DECK_PX_PER_HOUR_MIN` 2 and `_MAX` 120 px an hour. A
pinch holds the time under the FINGERS (their midpoint) and a ctrl-wheel the
time under the cursor, as the FDP page's chart does, so a pinch also pans
(`anchorRef`, `placeAnchor`; the owner, Dec 2026: "timeline touch doesn't seem
responsive … FDP chart seem to implement it well"); the keys hold the pointer's.
The strip itself never re-renders for the pointer: only the few parts that
show it subscribe (`PointerLabel`, `DayLabels`, `NowChip`, `JumpButtons`), the
slider's value is written by the scroll handler, and the gesture's handlers
read the store (`getDeckPointer`) — it re-rendered every mark and bar on each
frame of a scroll. Its edges fade by two painted gradients over it, not a mask
on the scroller (re-composited with every frame it scrolls). It has NO END (the owner, Nov 2026: "an
infinite scroll to past and future"): it lays out a WINDOW of time round an
anchor day — `MAX_INNER_PX` (12M px) at the scale, eighty years at a phone's
default and eleven at the finest — and moves the window on to the pointer
whenever the pointer comes to REST in the outer fifth of it (`deckWindow`,
`needsRecentre`; at rest, so a fling is never cut short), when a jump lands
outside it (there at once, the duty chosen) and on every zoom (the window
narrows as the scale grows). Its marks are FULL-HEIGHT lines behind the bars
(a round tried a short ruler at the foot instead, and the owner took the long
ticks back): a faint one each MINOR interval, a firmer one with a figure under
it each MAJOR one, every midnight a bold 2px one where hours are written
between them (at a day a major only the dated midnights are firm) — a dated midnight reaching
up to its SHORT date ("28 Nov", no weekday) centred on it, each day, else
every second or seventh where the days crowd (`dayLabelEvery`), never under
the pointer's label (sized off its text). The dates are 10px, medium,
uppercase and tracked; the hour figures 10.5px (Dec 2026, the owner: "date
and time to be more obvious … larger yet look more minimalist and classy";
`TOP_PX` 22, `FOOT_PX` 16). The POINTER's label is one 12px line read
time-first: the day muted ("Now" in the accent), the time in ink and bold,
then after a hairline the OTHER clock muted — home base ("10:00 SGT") beside
Zulu, Zulu beside SGT (`otherClock`, the FDP page's rule; the owner:
"include local base time"). The figures are graded — midnight's
"00" in ink, the six-hourly ones firmer than the rest — and at a day a major
there are none (the dates say it). The intervals ADAPT to the scale
(`deckTicks`, tested at every half-pixel): the MAJOR (labelled) interval is
the shortest of 1h / 3h / 6h / 12h / 1d whose figures keep 28px clear of each
other — never a figure under the hour (the owner: no 15m / 30m labels) —
every third hour at a phone's default; the MINOR line the shortest of 15m /
30m / 1h / 3h / 6h inside it at least 20px apart and at most three to a major
(the owner: "still far too many ticks" — none between the three-hourly marks
at a phone's default).
Every interval divides a day and marks sit on clock multiples (`clockMarks`, each DAY counted from its OWN midnight — counted from one midnight at the window's far end, decades back, Singapore's 1982 change from UTC+7:30 put every local-time mark on :30 and the strip drew none once zoomed out: the owner's "local time breaks timeline interval"; a summer-time change re-aligns the same way),
so a zoom never shifts where 06:00 falls. A day OUTSIDE THE CURRENT YEAR
carries its two-digit year — "3 Jan 27" — on the dates and on the pointer's
label (the owner: "there is no way to tell which year it is"). The bars take
82% of the strip (up to 60px; the owner: taller bars). What is drawn — marks
and bars round the view, every bar cut to it (a rest of years ran the strip
past its window) — is held as an INSTANT (`viewAt`), not a scroll position:
a zoom moves every pixel but keeps the pointer's instant, so a window held in
pixels pointed elsewhere in the render the new scale landed in, and the frame
before the scroll event caught up drew nothing — the owner's "flashing when
zooming" (measured: 6 frames with no bar or tick in a zoom sequence, none
now). A < and a > at
either end JUMP to the first duty to report after the POINTER, or the last
to finish before it (`neighbourDuty`, PageUp / PageDown too) — never from
the duty chosen: in a rest that is already the next duty, and > skipped to
the one after it (the owner, round 52); a second press while a jump travels
steps on from where it is going. A jump lands at the duty's REPORT, or at
the END of its FDP once it is done (`jumpTargetOf`, the owner, Dec 2026: the
middle of a duty said neither when it starts nor how it ended) — a second
past the report and a minute short of the end, so `selectAt` picks that duty
and not the open one before it that reaches to its report; and when the
smooth scroll comes to rest on a whole pixel, the pointer is snapped onto the
target exactly. Dimmed where there is none:

| | Rule |
|---|---|
| the duty | the one under the pointer, else the NEXT after it (the one the rest is for), the later-starting where two overlap (`selectAt`); past duties too ("Past · …"). A duty whose END IS NOT KNOWN — begun, a sector not on blocks, no landing reported (`DutyBlock.open`, set by `withRunningDuties`) — reaches to the next duty's report (`choosableOf`): the gap after its bar is not a rest yet, so a scroll past it does not choose the next duty (the owner, Nov 2026: "decouple rest from duty … we can only safely go to next flight with in time logged or … landed and gate in"). A FLIGHT duty keeps the pointer an hour past its sign-off, until its rest commences (`FLOWN_LINGERS_MS`, `justFlown`; 27 Dec 2026): on blocks the deck went straight to tomorrow's flight, and with it who takes the aeroplane, PF / PM, the captain's signature. Its card then has **Rest After** — `setChosenDuty` is called only when the pointer crosses into another, so the page re-renders per duty, not per frame |
| the limits | `limitsAt` at the pointer, read per minute it moves through, only the limits tile re-rendering: the REGULATION's whole UTC days ending on the pointer's day, counted up to it (`rollingDaysAt`, `lib/utils/roster/rolling-at.ts`) — the oldest day's hours are FREED at 00:00Z when it leaves the window. It was the FDP page's continuous 14 × 24h window, which still held part of a day the rule had already let go, so a limit read exceeded that the freeing-up had cleared (the owner, Dec 2026). The FDP page's chart keeps the continuous line; at the end of each day the two agree. Amber from 80%, red at the limit. The label says the instant once away from now ("Limits · 17 Nov 00:29Z", the day alone in a narrow tile) |
| the look | minimalist (Dec 2026): a rest is a thin rounded line, solid to its minimum and faint past it; the duty and its FDP are rounded boxes (7px) in SOLID tones of the card (`DUTY_FILL` 13% ink, `FDP_FILL` 24% — the grid's lines stop at them instead of running through), the duty box with a hairline of its own so its part past the FDP (the post-flight half hour) reads in the dark theme too (the owner, Dec 2026: at 6% it was "almost hard to tell"), the FDP a soft hairline edge with a ROUNDED END of its own; on a duty still to fly the maximum is a dashed box of the WHOLE allowance, report to the latest on-blocks, that the FDP sits inside (one shared rounded start — the owner, Dec 2026: the FDP's end was "a straight line down" where a dashed continuation joined it); legs rounded, planned in the accent, flown in ink; duties not chosen at 35% |
| the pointer and NOW | the pointer is a 2px line in the accent over the BARS and `POINTER_REACH_PX` (7) past them each way (the owner, Dec 2026: "slightly longer"), no cap, at `pad` exactly (the owner, Dec 2026: the strip does not read to the minute, so a line its full height and a caret said no more); NOW is an inverted TRIANGLE (`NOW_MARK_W` × `NOW_MARK_H`) whose BASE is where the pointer line ends and whose tip points into the hours' row — so following now the pointer runs down into it (the owner, 22 Dec 2026: "the dot to be able to touch the line when it is now. But instead of dot use an inverted triangle. It can 'point' to a time"; before, a dot on the hours' line, "on-line with time axis") — in the ACCENT, the pointer's colour, edged in the card, both centred on their instants to the sub-pixel (`residual`); an hour figure within 15px of it gives way to it (the dot sat over "21", Dec 2026 audit). What is past is faintly shaded |
| now | it follows the clock until scrolled; let go within 10 minutes of now and it snaps home and follows again; the Now chip (`NowChip`) brings it back — a small accent capsule in the strip's top corner on the side now lies ("Now ›" / "‹ Now"), shown only away from now, the day labels under it left out; floated over the grid as a toast-like chip it hid the tiles and an open card (the owner, Dec 2026). Leaving and returning to the page KEEPS it where it was (the owner, Nov 2026: "it needs to remember last position") — following now if it was, held on the duty scrolled to if not; the page's activation no longer resets the pointer or the chosen duty. Each Now request is answered ONCE (a ref of the last one handled): the effect re-ran on every change of `placeAt`, i.e. every zoom, so after one visit to another tab each pinch threw the strip back to now (the owner, round 52). A zoom holds the pointer's instant |
| the stores | `hooks/use-deck-pointer.ts` — `pointer` (every frame), `settled` (after 140ms still), `nowRequest`; `hooks/use-dashboard-duty.ts` — the chosen duty id (the header's `publishDeckDuty` went with the header) |
| range | none — a window that slides (`deckWindow`, above; round 52 drew every duty and stopped two days past the ends, which the owner then asked to go on without end). Marks AND duty bars are drawn only round what is on screen (`shownBlocks`), so a career's duties are not all in the DOM; the day labels give way under the pointer's label (`DayLabels`) |
| a tap | anywhere on the strip — a duty, a rest, an empty stretch — brings the instant tapped to the pointer, smoothly (the owner, Dec 2026: "tapping on timeline should scroll to that position") |
| a duty RUNNING late | `withRunningDuties` (`duty-timeline.ts`, tested; the FDP page too): a duty with a sector not on blocks is still being flown — a sector off blocks with no IN is drawn to now past its scheduled IN, and once the planned FDP end has passed the FDP and the sign-off run on to now or to the landing a live source reported, by FLIGHT (`useLiveLandings`, add-only: keyed on the duty CHOSEN, the landing ended the duty, the choice moved on, the landing went with it and the duty ran on again — the owner's "constant flashing"); the clock alone never ends it — only the IN, that landing, the next duty's report or a day past the plan (`runningUntilMs`; capped at the FDP maximum + 3 hours it jumped to the next duty). So the pointer following now stays INSIDE the delayed duty and never passes on to the next (the owner, Nov 2026: "it should only move on to next when actual IN is recorded"); the rest after it starts an hour after the new sign-off, and the duty status counts rest from that landing too (`usePilotStatus`'s `restDuties`). Recomputed by the minute; the same array when nothing runs |

The header's duty MENU and the tile's strip are gone with it. `brief.duty.index`
is now steps from the DEFAULT duty — 0 now/next, > 0 later, < 0 past — and
every reader of "is this a later duty" asks `index !== 0`.

**The pointer's clock ROLLS, and a changed gate is a PLATE** (Dec 2026,
the owner: "go ahead with rolling digits and changed-gate plates"). The
timeline's pointer label writes its times through `RollingText`
(`components/ui/rolling-text.tsx`) — the day's digits too: only the digits
that change roll, as the owner's reference scrub timeline does it (read off its
source): each digit a clipped slot (`.digit-slot`, 1.2em) in which the OLD
digit rolls out (112ms) as the NEW one rolls in (170ms), both travelling 85% of
the slot with a fade, on `cubic-bezier(0.23, 1, 0.32, 1)` — up as the pointer
moves on, down as it goes back; nothing on the first paint, none under reduced
motion. Every character sits on the slot's 1.2em line (`.digit-char`): on the label's `leading-none` line "Dec", "Z" and "SGT" rode above the figures (the owner, Dec 2026). The first round rolled only the new digit 55% with the old one simply
gone, which the owner found flat beside the reference. A gate
the deck has SEEN change in the last 6 hours (`lib/utils/dashboard/gate-changes.ts`
— `noteGate`, `gateWas`, kept 3 days per device in `ooo:gates-seen:v1`,
`hooks/use-gate-changes.ts`; recorded only for published gates, never an
expected one) is drawn as the old gate struck through beside the new one on an
amber plate (`.gate-plate`, `GateChip`'s `legId`) — a departures board's flap.

**A time in a card takes the timeline there** (`TimeTap`, `requestDeckAt`;
the owner, Dec 2026: "tapping on different time, report, in, max, scrolls
timeline to specific time"). The duty card's Report, FDP Plan / Max (to where
the FDP ENDS — the last on-blocks, the latest), IN Sch / Max, Estimated IN,
Last Duty, Legal From, a standby's From / Until; the flight card's OUT / IN
(STD / STA, the recorded time or a source's — `LegEndTime.ms`), its Report and
the Turn (from the leg before's IN). A faint dotted rule under the figure says
it can be pressed; its hit area reaches past the text. The timeline goes there
smoothly (`goTo`, landing exactly on the instant) and KEEPS the card's duty
chosen while it travels and rests there (`pinned`): a max IN lies in the rest
after the duty, where the pointer alone would choose the next duty and change
the card under the finger. The pilot's own hand on the strip (a press, a
wheel, a key), the < / > or Now releases the pin. So does coming to rest within ten
minutes of now: the strip follows the clock again, and a pin left on an old
duty went with it. A tap on the strip itself goes through the same `goTo`, so
it lands on the instant tapped exactly, not the whole pixel a smooth scroll
stops on. The travel is the strip's OWN animation (`placeAt(t, true)`:
scrollLeft written per frame, 220–520ms eased out), never the browser's
smooth scroll: a touch during a native scroll animation only STOPS it and the
phone swallows the tap, so tapping the strip again before it settled did
nothing for a tap or two (the owner, Dec 2026). The pilot's own press, wheel
or key stops the travel (`stopTravel`); a tap mid-travel sets off from where
it is. Reduced motion jumps.

## Things to avoid

- Do not tie the Flight Deck timeline's height to the deck's WIDTH: `deckMetrics` reads it off the height alone (rows of about `TIMELINE_ROW_PX`, 58), and only the tiles' rows follow the columns. As one of the tiles' rows it followed the columns' rounding, so dragging the iPad's split made it taller, shorter, taller, and an open card under it the other way (the owner's recording, 22 Dec 2026)
- Do not count the timeline's marks from one far-off midnight — `clockMarks` takes the `midnight` function and counts each day from its own (a zone's offset is not fixed for all time)
- Do not subscribe the deck timeline itself, or the page, to the pointer — the strip re-rendered every mark and bar on each frame of a scroll, and the page every tile at each midnight crossed. A part that shows the pointer subscribes on its own (`PointerLabel`, `NowChip`, `JumpButtons`); a tile read on the pointer's day reads it in the tile (`useBriefAtPointerDay`); a gesture's handler reads `getDeckPointer()`. And do not zoom the timeline about the pointer on a pinch: it holds the time under the fingers, as the FDP chart does (`placeAnchor`)
- Do not end the deck timeline's FDP in a straight edge joined to a dashed one — the maximum is a dashed box of the whole allowance from the report, the FDP a box with its own rounded end inside it
- Do not read the chosen duty or the pointer through `useDeferredValue` — a deferred render is thrown away by every frame of the scroll (the timeline reads the pointer store), so the tiles changed only once the scroll stopped (the owner, Dec 2026). The duty is read as it is (one render per duty crossed); a face that reads the INSTANT subscribes to it keyed (`useDeckPointerKey` — the minute, the day), so it re-renders when its key moves and nothing else does
- Do not float a chip over the Flight Deck's grid for something the timeline owns — Return to Now is the timeline's `NowChip`; as a toast-like chip over the grid it hid the tiles and an open card. And do not put a widget dock back in the region card
- Do not let a time tapped in a card change the card's duty — `requestDeckAt` pins the chosen duty until the pilot moves the strip themselves; and route every card time through `TimeTap`, never a bare `onClick` on the figure
- Do not put anything on the deck timeline outside its absolute `[contain:strict]` wrapper — the pointer label's rolling digits change every frame of a scroll, and outside it each change laid out the whole page
- Do not draw a timeline date label that runs off the strip's edge — half a date read through the edge fade (`DayLabels` skips it); and keep an `EmptyState` inside the page's gutter (`px-panel`) like every other page's
- Do not step the timeline's < / > from the CHOSEN duty — from the pointer's instant (`neighbourDuty`); in a rest the chosen duty is the next one, and stepping from it skipped a duty. And do not give its marks fixed steps or a label without its room: `deckTicks` picks the interval so labels never overlap, on clock multiples so a zoom never moves them. Do not give it a figure under the hour (its 15m / 30m lines stay unlabelled), drop the year off a day outside the current one, round a tick's position, ring the chosen duty (it is lit, the rest dulled), draw the maximum at another height than the FDP's box, or hold its drawn window as a scroll position (`viewAt` is an instant — in pixels a zoom drew empty frames). And do not give it an end: it is a window that moves on round the pointer (`needsRecentre`), and a span drawn wider than `MAX_INNER_PX` is cut (bars too)
- Do not bring back a duty menu, or choose the duty anywhere but the timeline's pointer (`selectAt` → `setChosenDuty`). Do not set React state per scroll frame for it either: the pointer is a store, the duty is set only when it changes, and only the limits tile and the pointer's label read the pointer
- Do not place the deck timeline's pointer at 50% of its box, or read the pointer's instant off `scrollLeft` alone — the pointer sits at `pad`, the content's own origin, and a placement's remainder the scroll offset cannot take is moved onto the content as a transform (`residual`) and added back on every reading (`atPointer`); without it each zoom step put the instant up to half a pixel off the pointer (the bars shook) and the now line a pixel beside it
- Do not travel the deck timeline with the browser's smooth scroll (`scrollTo({ behavior: "smooth" })`) — a touch during a native scroll animation only stops it and the phone swallows the tap; the travel is the strip's own rAF animation, stopped by the pilot's press, wheel or key
- Do not reset the Flight Deck's timeline or chosen duty when the page is shown again — it keeps its place. And do not let a duty with a sector not on blocks end at its plan, or at any time of the clock's: `upcomingPlannedDuties` keeps it, `withRunningDuties` draws it on to now and `fdpEndOf` keeps it active until the IN, a live landing, the next duty's report or a day past the plan (`runningUntilMs`, the one rule) — or the pointer passes on to the next duty mid-flight
- Do not let the gap after a duty whose end is not known select the NEXT duty — it is `open` and reaches to the next report (`choosableOf`). And do not show a leg's or a duty's IN as the schedule once it is known: the logged IN, else a source's actual under "Live" (`timeRow`, the duty card's IN pair), "Sch" only while neither knows
- Do not turn the Flight Deck timeline with a mouse wheel on React's `onWheel` — it is passive and cannot stop the page, so one turn moved the strip AND the tiles under the sticky timeline. The native wheel listener turns the strip and stops the page (a sideways trackpad swipe is the scroller's own)
- Do not turn the Flight Deck to the next duty as the last leg goes on blocks — when the rest from it commences, on the timeline and in the default alike (`choosableOf`, `justFlown`)
