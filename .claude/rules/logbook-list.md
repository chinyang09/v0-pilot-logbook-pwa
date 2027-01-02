---
paths:
  - "app/?app?/logbook/**"
  - "components/flight-list.tsx"
  - "components/flight-card-body.tsx"
  - "components/flight-quick-actions.tsx"
  - "components/flight-context-preview.tsx"
  - "components/duty-card*.tsx"
  - "lib/utils/logbook-*.ts"
  - "lib/utils/flight-sort.ts"
  - "lib/utils/virtual-scroll.ts"
  - "hooks/use-calibrated-row.ts"
  - "hooks/use-alphabet-rail.ts"
  - "components/ui/pinned-section.tsx"
  - "components/ui/fast-scroll*.tsx"
  - "lib/utils/menu-lock.ts"
---

# The logbook's list: one card height, duties in it, search, the card's gestures

## The Logbook's Virtualized List

`components/flight-list.tsx` uses `@tanstack/react-virtual` with dynamic
measurement, and there is one non-obvious rule holding it together: **every
flight card must be the same height.**

When a measured row turns out taller or shorter than `estimateSize`, the
virtualizer keeps the view stable by programmatically scrolling by the
difference — and a programmatic scroll **cancels an in-progress momentum
scroll** on touch. Jumping into the middle of the list and then scrolling UP
walks through rows that have never been measured, so the correction fired on
almost every row: the list stopped dead and needed another swipe, over and
over.

Three things keep the delta at zero:

- **The gap between two cards is `ROW_GAP_PX` (2px, the tiles')**, the same as
  every other card list's `pt-0.5`. It was 8, which read as separate items rather than
  a list. It is the row wrapper's bottom padding, and the list's bottom spacer
  subtracts it, so the last card still rests on the shared line.
- The two optional rows in `flight-card-body` reserve their line (`min-h-[1.25em]`,
  which is `leading-tight` at their font size) so a flight with no aircraft or
  no crew is not a shorter card. **Do not drop those** — a variable row height
  brings the corrections straight back.
- `estimateSize` is **calibrated ONCE** from the first row that lays out (it was
  104 against a real 110), and after that nothing is measured at all. Not
  measuring is the point: the virtualizer can never discover a size it did not
  expect, so it can never correct the scroll offset, and the list's total height
  stops changing as you scroll (measured: a constant 13376px, where it used to
  creep upward as rows were measured). One-shot for a second reason too —
  feeding every row's measurement back into the estimate is a `setState` in a
  ref callback, and two rows disagreeing by a fraction of a pixel ping-pong it
  until React tears the page down with "maximum update depth exceeded".
- `getItemKey` keys the size cache by **flight id**, not index — keyed by index
  the cached heights get misattributed the moment the list changes, so a delete
  or re-sort hands row N whatever used to be there.

Measured after the fix: jumping to the middle and scrolling up 40 steps
produces **zero** scroll corrections.

**The airports, aircraft, crew and roster lists follow the same rules**, through
ONE hook — `useCalibratedRowHeight` (`hooks/use-calibrated-row.ts`), which the
logbook uses too. The three reference lists measured every row
(`ref={virtualizer.measureElement}`), and on the airports list (~29k rows) a
four-flick fling spent ~370ms at 4× in the virtualizer: each new size rebuilds
the measurement cache for EVERY row. Their cards are two truncated lines — the
crew card's second line is a no-break space when empty, the aircraft card's
description truncates instead of wrapping — so one measurement is exact.

**`getItemKey` must be a STABLE function** (`useCallback` on the list). The
virtualizer memoises its measurements on `getItemKey`'s identity, so an inline
arrow is a full pass over the list on every render — and the page re-renders
on every scroll-driven range change. Measured on the airports fling: the page's
render 108ms → 15ms inclusive.

**One A–Z rail and one pinned group for all three** (Dec 2026 audit — each
page carried its own copy): `useAlphabetRail` (`hooks/use-alphabet-rail.ts`)
lights the letter of the first row on screen as the list scrolls and answers a
tap on a letter (★ the pinned block, else `scrollToIndexSettled` to the letter's
first row, the scroll not moving the lit letter while the rail drives it); its
`letterOf` is a module-level function per page (`railLetter` of the ICAO, name
or registration; `null` for a pinned favourite). `PinnedSection`
(`components/ui/pinned-section.tsx`) is the Favorites / Recent group above the
alphabet: a caption and its tiles, as any other group.

## The roster IS the logbook, with its duties on (Nov 2026)

The roster drew the logbook's flights anyway, and a flight could be added on
one page and a duty only on the other — so there is ONE page, `/logbook`. Its
list (`FlightList`) takes the roster's duties as cards among the flights
(`buildLogbookRows`, `lib/utils/logbook-rows.ts`) when the calendar's
Duties menu says "Calendar and List" (`useListDuties`). There is no duties
button in the logbook's header any more: the one control lives where duties
are looked at.

| | Rule |
|---|---|
| order | one newest-first list: a duty sorts as a flight would — UTC date, then report time against the flight's out time, a whole-day duty last in its day; on a tie the flight first. A flight's place never depends on whether duties are shown |
| the card | `DutyCardBody`: the flight card's four lines and its HEIGHT (the list positions every row at one calibrated height — measured 102px both): date column, report — length — release (UTC, as the flight cards), the code with its icon, the description, "Called out HH:MMZ" for an activated standby. Told apart by the duty type's colour on the date and code and a stripe down its leading edge — at the calendar's WEIGHTS: a standby keeps its full colour, every other duty the muted ink and a softer stripe (`DUTY_CARD_TONE`), so a run of days off does not out-shout the flights |
| runs | consecutive whole-day duties with the same kind, code and description are ONE card ("3 days … to 14 NOV"), at its last day; a swipe bins the whole run and Undo brings it back. The calendar draws a run as ONE bar by the SAME rule (`groupDutyRuns`, `lib/utils/roster/duty-runs.ts`): a day off or leave is the whole day whatever window it carries, a same-day duplicate folds in, the description is whitespace-folded |
| a run is a PERIOD | it opens as one (`dutyRunOf`): From / To move its ends, its fields change every day of it, and its DAYS are listed under it — tap a day to change only that day (`duty:day:<id>`, `dutyDayKey`), swipe one to remove only that day. A new duty can be entered over several days at once |
| selection | a duty is `duty:<id>` (`dutyRowKey`) — its period —, one day of it `duty:day:<id>`, a new one `duty:new:<date>`; the shell renders `LogbookDutyPanel` for any of them, as it renders `FlightForm` for a flight id |
| + | with duties hidden, a new flight in one tap; otherwise a menu — Flight or Duty (on the calendar's chosen day, else today; nothing is written until saved) |
| search, ↑↓, calendar | search terms match a duty's code, description and kind; the arrows step through rows of both kinds; a calendar day lands on the first row COVERING it (`scrollToFirst`, `rowCoversDate`) |
| `/roster` | a redirect to `/logbook?duties=1` that carries a selection across; `?duties=1` (the dashboard's duty links) turns the duties on and drops itself |

**The roster still stores ONE ENTRY PER DAY** (`lib/utils/duty-period.ts`),
and a period is how the pilot sees and edits those days, not a different
record. The company report lists each day on its own row; a re-import matches
each day by date + code (`bulkUpsertScheduleEntries`); each imported day has a
derived id (`duty:<date>:<code>`) so two devices importing one report land on
one record; and paragraph 5 counts days off one at a time. A period save is a
PLAN over its days (`planDutyPeriod`): a day it keeps is patched only where it
differs, a day it lost is binned (soft), a day it gained is created — or, when
the same duty (type + code) already sits on that day, adopted rather than
doubled. One consequence to know: a re-import still re-creates a day the
report carries that the pilot changed to another code, because the report is
the authority on whether its duty exists.

Roster is in no nav, tab picker or keep-alive list; a stored "roster" tab is
folded into Logbook (`normaliseNavTabs`, `lib/utils/nav-tabs.ts`), as Account is
into Settings. FDP lights the Logbook tab.

## Ambient: the app is already where the pilot is (Nov 2026)

Three places where the app knew the answer and still made the pilot find it:

- **The logbook OPENS AT NOW** (`logbookNowIndex`, `lib/utils/logbook-now.ts`).
  The list is newest first, so every rostered flight sits ABOVE the last one
  flown: with a month ahead it opened on a flight three weeks away and the one
  being logged today was thirty rows down. On its first rows of a mount it
  scrolls so the NEXT flight to fly (the earliest unflown one dated today or
  later; a leg with OUT and no IN counts) is at the top, what was just flown
  beneath it, the rest of the roster a scroll up. Once per mount, never over
  a selection (`revealFlight` owns that), index 0 — as before — when nothing
  is ahead. It waits for the calibrated row height, so the offset is exact.
- **The flight form points at the next time to stamp** (`nextStamp`). On a
  flight dated within a day of today, the first of OUT / OFF / ON / IN still
  blank carries the PRIMARY NOW; the others stay outline. Four identical NOW
  buttons were four things to choose between at the moment the pilot has the
  least attention to spare. Its accessible name says so ("Out now, next").
- **The tablet's dashboard panel opens the cell that matters** (see
  "CURRENCY and LIMITS").
- **A past sector with no times is a GAP, and every page says so**
  (`isUnloggedPast`, `lib/utils/logbook-now.ts`). A flight whose UTC ARRIVAL
  day has ended (an overnight sector keeps until its own arrival day is over)
  with no OUT/IN is not "scheduled" any more: the logbook card drops the
  accent and reads "not logged" in amber where the block time sits, the
  calendar draws it amber, and the legal page carries a
  `Not Logged` CAUTION requirement (`LegalityInput.unlogged`, the last 90
  days, oldest first) whose remedy is "Log TR491 (7 Nov)" and whose panel
  opens the flight. An unflown sector counts toward nothing, so a missing one
  quietly understates recency and the limits — it drew in the accent, as if
  still ahead. Simulators are never flagged (a session may record no times).
  "Today" is the UTC half of `useDayKey()`'s key (`utcDayOfKey`), and the key
  is ZERO-PADDED (`dayKeyOfDate`): it was "2026-12-3", which sorts after
  "2026-12-22", so on the 1st–9th of every month the whole roster from the
  10th to the 29th read "not logged" (the owner, 3 Dec 26) — and the crew
  history dropped those flights from "next together".

**Decluttered in the same pass:** a comparison card no longer explains itself
in a sentence under every row ("Your entry is on record…") — the held side is
lit; only an accepted card's days-left line stays. The Summary's "Sim" figure
shows only for a period that had a session. The light theme's
`--status-warning` is an OCHRE, oklch(0.54 0.135 65): amber TEXT clears 4.5:1
on a caution cell's tint and still reads as amber (at hue 85, L 0.5 it was
olive and read as black beside the ink — the owner, Dec 2026); critical is an
orange (0.55 0.17 40) between it and the red, and a caution cell's figure
reads `text-status-warning`. For the same reason a LIGHT palette's accent
carries 1.6× its seed's chroma (to 0.22, within the gamut) and Graphite's
hue is 258 — a low blue at the seed's chroma was a navy that read as ink.

## Files that matter most here

- `components/flight-quick-actions.tsx` — the flight card's extra actions (Next
  / Return / Repeat / Share / Lock) and the button they are drawn on
  (`QUICK_ACTION_ITEMS`, `ACTION_TILE_PX`, `actionTileClass`,
  `ACTION_LABEL_CLASS`). They live in ONE place: the context preview's action
  row (below).

  **The `…` cascade that repeated them out of the swipe panel is GONE** (design
  audit, the owner's call, Dec 2026: "Both cuts"). It made four gestures on one
  card and two menus for one action set; on iOS (Mail, Messages) and in
  Material a swipe holds one to three DIRECT actions and a long press holds
  everything else. So the swipe LEFT is Delete only, the swipe RIGHT is
  Briefing, and the hold is the one home of the rest. With it went its reopen
  guard, its capture-phase swallow, its portal and the swipe action's
  `keepOpen`. Do not bring a second menu back into the swipe panel.

  Each action is a 64px CIRCLE on the action surface (`.control-surface
  .control-surface-float`, see "The Action Surface") carrying its icon over a
  `text-xs` word — the SWIPE PANEL's own button, not a shape of its own. One
  word each, and the icons are **aeroplanes distinguished by ATTITUDE** (three
  identical planes distinguished nothing; a relational set was tried too):

  | | Icon | Reads as |
  |---|---|---|
  | Next | `PlaneTakeoff` — nose up, leaving | the onward departure |
  | Return | `PlaneLanding` — nose down, coming back | the reverse leg |
  | Repeat | `Plane` — level, unqualified | another one like this |

  That last one is **"Repeat", never "Copy"** — copy reads as putting something
  on the clipboard, and what actually happens is that a whole new flight is
  created.

  While the preview is open the rows are made UNTOUCHABLE
  (`lib/utils/menu-lock.ts`): `SwipeableCard` sets `pointer-events: none` on
  its root and passes `drag={false}`, so nothing behind can be dragged,
  focused or activated, and a touch that misses the row still scrolls the list
  behind it natively. A `useSyncExternalStore` module store carries the flag,
  so the cards get it in the same commit the menu opens.
- `components/flight-context-preview.tsx` — the PRESS-AND-HOLD context
  preview. A hold lifts one row out of the list, shows the detail the compact
  card has no room for (the four OOOI times, block, flight, night, reg, and
  remarks if there are any) and puts the same action set in a row beneath it.

  It is a LOOK: you are scanning the list, you want to know more about one row
  without leaving your place, and a hold is the gesture that has always meant
  "tell me about this". Since Dec 2026 it is also the ONE home of the card's
  actions beyond Delete and Briefing (the `…` cascade went, above). While the
  hold runs the card shows its pressed tint at 80ms and eases toward 98% from
  150ms (`.logbook-card-press[data-holding]`), so the preview does not arrive
  as a surprise; the scale clears the moment the preview opens over it.

  Its scrim dismisses only a tap that STARTED on it (`scrimPressRef`): the
  finger lifting off the hold is the same gesture, and an engine may still
  turn that release into a click — which lands on the scrim, since the card
  has moved out from under the finger — so the preview closed the moment it
  was let go.

  Its positioning wrapper is `pointer-events-none` with the card and the action
  row taking pointers back. The wrapper spans nearly the whole screen so the
  card can be centred, and with pointers on it swallowed almost every tap meant
  for the scrim — on a phone, where hardly any scrim is left uncovered, that
  meant the preview could not be dismissed at all.

  **It GROWS OUT OF the row you held, and goes back into it — by TRAVEL and
  a CLIP, never a scale** (Nov 2026, after the FLIP below was rejected through
  several rounds as not natural). The whole card — compact body, signature,
  the detail grid — is laid out ONCE, at its resting size, from the first
  frame, `position: fixed` on the held row's box. Two things animate: its
  POSITION (`x`/`y`, from the row to the middle of the screen with its action
  row under it) and a CLIP, `inset(0 0 calc(100% - <row height>px) 0 round
  <the row's corners>)` → `inset(0 0 calc(0% - 0px) 0 round 16px)`, that starts as exactly
  the row and opens downward over the detail. So the first frame IS the row,
  and nothing is ever scaled — the header menus' technique (a clip from the
  control's own shape), which the owner judged right. ONE tween for both
  (`OPEN` the panel curve at 240ms, `CLOSE` the 180ms exit — the motion
  rules; it was a spring, 0.42s with a little bounce). The card's height is
  read by a ResizeObserver; until it lands the card sits on the row, clipped
  to it, so there is no blank frame. The detail rises in a beat behind the
  clip's edge on the open and STAYS while the clip closes over it — fading it
  first left an empty box collapsing. The lift is a sibling shadow outside the
  clip, arriving once the card is mostly open; the actions sit under the
  card's RESTING place and pop in there, leaving at once on the close. The
  overlay unmounts on the card's own `onAnimationComplete` (a timer is only
  the safety net).

  **It keeps the ROW's width, on a tablet too** — it travels to the centre of
  the screen at that width. Widening meant laying the compact body out wider
  than the row, which a clip from the row cuts off at the arrival time.

  **What it replaced, and why** (so it is not rebuilt): a framer `layout`
  projection (a FLIP) — the card laid out collapsed on one commit and expanded
  on the next, the difference animated as a SCALE with every block
  counter-scaled. Filmed frame by frame, its close faded the detail at once
  and left a large empty box being squashed while the compact body slid inside
  it on its own correction, and its open stretched the border and corners
  before the radius correction caught up. A FLIP grows a box by scaling it;
  a card that keeps its size and is revealed has nothing to distort.

  The hold that drives it is the one that was removed from the ACTIONS menu,
  and it keeps every hard-won guard: it cancels on any movement past
  `HOLD_SLOP` so it never fires on a scroll or the start of a swipe, and when
  it fires it dispatches a synthetic `pointercancel` on `window` so framer
  cannot carry a half-started drag into the overlay (that was the ghost swipe).
  The same `menu-lock` applies, so nothing behind the scrim is a hit-test
  target.

  **A press on one of the row's CONTROLS is not a press on the row.** The
  pointer hooks are on `SwipeableCard`'s OUTER container, so the swipe panel's
  buttons are inside them — and a thumb resting on Delete or Briefing for the
  450ms this hold takes is an ordinary tap, not a long press. The hold bails
  when the press begins on a `button`/`a`/`input`/`textarea` or inside
  `[data-swipe-actions]`.
- `lib/utils/derive-flight.ts` — what a derived flight carries. Everything that does not change between two legs (aircraft, crew, role) and NOTHING that is a record of a specific flight having happened (OOOI, takeoffs/landings, signature, lock, import + sync stamps) — copying those forward would fabricate a logbook entry.
- `components/signature-dialog.tsx` — signing, full screen. Orientation-agnostic by construction: the surface fills what is left after the chrome, and the strokes are normalised to their own bounding box, so a signature drawn in landscape renders identically in portrait.

  **"Full screen" means the CONTENT REGION, not `inset-0`.** On a phone those
  are the same thing — the dialog sits above the bottom nav, so covering the
  viewport is right. On a tablet they are not: the sidebar and the nav pill
  draw above it, so `inset-0` put the signing surface *behind* them and the top
  of it was unreachable. It takes the main panel plus the detail panel instead:
  `top: --chrome-top` / `bottom: --chrome-bottom` (the same clearance every
  scroller gets — and `--chrome-bottom` is already tier-aware, collapsing to
  the home-indicator inset at ≥1120 where the nav pill is at the top), `left`
  stepped across by `SIDEBAR_WIDTH_PX` **only while the sidebar is actually
  PUSHING** (below 1120 it is an overlay floating over full-width panels, so
  the content region has not moved), and the panel gutter either side. The
  `left` transition matches `PushSidebar`'s, so it travels with the content
  rather than snapping across after it. Measured at 1180: sidebar closed
  `left 12 … right 1168, top 52`; open `left 211` (199 + the 12px gutter).
- `lib/utils/virtual-scroll.ts` — `scrollToIndexSettled`. A dynamically-measured list needs the scroll re-issued until the arriving rows have measured, and convergence has to be read off the ELEMENT's `scrollTop` (`virtualizer.scrollOffset` is written by the scroll listener, so it always looks unchanged in the same tick).

## The place waits for the duties (Jan 2027)

With duties shown, a reload on the iPad found the open flight's place among the
flights, and then 300 duties arrived above it. The list stays on its skeleton
until they are read (`dutiesPending`, the `?duties=1` link included).
`e2e/logbook.e2e.ts` holds it.

## Things to avoid

- Do not draw a past sector with no OUT/IN as scheduled — `isUnloggedPast` makes it a gap (amber "not logged", a `Not Logged` caution on the legal page). And do not flag a simulator that way, or a sector before its UTC arrival day has ended
- Do not make the logbook's opening scroll run more than once per mount, or over a selection — after the first rows it is the pilot's list, and a programmatic scroll cancels a momentum scroll on touch
- Do not order flights anywhere but `lib/utils/flight-sort.ts` — the order must be TOTAL (date, then actual-or-SCHEDULED out time, then departure, then id) or rows move on their own: a new flight sat at the top of the logbook until the next refetch and then jumped, and reading `outTime` alone treated every unflown sector as 00:00 so scheduled flights sank below completed ones on the same day. An optimistic cache write inserts with `insertFlightSorted`, never by prepending
- Do not reintroduce search CATEGORIES on the logbook, or a search panel under the bar — search is the header's (`HeaderSearch`), the typed text filters live and a query of several words ANDs its words. The old category tabs were a precondition (typing did nothing until one was picked)
- Do not let flight cards vary in height, and do not put per-row `measureElement` back on the logbook list — the virtualizer corrects the scroll offset when a measured row differs from the estimate, and a programmatic scroll cancels a momentum scroll on touch (that is the "scrolling up stops every row" bug). Keep the optional rows' `min-h`, keep the calibration ONE-SHOT (feeding every row back in is a setState loop that crashes the page), and keep `getItemKey` on the flight id
- Do not rely on an overlay's event blocking alone to keep cards still — while a menu is open `SwipeableCard` sets `pointer-events: none` on its root and drops `drag` (`lib/utils/menu-lock.ts`). Intercepting events only covers the events you thought of, in the order an engine happens to send them; removing the row as a hit-test target covers all of them, and the touch still reaches the scroller behind it so the list keeps scrolling. The lock is a COUNTED hold (`setMenuOpen(true)` takes one, `false` releases one): with a single flag, whichever overlay's cleanup ran last decided the answer, so a menu closing as another opened could unlock the rows under the one still up
- Do not bring back a separate roster page or a List | Roster switch — the roster is the logbook list with its Duties on (`buildLogbookRows`, `useListDuties` — the calendar's switch is its own), one + adds either kind, and a stored "roster" tab goes through `normaliseNavTabs`. A duty card must stay the flight card's exact height (`DutyCardBody` mirrors `FlightCardBody`'s fixed line boxes), or the virtualised list starts correcting its scroll
- Do not put per-row `measureElement` on ANY virtualised list of same-height rows (airports, aircraft, crew, logbook) — calibrate once with `useCalibratedRowHeight`, and keep the card one height by construction (truncate, reserve empty lines). And never pass `useVirtualizer` an inline `getItemKey`: its measurements are memoised on that function's identity, so a new arrow per render rebuilds every row's position on every scroll-driven render (29k rows on the airports list)
- Do not look for a word under four letters inside a place's name, or match a search tag by `includes`; and do not put the count back inside the search field
- Do not match a logbook search term exactly — go through `lib/utils/logbook-search.ts` (squashed fields, the route and date forms, the word fallback); and do not split a bare day number off a date in the word fallback
- Do not animate the context preview by SCALE again (a `layout`/`layoutId` FLIP, or a `scale` on the card) — it is laid out once at its resting size and moved (`x`/`y`) and revealed (a `clip-path` inset from the row's own box, `round 12px`). A FLIP squashed an empty box on the close and stretched the corners on the open, and put the virtualised rows into framer's measurement pass if a `layoutId` was used. Keep the card at the ROW's width, keep the detail under the closing clip rather than fading it first, unmount on the card's `onAnimationComplete` (never a timer of the close's own length), and anchor on `[data-slot="card"]`, not the row wrapper
- Do not give the context preview's backdrop a blur — it is a plain darken (`SCRIM`). Full-viewport `backdrop-filter` layers each sample the one below, so the whole stack recomputes every frame their opacity changes, and that landed on exactly the frames the card is travelling. Giving it its own short clock helped and was not enough; the reference implementation this morph was measured against has no blur either. A DIALOG's backdrop keeps its blur — nothing is animating a card behind it
- Do not let a `useVirtualizer` measure its scroller with TanStack's default `observeElementRect` — pass `observeElementRect: observeRectAfterLayout` and `initialRect: viewportRect()` (`lib/utils/virtual-scroll.ts`). The default reads `offsetWidth`/`offsetHeight` in the layout phase of the commit that mounts the list, a forced layout of the arriving page (~240ms of the first Crew visit at 4×). And keep `data-index` on every row even where nothing measures: `scrollToIndexSettled` finds the row by it, and without it the A–Z rail's correction never lands (the row stops under the header)
- Do not put `transition-all` on a flight card — its visibility is toggled by the context preview, and `transition-all` animates `visibility`. Measured: hidden→visible still computes `hidden` for the FIRST FRAME, so the overlay unmounts and the row is blank for a frame (the flash on collapse); visible→hidden holds `visible` for the whole 150ms, so the source row shows through the opening morph as a second copy of the same flight. `transition-colors` is what the hover/selected states actually wanted
- Do not let the flight card's press-and-hold fire on a row whose SWIPE PANEL is open — the actions are showing and the card has been pushed aside to reveal them, so a press there is aimed at a button, not at holding the card. `SwipeableCard` publishes `data-swipe-open` for exactly this (unconditional, unlike `data-swipe-active`, which is scoped to `separated` rows because it drives their divider morph)
- Do not tear the context preview down on the dismissing tap — the morph runs BOTH ways, so closing collapses it back onto the row first. And keep the source row `invisible` while it is up, or the copy opening on top of it shows the same flight twice through the scrim
- Do not let the flight card's hold arm from a press on the row's own CONTROLS — the pointer hooks sit on `SwipeableCard`'s outer container, so the swipe buttons are inside them, and a thumb tap on Delete or Briefing outlasts `HOLD_MS` on a phone. Bail when the press starts on a `button`/`a`/`input`/`textarea` or inside `[data-swipe-actions]`
- Do not put the flight card's ACTIONS back behind a press-and-hold — they live in the swipe panel behind `…`. A hold is an invisible gesture that nothing advertises, and as the actions menu it competed with the swipe and the scroll for the same pointer. The hold now drives the CONTEXT PREVIEW instead, which is a different job (a look, not a menu) and the one thing a hold has always meant; it still needs the movement cancel and the synthetic `pointercancel`
- Do not scroll a row to `--chrome-top` — the quick-scroll rail parks it at `--chrome-clear`, where a list's first card sits, not against the bar's edge
- Do not scroll a dynamically-measured virtual list by asking the virtualizer where a row is — every offset it can give you is built from `estimateSize` for the rows it has never measured, so `scrollToIndex`/`getOffsetForIndex` are wrong by however far the estimate is off. `scrollToIndexSettled` scrolls roughly, then MEASURES the row in the DOM and corrects by the difference, which is exact
- Do not judge a virtual list's scroll convergence by `virtualizer.scrollOffset` — it is written by the scroll listener, so reading it in the same tick as `scrollToIndex` always says "unchanged" and the retry loop gives up after one pass
- Do not return from `useCalibratedRowHeight` without publishing the height when the remembered guess was exact — whatever waits for `rowHeight > 0` (the logbook's open at now) never runs; skip only the re-measure (`heightChanged`)
- Do not give a fast-scroll label a fixed width narrower than its text — a year ("'26") bold and scaled ran off the screen; the items are `min-w-5` and the logbook's year rail sits 6px inside the edge, over the cards' own right padding (`RAIL_CLEAR_CLASS`, `pr-6` — the A–Z lists' rule). Do not give the logbook's cards a column OUTSIDE them for the rail again: they were 20px narrower than every other list's (the owner, Dec 2026); the context preview takes the same padding (`railClear`)
- Do not act on "whatever is open" after an action on one row — compare the ids first
- Do not write a corner on a row of a list: `--tile-corner`, by its place (`tile-stack`, `data-tile-row`); and a preview that grows out of a row starts from the row's own corners (`cornerOf`)
