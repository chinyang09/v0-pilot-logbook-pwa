---
paths:
  - "components/ui/**"
  - "lib/utils/shortcuts.ts"
  - "lib/utils/haptics.ts"
  - "components/native-feel.tsx"
  - "hooks/use-dialog-focus.ts"
  - "lib/utils/radio-keys.ts"
---

# Readable, reachable, pressed: contrast, focus, targets, keys, vibration

## Readability and Touch Targets

**Accessibility is measured, not assumed** — axe-core over every route plus an
open flight, both themes (Nov 2026: zero violations). Run again 1 Jan 2027 over
the pages, the deck's cards, the calendar, the sidebar, the time picker and the
brief; what had slipped since:

| Was | Is |
|---|---|
| the chosen tab's label 4.39:1 in the dark, a menu's chosen row and a lit capsule with it; the segmented tabs 4.32 | `--on-surface-active-fg` a step lighter, and the segmented tabs on it |
| the quiet words of the row open beside the list 4.03:1 | `.on-selected` steps them up |
| the sidebar's headings 3.16:1, another month's days 1.8:1 though they take a tap | `--on-surface-muted` all but the muted ink; the shade alone says whose month it is (`--on-surface-faint` is gone) |
| a hint in a form ("Optional", "Required") at half strength, 2.3:1, where the flight form's was not | the flight form's rule everywhere: what is entered or chosen is INK, a hint is muted |
| a Flight Deck tile was called "Duty & FDP, more" and a tappable time "Report: show on the timeline": an `aria-label` REPLACES what is inside, so a screen reader never got the figure | named by what they show, what a tap does beside it (`TILE_HINT_ID`) |
| the divider's keyboard focus drew nothing, and its value was not said | the line in the focus colour; the separator beside its button, with its share (`.split-grip`) |
| the tab bar and the detail panel were no landmark | navigation "Tabs", region "Detail panel" |
| a flight, a duty, a currency and a binned record could not be opened from a keyboard: a tap handler on a plain box | `SwipeableCard`'s `openLabel` ("Open TR983, Thu, 31 Dec 26"): a button over the row that takes no pointer and draws only its focus |

What it took the first time:

- **The page does NOT zoom — the owner's call (Nov 2026)**, over WCAG
  1.4.4, so the PWA behaves like a native app: the viewport sets
  `maximumScale: 1` / `userScalable: false` (Chrome honours it) and
  `NativeFeel` (`components/native-feel.tsx`) cancels WebKit's
  `gesturestart`, which iOS needs because it ignores the viewport. Text
  fields stay ≥16px on a phone, `<html>` keeps `touch-action: manipulation`
  (no double-tap zoom), and the FDP timeline keeps its OWN pinch. In the same
  pass: no tap highlight, no iOS callout and no image/link drag anywhere
  (`*` in globals.css; text fields and `data-selectable` get the callout back),
  and no long-press menu on TOUCH outside a field (`NativeFeel`) — a mouse
  keeps its right-click. The cost, said to the owner: text can no longer be
  enlarged by pinching; Android's "force enable zoom" accessibility setting
  still overrides it.
- **Red text is not red fill** — `text-destructive` reads `--destructive-text`
  (4.5:1 on a card and on the red-tinted notices); `--destructive` is the fill
  under a light label. The pending badge sits on `--status-pending-fill`.
- **The accent clears 4.5:1 on a control and on a tint of itself** (the
  generator checks `--control` and an accent tint as well as the cards).
- **No button inside a button.** A row that holds its own controls (a time
  row's clocks and NOW, an hour row's USE, a crew card's star) is a plain tap
  target, and a control inside it — the UTC clock, the label, the name block —
  is the keyboard's way to the same action.
- **A modal the app draws itself takes focus IN and gives it BACK**
  (`useDialogFocus`, `hooks/use-dialog-focus.ts`) — the date and time
  wheels (onto the first wheel, which takes the arrow keys), the context
  preview and the signature pad (onto its close button, never a field: that
  would raise a phone's keyboard). They carried
  `role="dialog"`/`aria-modal` but left focus on the row behind, Tab walked
  the page underneath, and closing dropped it on `<body>`. Focus moves a
  frame after the open paints, Tab wraps inside, and focus in a layer the
  dialog opened (an option menu, portalled above it) is left to that layer.
  NOT `inert` on the page behind: toggling it restyles the keep-alive stack
  (~1,400 elements) on the frame the dialog opens.
- **A phone's record takes the page under it out of reach** (Jan 2027): Tab
  went on into the covered list, where Enter on a card's hidden Delete binned a
  flight nobody could see. The one `inert` the app sets on a page: on the main
  panel, `DETAIL_PUSH_MS` after the push began (it has landed) and off as the
  pop begins — 10–20ms at 4× each, never inside a move (`AppShellContent`). A
  keyboard's place in the list is given back; a tap's is not.
- **A tile is a button named by what is IN it.** No `aria-label` or
  `role="group"` on a part of it (the pager's pages had both): it answers for
  everything inside, and the tile was read out as "Page 1 of 2, Page 2 of 2"
  with no flight and no weather. A name for a part is `sr-only` TEXT.
- **Placeholder and secondary text is `text-muted-foreground`, never a
  fraction of it** — the wheels' unselected rows and the date/time rows'
  `--:--` were `/50` (2.4:1); a struck-through old value keeps the muted
  colour and dims only its line.
- **Every focusable thing shows focus** — a zero-specificity `:focus-visible`
  ring in the base layer for anything that draws none of its own.

- **Every control a thumb has to hit is at least 36px** (`h-9`). Where a row
  must keep a fixed height (the virtualised lists' favourite star, a search
  chip), grow the HIT AREA with an `after:` pseudo-element on the
  `relative` control instead of the box — the logbook depends on every card
  being one height.
- **Labels are Title Case** — a row's label, an option, a section title, a
  tab, a button: "Pilot Flying", "New Flights Start As", "Add Duty", with
  short articles and prepositions lower inside ("Add a Duty", "Nothing to
  Compare"). A question in a dialog is a sentence. Helper text
  is there only where it is NECESSARY (see "Helper words").
- **A switch's ROW is the control** (`ToggleRow` is a `<label>` for its
  switch, in Settings and the flight form alike): only the 32×18 switch took a
  tap. The switch is 24×40 with a track you can see OFF (`foreground/15`, `/25`
  dark) — at `--input` it was ΔL ≈ 0.01 on a dark card, a white knob floating
  at the row's end.
- **Settings › Display asks two questions, one row each** — Clock (24-hour
  14:30 / 1430, or 12-hour) and Durations (2:30 / 02:30). The stored fields
  split them differently (`timeFormat` holds the 12-hour clock AND padded
  durations, `clockSeparator` the colon), so the rows are derived: a 12-hour
  clock has no padded durations in that model, and Durations says so.
- **A flight selected from ELSEWHERE is brought into view in the logbook
  list** (`revealFlight`, once per selection) — a note's Open flight or a deep
  link lit a row the tablet's list had not scrolled to.
- **A picker says it is one.** The flight form's Aircraft / From / To / crew
  rows open the Aircraft, Airports and Crew pages in select mode; they looked
  exactly like the tabs, with the tab's title and no way back but the system
  gesture. In select mode the title is the question ("Choose Aircraft",
  "Choose Departure", "Choose PIC", "Choose Relief Pilot") and Back to the
  flight leads the header.
- **NOW is for a time that HAPPENS** (Report, OUT, OFF, ON, IN) — not for
  Scheduled Out / In, which are published, not stamped — **and only on a
  flight dated within a day of today** (`isWithinADayOfToday`, on the UTC
  date the flight is keyed on; ±1 covers a duty across midnight and a local
  day that is not the UTC one). Five NOW buttons stood down a flight from
  last March, each offering to stamp this minute onto it. Five NOW buttons ran
  down an empty form. An empty row keeps its two columns, and where NOW is
  offered it stands OVER THE SECOND COLUMN (the owner's choice, Nov 2026) —
  the zone caption still under it, the row's height unchanged — so the
  picker's UTC | SGT switch is how an empty row is started from home base's
  time. The two columns are one fixed width (`CLOCK_COLUMN`) with a rule
  between them: side by side at 12px a thumb meant for one landed on the
  other. The column a tap lands on LIGHTS (`data-open`, for as long as its
  picker is up), and a NOW stamp lights both columns for a moment
  (`[data-stamped]`, `clock-stamp`), so a wrong row or a wrong clock is seen
  at once.
- **The time picker says which clock it sets, in the largest type on the
  sheet.** A `SegmentedTabs` UTC | SGT under the row's own name ("Off"), the
  other clock beneath it ("= 17:00 UTC"), and the clock on the selected wheel
  row itself. Switching keeps the INSTANT (01:00 SGT becomes 17:00 UTC) and
  reports back (`onFrameChange`) so the row's lit column follows. A form with a
  clock of its own (`zone`) has the one, and no switch.
- **Every new record names itself the same way**: New Aircraft and New Airport
  are `DetailFormPanel`s like New Duty and New Currency (New Airport had a copy
  of its own until Jan 2027, and so never said what was left unsaved), and a
  helper line says something only once there is something to say ("Not found
  online…" read over an empty field).
- **A short code field is sized to its code** (`SettingsRow`'s `maxLength`):
  a text input claims ~200px, which squeezed the Airline row's helper text
  into a narrower column than every other row's.
- **A licence-record choice is readable on BOTH sides.** `OptionPair` and the
  import card's role chooser were 8–11px with the unselected side at 45%
  opacity — the value a pilot may want back was the one they could not read.
  Values are `text-xs`/`text-sm`, captions `text-[10px]`, the unselected side
  plain `text-muted-foreground`.
- **A flight-form row that opens something is a button** (`pressableRow`:
  `role="button"`, `tabIndex`, Enter/Space, an accessible name), so the form
  can be driven from a keyboard. A row with its own inner button (NOW, USE)
  stops that button's keydown from bubbling to the row.
- **A time row has the app's TWO clocks, UTC and SGT, and edits either** (31 Dec
  2026). The second column was each airport's own zone, so one form changed
  clock between Out and In, and no figure on it was the one on the card. A tap
  on the row opens the picker in the clock of Settings, on a column in that
  column's. The picker takes and returns UTC (`utcToLocal` / `localToUTC` at
  `HOME_OFFSET_HOURS`). "+1" stands on each column by its own midnight
  (`nextDay`, `nextDayHome`).
- **The form's overrides are STATE, and they follow the row.** Saves and every
  recalculation read the `manualOverrides` state, never the copy on the form
  data — so anything that changes a pin (the entry-type switch, a pin made on
  another device and pulled) must change the state. Written only to the copy,
  a simulator switched to a flight kept its 00:00 night pin, and a pulled pin
  was recomputed and sent back over on the next OUT/IN edit.
- **Remarks is an inline auto-growing textarea**, not a `prompt()` — a native
  prompt is a one-line box with no preview of what is already there.
- **A choice among a few is the app's own MENU** (`ChoicePicker` +
  `OptionMenu`, `components/ui/option-menu.tsx`) — every `SelectRow`
  (Settings, the duty and currency forms), the flight form's Pilot Role, an
  approach's type, an additional crew member's role, the signer. A native
  `<select>` laid over the row opened a different control on every device
  (the wheel on iOS, a sheet on Android, a plain list on a desktop) and like
  nothing else in the app; a Radix Select before that was a web dropdown in a
  corner. The menu hangs off its control on the menu face (`.menu-surface`),
  one 44px row per option with the chosen one LIT the way the nav lights its
  tab (the selected-thing fill in a STADIUM inset from the menu's edge,
  `rounded-full` whatever the row's height — a two-line row of the duty
  chooser kept a 22px corner and read squarer than every other highlight; the
  owner: "instead of a tick, uniformity same squircle highlight like nav
  bar"), flips upward when
  there is no room below, takes the dismissing tap on a scrim, closes on
  back/Escape (`useBackDismiss`) and applies the choice as the dismissal's
  follow-up. The trigger is the WHOLE row, and its accessible name carries the
  value ("Pilot role: P2"). A record holding a value the list lacks (LogTen's
  "VISUAL" approach) keeps it as an option rather than showing nothing.
- **A HEADER button's menu GROWS OUT OF the button** (`placeOver` +
  `MorphSurface`, `option-menu.tsx`; the owner, Nov 2026) — the + menu, the
  calendar's Duties, the camera's Take / Choose Photo and the alerts bell. The
  menu's top corner sits ON the button's (top-left for a button in the left
  half of the screen, top-right in the right half, the other way when that
  side has no room), and it opens as a CLIP that starts as exactly the
  button's shape — its box and its own corner radius, `inset(… round 22px)`
  for a 44px button (`from.clip`) — and keeps THAT radius as it widens, so the
  menu's corners are the control's corners and the button's circle IS the
  menu's first frame. The shape it starts from is the button's SURFACE
  (`controlBox`, the `[data-hc]`): its box, each of its four corners — a joined
  button is round on one side only — and its fill. The clip's bottom inset is
  `calc(100% - <button height>px)` against the menu's REAL height (an estimate
  drew a strip on the first frame when the rows carried hints), and the open
  clip is the same template (`calc(0% - 0px)`) so the two interpolate. It used to scale from the
  button's box, and a scaled radius is a different corner (the owner: "the
  squircle corner doesn't match the button"). The rows arrive a beat later,
  the shadow lives on a sibling layer (a clip would cut it) and arrives with
  the full shape. The surface is the flat menu face (`.menu-surface`), and the
  CONTROL IT GREW FROM IS HIDDEN while it is open (`from.hide`, opacity 0 —
  its surface) and restored on unmount. It carries a copy of the button's own face (`glyph` —
  the icon, or a `ChoicePicker` trigger's children in its classes) that fades
  as the rows arrive and returns as the close lands: the BUTTON becomes the
  menu. The round before painted the menu SOLID to cover the button, which the
  owner rejected ("i don't want the pop up to be solid color just to hide the
  action button"); hiding the button is what the solid face was standing in
  for. A menu too wide for either side NARROWS to
  the room on the button's side (down to 200px) rather than being clamped
  across the bar — the bell's notes on a phone. ~260ms. **A menu stays in
  its PANEL** (`regionFor`, `place` and `placeOver` alike): beside a detail
  panel, a menu from the main panel's calendar or header ran across the
  divider into the detail (the owner: "respect the confines of each
  section"); a control over neither panel has the viewport. **A LIT control
  stays lit into its menu** (`from.fill`, read off the control's computed
  background in the tap): the growing surface starts in the control's fill
  and turns into the menu's face as it widens — the Duties button, filled
  while duties show, used to become plain glass on the first frame. A ROW's picker (`SelectRow`) still hangs
  below its row — `morph` is for a control in a bar. The bell is the same
  surface now, not a Radix dropdown, and its navigation runs as the
  dismissal's follow-up.
- **The camera button offers Take Photo / Choose Photo** (`PhotoSourceMenu`,
  the app's menu face) over TWO inputs — one with `capture="environment"`, one
  without. A single input with no `capture` was meant to bring up the OS sheet
  with both, and on iOS it does, but Android 14+ answers `image/*` with its
  Photo Picker, which has no camera: the pilot could only choose a photo. Each
  row is a `<label>` for its input, so the picker opens as the tap's own
  default action — iOS opens a file input only inside the gesture, and a
  choice applied after `OptionMenu`'s history round trip is outside it.
- **No `alert()` for a form error** — an inline `role="alert"` line in the
  dialog, cleared when it closes. And no browser `confirm`/`alert` anywhere:
  a question that must be answered goes through `appConfirm` / `appAlert`
  (`lib/utils/app-alert.ts`, rendered by `AppAlertHost` in the ROOT layout so
  the login page has it too). The browser's dialogs carry the site's ADDRESS
  as their title in an installed PWA, block the page while open, and were
  asking the most consequential questions in the app (unsynced edits lost on
  sign-out, another account's data on sign-in). A destructive question starts
  focused on the safe answer.
- **A date or time in a form is the app's wheel picker** (`DateRow` / `TimeRow`, the flight form's
  `DatePicker`), never `<input type="date">` — that is the browser's control,
  boxed "mm/dd/yyyy" in the browser's locale beside lists reading "Mar 14,
  2027". The picker's years span the window around today AND the year being
  edited (`pastYears`/`futureYears`); a fixed ±5 had no row for a migrated
  2011 flight or a 2034 passport. Back, the default is a whole career (70
  years) — a pilot back-filling a paper logbook could not enter a flight from
  twenty years ago at all.
- **A flight field is named through `flightFieldLabel`** (`lib/utils/field-labels.ts`)
  wherever a pilot reads it — the resolve sheet, the comparison cards, the
  import card (hour categories ask `TIME_CATEGORIES` first). Each surface kept
  its own short list, so anything off it reached the screen as "outTime".
  The FDP page's Legality Check is `FormSection` rows (`DateRow`, `TimeRow`, Dec 2026 — it was
  the last form drawing boxed fields of its own) on the same pickers; its
  clock is the form's own, SGT or UTC.
- **Every input has a label bound to it** (`htmlFor`/`id`, `useId` where a
  component can appear twice), and the login callsign carries
  `autoComplete="username"` with auto-capitalise and autocorrect off (the
  server matches callsigns case-insensitively).
- **A flight that is not there SAYS so.** The flight form's live query returns
  `null` (not `undefined`) once it has answered "no such row", so a missing
  flight reads "Flight not found" and a binned one "This flight is in Recently
  Deleted" with a way there — instead of an empty panel forever.

## Hardware: keys and a tick (`lib/utils/shortcuts.ts`, `lib/utils/haptics.ts`)

| Key | Does | Where |
|---|---|---|
| `1`–`4` | the nav's tabs, in the pilot's own order (`useHardwareNav`) | everywhere |
| `/` | opens the header search | logbook |
| `N` | new flight | logbook |
| `↑` `↓` | the flight above / below the open one | logbook, split layout, focus on the list's side |

- **ONE gate, `isShortcut`**: no modifier held, not in a field / wheel /
  editable, no dialog or menu open, not already handled. A new shortcut goes
  through it and into the table in `shortcuts.ts`.
- A keep-alive page listens only while it is the ACTIVE route.
- The arrows stand down when focus is inside the open flight — there they
  scroll the panel and turn a wheel.
- **`haptic(weight)`** is the one way to vibrate: `tick` (moving between things,
  any press), `tap` (NOW, a switch, Save), `thud` (a delete). Only ever inside
  the gesture that caused it, and one result the pilot waits on: a photo's times
  landing in the form. Nothing buzzes on its own.
- **Why nothing was felt** (31 Dec 2026, the owner's second report; read off
  Chromium's and Android's own source). The page can only ask for LENGTH: one
  pulse at the phone's default strength, tagged as MEDIA. A Pixel's motor takes
  6–8 ms to start and turns about once every 6 ms; 6 was not felt. At
  30 / 45 / 70 it was felt, "a tad too much", then "I want the shortest vibration
  for the tick and strength be the least" (1 Jan 2027). A pulse this short never
  reaches full swing, so the shortest IS the weakest: Light, the DEFAULT, is
  12 / 16 / 24, Medium 16 / 22 / 32, Strong 24 / 34 / 50.
- **The phone can refuse, and does not say so** (`vibrate()` still answers
  true): ringer on Silent (Chrome's rule: a native app still ticks), Battery
  Saver, Media vibration off. So Settings › Display Options › On This Device has
  **Vibration** (Off / Light / Medium / Strong, per device: motors differ) and
  **Test Vibration**, a buzz nobody could miss, which then says what blocks it.
  Not shown where there is no motor to ask (an iPad, a desktop).
- **Every control answers a press** (`answerPresses`, from `NativeFeel`): a tick
  on the click of any button, link, tab or menu row, unless what it did has been
  felt already in that press. A finger only. A swipe's action ticks on its lift.

## One look on every platform

iOS and Android render the app **identically**. There is no engine sniff, no
`@supports (-webkit-touch-callout: none)` (the WebKit-only hack), and no
material or layout that one browser gets and another doesn't. Vendor-prefixed
properties are fine where they are paired with the standard one or simply inert
elsewhere (`-webkit-overflow-scrolling`, `::-webkit-scrollbar`) — what is not
fine is a rule whose *effect* only lands on one platform.

Three of those were removed: the date-field height and the focused-field
`touch-action`, both gated to WebKit so Android quietly rendered a shorter
input and a laggier tap; and the `.squircle` helpers, which masked with the
Chromium-only Houdini `paint(squircle)` worklet that was never registered, so
the class did nothing anywhere.

The legitimate exceptions are all cases where the OS itself differs, not the
app's look:

- `components/pwa-install-prompt.tsx` — adding to the home screen is a
  genuinely different flow per OS (iOS: Share → Add to Home Screen; Android:
  browser menu → Install app, via `beforeinstallprompt`), so it detects the
  platform to show the right instructions. Do not "unify" it, or iOS users lose
  the only path to installing.
- `components/bottom-edge-blur.tsx` — keys off a real bottom safe-area inset,
  which only an installed iOS app has. Android's window already excludes its
  gesture bar, so there is no band to fade toward and nothing renders. Same
  rule, different OS geometry.

## Things to avoid

- Do not ship a `role="dialog"` without `useDialogFocus` (or Radix's own focus scope) — `aria-modal` hides the page from assistive tech but moves no focus; and do not fake the modality with `inert` on the app, which restyles every kept-alive page (a phone's record is the one exception, once its push has landed)
- Do not shorten a vibration below what the pilot's level says, take `vibrate()`'s true for one that was felt, or give a control a tick of its own where the press already has one (`answerPresses`)
- Do not add a keyboard shortcut that does not go through `isShortcut`, or a `navigator.vibrate` call outside `haptic()` — and never vibrate from a scroll, a render or a timer
- Do not shrink a touch target below `h-9`, or dim the unselected side of a licence-record choice (`OptionPair`) below `text-muted-foreground` — where the row height is fixed, grow the hit area with an `after:` pseudo-element instead
- Do not let the page zoom again (the owner's call, Nov 2026: `userScalable: false` + `NativeFeel`'s `gesturestart`), and do not give a text field less than 16px on a phone (iOS zooms on focus regardless). Do not read `--destructive` as text — `text-destructive` is `--destructive-text`. Do not nest a focusable control inside a `role="button"` row; make the row a plain tap target and an inner element the keyboard target
- Do not focus a field with `preventScroll` on a page of its own scroller without bringing it over the keyboard
- Do not give a button that shows a figure an `aria-label` that leaves the figure out, or an entered value and its hint the same ink
- Do not give a `role="radio"` without its `radiogroup`, one tab stop and the arrows (`moveBetweenRadios`)
