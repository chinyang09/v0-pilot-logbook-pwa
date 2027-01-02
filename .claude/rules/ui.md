---
paths:
  - "components/ui/**"
  - "components/swipeable-card.tsx"
  - "lib/utils/app-alert.ts"
  - "lib/utils/unsaved.ts"
  - "app/globals.css"
  - "components/app-status-overlay.tsx"
  - "components/check-row.tsx"
  - "lib/utils/selected-row.ts"
  - "app/error.tsx"
  - "app/not-found.tsx"
  - "app/global-error.tsx"
  - "app/?app?/error.tsx"
---

# How things look and are pressed: tiles, actions, menus, swipes, words

## Component Architecture

- Root layout is server-rendered; app content uses `"use client"`
- Context providers: Auth, Sync, Theme (root level), ScrollNavbar (app level)
- `KeepAlivePages` wraps page content in `app/(app)/layout.tsx`, keeping heavy list pages mounted across navigations (see below)
- Desktop uses split-panel layout (sidebar + detail panel, one CSS grid: `components/split-panels.tsx`)
- Mobile uses bottom navbar with swipeable interactions
- Responsive switching via `useIsDesktop()` hook

## The Action Surface — one look for everything you press

**A thing you press is a CAPSULE (or circle) on the control surface; a thing
you read is a rounded RECTANGLE on the card surface.** It used to depend on
where you were: glass capsules in the header, `bg-secondary` rounded squares
in the swipe panel, the (since removed) `…` cascade and the context preview, bordered
`rounded-md` boxes for `Button`, accent-coloured LIST ROWS for panel actions.
In the context preview the action row was the same flat slab as the flight
card above it, so the owner could not tell the actions from the card.

| Where | Is |
|---|---|
| the header's controls | flat `HeaderControl`s on `--chrome-control`, JOINED in a row (`header-controls.tsx`, below) — no glass, no shadow |
| the nav bar / sidebar, the calendar panel, the login card | a raised `Surface` (`--on-surface`, `--surface-shadow`) — no glass (Dec 2026). In the light the shadow is the Claude app's TEXT BAR, measured (Dec 2026): a white face, a ¾px hairline (#dcdcdc on white), and a soft shadow reaching ~9px below and ~3px to the sides. `.control-surface-float` takes the same |
| everything else you press — swipe actions, the preview's actions, `Button` (`outline` / `secondary`), panel actions (`ActionRow`), error and notice buttons | `.control-surface` — a FLAT capsule on `--control`, the palette's third layer: no rim, no shadow, no `backdrop-filter` |
| the primary act among several (Restore, Reload) | `.control-surface-primary` — the selected-thing fill |
| delete / sign out | `.control-surface-destructive` |

- **THREE LAYERS, told apart by TONE (Nov 2026):** the ground
  (`--background`), the CARD on it (`--card`), and the CONTROL on the card
  (`--control`) — each a generated step from the one under it, in every
  palette (`palette.test.ts` pins card/ground ≥ 0.03 and control/card ≥ 0.06
  in oklch L). They measured 1.05:1 card-on-ground and 1.01:1 button-on-card
  in the light theme — white on white — so a masked conic rim and a drop
  shadow on every button and card were all that told them apart: the noise the
  owner asked to cut. Light is the Claude app's, measured (Dec 2026): a band
  #f0eeec (L 0.951) over a sheet #f9f9f6 (0.982), white cards on the sheet
  told apart by their hairline (the test asks card/ground ≥ 0.015 in the
  light, 0.03 in the dark), grey controls (#ededea, 0.94) on cards, and the
  header's buttons WHITE on the band (`--chrome-control` — the palette's
  fourth tone: a button on the BAND, a step lighter than it in both themes,
  #2f2f2f on #0b0b0b in the dark; the owner: "our button is darker while
  background is lighter"). In the dark a card on the BAND's colour is a tone of
  its own (`--tile`, which `.dark .page-flat` makes its `--card`, with the
  controls and raised rows stepping up from it): darker than a card on the sheet. Cards carry a hairline border and NO
  shadow; the dashboard's blocks are solid `bg-card` (they were `bg-card/70`
  with a shadow, which belonged to no layer). The rim and the glass shadow
  stay only where a surface really FLOATS: `-float`, `.menu-surface`, the
  glass chrome. Measured at 4× on the logbook: the rim and the card shadows
  cost nothing either way — this is about legibility, not paint.
- **Two placements, two modifiers.** `.control-surface-inset` — set INTO a
  surface that clips (the swipe panel: the row has to clip, its content slides
  out of it) — drops the shadow, which the row's edge cut off into a grey band
  with a straight bottom on the light theme. `.control-surface-float` — over
  LIVE content (the context preview's actions) — is the same
  flat control lifted by a hairline and the menu's shadow. It was the glass's
  translucent face; the owner (Dec 2026): "no requirement to have glass
  buttons and surface anymore". `.menu-surface` (every menu) is flat too, on
  `--popover`.
- The shadow is the glass's own (`--glass-shadow`), not a hard black one —
  and on the LIGHT theme it is a CONTACT shadow (a 0.5px ring, a 1px contact,
  `0 4px 10px -6px`), not a bloom. It was `0 8px 28px` at 10%: ~36px of grey
  past every glass surface, so the open calendar cast a band under itself and
  each header capsule and the bottom bar sat in a smudge. The negative spread
  keeps the shadow inside the footprint, so a large surface blooms no more
  than a small one. A MENU, above the page rather than on it, takes
  `--menu-shadow` (a deeper lift held in the same way; the dark theme maps it
  to `--glass-shadow`).
- The surface lives in `@layer components`, so a call site's utilities still
  win. Unlayered it beat every Tailwind class, and the login page's outline
  button over the photo silently took the opaque face.
- `Button` is a capsule in every variant, and `sm` is `h-9`. `default` IS the
  primary surface and `destructive` the red one — the default used to be a
  solid accent pill, so there were two primaries for one job (Save Signature /
  Check Legality / Install beside Restore / Reload). `ghost` and `link` carry no
  surface, for a control with its own look (the login page's buttons on the
  photo). A dialog's buttons are `outline` + default, never a ghost inside a
  `GlassContainer` — glass over a flat dialog came out a near-black disc.
- The swipe buttons' pop spring is CAPPED at scale 1: they fill the row's
  height, so its ~10% overshoot sliced their tops and bottoms off at the
  panel's clip on every reveal.
- A panel's actions are `ActionRow` capsules in an `ActionStack`, under the
  content — not rows inside a `FormSection`.
- Kept as they are, on purpose: rows of a grouped list that OPEN something
  (settings sections, a time row) — they are navigation, not actions — and
  segmented tabs.

**A press is SEEN** (1 Jan 2027). The platform's grey flash is off and a phone has
no hover, so some eighty controls changed nothing under a finger: every picker row
of Settings, most of the flight form, the aircraft, airport and crew cards, the
Flight Deck's tiles; the few that did had seven tints between them, one of them
invisible on white. One rule now, in globals.css's BASE layer (`--press-tint`: 8% of
the ink in the dark, 11% on white, where less sank into the ground's own grey):

| | |
|---|---|
| a button, link or `role="button"` with no face | nothing to write: the base rule has it |
| a row that is a `<label>`, or a plain box holding buttons of its own | `press-tint` |
| a card with a face (`bg-card`) | `press-card` (its hover too) |
| bare words, a small icon | `press-fade`: a tinted box would be a square round nothing |
| a button inside something that answers already (`HEADER_BUTTON`, the search) | `active:bg-transparent` |

A control inside a pressed row answers for itself, and the row does not (a switch
excepted: pressing its label presses it). 40ms of delay, so a scroll that starts on
a row does not flash it.

## Unified Settings/Form Layout

Flight, crew, and aircraft detail/forms share one visual system so they look
identical:

- **TILES on a flat ground** (30 Dec 2026, the owner on the Claude app's settings:
  "reconstruct the looks like for like"), measured off that screenshot: a row is
  56px, 2px of the GROUND shows between two, groups stand 24px apart
  (`space-y-6`), a group's corners are 16px and a tile's inner ones 2px, no
  border, no divider line, 12px in from the screen's edge.

  | | |
  |---|---|
  | `FormSection` (`components/ui/form-section.tsx`) | the group (`.tile-group`), its caption OUTSIDE it, 13px in Title Case, never capitals; an `action` at the caption's end |
  | a value | INK, entered or only read (`ReadOnlyRow`, `ValueRow`); muted is a hint, or "—" for one not known, or "Select" for a choice not made (`SelectRow`). `ReadOnlyRow` is the ONE row of a fact: `sub` is what it is read against, `tone` (`near` / `over`) its state; Divert, Cancelled, the discretion form, the FDP page and Send to Sign had a copy each, bold, 46px, the red another red. One more of a list is `AddRow`, the whole row the button |
  | the row open beside its list | one tint in every list: `SELECTED_ROW` (`bg-selected`, `.on-selected`); it was 20% of the accent on a card and 10% on a row (2 Jan 2027) |
  | not available | `disabled:opacity-50`, everywhere |
  | its height | 56px and the gap, whatever is in it: a switch row is `py-3.5`, a 36px button in a row takes `-my-1.5` (1 Jan 2027: 52, 56, 60 and 68 stood in one list) |
  | a row | anything carrying `row-divider`: inside a `.tile-group` that is the 2px gap under it (a border in `--tile-gap`) with its corners; elsewhere (a list in a well, `.tile-inset`; a dialog; the brief) still the inset 1px line |
  | `MenuRow` (`settings-row.tsx`) | a destination: a 22px icon in ink, the name, and at the end what it is SET to, which gives way to the name; no chevron. Settings, Account, Import & Export |
  | the ground | `PageContainer`'s `flat` and every `DetailFormPanel`, the flight form too: the BAND's colour (`--chrome`) with no sheet, told to the shell by `useFlatGround` (`lib/layout/flat-ground.ts`, `html[data-flat-main|detail]`). Held only while the page is ON SCREEN (`usePageHiddenRef`): Aircraft, Airports and Crew stay mounted, and one visit to any gave the Flight Deck, the Logbook and the brief a flat page's inset mouth for the rest of the session (the owner, 30 Dec 2026). White tiles then stand apart in the light theme as well |
  | the mouth | what scrolls under the bar on a flat page goes through one of its own: the TILES' width and their 16px corner, no edge (`.sheet-corners` under `data-flat-*`; measured off the owner's video, 30 Dec 2026). None while the Summary's calendar hangs there (`data-calendar-over`) |
  | keep the sheet | the three surfaces a duty is flown from: the Flight Deck, the Logbook, the brief. "Not [all] pages have the 'card like' sheet": every other page is flat, Summary, FDP, Aircraft, Airports and Crew since 30 Dec 2026 |
  | a list of rows of their own | `.tile-stack` (its children), or `data-tile-row` with `data-first` / `data-last` on a virtual list's rows: 2px apart, the list's own first and last corners 16px, all others 2px, read by the card as `--tile-corner` (the logbook, Aircraft, Airports, Crew, the import review). Still ONE height a row (`ROW_GAP_PX` 2, `pt-0.5`) |
  | a card | 16px (`rounded-xl`), its edge `border-card-edge`: nothing in the dark, a hairline in the light on a sheet, nothing on a flat page. A tile's edge that MEANS something (the Flight Deck's amber and red) is then the only one drawn |
  | captions | no capitals anywhere (13px; 12px on a Flight Deck tile), but for codes, the timelines' dates and the MCDU |
  | a dialog | the same ground (`page-flat`) with tiles on it: the import's two, LogTen's, the photo check, the signing screen |
  | a button on the ground itself | `--control-face`: the header's tone there, `--control` on a tile |
- **`components/ui/settings-row.tsx`** — shared `SettingsRow` / `ToggleRow` /
  `ReadOnlyRow` (`px-4 py-4`, `row-divider`). Editable `SettingsRow`s are
  swipe-to-clear (wrapped in `SwipeableCard variant="row" separated`). Inline
  inputs are styled to **blend** like the flight form's "Flight #" field —
  `border-0 bg-transparent dark:bg-transparent shadow-none rounded-none
  md:text-base` (no box, same font size in edit mode).
- **Crew dedupe:** `hooks/use-crew-form.tsx` (`useCrewForm`) owns all crew form
  state + persistence; `components/crew-form-body.tsx` (`CrewFormBody`) is the
  shared presentational body. `components/crew-detail-panel.tsx` (desktop panel,
  glass actions) and `app/(app)/crew/[id]/page.tsx` (full page, incl. "new"
  mode) are thin chrome wrappers around them — navigation is delegated via the
  hook's `onSaved` callback.
- The flight form (`components/flight-form.tsx`) keeps its own inline row
  primitives and complex auto-save/calculation logic, but its `SwipeableRow`
  wraps the shared `SwipeableCard` and its rows use the same `.row-divider`.

## The polish pass (23 Dec 2026)

Every page, overlay, empty state and the sign-in screen looked at on a phone
and an iPad in both themes ("make the entire PWA UI/UX more polished and
refined"). What it settled:

- **A total is written as the rows it adds up** — `formatMinutesDisplay`
  (`lib/utils/time.ts`), the pilot's Durations format. The Summary read
  "71.6 h block" over a list of 8:00s, and the Legality Check "96.5h / 90h" beside
  a page saying 96:30/90:00. `formatDecimalHours` is gone.
- **The Summary's blocks are the app's groups** (`FormSection`, the caption
  outside), its flights rows of one.
- **A date is picked as a time is**: the sheet is named for its ROW, and over
  the wheels sit the whole date with its WEEKDAY and a Today capsule.
- **The first thing under a title starts at 16px on every page** — the reference
  lists pull up by their rows' own `pt-0.5` (`-mt-0.5`), the logbook's empty state
  has no gap of its own. Free text between cards is `px-1`, on the title's line.
- **Not in force yet is `--:--` for every figure**, not Total Time alone: Night,
  Day and the role times on a flight not flown.
- **Unavailable is said**: Passkeys and Member Since pulsed or stood blank for
  ever offline.
- **A panel set on a fresh LOAD is kept** (`use-detail-panel.tsx`): the
  provider's reset ran after the page had filled it, so reloading Account with
  Profile open lit the row over "Select a section".
- **An unknown record says so even over an empty list** (Aircraft).
- **A sector's length on its solid bar is the bar's contrast ink** (FDP
  timeline, `ON_SECTOR`); the halo is for a label over a tint.
- **A leg's block comes back where the late figures have given way**
  (`LegCardBody`, under 17rem with no "Live"): it was hidden for room nothing used.

## The design audit's rules (Android and iOS, Dec 2026)

From the owner's "Fix the design audit" (the audit doc: 10 bugs, 16
improvements, 2 cuts). What a new surface owes:

- **A modal plays its exit.** `useExitPresence(open)` (`hooks/use-exit-presence.ts`)
  keeps it drawn for `EXIT_MS` after `open` goes false and says `closing`;
  `useLeaveThen(onClose)` is the same for a surface its PARENT unmounts
  (`{open && <TimePicker/>}`): it plays the exit, then calls `onClose`. The
  scrim is its OWN layer so it fades without fading the surface:
  `.modal-scrim-in/-out`, with `.modal-sheet-*` (a bottom sheet),
  `.modal-pop-*` (an alert) and `.modal-rise-*` (the signature screen) in
  globals.css — panel curve in, `EXIT_MS` out, a fade under reduced motion.
  Wheel sheet, app alert and signature screen use them; the stock `Dialog`
  takes the card surface, 16px corners and the same clock.
- **A bottom sheet has a grabber and closes on a downward drag** of its top
  bar (past a third, or a flick — `useDragToClose` in `wheel-sheet.tsx`). The
  wheels keep their own vertical drags.
- **A destructive alert makes CANCEL the bold answer** (iOS), and starts on it.
- **A logbook card answers a press**: the settings row's tint
  (`bg-secondary/50`) 80ms after touch-down (a scroll never flashes it), kept
  ~140ms after a quick tap so it is seen, and under a hold a 98% ease from
  150ms (`.logbook-card-press`). Written onto the DOM, never into state.
- **A lit tab is not always the page on screen**: Logbook is lit on Currencies,
  FDP and Discrepancies, Flight Deck on the Summary. A tap there GOES to it
  (`atHome`, nav-pill.tsx); only on its own page is it the repeat tap below. It
  did nothing at all until 1 Jan 2027.
- **"Home" is where the pilot wants to go.** The header tap and a repeat tap
  on the chosen tab (`TAB_RESELECT_EVENT`) go through `scrollHome`
  (`lib/utils/scroll.ts`), which sends a cancelable `scroll-home` first: the
  logbook takes it and goes to TODAY (its top is the furthest planned
  flight). A repeat tab tap on a phone closes an open detail first.
- **Back on a phone's detail overlay is also a swipe from the left edge**
  (`components/edge-swipe-back.tsx`) — an installed iOS web app has no system
  one. Android's own gesture takes that edge first.
- **11px is the floor for words and figures** (iOS 11pt, Material 11sp). Kept
  smaller on purpose: chart ticks and axis labels (FDP timeline, deck
  timeline, headroom spark, currency dots, sun timeline), the badges inside
  14–16px circles and crew initials, and the month calendar's bars and day
  numbers, whose fixed 12px lanes are the owner's compact rows.
- **The app shell clears the left and right safe areas** (`.safe-x`): an
  installed iOS web app ignores the manifest's portrait lock.
- **The flight form names itself in the bar from the first frame**
  (`useCollapsingTitle(…, "shown")`).
- **Rest has a name for each figure**: "Rest So Far · Min" (so far/whole) on
  the FDP page, "Rest to Report" on the deck's duty card.
- **One drawer button at every width**: the header's hides while the sidebar
  is open, a phone's overlay sidebar included.
- **A switch is 28×48**, its knob stretching under a press, and taps.
- **Arranging the deck can go back** (the re-audit, 22 Dec 2026): Reset
  (`resetDeck`, the ↺ beside Add Widget) puts the default tiles and places
  back on every grid at once, with Undo; an added tile is scrolled into view;
  the resize bands are 32px with a bar grip; a menu's hints wrap instead of
  cutting (the Add Widget catalogue).
- **A figure not in force yet is not a zero**: Total Time on a flight not
  flown shows `--:--` and "Scheduled 2:05 · counted once Out and In are in";
  a deck leg with an IN and no block shows its schedule, not "0:00 hrs".
- **The window title is HELD** (`DocumentTitle` watches the head): the root
  metadata's "OOOI", streamed after a navigation, put the bare name back.
- **A pager's pages are all readable to a screen reader** ("2 of 2: " as
  text, never an `aria-label`: see "A tile is a button named by what is IN it"),
  and **a tap on its dots' row moves to the next page** (wrapping), never
  opening the tile's card (`PagerDots`' `onStep`).

## Helper words — only when necessary (the owner, 25 Dec 2026)

"You don't like that much helper words, only when necessary." Every sentence the
app can show was listed off its source and judged by one rule:

| A line stays when it is | A line goes when it |
|---|---|
| a figure, a name or a state ("Blank on 9 flights · 3 more signed or locked") | says what the label already says ("Times filled in for you" under Auto-Fill) |
| a warning, or what a tap cannot take back ("Yours can be put back for 90 days") | explains how the app works it out (the sun 6° below the horizon, 34 hours free of duty) |
| why something is missing ("Weather not counted: no forecast for your times yet") | tells the pilot how to use a control in front of them ("Tick what to take", "Swipe a session to…") |
| a format nobody could guess ("Two characters, e.g. TR, 3K") | repeats the figure beside it ("0:04 past the maximum" under "Est. IN 0:04 past max") |

- **A row that opens a section shows what it is SET TO**, never what it is for:
  Settings reads "Dark · Graphite", "CAAS · First Officer · TR", "8 of 12 on",
  "60 / 30 min" (`summary` in `settings/page.tsx`).
- A placeholder is "Add" for a note, "Optional" for a field that may stay blank,
  an example only where the FORMAT is the question.
- An empty state is its title and its button; one line under it only if it says
  the way in ("Import your reports, or add one by hand.").
- Nothing safety-related was cut to nothing: a TAF that does not cover the time,
  a SIGMET list that is the package's ("None on your route when it was issued"),
  defects "verify against the tech log", an old bulletin named as another flight's.
- A form whose status line comes and goes keeps its room once shown
  (`heldLine`, `DetailFormPanel`), now that no description stands there.

Found on the same walk: a DAY OFF is dated at home by the day it mostly is
(since `DayOff.date`, below) — on Zulu the Flight Deck read "Off 23 Dec" during
the duty of 23 Dec; and Import & Export counted comparisons whose flight is gone
("2 flights differ" over a page with none).

## Left unsaved, and first days (30 Dec 2026)

Walked as a pilot in a first week, not only on the owner's full logbook.

| Was | Is |
|---|---|
| a flight saves itself as it is typed, so a pilot leaves by Back; a new expiry date or a captain's changed card, which have a Save, went with it, unsaid | "Medical not saved · **Save**" (`DetailFormPanel`'s `unsaved` / `onKeep`, `showActionToast`), however it was left: Back, a tab, another row. Nothing after Cancel, a save, or a form not touched. `onKeep` writes the record and opens nothing |
| New Aircraft and New Airport, half typed, went the same way (1 Jan 2027); saved while still being looked up, an airport had its code, no name and UTC; its code changed for one nobody knows, it kept the name and position of the one before | "ZZZB not saved · Save"; Save waits for the lookup; what a lookup filled goes with its code (`filledRef`) |
| a flight, a crew card, an aeroplane, a pick for a flight or a delete that could not be WRITTEN (the phone full) told the console alone | "Couldn't save this flight" and its like, in the toast or over the form |
| "No Crew Yet" under three crew, all of them in Recent | nothing: everyone is above |
| "Select a deleted item" beside "Nothing Deleted" on a tablet | blank (`NOTHING_TO_SELECT`), and no Expand |
| "Import a report first", "Import your roster", "Search an airport's code to start" with no button | the button |
| Notes started by a code alone; "Hong Kong" was "Nothing Found" | the airports it could be (`AirportMatches`) |
| Leave's code with "SBYC" for an example; "Pick a runway" with none to pick; "1 sectors"; an airports list opening on 00AK | an example of its own kind; "Runways not loaded"; `plural`; numbered strips after Z |

## Said once, and folded away (25 Dec 2026)

The owner: "if you find certain areas too much info, it's okay to reduce, dedup,
declutter". Judged by the owner's own 333 flights and 105 crew cards: a row
never used is behind a `FoldRow` (`components/ui/settings-row.tsx`), a fact on a
page twice is there once.

| Was | Is |
|---|---|
| TIME: the block four times over (Total, P2, Multi-Crew, Cross-Country) on every flight | Total, Night, the role; "More Categories · Multi-Crew, Cross-Country 4:50" |
| LANDINGS: seven rows of zeros on a leg flown as PM; autolands and holds on no flight, IPC / ICC on two, a count corrected on five | Takeoffs & Landings: what it holds, and "Add or Correct" |
| Swap Crew, a row between the seats | in the section's header |
| "Counts in P1 once the PIC certifies it" on every PIC U/S leg | once, beside the choice in Settings › Logging |
| a crew card: Contact (nobody's filled), Options for one switch, and "This Is Me" on every colleague | Contact folded; Favorite in Details; This Is Me on the pilot's own card, or while no card is (`mayBeMe`) |
| the count and All Flights, two rows, on a crew card and an aeroplane | one row that opens them |
| a brief's section naming the flight over the switch that names it; F-PLN repeating the Departure and Arrival rows; the trip time twice | once |
| a NOTAM headed "FLW TWY CLSD DUE TO MAINT:" and no more | the words after the colon follow it while it is closed |
| Experience: a PIC U/S section repeating the signed hours | "90:46 signed" under PIC U/S, and Not Signed Yet straight after |
| the FDP chart's nine-item key, the roster's message, always open | Key, Preview |
| the four hour limits in Company Rules; the timezone under an airport's local time; Circadian under a card already headed EARLY | gone: the figure beside them says it |
| a simulator day twice, on the calendar, the list and the roster sent home; "SIM SIM" | `withoutLoggedSims` (`duty-runs.ts`): the logbook's own session |
| sick from a standby: "On leave" and "On standby" to the family | On leave |
| Available Day, and a Backup that has begun | "Nothing planned" at home; counted apart in the month ahead |

## Files that matter most here

- `components/ui/surface.tsx` — `Surface`, the ONE raised surface: the nav bar
  and sidebar (both morphs), the calendar panel (inlined in `LogbookCalendar`'s
  `panel` mode), the Settings › Navigation preview, the login card. Solid
  `--on-surface` (derived from `--card`), a contact shadow with a hairline
  (`--surface-shadow`), the corner a prop. No `backdrop-filter`, no rim, no
  press bloom.
- **The glass is GONE** (the owner, Dec 2026: "I want total removal of glass
  component … remove all glass surface and component"): `GlassContainer`, its
  five backdrop-filters, the conic specular rim, the press spotlight and
  ripple, `overBlur` / `quiet`, the drag lens's refraction, the header's
  `ChromeFade` blur. What painted ON the glass is now `--on-surface-*`
  (`--on-surface-fill`, `-accent`, `-active`, `-active-fg`, … — the same
  mixes, renamed), and the selected-thing fill is `--on-surface-active`.
- The header is the solid `ChromeBand` and the page a rounded sheet — see
  "Chrome Overlays".

## Things to avoid

- Do not float glass or a blur fade over a dialog's scrolling list. The import review's header and footer floated over its cards on glass — seventeen `backdrop-filter`s (the segmented tabs, two glass buttons, two `ChromeFade`s) re-blurred on every scroll frame: 23 frames over 50ms in a short scroll at 4×, worst 550ms, against 1 frame (117ms) as a plain card, and on a phone the cards faded out under ~300px of blur before reaching the title. A dialog is header / scroller / footer bands on its own surface, with `Button` outline + default. `SegmentedTabs` is on `.control-surface` for the same reason — it always sits in a panel over a flat backdrop
- Do not use `alert()`/`prompt()` for a form's errors or input — inline `role="alert"` text and inline fields. And do not let a flight form render nothing for a missing or binned flight; it says which
- Do not draw a line, a border or a shadow between or round the tiles of a menu or form, put a caption inside its group or in capitals, or space groups by less than `space-y-6` — `FormSection` and `row-divider` are the look; and do not give a new page of rows a sheet (`flat`), or a page of cards none
- Do not give inline form inputs a visible box — keep `border-0 bg-transparent dark:bg-transparent shadow-none rounded-none` so they blend with the row (and `md:text-base` so the font doesn't shrink in edit mode)
- Do not draw a boxed field in a form — `DateRow`, `TimeRow` (`duration` for a length of time) and `SettingsRow` in a `FormSection`, which takes one header `action` (remove this section)
- Do not hang an inline icon on a text line beside its label — a flex box; the sidebar's glyphs sat 2–3px high on the baseline. And keep a sidebar row at least 40px (`min-h-10`)
- Do not draw an "or" over a rule — two rules with the word between; with nothing opaque under it the rule struck the word through
- Do not say one fact on both ends of a row ("Not Logged TR491 TR491", "Medical expires · Medical") — the second place says what the first does not: the day, how long it is valid
- Do not leave a skeleton up once the ask has failed — "Unavailable"
- Do not let `SettingsRow`'s placeholder take the field's `uppercase`, or size a short code field under its placeholder ("NON", "E.G. WSSL")
- Do not use a flat `bg-black/50` for a modal overlay — use `MODAL_SCRIM`; black at 50% is invisible over a dark app and turns the light theme into grey mush
- Do not put a padded `CardContent` in a bare `Card` — the shadcn `Card` carries `py-6 gap-6` of its own, so the two stacked: the currency, discrepancy and duty cards each had ~24px of empty band above their header and below their last line, and every `EmptyState` sat in 72px of top padding. A card whose content brings its own padding takes `py-0 gap-0`
- Do not write "..." in anything a pilot reads — "…", as the app's other 60-odd status lines; and a stored route is shown with en dashes (`WSSS–WIII`), as every page writes one
- Do not hand-roll a form dialog — a form for a record chosen from a LIST opens in the detail panel (`DetailFormPanel`); the `RegionSheet` shell went unused once every form had moved there and is gone (Dec 2026), and the signature pad keeps only its bounds (`useContentRegionStyle`, `components/ui/region-sheet.tsx`). A choice among a few answers is a checked LIST, not a dropdown. The currency form was a centred modal of boxed inputs with a full-width button and read as a different app. Mount the form only while open and key it on the record, so `useState` initialisers seed it — never a reset effect
- Do not thin the rim by dropping the conic's FLANKS — iOS's controls have a hairline you can see ALL THE WAY ROUND, and at flanks of ~0.05 three-quarters of the perimeter had none. Keep the lobes concentrated (that is what reads as light on a curve) and the flanks around 0.22; the ring's WIDTH (`--softness`, and `.Highlight`'s padding with it) is the separate knob, and it is only free to be fine BECAUSE the flanks hold the continuity
- Do not use a native `<select>` (laid over a row or bare) or a Radix Select for a choice — it is `ChoicePicker`/`OptionMenu`, the app's own menu on the glass face. The platform's control is a different thing on every device and like nothing else in the app. And give the trigger the whole row, never a corner of it
- Do not hand-roll a suggestion list under a field — `SuggestionList` (`components/ui/suggestion-list.tsx`) is the one (an inset well, 44px rows, inset dividers), and `AircraftTypeSuggestions` and the add-aircraft / add-airport candidate lists all render through it; the aircraft form, panel and page each carried a bordered `hover:bg-accent` web dropdown
- Do not take a dialog's button that OPENS another record as its `onClick` — wrap it in `DialogClose` and open once the dialog has closed (`afterRef`, `photo-review.tsx`); the dialog's history entry popped the selection back
- Do not put a segmented choice back as a pair of filled rectangles — it is `SegmentedTabs` (the action surface, a sliding indicator, `h-9` segments), as in the import dialogs, the Legality Check and the custom palette's vividness and depth (`components/ui/segmented-tabs.tsx`). And measure its segments from ONE ResizeObserver: reading `offsetLeft` in a ref callback that is rebuilt on every selection forced a layout per tap and attached a new observer to every segment each time, never disconnecting the old ones
- Do not put an action back on the card surface (`bg-secondary`, `bg-card`, `bg-muted`) or give it a rectangle's corners — a thing you press is a CAPSULE or circle on `.control-surface`, a thing you read is a rounded rectangle. On the card surface the context preview's action row read as more card. And do not use the REAL glass (`GlassContainer`) for an action that sits over a scrim, a row or a panel: the painted surface is the same look with no `backdrop-filter`, and these pop in on exactly the frames a readback would cost most
- Do not let a menu cross out of the panel its control belongs to — `regionFor` bounds `place` and `placeOver`; and do not drop `from.fill`, or a lit control turns into plain glass on its menu's first frame
- Do not leave the control visible under a morphing header menu — the control's surface is hidden while the menu is open (`from.hide`, from `controlBox`). Keep its `glyph`, start it from the SURFACE (`[data-hc]`) with its own four corners and fill, never the bare button
- Do not open a header menu by SCALING it from its button — a scaled radius is not the button's corner. It is a clip from the button's exact box and radius (`placeOver`'s `from.clip`), with the shadow on a sibling layer
- Do not bring glass back in any form — no `backdrop-filter` surface, no translucent face, no specular rim, no press bloom or spotlight (the owner, Dec 2026: "total removal of glass component"). A raised surface is `Surface` (`--on-surface`, `--surface-shadow`); what is painted on it is `--on-surface-*`, solid
- Do not give a menu that grows out of its control a box-shadow beside its clipped face — its lift is a drop shadow on the wrapper (`--menu-drop`, none in the dark), its hairline an inset ring inside the clip; a full-shape shadow round a face still opening showed as dark corners
- Do not copy the A–Z rail, a pinned Favorites / Recent group, a wheel sheet's Cancel | Save shell or a form's Cancel | Save header pair into a page — `useAlphabetRail`, `PinnedSection`, `WheelSheet` and `useCommitActions` are the one copy each
- Do not hand-roll a spinner — waiting is one thing and should look like one thing. `PageLoading` is the route-level state (every `loading.tsx`, the keep-alive Suspense fallback) and `PanelLoading` is the detail-panel one, both in `components/ui/page-loading.tsx`. The aircraft, airports and crew pages each carried an identical copy of a `border-2 border-primary border-t-transparent` ring, so waiting for a pane looked like a different kind of waiting depending on which tab you were on
- Do not give a highlight more than 2px of its control round it — the nav bars (a 56px tab in the 60px bar, 40px in the 44px pill) and `SegmentedTabs` (`p-0.5`, `h-10` segments) keep 2px, so a highlight fills its control but for a hairline (the owner, Nov 2026: at 4–6px a highlight read as a smaller thing floating inside it). The dashboard's period is a header control (`HeaderControl` + `HEADER_BUTTON`), not 24px solid accent pills
- Do not say a search found nothing while the table it searches is still loading
- Do not give a sheet or full-screen surface a height the phone has only upright — look at it at 844 × 390 too (`sideways:`)
- Do not print on a page what the control beside it, or the row over it, already says — the flight on a brief's section under the sector switch, a timezone under its local time, a count over an All Flights row, a condition that was every hour
- Do not give a page's grid an implicit column (`grid` alone): a row that will not wrap widens it past the screen — `grid-cols-[minmax(0,1fr)]`; and look at a new page at 317px wide
- Do not choose a label for the room it has by the SCREEN where the row can stand in half of one (`@container`, `PhotoTimesRow`): an iPad held upright cut "Read Times from Photo"
- Do not add a form with a Save without `unsaved` (and `onKeep`, writing the record alone): what was typed must not go with the panel unsaid; and do not pass it for a form that has only been opened
- Do not show "none yet" off the rows left under the pinned ones, a "Select a …" beside an empty list, or an empty page that names a thing to do without its button
- Do not cut a menu row's name for its value, or give it a chevron
- Do not put a border back on a card but through `border-card-edge`, a coloured stripe down a card's side, a caption in capitals, or a sheet under a page that is not the Flight Deck, the Logbook or the brief
- Do not mute a fact because it cannot be edited, write a selected row's tint by hand (`SELECTED_ROW`), or draw an "Add …" row of your own (`AddRow`)
- Do not hang an "Add …" that adds to a list as a capsule under it: it is the list's last row (`AddRow`); and do not box a field in a form on a flat page (the callsign's stood in a box nobody could see, 1 Jan 2027): `SettingsRow`
- Do not give a form with Cancel and Save a title longer than "New Currency": at 360px that is all the bar has
- Do not draw a button under 36px without `grow-hit` (globals.css: 44px to hit, 2px past its sides), put a runway's choices in a row that scrolls (the one picked stood cut off at the edge: six to a line, wrapping), or hold a row to one line whose second part can be long: the inbound's own flight ran off an iPad's tile (`TileRows`: the smaller part goes under)
- Do not write a read-only row of your own, or leave a choice not made blank; do not name a role by its stored word ("PICUS"): `roleLabel`
- Do not tell a pilot on a phone to use a + the panel covers: a "Not Found" carries the button; and a missing flight has no title and no camera in the bar (`drawn`, `use-form-scroll.ts`)
- Do not write an `active:bg-…` of your own — the base rule, `press-tint`, `press-card`, `press-fade`; and do not put the base rule in `:where`, where Tailwind's button reset beats it
- Do not wait for a panel on a sheet: `PanelLoading` and `PanelMessage` stand on the flat ground every panel has
- Do not light a row in the list while a NEW record's form is beside it (`useCreating`): a captain stood lit beside "New Crew"
- Do not show an empty state for a read that FAILED ("Couldn't Read Your Flights", with a Retry)
- Do not ask a question (`appConfirm`) while a Radix dialog is still up: it holds the focus and turns taps off on the whole body, and closing through its history entry dismisses the question with it. Ask once the dialog has CLOSED (`DialogClose` and its `onOpenChange`)
