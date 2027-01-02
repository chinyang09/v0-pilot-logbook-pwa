---
paths:
  - "components/desktop-layout.tsx"
  - "components/split-panels.tsx"
  - "components/detail-expand.tsx"
  - "components/header-*.tsx"
  - "components/ui/header-controls.tsx"
  - "components/ui/chrome-overlays.tsx"
  - "components/ui/scroll-indicator.tsx"
  - "components/page-container.tsx"
  - "components/elastic-pull.tsx"
  - "components/edge-swipe-back.tsx"
  - "components/bottom-edge-blur.tsx"
  - "lib/layout/**"
  - "hooks/use-is-desktop.ts"
  - "hooks/use-collapsing-title.ts*"
  - "app/layout.tsx"
  - "app/globals.css"
  - "components/ui/header-search.tsx"
  - "components/push-sidebar.tsx"
  - "components/detail-host.tsx"
  - "components/document-title.tsx"
  - "lib/utils/elastic.ts"
  - "lib/utils/page-title.ts"
---

# The app's frame: band, sheet, split panels, header, titles, safe areas

## The Split's Panels and the Calendar's Width (Dec 2026)

The panels RESIZE FREELY and the detail can be STOWED (the owner, Dec 2026,
after the Claude app: "have a more flexible one will be useful instead of
restricting it for the user … able to 'stow' the detail panel, and for the
detail panel to pop out again when we select a card"). It was a
two-position toggle (one month or two), because a free drag grew the
calendar's square days, and its height with them, under the flight list.
The bar calendar's rows are a fixed height now, so a resize changes only
its width.

- **Floors:** each panel at least a phone wide (`SINGLE_MONTH_PX`,
  `DETAIL_MIN_PX`, 360), given to the library as percents of the container
  (`mainMinPct` / `detailMinPct`, `desktop-layout.tsx`), never over half.
  The layout is remembered (`autoSaveId`).
- **Stowing:** the detail is `collapsible` to 0 — dragged past its floor,
  or by the divider's button (› stows, ‹ brings it back; stowed, the button
  sits inside the screen's edge). The detail's header region goes with it
  and the main region takes the row. A record opened explicitly while it is
  stowed brings it back (`expand()`).
- **The divider** is a drag handle (`hitAreaMargins` coarse 10px, short of
  the year rail beside it). Its LINE runs inside the panels only, from under
  the band and the sheets' rounded tops to a little over the foot
  (`.split-handle::before`) — down the whole height it ran up beside the
  header's buttons and was cut off by the fillets. The header's main region
  ends 12px short of it (`--header-main-w`) and the detail's starts 16px past
  it, over its own large title.
- **The calendar** keeps its behaviour at every width: it pages UP AND DOWN,
  one month at a time, or a pair once the main panel is `DUAL_MONTH_PX` (600)
  wide (back to one 24px under it, so a drag on the line does not flicker).
  The mode is set in the main panel's own ResizeObserver callback, a drag
  included. A month follows its panel's width up to `MONTH_PANE_MAX_PX` (420,
  ~60px a day) and centres beyond, so days never stretch into flat strips.
  A phone's calendar is uncapped.

- **The calendar BESIDE the list** (the owner's pick of three, Dec 2026:
  "Calendar beside the list" — after Fantastical's iPad sidebar calendar,
  whose schedule follows it). Once the main panel is `SIDE_CALENDAR_PX`
  (760) wide — the detail stowed, or the divider dragged — the logbook's
  calendar is a COLUMN down the panel's left (`SIDE_CALENDAR_COLUMN`, 40%,
  340–420px) from under the bar, always open, and the list fills the rest,
  synced both ways as before. The column is a STACK of months
  (`components/month-stack.tsx`; the owner: "a vertical carousel like
  calendar, each month is an 'object' … it should eventually settle/snap so
  each month 'object' doesn't get cut off") — one card a month, as many as
  its height shows (three upright), scrolled freely and snapped so a month's
  top rests at the column's top (`snap-y snap-mandatory`, `snap-start`). Each
  card is a `LogbookCalendar` in `stacked` mode (no swipe or wheel of its
  own; its header the month's name alone), and Today and Duties sit once
  above the stack. The month on top is the calendar's month, reported when a
  scroll settles; a month set from outside scrolls the column and reports
  nothing back. 25 months are drawn round an anchor that moves when a settle
  lands near the edge. The header
  loses its calendar button there (nothing to toggle) and the list's top
  spacer makes no room for it (`calendarOverList`). Back under 736 (24px of
  hysteresis) it is the panel over the list again, open or not as the
  pilot left it. The mode is `usePanelSideCalendar`, published with the
  month mode by the shell's ResizeObserver.

(What follows is the two-width design it replaced, kept for its reasons.)

The main panel had exactly **two** widths and the divider between the panels was
a **toggle**, not a drag handle (`ResizableHandle`'s `toggle` prop). A free drag
always ended snapped to one of the two anyway, and on the way there the calendar
grew continuously and flipped its layout mid-gesture, which read as the panel
breaking rather than resizing.

**A dual pane is `MONTH_PANE_PX` (284), a single month `SINGLE_PANE_PX`
(336)** in the split layout — the dual panel minus the gutter, halved, minus a
pane's padding; and the single panel minus the same. They used to be one
width because the cells were SQUARE, so a month's width was its height and a
wider single month made the width toggle resize the calendar under the flight
list. The bar grid's rows are a fixed height, so that reason is gone: the two
modes are the same height at any width, and a single month on a tablet now
has the phone's ~48px days instead of the pane's ~40 (the owner's "desktop
differs from mobile"). On a phone the calendar is uncapped.

The pane width is only half of it: the calendar also carries exactly ONE header
row (the date selector) in both modes. When the caption lived on each pane
instead, a single month came out 12px shorter than a pair.

**The mode itself comes from the LAYOUT, not from a measurement**
(`lib/layout/panel-mode.ts`). The page used to derive `dualMonth` from its own
ResizeObserver, which necessarily lands a frame or two after the panel resized —
and in those frames the calendar rendered the OUTGOING mode at the INCOMING
width. That is the flash on the collapse. The layout publishes the answer in the
same callback that resizes the panel, so the switch happens in one commit
(measured across the whole collapse: the calendar samples a constant 290px).

A phone has no dual mode to match, so `paneMaxWidth` is left at the wider
default there and the calendar uses the width it has. Without ANY cap a single
month stretched to fill the wide panel — 7 columns of 84px, the grid going from
313px tall to 519px — for the frames between the panel resizing and the
dual-month switch catching up, which flashed a giant calendar.

In **dual-month** mode the two panes are a FIXED pair: odd month on the left,
even on the right (Jan|Feb, Mar|Apr, …), anchored by `pairStart()`. The pair
holds while the top flight card is in either pane and jumps a WHOLE pair when
it leaves — never one month at a time, which is what made the old carousel feel
arbitrary. A swipe or wheel step therefore moves **two** months in dual mode
(`stepMonths`); stepping by one would swap which side each month lands on and
put the pairing out of phase.

**ONE date selector for the whole calendar**, above the grid(s), and it is what
opens the month/year picker. The action bar used to carry an expanding month
label as well, which said the same thing twice and was the thing that grew the
left action group into the centred nav pill; per-PANE captions were the same
mistake at a smaller scale — with two panes that is two captions saying half a
thing each. One header row also keeps single and dual the same HEIGHT for free.

**The month/year picker is two WHEELS, inside the day grid's own box.** Month
and year, the app's wheel (`@ncdai/react-wheel-picker`, as the date and time
pickers) on a capsule strip of `--on-surface-fill` (`wheel-fill-panel`) — what
iOS's inline date picker turns its grid into when its month is tapped. It
replaced a 4×3 grid of month capsules under a year stepper, which the owner
rejected twice: a year away was a tap per year, and it read as a web form.

- It is LIVE: each settled spin moves the calendar (and the logbook's list)
  through `onMonthSelect`, and the picker stays open. The date selector, its
  chevron flipped, is what closes it.
- On a phone it replaces the grid (in FLOW but hidden, so the box keeps its
  height). In the DUAL layout it takes the RIGHT pane and the left pane keeps
  drawing the month being chosen — the owner's layout, now without the clip:
  the wheel's rows (`WHEEL_ITEM_PX` 34 → ~218px) are what keep it inside a
  dual pane's ~255px grid. Measured at 1180: wheels 106–324 inside a panel of
  52–342.
- The years run 70 back and 5 ahead of today and the viewed year.
- It mounts only while open: a wheel is ninety rows of 3D-transformed text.

**Nothing in the header reaches a floating panel hanging from it.** The
calendar and the search field sit at `--chrome-top`, which is where the
header's band and its tap target END (see `ChromeBand`). They used to reach
past it — a 16px fade tail and a tap strip under the buttons — so the header
had to step aside for an open panel (a hook, `useFloatingPanelUnderHeader`, a
mask cut to the panel's shape); with the band ending at the bar there is
nothing to step aside, and the hook and the mask are gone.

## Chrome Overlays (`components/ui/chrome-overlays.tsx`)

- **`ChromeBand` + `SheetCorners` — the header is a SOLID band and the page a
  rounded SHEET under it** (the owner, Dec 2026, after the Claude app:
  "instead of blur header at the top, follow image 1 and 2"). `ChromeBand` is
  `--chrome` from the top of the screen to `--chrome-top`, rendered by the main
  shell's header and the phone's detail overlay (`desktop-layout.tsx`).
  `--chrome` is a PALETTE token (`lib/theme/palette.ts`): a step DARKER than
  the ground in the dark, the card's white in the light, so the header
  controls (`--chrome-control`) read on it in both. Measured off the Claude
  app's own screens (the owner, 30 Dec 2026: "lighten the dark sheet to match
  Claude's"): band #0b0b0b (L 0.15), sheet #191919 (0.213), a card on the sheet
  #252525 (0.265), a tile on the band #1f1f1f (0.24), header buttons #2f2f2f
  (0.305) — and Graphite is those lightnesses in its own faint blue (band
  #090a0d, sheet #17191c). The sheet was 0.19, read off a video, and 0.13
  before that with the band at 0.07: one black on a phone.
  `SheetCorners` (`.sheet-corners`, two radial-gradient fillets of
  `--chrome`, `--sheet-radius` 27px — the reference's corner) sits at
  `--chrome-top` in EACH panel — the main panel (inside the shell's HEADER on
  a phone, so it travels with a route transition), the detail panel, the
  overlay — so whatever scrolls under the bar passes through a rounded mouth,
  and a split layout rounds each panel's own corners. A sheet standing below
  its large title has a HAIRLINE along its top and round its corners
  (`--sheet-edge`, the border token; the reference's is one device pixel): an
  INSET shadow on the `.page-sheet` (it follows the radius and tapers down the
  sides). The hairline is the sheet's OUTER EDGE and it is ALWAYS there (the
  owner, Dec 2026: "imagine the sheet is the shell having outer border …
  the border of the sheet shouldn't disappear when scrolled"): below a large
  title it is the `.page-sheet`'s own; DOCKED (the scroller marked
  `data-sheet-docked` once the title is in the bar) the sheet's copy is
  dropped and the MOUTH draws it — `.sheet-corners::after`, the same inset
  shadow on a box of the same radius at `--chrome-top`, which does not
  scroll, so the content scrolls INSIDE the shell under its edge. The same
  line in the same place, so nothing changes as the title docks; the dock
  distance is read off the boxes (`getBoundingClientRect`), not whole-pixel
  `offsetTop` (the title's line box is 34.56px), which docked the sheet half a
  pixel off the band's foot. A page with no large title (the logbook, the
  Flight Deck, the flight form) has the mouth's edge at all times. (A round
  before had the docked edge removed — "it should not be there in the first
  place" — as a line that appeared only when the title arrived; it is now
  the one edge, before and after.) While a panel's large
  title still stands over its sheet (`html[data-title-open-main|detail]`, set
  by `header-title.tsx`) the fillets are NOT DRAWN at all (`visibility:
  hidden`): the sheet's own top is the edge then, below the band. Drawn,
  they sat over the sheet's corners as it rose its last few pixels — its
  border vanished as the title settled into the bar — and over the flying
  title. They take over the frame the sheet
  reaches the band, exactly where its corners are. On a phone the shell
  header's fillets sit UNDER its row (`z-0`), so the flying title (in the row)
  passes over them. A page with a large title
  (`PageContainer`, `DetailFormPanel`) paints its scroller
  `.chrome-ground` (`--chrome` over its top half, the ground under its bottom
  half, so a rubber-band at either end shows the colour that belongs there),
  sets the title on it and opens its content in a `.page-sheet` (the ground,
  rounded top): unscrolled, the sheet starts under the title; scrolled, its
  own corners rise into the fillets and the two become one. EVERY titled
  page can scroll its title into the bar, and a page whose content fits
  scrolls exactly that far and no further (the owner, Dec 2026: no "free
  play" in the sheet once the title is docked): the title's container
  (`data-title-room`) takes a min-height of the panel plus the scroll at
  which the title docks, set by `header-title.tsx` (`fitRoom`, re-read when
  the panel resizes). It was a fixed `min-h-[calc(100%+4rem)]` — ~14px past
  the dock, so a short page kept moving once its title was in the bar. A page without a
  large title (the logbook, the flight form, the Flight Deck) is all sheet:
  the fillets alone round its top.

  **The spacing is the reference's, measured** (a phone, css px): the bar is
  `--bar-h` 4rem — 10px, the 44px controls, 10px (it was 4 / 44 / 4; 3.25rem
  stays from 720px up, where the nav pill shares the row) — so `--chrome-top`
  is the status bar + 64. The large title is 28.8px (`text-[1.8rem]`,
  `leading-[1.2]`), 3px under the band (`pt-[3px]`, ~20px from the controls'
  foot to its capitals), 16px from the edge (`px-4`, the drawer's edge), and
  12px over the sheet (`pb-3`).

  `--chrome` is also the status bar's colour: the palette's `groundHex` (the
  name stayed) is the band's hex, and the boot script points
  `<meta name="theme-color">` at it (`DEFAULT_GROUND` #090a0d / #eeeff0;
  `offline.html` carries the dark one). Android's NAVIGATION bar is the
  manifest's, and takes the SHEET's colour — see PWA Details.

  It replaced `ChromeFade` — a progressive blur under a darkening veil — and
  with it every `backdrop-filter` on the header: a solid band is one paint.

- **`ElasticPull`** (`components/elastic-pull.tsx`, `lib/utils/elastic.ts`; the
  owner, 30 Dec 2026: "I like the pull elastic feel. If it costs too much
  resource then we will skip it"). Pulled or thrown past its end a page
  stretches, about 4% at most, held at the bar's foot (the nav's top for the
  lower end), and eases back in 260ms: an installed app on Android has none on a
  scroller of its own. One `scaleY` on the scroller (`data-elastic`), from one set
  of passive listeners; no React, no layout, nothing between gestures. Measured at
  4×: about 1.5ms a frame while pulling. Where the engine bounces by itself (a
  `scrollTop` past the ends) it stands down for good; never on a sideways swipe,
  two fingers, or under reduced motion. A new page scroller takes `data-elastic`.
- **`ScrollIndicator`** (`components/ui/scroll-indicator.tsx`) — the app's own
  scroll indicator, because iOS draws its own across the scroller's whole box
  (from the screen edge, over the status bar) and CSS has no
  `scrollIndicatorInsets`. Mounted as a scroller's FIRST CHILD, but only the
  zero-height sticky MARKER lives there; the thumb itself is a
  `position: fixed` element appended to `document.body`, placed against the
  scroller's box and inset to `--chrome-top` … `--nav-bottom-offset`.
  At either end it compresses against the track instead of riding the
  rubber-band.

  **That box is measured as the thumb appears, and FOLLOWED per frame while a
  transition runs outside the scroller.** A cached copy plus a ResizeObserver
  looks sufficient and is not:
  opening the sidebar SLIDES the main panel across without changing its width
  (measured: `0..360` → `199..559`), so nothing resizes and no observer fires.
  The thumb stayed at the closed layout's right edge — 199px inside the list,
  drawing a grey rule down the middle of the flight cards, and still tracking
  the scroll, which is what made it read as a stray line rather than a
  misplaced scrollbar.

  The push is an animation now, which fires no transition event: `onSlide`
  starts and ends the following, and the thumb is followed until it has faded.

  Re-reading on scroll frames alone still leaves a visible flash, because the
  morph takes ~300ms during which there is no scroll at all — so `follow()` is
  a rAF that tracks the box while a `transitionrun` OUTSIDE the scroller is
  unfinished (the push is a transition on the sidebar BESIDE the panel, not on
  an ancestor of it) and the thumb is up. It used to follow for the thumb's
  whole visible window, which put a rect read in a rAF on every frame of every
  fling, while the list was mounting rows: 103ms of `getBoundingClientRect` in
  four flings at 4×, 24ms now. Measured across the morph, sampled every 45ms:
  the thumb is at the scroller's right edge in every frame.
- **`MODAL_SCRIM`** — `bg-black/15 dark:bg-black/50`. A flat `bg-black/50` is
  invisible over a dark app and turns the light theme (white panels, glass
  sidebar) into grey mush. Used by every dialog overlay, the nav sidebar
  backdrop and the date/time pickers.
- **`RadialBlurBackdrop`** — heaviest around the dialog, clearing toward the
  screen edges.

On a raised surface (the sidebar) a painted scrim would flatten
the material — mask the content out instead.

## Wide screens and the iPad (Dec 2026)

The owner's iPad (iOS 27, installed, 1180 css px held sideways) looked "terribly
off" beside the Pixel. What changed, and the rules it leaves:

- **No top nav, and no tab bar from 720px.** The tab pill in the header row
  with a pushing sidebar at 1120px and up is retired (`TOP_NAV = false`,
  `hooks/use-is-desktop.ts`; the owner: "top nav not that applicable
  anymore. we're having header and title again"), so `useDesktopPill()` is
  false everywhere and `data-pill-top` and the pill's header clearance are
  inert. The pill in the row had narrowed the header's main region to half
  the screen less the pill: the Aircraft page's title sat clipped behind its
  search field. A PHONE (below 720) keeps its shape: the drawer at the
  header's top left, the tab bar at the foot, the sidebar over the page. A
  TABLET (720 and up) has no tab bar at all and a sidebar of its own,
  `TabletSidebar`, `components/nav/tablet-sidebar.tsx` (the owner: "it should have its own
  proper drawer instead of an overlay. on the ipad there is no need for any
  nav pill", with a video of the Claude app at each width): it sits BESIDE
  the page and pushes it (`usePushedBy` from 720, the shell's spacer,
  `usePushShift`), stays open across pages, remembered (`useSidebar`). ONE drawer
  button at a time (the owner: "having 2 drawer icons beside each other
  doesnt make sense"): closed, the header's drawer opens it; open, the
  header's drawer is gone and the toggle at the sidebar's own top closes it
  (`HeaderLeading` returns nothing from 720 while it is open; a Back still
  shows). Where both panels do not fit beside it
  (below 920, `useSplitBesideSidebar` — an iPad held upright) the main panel
  takes what is left (`oneBesideSidebar` → `data-main-full`, the group's
  720px floor off), and a record opened then closes the sidebar so its panel
  comes back — on the TAP (`onRecordOpened`), the row already lit and a New form
  (`showDetailPanel`) included; the detail's header region is hidden meanwhile. With no bar, `--chrome-bottom` / `--deck-bottom` owe only the
  home indicator from 720px (globals.css).
- **EXPAND** (27 Dec 2026, the owner's yes): the first button of the detail's
  header while a record is open (`DetailLeading`, `components/detail-expand.tsx`;
  after its Close, where it has one). The record takes the whole width OVER the
  main panel, which keeps its layout under it (`data-detail-wide`,
  `split-panels.tsx`), so the list comes back untouched; "Show Both Panels"
  brings it back. It slides on a transform both ways (`useExpandSlide`). Kept
  for the page it was asked on (`wideAt`): a picker opened from an expanded
  flight has both panels, its Back finds the flight expanded; closing the record
  ends it. Content stops at `WIDE_CONTENT_PX` (900), centred by
  `--panel-gutter`. The Flight Deck's open card is set aside under it
  (`useIsDetailWide`).
- **The desktop detail has a Close where nothing else replaces it.** A page
  whose detail is not one of a list's rows gives its close with
  `useDesktopDetailClose` (`lib/layout/panel-mode.ts`), and the shell draws
  an × at the start of the detail's header (`.header-bar-grid-detail`'s
  first cell). The Flight Deck's flight (Close is `backFromDetail`, so the
  entry the open pushed goes too) and the FDP page's Legality Check use it. A
  flight opened from a deck card on a desktop had no way out.
- **A deck card is set aside under a flight on a PHONE only** (`cardAside`
  needs `!isDesktop`). Beside a detail panel the flight is next to the deck,
  so the card stays in reach; set aside, it was invisible and a tap on
  another tile opened another invisible card. The card's place and its
  tile's are read again whenever the deck changes size (a ResizeObserver on
  the deck), as a flight opening narrows the main panel with no window
  resize.
- **The status bar stays translucent.** A round of this work made it solid
  (`statusBarStyle: "black"`, dropping `BottomEdgeBlur`) for an iOS 27 bug in
  the system's progressive blur under it; iOS 27.3 fixed that, and the owner
  asked for it back ("so we can get the native top and bottom blur back").
- **The docked title is SET at 17px**, not the 28.8px title scaled down
  (its own span, `data-title-bar`, `header-title.tsx`): WebKit left the scaled
  copy soft, and the docked title read as blurred and doubled. In flight it is
  the large type (`data-title-fly`).
- **The flight runs on the SCROLL** (`flyOnScroll`: a `ScrollTimeline`, iOS 26
  and Chrome 115; 27 Dec 2026, the owner: the Claude app is "a lot smoother"),
  not on scroll events, which put it a frame or more behind the sheet. The
  listener only swaps what is shown at the two ends, and writes the transform
  itself where there is no timeline.
- **The header search grows by a SKIN, not a clip** (`animateSkin`,
  `header-search.tsx`): two round ends that move and a middle that
  stretches, transforms only. Blink composites a `clip-path` animation, WebKit
  repaints it every frame on the main thread — smooth on the Pixel, janky on
  the iPad. Same shape on every engine. While the skin draws, the field's own
  fill is lifted with its `transition` OFF (`.header-control` transitions
  its background for the tap's tint): with it on, the fill faded out and
  back in round every open and close, a blink on every phone.

## A phone turned sideways, and a stray tap (25 Dec 2026)

The app under a random hand (taps, swipes, typing, Back, turning the phone) on
the owner's logbook: no crash, no signed flight touched. What it did show:

| Was | Is |
|---|---|
| turning the phone built the open record again (a phone's overlay above the split layout's 720px became the panel): a photo being read, its check, an open time, a half-drawn signature were gone. The MCDU is photographed and a captain signs with the phone turned | the record is rendered ONCE, into a box (`useDetailHost`, a portal in `desktop-layout.tsx`), and `DetailSlot` puts the box in the panel or the overlay: a turn moves it, how far down it was read kept |
| sideways, the date and time wheels ran off the top: no Cancel, Save, Now or UTC / Local | the wheels (`data-wheels`) take the right half, the rest beside them (`WheelSheet`) |
| the signing pad was a 55px strip under the signer's fields | the signer beside the pad, ~235px of it; turned while being signed, what is drawn keeps its shape |
| the photo check had the times under the fold | photo and times side by side |
| the duty tile printed the rest to report over the maxima | the face keeps its own height first (`WideDuty`) |
| one tap on Type took a flown sector's hours, landings and pilot flying off, and tapping Flight again left it PM | "Type changed to Positioning · Undo", and the old type tapped again gives it all back (`entryTypeFigures`) |

`sideways:` (globals.css) is the variant for it: under 480px high and at least
600 wide. The FDP page's state row sizes its type by its own card
(`@container`), not the screen: beside the Legality Check it is a phone's width.

## Files that matter most here

- `app/globals.css` — `--chrome-top` / `--chrome-bottom` (scroller offsets),
  `--nav-bottom-offset` (where the nav rests), `--content-bottom-inset` (what
  content owes the home indicator), `--panel-gutter` (the shared horizontal
  gutter), and the `html, body` shell itself (clipped, `100dvh` in a tab /
  `100vh` installed)
- `components/ui/chrome-overlays.tsx` — `ChromeBand` + `SheetCorners`, the one header
  treatment (a solid band over a rounded page sheet)
- `components/ui/scroll-indicator.tsx` — the inset scroll indicator (fixed thumb
  in `document.body`, sticky marker as the rubber-band sensor)
- `components/bottom-edge-blur.tsx` — the home-indicator darkening fade

## Things to avoid

- Do not start a `PageContainer` page's content closer than `pt-4` under its title (`pt-3` on a flat page, which has no sheet edge between) — every page on a sheet is `px-panel pt-4 space-y-4`; the FDP page's `pt-2 space-y-2` put its card hard under the header once its title had gone up into the bar (the owner, Dec 2026: "card is too close to button. Not like the other pages"). Every sheet: the Summary's content sat on the sheet's top edge with no gap, the briefing's 4px under it, New Airport's 20px (the owner, Dec 2026: "ensure uniformity for all sheet") — all `pt-4` now, the Flight Deck's too
- Do not let an app scroller scroll SIDEWAYS — `PageContainer`, `DetailFormPanel` and the dialog scrollers carry `overflow-x-hidden`. Glass inside one reaches past its own box by its edge-blur margin (`.GlassEdgeReflection`'s negative margin), so a segmented control on Discrepancies gave the page 14px of sideways play. Clip at the scroller, never on the glass, which would cut its shadow
- Do not give the split's panels a floor in CSS `min-width` — the library sizes them in percents, and a CSS floor fights it (and keeps the detail from stowing); the floors are `mainMinPct` / `detailMinPct`, worked out from the container's width. And do not draw the divider's line through the header band (`.split-handle::before`)
- Do not inset the app shell by the safe area — the PWA runs edge to edge and content scrolls UNDER the status bar and Android's gesture pill. The insets belong inside each scroller
- Do not move the sidebar, what it pushes or the detail expanding with an animation of its own — `slide()`; and do not place anything on the screen over a panel without following `onSlide` (the scroll thumb stood over the figures after Show Both Panels)
- Do not size the app shell with `100%` or with a measured/compensated height, and do not put a `transform` on `body`. The shell is ONE box — `html, body { margin:0; padding:0; overflow:hidden; height:100dvh }`, switched to `100vh` under `@media (display-mode: standalone)`. Each unit is wrong somewhere and the split is the point: `100%` resolves against the initial containing block, which under `viewport-fit=cover` + `black-translucent` EXCLUDES the area behind the status bar, so the shell lands short of the screen; `100dvh` is wrong at COLD START in an installed iOS app and does not reliably settle (it corrects after a portrait→landscape→portrait rotation), so sizing from it — and far worse, MEASURING the shortfall and compensating — is a feedback loop that made the app visibly vibrate; `100vh` is correct from cold start in standalone (no toolbar, so `vh`/`dvh`/`innerHeight`/`screen.height` converge) but is the LARGE viewport in a browser tab, where it would hide the bottom nav behind the URL bar. This is a display-mode split, not a platform one — it reads the same on iOS and Android. `overflow: hidden` propagates to the viewport and is what keeps the document unscrollable. A `transform` on `body` would make it the containing block for every `position: fixed` element, changing what "fixed" means app-wide (and what `100%` resolves against on those elements) for no gain once the shell is sized right. Safe-area padding stays inside the bottom nav (`bottom: 4px + env(...)`), never on `body`
- Do not put the chrome offsets on a SCROLL CONTAINER as padding — use the in-flow `h-chrome-top` / `h-chrome-bottom` spacers. WebKit has long dropped a scroll container's `padding-bottom` from its scrollable area, which strands the last row under the nav pill; an in-flow element is always counted. Padding is fine on a content wrapper that is itself inside a scroller
- Do not add `pb-safe` to page content — a scroller gets its bottom clearance ONCE, from `--chrome-bottom` (via `.pb-chrome` / `.h-chrome-bottom`), and that value already carries the inset. Page wrappers used to add `pb-safe` inside a container that had it too, which on iOS meant a dead strip of ~96px plus TWO home-indicator insets at the end of every list — the "the bottom is padded" bug. One clearance per scroller, declared in one place
- Do not hardcode the header offset anywhere — use `--chrome-top` (or `.pt-chrome` / `.h-chrome-top`). It is the bar (`--bar-h`: 4rem on a phone — 10px, the 44px controls, 10px, the Claude app's; 3.25rem from 720px) PLUS the status bar, and a bare rem value is exactly how the logbook's search field ended up sliding under the action buttons once the shell stopped insetting itself. `--chrome-bottom` is the matching bottom clearance (nav pill + gesture bar)
- Do not give the bottom pill, the sidebar's lower end, or a scroller's bottom clearance their own safe-area math — they all derive from `--nav-bottom-offset` (`max(4px, env(safe-area-inset-bottom) - 10px)`: hugs the iOS home indicator, plain 4px on Android/desktop). One number keeps the pill↔sidebar morph endpoints aligned and the scrolled-to-rest last row on the same line; `components/bottom-edge-blur.tsx` adds the progressive blur under that line on iOS standalone only (below the nav in z-order so the sidebar and pill stay sharp)
- Do not re-enable the native scrollbar on an app scroller — iOS draws its indicator across the scroller's whole box, i.e. from the screen edge over the status bar. Scrollers carry `scrollbar-hide` + `components/ui/scroll-indicator.tsx` as the FIRST CHILD; it draws the same affordance inset to `--chrome-top` / `--nav-bottom-offset`, so it starts below the action buttons like a native scroll view's `scrollIndicatorInsets` while content still scrolls under the chrome. At either end it must **compress against the end of its track**, not ride the rubber-band: progress is clamped so the thumb is already parked, and the overscroll distance squashes it (asymptotically, so a hard fling never collapses it to nothing)
- Do not cache the scroll indicator's scroller box behind a ResizeObserver alone — opening the sidebar SLIDES the main panel across without resizing it (`0..360` → `199..559`), so no observer fires and the thumb stays at the closed layout's right edge, drawing a grey rule down the middle of the flight cards. Re-read the box in the update
- Do not move the scroll indicator's thumb back INSIDE the scroller — it is a `position: fixed` element in `document.body`, placed against the scroller's cached box. It lived on a sticky anchor inside the scroller once, with its drift measured and cancelled per frame: that pinned correctly while a finger dragged, but the rubber-band RELEASE is compositor-animated and the correction runs on the main thread from coalesced scroll events, so the track visibly snapped back with the bounce. Nothing inside the scroller can win that race. The zero-height sticky marker that remains is only a rubber-band **sensor** (its drift is the bounce distance for engines that clamp `scrollTop`) and is read at the TOP only — at the bottom it stays pinned, so measuring there returns the whole scrolled distance and collapses the thumb
- Do not let the logbook's first card butt against the chrome, or start it lower than any other page — `LIST_TOP_GAP` is `--content-top-gap` (16px) under the band (a large title sits closer, 3px under it, as the Claude app's). It is DROPPED while the search or the calendar is open: that panel's own bottom edge is the separation there, and the gap read as slack hanging off the calendar (measured: first card at 415, exactly the calendar's bottom)
- Do not give a page's content its own bottom padding on top of the shared clearance — one clearance per scroller, from `--chrome-bottom` (`.pb-chrome` / `.h-chrome-bottom`), and a card list's per-row gap belongs on the row's TOP (`pt-0.5`), never its bottom. A trailing per-row gap stacks on the spacer and lands that panel's last row lower than every other panel's (the logbook, aircraft, airports and crew lists each had one; the logbook's 8px is subtracted from its spacer because its wrapper padding can't move)
- Do not let ANY scroller chain its overscroll to the document — every app scroller carries `overscroll-contain`, so a flick that reaches the end of a list can never reach the page. Together with the clipped shell above that is what removed the "free play" where a page with nothing to scroll still moved and carried the fixed action buttons off screen. Verified by sampling `scrollHeight − clientHeight` on the document continuously through load: 0 on every route, in both axes
- Do not bleed a row past the panel edge with a hardcoded `-mx-*` — use `.-mx-panel`, the negative of `--panel-gutter`. A `-mx-4` against the 12px gutter pushed the chip strip 4px past both edges, which is horizontal overflow the root no longer clips (that was the left/right jiggle on currencies and discrepancies)
- Do not pick a `px-*` by hand for a panel's content wrapper — use `.px-panel` (`--panel-gutter`). The logbook and flight form were at 8px, the sidebar at 12px and the reference/settings pages at 16px, so the three panels visibly disagreed at their edges
- Do not conflate the two bottom numbers: **content** clears the home indicator by the FULL inset (`--content-bottom-inset`, which `--chrome-bottom` is built from — the platform convention), while the **nav pill and the sidebar** hug it with the tighter `--nav-bottom-offset`. The pill is a floating control that is meant to sit close, and the sidebar runs down the side where the indicator never reaches it; giving content the nav's offset tucks the last row under the indicator
- Do not give a full-surface overlay `inset-0` on desktop — the sidebar and the nav pill draw above it, so it ends up BEHIND them with its top unreachable (that was the signature pad on iPad). Take the content region: `--chrome-top`/`--chrome-bottom`, plus `SIDEBAR_WIDTH_PX` on the left only while the sidebar is PUSHING (below 1120 it overlays full-width panels and the region has not moved). Mobile keeps `inset-0` — there the dialog is above the bottom nav and the viewport IS the region
- Do not redeclare the sidebar's width — it is `SIDEBAR_WIDTH_PX` in `lib/layout/panel-widths.ts`, part of the same budget as the panel widths (1180 − 199 − 1 = 980 on iPad Air 5 landscape). It had drifted into three separate copies
- Do not hardcode the panel widths — they live in `lib/layout/panel-widths.ts` and are a single budget. `DUAL_MONTH_PX` is 600 rather than 620 because 620 + 360 detail is EXACTLY the space iPad Air 5 landscape has with the sidebar open, so it fit with zero slack and any rounding took the dual-month toggle away on the owner's device
- Do not take `relative` off the detail's share of the header (`data-detail-region`), or place anything of its title against the row: the slide back gives that share a transform, which makes it the title's `offsetParent` for as long as it lasts, and the title measured then landed on the LIST's own title ("NOTAMs" over "TR134 WSSS–ZLXY", the owner's iPad, 28 Dec 2026)
- Do not lay the main panel out again while the detail is expanded over it, or draw anything portalled over the main panel then (`useIsDetailWide`)
- Do not compare `getBoundingClientRect().top` with a `top` or `--chrome-top` without taking the scroller's own top off: a banner over the app moves the scroller
- Do not let a full-width page (`useMainPanelFullWidth`) take the sidebar toggle's main-width lock — it has no main width to hold, and the inline `max-width` capped the FDP chart at the split's main width for the length of the push
- Do not size the floating controls or the desktop nav pill independently — they are one 44px family (`CONTROL_RADIUS` 22 = half the height, so a pill stays a stadium — the bottom bar follows the same rule at its own height, see `MOBILE_PILL_RADIUS`), the header row is `h-13` to match, and `--chrome-top` is derived from them. They were 56px, which read as oversized next to the platform's own chrome on the same iPad
- Do not animate a pull with anything but the scroller's own transform, or ask the browser's name for it: a bounce of its own shows in `scrollTop`
- Do not set an attribute on `<html>` for a page by its mount alone: a kept-alive page stays mounted behind every other (`useFlatGround`); and check a look by walking FROM page to page, not by loading each one afresh
