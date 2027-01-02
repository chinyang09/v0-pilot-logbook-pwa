---
paths:
  - "components/logbook-calendar.tsx"
  - "components/calendar-panel.tsx"
  - "components/month-stack.tsx"
  - "lib/utils/roster/calendar-bars.ts"
  - "lib/utils/text-fit.ts"
  - "hooks/use-flip-push.ts"
  - "components/dashboard/dashboard-calendar-panel.tsx"
  - "hooks/use-calendar-spans.ts"
---

# The month calendar, its panel, and the list it pushes

## The month calendar is BARS — one calendar everywhere (Nov 2026)

The owner's model was a desktop calendar app: a grid of day cells with what
each day IS laid over it as bars. `LogbookCalendar` draws that for the logbook,
the roster and the dashboard alike, on the calendar's raised panel; the layout is
`lib/utils/roster/calendar-bars.ts` (pure, `calendar-bars.test.ts`), the data
`useCalendarSpans` (the logbook's flights + the roster's duties, in the display
zone).

| | Drawn as |
|---|---|
| a flight inside one day | that day's cell, full width, ONE line: "248 WMKP" — no airline designator (`shortFlightNumber`) |
| out and straight back | ONE bar, "248/9 WMKP", named for the turnaround (`isReturnOf`: the very next flight, the reverse route, the same airline, within 8h) — a four-sector day of two returns is two bars, not four and a "+1" |
| a flight or timed duty across midnight | from the MIDDLE of its first day to the MIDDLE of its last — half of each cell |
| all-day duties on consecutive days with one code | ONE bar ("Paternal Leave", "LOFF"); leave reads its description, other duties their code |
| a bar leaving a week row | continues on the next row, its cut ends square |

- **SIX week rows, always, and compact** (`WEEK_ROWS`; a row is a 12px day
  line + three 12px lanes + 1px — 49px). A calendar that grew and shrank a row
  as the months turned moved the list under it, which the owner called
  disruptive; at 62px a row a phone showed two and a half flight cards under
  it. Measured at 390×844 with no status-bar inset: the panel is 342px and 4.1
  cards show under it (3.5 at 360×780). The header row's controls are 28px
  tall, their hit areas grown to 36px by a pseudo-element.
- **THREE lanes per day, one line each — or TWO lines where there is room**
  — the owner's reference fits three items a day and ten characters ("TRxxx
  WARR") on a line. Inter is wide: those ten characters are ~53–58px of 9px
  type and a phone's day is ~46–51px, so a label is CONDENSED horizontally by
  exactly what it needs (`lib/utils/text-fit.ts`: canvas `measureText`, cached
  per label, `scaleX` with a floor of 0.7, re-measured once the web font
  loads) rather than set in a second typeface. A flight whose label would be
  condensed past 0.85 takes a SECOND line instead ("456/7" over "WMKP") —
  but only where the lane under it is EMPTY across its whole range
  (`layoutWeek`'s `wantsTwoLines`; the lanes are packed one line each first,
  so taking a line can never push another item out of sight). Where neither
  fits, the number alone. Measured: no label clipped at 390, 360 or a 1180
  two-month layout. What a day has past three lanes is counted beside its
  number ("+1"). Clipped at the floor, never ellipsed — "TR56…" loses the
  digit that says which flight.
- **A day keeps or drops its one-line airports TOGETHER.** Decided per bar, a
  triangle read "100", "101 WMKP", "102 WSSS" — one label a hair wider than the
  next. A two-line bar is not part of that decision.
- **A PANEL calendar, not a calendar on a panel — and what is written on it is
  SOLID.** Every item is a bar (`barTone`, `DUTY_BAR`, `HUE`) whose hue is
  MIXED into `--on-surface` (`color-mix`), so nothing behind the glass shows
  through it. Another month's bars fall to a faint tint with muted ink, never
  `opacity` (that let the glass through). A round of bare coloured text was
  rejected by the owner: neighbours in one lane ran together. Bars leave a
  3px gap (`BAR_INSET_PX`).
- **Two WEIGHTS, by what the logbook is FOR** (the owner, Nov 2026: it is a
  flight log; duties explain the roster and help recall the flying). LOUD —
  filled in their hue with dark or accent ink: a FLOWN flight (the accent),
  a SIMULATOR (teal) and a STANDBY (amber, a commitment that can become a
  flight). Outlined — a 1px inset ring over a light tint: a flight still TO
  FLY (the accent: outlined = not yet) and a past sector NOT LOGGED (amber,
  a gap). QUIET — a 12% tint with `text-muted-foreground`: ground, training,
  positioning, other, and every rest day. It was the other way round: every
  duty sat at a 30% tint with saturated text while a flown flight was a pale
  wash, so a month of days off out-shouted the flying. Quiet is FILL and
  weight, never contrast — every label measures ≥ 4.5:1 in both themes.
- **REST days are ONE hue** (green): a day off and every leave — annual,
  sick, parental — on the calendar and on the list's duty cards alike
  (`isRestDay`, `lib/utils/roster/duty-runs.ts`). LOFF grey beside leave green
  read as two kinds of day.
- **Another month's days are SHADED, not painted** — a translucent darkening
  (`bg-black/[0.14]`, `/[0.45]` dark) the glass shows through; a solid fill
  read as a slab under the calendar (and `/[0.07]` was too faint to tell the
  month apart). They are TAPPABLE: the calendar moves to that month (a pair
  two months, unless it is the other pane) and the day is chosen.
- **No circles.** In-month day numbers are the label ink (`--on-surface-label`),
  another month's faint. **TODAY** is a 2px accent RULE across the top of
  its day — the calendar's one solid accent mark — over a soft accent wash,
  with its number bold in the accent ink. **The chosen day** is an INK
  outline (2px `--foreground`) drawn in a layer ABOVE the bars, so a bar
  through the day cannot hide it, over a light lift, number bold ink. Ink,
  not the accent, because an accent outline is a flight still to fly; and a
  grey fill on grey glass (the round before, with a badge) was "as good as
  nothing". A range's ends are bold numbers on the selected-thing fill.
  "Today" follows the clock (`useDayKey`), so a calendar left open overnight
  moves it.
- **The grid is ONE tab stop per month** (the chosen day, else today, else the
  1st) and the ARROWS move between days, a week up or down
  (`onGridKeyDown`); past the month's edge the calendar moves with the focus.
  Every day a tab stop put 42 presses (84 with two months) between the header
  and the list. The focus outline sits INSIDE the day
  (`outline-offset: -3px`): outside it, the row's paint containment cut it off.
- **Today is on both calendars.** The dashboard's moves to the month that
  holds today and chooses nothing (a tap there is one end of a range).
- **Two months are a fixed odd|even pair on every page** (`pairStart`,
  `lib/layout/panel-mode.ts`). The dashboard anchored on the period's end as it
  was, so a December end showed Dec|Jan and a step moved it out of phase; it
  snaps now, except while the wheels are up (the month being chosen is the
  left pane) — closing them snaps it, on the logbook as on the dashboard (the
  logbook left a wheel's February as Feb|Mar, and every step after it out of
  phase).
- **The wheels take a touch WebKit sends as non-cancelable.** The library
  started a drag only on a cancelable `touchstart` (and settled only on a
  cancelable `touchend`), and on the owner's iPhone the calendar's wheels did
  not move at all — iOS delivers a touch as non-cancelable when it has not
  routed that region's listeners synchronously. The patch drags whatever the
  flag says and `[data-rwp]` carries `touch-action: none`, so the page cannot
  pan under the drag either way.
- **The grid runs to the glass's edges but for its RIM** (`RIM_CLEAR_PX`,
  2px on the sides a pane reaches and the bottom) — a dual pane's right half
  ruled off from its left — and its bottom corners follow the glass's
  (`cornerRadius` less the clearance), so a lit corner cell follows the
  material's curve. Flush to the edge, a duty bar running off a week row, a
  range's fill or the chosen day's ring sat over the rim (a ~2px ring painted
  UNDER the contents) and the calendar lost its edge there.
- **The day's width is read in a ResizeObserver** (`data-cal-week` /7), never
  in a commit, and each week row is `contain: layout paint`.
- **Bars take no taps.** A tap is the DAY's, which the page scrolls to.
- **The header is the MONTH on the left** — "November 2026", the month bold
  and the year light, the control that opens the month/year wheels — **and
  the tools on the right**: Today and the **Duties** menu.
- **Duties is ONE control with three states** (`useDutiesView`, a per-device
  module store): Hidden / On Calendar (the default) / Calendar and List. The
  combinations are not equal — the month with its roster while the list shows
  flights alone is the common case; duty cards in the list with the
  calendar's duties hidden is one nobody asks for — so two independent
  switches (the round before) offered a useless state and made the common
  case two taps. A page with no list beside it (the dashboard) offers Hidden /
  On Calendar. Simulator sessions are logbook entries and show in every
  state.

## ONE Calendar Panel (`components/calendar-panel.tsx`)

The logbook and the dashboard were already rendering the same
`LogbookCalendar`; what made them look like two different calendars was
everything AROUND it. `CalendarPanel` owns that wrapper now, and a page
supplies only what genuinely differs — the logbook picks a single date, the
dashboard picks a range.

| | was (dashboard) | is (both) |
|---|---|---|
| open | spring-in floating card | collapsing height on `PANEL_MOTION` |
| width | `max-w-md` | the full panel width |
| radius | 24 | 20 |
| material | its own surface | transparent inside the panel's surface |
| dual month | never | when the layout allows |
| month picker | a second "MMM YYYY" label in the ACTION BAR | the calendar's own header (`onHeaderPress`) |

That last row is the one worth stating twice: the action-bar month label is
exactly what the logbook removed for saying the same thing twice, and it was
what grew the left action group into the centred nav pill. The dashboard still
had it.

**It is the TOP OF THE SHEET** (the owner, Dec 2026: "edge to edge … so it
forms a smooth continuation"): no side inset, the sheet's colour
(`.calendar-sheet` sets `--on-surface` to `--background`, and the
`--on-surface-*` mixes are re-declared on it so they mix against that face),
its top corners the sheet's radius under the band's fillets, its bottom
corners the panel's 20px with the surface shadow over the list.

The calendar stays MOUNTED, its box at `height: 0` while closed so its natural
height is always measurable, and `onNaturalHeight` reports it — which is what the
logbook's list spacer reserves, and the dashboard's summary too
(`DashboardCalendarSpacer`). **Both pages PUSH their content; neither floats
the calendar over it.** The dashboard's used to float, and the period's hero
figure read through the calendar's glass between the day numbers.

**A range fills its DAYS** — square cells in the accent (`--on-surface-accent`),
the ends the selected-thing fill (`--on-surface-active`) with bold
`--on-surface-active-fg` numbers. It was the soft tint (today's too), and the dashboard's chosen period
read no stronger than one lit day. The
per-week-row capsules it used to be drawn as went with the edge-to-edge grid:
every other lit day (today, the selected one, another month's) is a whole cell
between the day rules, and a capsule inside them read as a different control.
The **absorb** logic stays in the logbook
(`handleCalendarHeight`): only the ResizeObserver moved.

## The Logbook's Floating Panel (the calendar)

The calendar lives in an absolutely-positioned stack at `--chrome-top`, and
the list reserves its height in its `topSpacerHeight` (the search moved into
the header, Dec 2026 — "The header", below). Two things make that work:

- **`overflow-anchor: none` on the list scroller.** Growing the spacer is how
  the panels push the list down. Browsers' scroll ANCHORING exists to stop
  exactly that: when content above the viewport grows it bumps `scrollTop` by
  the same amount so the view doesn't move. The result was that opening the
  calendar pushed the list only when it happened to be scrolled to the very
  top, and the compensating adjustment was reported as a downward scroll —
  which is what hid the nav pill. With anchoring off the push is identical at
  every scroll position (measured: 358px at scrollTop 0, 600 and 1500, with
  `scrollTop` unchanged).
- **The list is PUSHED on a transform, not by an animated height**
  (`useFlipPush`, `hooks/use-flip-push.ts`). The spacer takes its new height
  in ONE layout; the content after it starts where it visually was and slides
  home on a WAAPI transform, the delta read in a ResizeObserver callback
  (after layout, before paint — no flash, no forced layout). Animating the
  spacer's height re-laid out and repainted the whole list every frame — half
  the calendar's cost: measured at 4×, calendar open 9 → 3 frames over 33ms,
  close 4 → 1, paint 329 → 154ms. The dashboard's summary spacer does the
  same. `absorbSpacerDelta`'s no-animation case passes `animate: false`.
- **One clock, and no height animated** (Dec 2026, the motion rules). The
  calendar's box takes its height in ONE layout and the calendar SLIDES on a
  transform (`.cal-panel-in` / `.cal-panel-out`, `--cal-h`): down out from
  under the header opening (`PANEL_MS` 240 on the panel curve), back up
  closing (`EXIT_MS` 180), the box keeping its height until the slide ends
  (`phase` in `CalendarPanel`, `onAnimationEnd`; under reduced motion the
  animation is 1ms so the end still fires). The list it pushes moves on the
  same clock and curve (`useFlipPush(…, PANEL_MS, PANEL_EASE, EXIT_MS)` —
  growing on the panel time, shrinking on the exit), so the calendar's foot
  and the list's top are one edge. It was a 300ms height transition on
  `MORPH_EASE` (a layout of the panel on every frame). Stowed (`visibility:
  hidden`) once closed; never animated on a mount that starts open.

**The calendar follows the list by the row at least HALF on screen**
(`FlightList`'s `handleScroll`: the first row whose card midpoint is at or
below the line the rows pass under — the scroll offset less `topGapPx`, the
open space above the first card). It took the first row with ANY pixel left,
so a card all but gone under the calendar still named the day, and it ignored
that gap. The day changes as the next card takes over that half, in both
directions.

**Search is the HEADER's search** (`HeaderSearch`, Dec 2026 — it was a
token field in a floating panel under the bar, with chips that ANDed). Typing
filters live; one query of several words matches when every word is inside
some field ("TR647 WSSS", below), which is what the stacked chips said.
Closing it clears it, because a hidden filter quietly narrowing the logbook is
the kind of thing you don't notice for ten minutes.

**A term is matched SQUASHED, not exactly** (`lib/utils/logbook-search.ts`,
`logbook-search.test.ts`). Both sides are lowercase letters and digits only,
so "9vnca", "9V NCA" and "9v-nca" all find 9V-NCA; a flight number drops its
leading zeros and is also findable by its digits ("TR0288", "tr 288", "288");
the route is a field of its own in both codes ("WSSS-WICA", "sin kno"); the
date in the forms a pilot writes one ("7 Nov", "07 nov 26", "2026-11-07",
"nov 2026"). A term of several words that matches nothing whole matches when
EVERY word is inside some field ("ming tan", "wica wsss") — except when a word
is a bare day number, or "8 Nov" found TR288 in November. The haystack is
built once per flights array (`flightSearchFields`), so a key costs only the
comparisons.

**A search answers what a pilot asks** (25 Dec 2026; "Bali", "ILS 20R" and
"unsigned" found nothing, and a count said nothing of the hours):

| | Rule |
|---|---|
| places | an airport's name, city, state and country, handed in by the page (`SearchKnowledge.placesOf`, read only while the search is open). A word of FOUR letters or more, or every captain Tan is also Tan Son Nhat |
| tags | matched WHOLE, never inside a word ("signed" is in "unsigned"): an approach's type, runway and both together, `signed` / `unsigned`, `pf` / `pm`, the role, `locked`, `autoland`, `nightlanding` — the flown ones only on a flight that was flown |
| people | the crew card's own spelling too (`cardNameOf`): a report cuts a name at 20 letters. Cabin crew by name |
| exact first | `findEntries`: where the text IS some entry's whole field (a captain called Ng, flight 288), those are the answer, not Teng and 2880 |
| a date | "7 Nov" is that day: it matched 17 and 27 Nov (`DAY_FIRST`) |
| what it came to | "6 flights · 11:32" (`searchMinutes`: block flown; for a search of simulators alone, theirs) over the list, STICKY under the header (`headerContent`). It was a count inside the field, which on a phone left no room for the text |
| scroll | the results start at their top; cleared, the list goes back to where it was read |
| `?q=` | the same search from elsewhere, applied with no keyboard: All Flights on a crew card, an airport and an aeroplane (`AllFlightsLink`), a type of approach on the Summary |

The category tabs (Flight / Aircraft / Airport / Crew) are **gone**. They were
a precondition rather than a refinement — with none active `filteredFlights`
ignored the query completely — and once a term matches any field, stacking
terms expresses everything the categories did without the mode.

## Things to avoid

- Do not remove `overflow-anchor: none` from the logbook scroller — growing the top spacer is how the floating panels push the list, and scroll anchoring exists to cancel exactly that (it bumps `scrollTop` to keep the view still). With it on, the calendar only pushed the list when it was already scrolled to the top, and the compensating adjustment read as a downward scroll that hid the nav pill
- Do not leave a collapsed panel's content painting — the calendar is mounted at `height: 0` (its natural height must stay measurable); `CalendarPanel` hides its content (`visibility`, so it is still laid out) once the close has finished, and shows it on the commit that opens it
- Do not give the calendar's slide and the list's push separate clocks — both are `PANEL_MS` on the panel curve growing and `EXIT_MS` shrinking, or the panel opens and the list catches up afterwards as a visible second stage. And do not animate the calendar's height again: its box takes its height at once and the calendar slides on a transform
- Do not step the dual-month calendar by one month — the panes are a fixed odd|even pair, so a step moves two; stepping by one swaps which side each month is on. The pair only re-anchors when the top flight card leaves it entirely
- Do not name only the anchor month while the calendar is showing two — the header and the month picker both cover the pair
- Do not let the calendar's HEIGHT depend on its width — the rows are a fixed height, which is what lets a single month (`SINGLE_PANE_PX`) be wider than a dual pane (`MONTH_PANE_PX`) without the width toggle resizing the calendar under the flight list. Give both modes the one header row (a per-pane caption was 12px of difference), and keep a cap in the split layout: uncapped, a single month stretched across the wide panel for the frames before the dual-month switch caught up
- Do not draw a calendar day as a bare number with a dot, or give a page a calendar of its own — every calendar is `LogbookCalendar`'s bar grid, fed by `useCalendarSpans` and governed by its own Duties switch. Keep a flight without its designator ("248 WMKP", condensed by `text-fit.ts`, never a second typeface), a return pair ONE bar ("248/9 WMKP"), a second line ("248/9" over "WMKP") only where the lane under it is empty, a day's one-line airports kept or dropped together, three lanes a day, every item a tinted bar (bare text ran together) with a flown flight, a simulator and a standby FILLED and every other duty a quiet tint (the flying is what the calendar is for), today a top rule and the chosen day an ink outline above the bars (never a circle), a midnight crossover on HALF of each day, a run of all-day duties ONE bar, and SIX rows of one fixed height in every month
- Do not group a run of duty days anywhere but `groupDutyRuns` — the calendar and the list each had their own rule, so a day off with a window was "all day" on its card and a half-day bar on the calendar, and two codes sharing a description were one bar but two cards. And do not let the schedule parser give a day off or leave a window: converted to UTC, a Local Base 00:00–23:59 LOFF moved to the previous day
- Do not split the duties control back into two switches, and do not put a duties button back in the logbook header — it is ONE three-state menu in the calendar's header (`useDutiesView`), default On Calendar
- Do not paint a calendar bar translucent (`bg-x/20`, `opacity`) or fill another month's days solid — what is ON the glass is solid (`color-mix` into `--on-surface`), and another month's days are a translucent shade the glass shows through. And do not inset the grid from the glass: it runs edge to edge and takes the glass's bottom corners
- Do not bring back the month-capsule grid or a year stepper in the calendar's month/year picker — it is two wheels, live, closed by the date selector; and in the dual layout it takes the RIGHT pane with the month being chosen still drawn on the left. Keep `WHEEL_ITEM_PX` small enough that the wheel fits a dual pane's grid, or the panel grows (or clips) when it opens
- Do not animate a spacer's `height` to push content — it lays out and repaints everything after it every frame. Push with `useFlipPush` (one layout, a compositor transform)
- Do not float a calendar panel over content that is not scrolling under it on purpose — the page reserves its height (`onNaturalHeight` → a spacer on `PANEL_MOTION`, with `overflow-anchor: none` on the scroller), or what sits beneath reads through the glass between the day numbers
- Do not give a page its own copy of the calendar's wrapper — `CalendarPanel` is the one presentation, and the logbook and the dashboard both render it. They drifted into looking like two different calendars once already (radius, width, glass, dual month, and a duplicate month label in the dashboard's action bar)
- Do not derive the calendar's dual/single mode from a ResizeObserver on the page — read `usePanelDualMonth()`. A measurement lands a frame behind the resize, and in that frame the calendar renders the outgoing mode at the incoming width (the "flash" on the collapse)
- Do not print a four-digit year in the logbook's month label — in dual mode ("Jul – Aug 2026") the left action group grew far enough to reach the centred nav pill
- Do not bring back the three-panel month carousel. It measured its container height from a ref taken "at rest" that had never been taken on the first entry into dual mode, so the calendar collapsed to 8px, and its end-of-animation handler tested `dataset.animAnchor` against `data-anim-anchor=""` — the empty string, which is falsy — so it never recovered. A dual step moves the pair by TWO months, so there is nothing sliding across to animate
- Do not compensate the list's scroll when a floating panel OPENS or CLOSES — that push is the whole point of `overflow-anchor: none`. `absorbSpacerDelta` is only for the calendar changing SHAPE while already open, and that commit must also drop the spacer's transition, or an eased spacer drifts against the one-shot correction
- Do not inset the calendar panel from the sheet or give it a colour of its own — it is the top of the sheet (`.calendar-sheet`)
- Do not pass `CalendarPanel` inline handlers — it is memoised, and the logbook re-renders on every selection; its callbacks are stable (`useCallback`, state read through refs)
- Do not read "today" for a calendar off the phone's date — `useCalendarToday`, the clock its days are laid out in
