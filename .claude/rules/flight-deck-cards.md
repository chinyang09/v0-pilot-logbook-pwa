---
paths:
  - "components/dashboard/flight/widget.tsx"
  - "components/dashboard/flight/shared-morph.ts"
  - "components/dashboard/flight/details.tsx"
  - "components/dashboard/flight/flight-card.tsx"
  - "components/dashboard/flight/card-*"
  - "components/dashboard/flight/pager.tsx"
  - "hooks/use-deck-return.ts"
  - "lib/utils/layout-rect.ts"
---

# A tile opened into its card: the shell, the morph, where it goes

**The deck has a header like every page, and a card takes the GRID's place**
(the owner, Dec 2026: "the card takes over the space of the grid. And the
timeline is still accessible. Card can be collapsed anytime, and another
widget can be expanded" — after a tiling window manager):

| | Rule |
|---|---|
| the header | (SUPERSEDED, Dec 2026: no large title on the deck — see "No large title on the Flight Deck" above; what follows is the round before) the drawer at the top left, as on every page, and a LARGE TITLE, "Flight Deck", that slides into the bar as every page's does (the owner, Dec 2026: "pages to have title and able to slide into header, same behaviour as the other pages"; it was a static bar title, `useBarTitle`). `PageContainer`'s `fill`: the sheet is a full-height column whose room is the panel plus the title's dock, so DOCKED the tiles fill the panel under the bar exactly (the grid's box does not change as it docks) and UNDOCKED the grid's foot waits under the nav like any page's last row; it scrolls that far and no further. The sheet's content starts `pt-4` under its top like every page's. A tile opened while the title is UNDOCKED docks it first, in the tap (the page to its dock, the tile's box moved by the same amount, so the card still grows out of its tile): a card hangs from the bar, as the Summary's calendar and the header search do, and undocked it stopped at the nav with the grid's foot peeking out under it. While a card is open the page holds still (`overflow-y: hidden` on the scroller — the card is fixed, and the tiles it veils would slide out from under it) (the owner, Dec 2026: "flight deck — also have drawer button. It is okay to deck the timeline and everything else lower"). It had NONE on a phone (`useHeaderless`, a counted hold, now gone): the bottom bar then carried a drawer on the deck alone, so its tabs changed width between the deck and every other page and the highlight slid to the wrong place (the owner's "nav pill highlight is offsetted") |
| chips | ADD WIDGET and DONE are `ArrangeBar` (`dashboard-actions.tsx`), in the TIMELINE's place while arranging (`DeckChips`, floated over the foot of the grid, is gone). Return to Now is the timeline's own `NowChip` (over the grid it hid the tiles and an open card — the owner). The Now button, the Briefing button and `FlightDeckActions` are gone (a leg's briefing is the flights card's footer and the Briefing tile) |
| region card | `WidgetSheet`'s `region` — the grid's box (`[data-bento-scroll]`), read where LAYOUT puts it (`layoutRectOf`, `lib/utils/layout-rect.ts`: the drawn box less every transform above it) at the tap and at every re-read (`remeasure`: the return, a resize, a scroll, the deck changing size), the tile's box with it. Read as DRAWN, a re-read landing while the deck slid back in from a page a card led to (Back from FDP, Currencies, a briefing — `nav-from-left`, a tenth of the screen) stored the slid box, and the card stayed that far out to the left until it was collapsed (the owner's video, Dec 2026). The card grows from its tile to the grid's place, as tall as the grid and AS WIDE, on every screen (the owner, 26 Dec 2026: "it is not occupying full width of the grid. not as wide as timeline" — it was capped at 720px); the veil under it is solid, a hair wider than the grid and down to the screen's foot, or the tiles' amber and red edges showed along its sides. What is in it is laid out for that WIDTH, measured by the card (`card-width.ts`, `useCardWidth`; `@container/card`), never the screen's: every leg of the duty side by side from 270px each (`useCardLegsPerPage`), the airports from 340px each (`useCardStations`), tables in two columns (`CardTable`), the pilots beside the cabin, the dots beside their list, the limits chart beside the four limits, a leg a column in Sun and Briefing. No scrim over the timeline, no focus trap, no menu lock: the timeline above keeps scrolling and the card reads at its pointer. Collapse is a button in the title bar (`CardTitle`'s `onCollapse`), Escape or Back; it goes back into its tile. Another widget is opened by collapsing and tapping it — a row of the other widgets under the title bar (a dock) was built and taken out (the owner: "I don't need the carousel") |

**Every card has ONE SHELL** (the owner, Nov 2026: "all the cards don't
follow a uniform shell. Some has header some doesn't"; then "header: Duty,
Flight and Crew, Currency, Airport and Weather, Limits"): the SECTION'S NAME
(`WIDGET_TITLE` — Flight & Crew, Duty & FDP, Airport & Weather, Currency, Limits) as
a TITLE BAR with a hairline under it (`CardTitle`, `CARD_TITLE_BAR`), then what
the card holds (`CardShell`). WHAT THE CARD CAN DO is in the title bar, on the
right (the owner, Dec 2026: "move the navigations to the top of the card,
with the header section") — a re-check as its icon alone (`WidgetAction.stay`,
with its status beside it, `note`), the section it summarises as a capsule
with a chevron ("FDP ›"), then Collapse — all on `.control-surface`, as every
other thing a pilot presses in the app (they were primary-coloured text links
on a footer line, which cost every card a row of its height). The title bar
and the dots STAY PUT and only what is between them scrolls (the owner, Nov
2026: "card header and footer should not scroll together with content … all
other cards as well") — the card is a flex column, its middle the scroller.
A caption inside a card is the app's own (`FormSection`'s header: 11px,
medium, `tracking-wide`); a tile keeps its 10px. In the grid's place the card
has a hairline and NO shadow, as every card in the app; only a floating card
lifts. The amber the Flight Deck draws is the app's `--status-warning`, never
`--chart-4` (an olive in the light theme beside the ochre text). A face's label that IS the
section's name (`WidgetLabel title` — Currency, Limits) is left out in the card
and flies into the bar (`data-morph="label"`); any other label is an EYEBROW
under the bar ("Next · Wed, 25 Nov", the duty's state — `eyebrow`,
`duty-state`). No card's header is the tile's face as it stands, so every card
crossfades (`seamless` is false) and what the two share flies.

**The card IS the tile, lifted — the flight card's context preview** (the
owner, Nov 2026: the first sheet — a title bar, a close button, grouped
sections and disclosures — read as "even more words", and most of it was not
useful). It keeps the tile's face as its header, lays what the tile had no
room for under a hairline (`details.tsx`: figures in a grid, one-line rows,
chips — never a sentence, a heading or a disclosure; nothing the face already
says), and puts what can be DONE in its title bar (`WidgetAction`: a
re-check, the section it summarises "Currencies ›") — the circles under the
card went (the owner: "don't have to fully copy the flight card"). A narrow tile whose body says all its
face did and more (crew, last there, currency, weather) leads with its LABEL
instead (`header: "label"`), so no name appears twice.

- **A phone: the card GROWS OUT OF its tile** (`WidgetSheet`; the owner: the
  scaled card "doesn't look like it expands from the widget"). ONE surface —
  the tile's own border and corners — runs from the tile's box to the card's
  and back, and what is on it is laid out ONCE at its final size, anchored to
  the surface's top-left — its top-RIGHT for a tile on the right, which grows
  leftward (`fromRight`; hung from the left, the card's content ran past the
  screen's edge and slid back in, the owner, Dec 2026) — so the growing
  surface REVEALS it rather than stretching it. The shared morph measures both
  sides from the copies' layer, which hangs where the card does. A full-width tile whose card keeps its face opens downward
  with the card visible from the first frame (its header IS the tile's face,
  in the same place); a narrower tile's face, at the tile's width, fades into
  the card as the surface widens. The tile is hidden for the card's whole
  life — the surface covers it exactly at both ends — so there is never a
  second copy and never a step; measured, the close lands on the tile's box
  to the pixel in ~360ms. Rounds before: a card SCALED down onto the tile
  (read as a thumbnail growing), and a clip-path reveal (a narrow tile closed
  in two steps).
  **What the tile and the card SHARE flies between them** (`runSharedMorph`,
  `flight/shared-morph.ts`; the owner: "the relating contents on the widget
  expand into the card"). An element tagged `data-morph="<key>"` on the face
  and in the card — an airport's code, local time, category, QNH and
  temperature; a currency's name
  and figure; the tile's label; the flights tile's day bar, "Leg 1/2", every
  line of the leg and its dots; each limit's name, figure and bar; the duty's
  strip and three figures; the currency dots — is copied onto a layer over both, the
  originals hidden, and the face's copy travels to the card's place (scaled
  by their heights) and fades as the card's arrives from the face's place:
  one thing moving, not two crossfading. A picture tagged
  `data-morph-stretch` (a day bar, a strip, a limit's bar) takes the other's
  BOX — scaled on each axis — where text scales evenly so its letters keep
  their shape; the LABELS inside a stretched picture (a time axis's hours, its
  "Z") are counter-scaled every frame about their own anchor, so they keep an
  even scale too — stretched with the bar they widened, doubled in the
  crossfade and snapped back as the copy was dropped (the owner's "time axis
  requires an extra step to snap into position", Nov 2026). A copied
  CONTAINER pins each text leaf's own computed line-height (`leafLines`):
  only the root's was copied, as px, and a label that inherited a UNITLESS
  height (1.5 × its 9px) took the root's px value in the copy — the hours sat
  5px low for the whole morph and jumped up as it ended (the owner's Pixel;
  measured in a mobile emulation). A copied text is CUT only where its
  original is (`cut` / `leafCut`, read in the read pass): the copy's box is
  the glyphs' width to a fraction of a pixel, and WebKit laid it out a hair
  wider, so the `truncate` class it was cloned with cut "WSSS" to "WS…" and
  "Singapore" to "Singapo…" for the whole open, back whole as the copies
  dropped (the owner's iPad, Dec 2026: "content gets cut off then
  reappears"). And a morph lands by `SETTLE_BY_MS`
  (1.2s) whatever its animations report: one that never finished left its
  copies over the card and the originals hidden. Each label STATES
  its anchor (`data-anchor="center"` on an hour centred on its tick,
  `"end"` on the "Z"): read off the computed `translate`, WebKit's
  "calc(-50%)" was not Blink's "-50%", a centred hour scaled about its left
  edge and snapped at the end. The day bar's hours are centred on their ticks
  like the duty strip's; the first hangs into the tile's padding — an inset in px would scale with the stretched copy and part the two sides' labels. Every pair rides
  ONE progress clock written per frame (`place`), and the copies are PLACED
  before they are appended — appended bare, they sat for one frame at the
  surface's corner at their own size (a flash at the start of every open and
  close). It READS every pair (boxes, styles, the labels' anchors) before it
  WRITES anything: measuring a pair after the last one's copies went in
  forced a layout of the whole card per pair (112ms of a currency card's open
  at 4×). Tag the thing that is the SAME on both sides, at its own size — the
  pager's dots are their group, not the full-width row (centred at two widths,
  the row's copies crossfaded between two places); a crew member's role and
  history fly into the card row's caption and right. A pager's FIRST height
  lands without its transition (the airport card's dots slid 21px after the
  morph had measured them), and what a card lists that the tile does not ask
  for (the airport card's alternates) is asked while the page is up, so it is
  there before the card measures (`useDutyAlternates` in the page). Measured
  with every copy's last frame against its original's first (`data-morph-copy`
  on the copies): all five cards land to the pixel, at the default layout and
  with the duty and flights tiles taller (the crossfade path). Film it WITHOUT
  Playwright's fake clock: it skews `performance.now()` against the document
  timeline, and WAAPI opacities then start ~350ms late — not the app. A box scaled evenly is placed by where its CONTENT starts in it (`contentOffsetOf`), each copy over the other's content: scaled about its left, a right-aligned figure in a card cell wider than the tile's ("86:00/90") flew past the screen's right from a tile on the right (the owner, Dec 2026). A text on two lines one side and one the other crossfades instead (`linesOf`) — scaled by height, "Dangerous Goods" wrapped in a narrow tile came out half as large again. Keys are matched by the FIRST of each on either side that is
  IN VIEW — a page swiped out of its PAGER (clipped by the `[data-pager]`, not
  the tile: the flights tile's next leg sits under its crew panel), or a card
  element scrolled out of the card, does not fly. Whatever is not tagged
  crossfades — the owner's "flash" (Nov 2026) was the flights and limits
  tiles, whose day bar, dots and bars were untagged. The surface and
  the copies run ONE eased curve (`OPEN` / `CLOSE`, tweens, no overshoot):
  a spring with a little bounce on the surface carried everything past its
  place and back, and the copies' own spring overshot on top of it — the
  owner's "wobble before settling".
  A flight opened FROM a card (Open TR438) leaves the card OPEN UNDER IT and
  comes back to it exactly as it was (the owner, round 49: "stay open without
  contents moving after returning from flight form"): the sheet is
  SUSPENDED (`WidgetSheet`'s `suspended` — invisible, `inert`, its focus
  trap, menu lock and Escape off) while the flight is in the detail panel,
  and shown again when it leaves — no re-grow from the tile, the page, the
  leg and the scroll where they were. It used to close the card and grow it
  again from its tile (`reopen`), which re-ran the morph and reset the card.
  A card left open when the page is left — by a tab, the sidebar, or a link
  IN the card (a crew member, a title-bar link) — is SET ASIDE the same way
  (`WidgetSheet`'s `active`, false off the deck's route — read with the
  route's own commit, `pathname === "/"`, so it hides in the frame the next
  page arrives) and is THERE AGAIN, as it was, when the pilot comes back (the
  owner, Dec 2026: "expanded card to stay expanded when navigated back to
  flight deck"). It goes and comes back RIDING the page — each frame of the
  route's slide and fade it is at the grid's drawn place and the page's own
  opacity (23 Dec 2026: faded in place over a page still sliding, it was the
  owner's "still flashes when navigating back"). Its back-gesture marker is given up off the route (`useBackDismiss(active)`) and pushed again on return, and a dismissal pops only an entry SHOWING its marker (`showingOwnEntry`: the state's id, else an unchanged `history.length`) — come back by a tab, the marker sat under the page visited and Collapse went `back()` to it (the owner, Dec 2026). It is portalled to the body, so the kept-alive page hiding
  does not hide it: the round before it stayed over the next page, and the
  round after that it was closed on leaving. A card's links no longer close
  it first (`ctx.go` is a plain navigation); only Collapse, Escape and Back
  close it. Back on the deck the card READS THE GRID AGAIN (`remeasure`, in
  the LAYOUT phase of the commit that shows it, before it paints, and a frame
  later), and on any scroll of the deck's scroller or of the visible
  viewport — never while the deck is hidden, and not on the open itself: it
  is placed on the screen, and came back offset from the grid after a link
  and Back on the owner's Pixel (Dec 2026). An open card that has come to
  rest TAKES a new place at once (`WidgetSheet`'s `replace`, no tween): read
  a frame late and eased there, it slid into place — the owner's "still
  bounces but fits the screen now". Only a change of its own height eases. A FLIGHT
  opens over the dashboard itself (its detail panel), not on another route,
  so it is dismissed with `{ overlay: true }` and has "arrived" the moment
  the flight is asked for — waiting for a route change held the card up for
  the 4-second safety timer (the owner's "card stays visible for long").
  A body with a selection of its own drops it the moment the card starts to
  close (`SheetClosingContext`): a selected currency's sweeping year of dots
  was copied twice by the shared morph and animated through the close (the
  owner's "massive janking"). A close
  that NAVIGATES does not shrink back onto the tile — the page is leaving —
  it fades where it is (200ms, a slight scale-down) while the next page
  arrives — and it HOLDS until the route has actually changed (the scrim
  under it, the tile still hidden), fading only then. It used to fade at once
  and close when the fade ended, so a page slower to arrive than the fade
  showed the dashboard and the tile between the card and the page: the
  owner's "flash" going to Currencies, which FDP escaped only by arriving in
  time. The title bar's section (`WIDGET_HREF`) is also PREFETCHED when the card
  opens (`prefetchSection`), so it is usually already there. Its actions are already dismiss-wrapped by `render`; the
  old footer wrapped them a second time, `useBackDismiss` ignored the second
  dismiss, and it only ever closed the card (the owner's report). The card
  scrolls only vertically, without a bar (`overflow-x-hidden scrollbar-hide`).
  Scrim, Escape and back close it. No title bar, no close button.
- **A tablet / desktop: the WHOLE WIDTH, like the FDP chart** (the owner, Nov
  2026: "on desktop view, I want it to go full width … else widgets will end
  up very huge wasting good space that can provide information"). The page
  holds `useMainPanelFullWidth` while it is on screen, and a tile opens the
  SAME card a phone does, growing out of it over the page (`WidgetSheet`: a
  tile wider than a card narrows to `CARD_MAX_PX`, centred over the tile).
  The detail panel comes back only for a flight opened from a card (Open
  TR438) and goes again when it is closed. The card is set aside
  (`suspended`) only once the flight is ON SCREEN (`behind.seen`): the
  flight opens in a transition, and set aside on the tap the card left the
  bare deck showing for the frames before it arrived (the owner's "flash";
  measured, none now). On a phone, where the flight SLIDES IN over it
  (`.detail-push`), not until the slide has ENDED (`useDetailOverlayCovers`,
  set on the overlay's `animationend`; 1.5s safety net) — on a timer (340ms)
  a slow phone started the slide late, the card went first, and the deck
  showed through with the tile's place empty (the owner, Dec 2026; measured at
  6× CPU: the slide ended at ~620ms). Set aside, its tile is DRAWN again
  (`tileUnderCard`): a desktop showed an empty place in the grid beside the
  flight, and the deck sliding away under a page a card led to showed a hole.
- **A page a card leads to has a Back** (`hooks/use-deck-return.ts`; the
  owner, Nov 2026: only the flight form allowed a return). An installed iOS
  app has no back gesture or button, so a card's title-bar link (FDP ›, Currencies ›,
  Summary), a crew member or the Briefing button left the pilot on that page
  with only the tabs. `ctx.go` marks the path
  (`markDeckReturn`); the header's leading (top-left) button is "Back to Flight
  Deck" while that page is on screen (`HeaderLeading`); Back pops the
  navigation's entry when it is the only one since, else navigates to `/`
  (`goBackToDeck`) — the deck is kept alive, timeline and all, so it is as it
  was. Leaving that page any other way forgets it. `w:<id>` (a card in the panel)
  is gone; a remembered one is cleared. A page with a Back of its OWN puts it
  in that same slot (`useRegisterHeaderBack` — the briefing, reached from the
  logbook's swipe too, `OWN_BACK_PATHS`; a picker's "Back to the flight"; a new
  crew member), which outranks the deck's, so there is never a second Back
  (two side by side was the owner's report); the briefing's goes to the deck
  when the deck sent the pilot. A detail opened over a page (a crew member on a phone)
  has the overlay's Back, which returns to the page it came from.
- **The WIDE grid** — past a phone the bento has as many columns as its width
  holds (`columnsFor`) with places of its own (`ooo:dashboard-places-wide:v9`
  held landscape, `-tall:v9` held upright), its cells a phone's size
  (`deckMetrics`). A face is told its REAL width (`faceSizeOn` — in thirds of a
  phone's row, so a tile a phone wide is still 3), and from `FACE_WIDE_COLS`
  (4.25) lays out more rather than the same thing larger: the legs side by
  side (`Pager`'s `perPage`, "Legs 1–2/3"), the airports side by side (each
  a station, each reading its runways in use), the currency's list beside its
  year of dots, the limits two pages side by side. And every tile on the
  wide grid — and on a phone every tile the pilot made tall enough, a face
  1.5 of the old rows or more (`fillsRoom`; a home screen has spaces, but not
  inside a tile) — fills its height with the next rows its card holds, as many as
  FIT and never one cut in half (`TileRows`, laid out over the room under the
  face so it adds no height): the duty's timetable (less the face's three
  figures), each leg's rows the face has not said, every currency, "If This
  Duty Runs Late". The grid is chosen in a ResizeObserver and its first
  answer rendered before paint (`flushSync`). Measured at 1180×820,
  1440×900 and 820×1180: no scroll, no sideways overflow; a phone (six
  columns, `faceSize`) is unchanged to the pixel.
- **Opening a card is cheap by construction** (round 48, measured on a Pixel 10 viewport at 4×: flight 105 → 75ms, currency 140 + 81 → 70ms, limits 75 → 52ms of long tasks; nothing per frame while it moves). The card's content and shell are MEMOISED on `render` (a sheet state change does not re-render the body); the tiles' faces are built ONCE per model at their placed sizes (`placedFaces`), so opening a card does not re-render the grid; the currency dots' plain days are ONE `<path>`, not ~370 circles; the shared morph runs as WAAPI transforms on the compositor (no per-frame `place` in JS); and focus moves in only once the card has grown (`useDialogFocus`'s `afterMs`) — a focus during the grow forced a layout per frame. What is left is React mounting the card in the tap's own task.
- Measured at 4× on the owner's logbook: a card opens in one task of 54–77ms;
  an idle dashboard runs nothing.
- **Fit:** measured at 390×844, 360×780 and 1180×820: the default grid is 592px with
  nothing to scroll, and a currency tile dragged to 2 × 2 still fits (692 at 390×844). Every face is one line per fact, truncated, so a tile does
  not change height as answers land; a tile that ADDS a line has to be
  re-measured at 360×780.
- **The duty is the one in progress, else the next, else the one chosen**
  (`dutyFlights` from its report). Gates and the aeroplane are asked within 18h of it; the weather
  and the destinations' runway data whenever there is a duty, only while the
  page is on screen.
- **"Last" is before THIS duty** (`flight-brief.ts`, tested): on the second
  sector the first one today is not the last time with the captain, and a
  sector still to fly is not the last visit. Positioning and simulators count
  as neither.
- The legal page's instruments live on in `flight/instruments.tsx`, and every
  rule written about them below still holds there — the duty band's phases,
  the status ramp, "the FDP maximum is never hardcoded". The annunciator's
  verdict became the duty and rest card's eyebrow and line (above); the rules
  below about it hold for that line.

## Things to avoid

- Do not decide how many legs the flights CARD sets side by side from the screen (`useIsDesktop`): the deck's side of the iPad split can be narrowed under it. `useCardLegsPerPage` reads the card's own measured width (two from `TWO_LEGS_MIN_PX`, 480), and the dots read the same
- Do not let a card that navigates close before the route has changed — it holds over the dashboard until the page arrives, or a slow page shows the tile and the dashboard in between
- Do not wrap a card's actions in `dismiss` a second time — `render(dismiss)` already did, and `useBackDismiss` ignores a second dismiss, dropping its follow-up (the footer closed and never navigated). And do not shrink a card back onto its tile when it is navigating away: it fades in place
- Do not leave a label inside a `data-morph-stretch` picture without its `data-anchor` ("center" for one centred on a tick, "end" for one pinned right) — engines spell a computed `translate` differently, and a label scaled about the wrong edge drifts through the morph and snaps when the copy goes
- Do not give a card a header of its own shape — every card is `CardShell`: the title bar (with the card's actions on its right), the content, the dots. Do not put a footer line back, or call a weather re-check "Refresh"
- Do not title a card with the tile's eyebrow ("Off Duty", "Next · …") — the bar is the section's name (`WIDGET_TITLE`), the eyebrow sits under it
- Do not give the face and the card two copies of a shared fact that crossfade — tag both `data-morph` with one key and let `runSharedMorph` fly it. And do not put a spring with any bounce on the card's surface or the flying copies — one eased tween for both, or what travels wobbles before it settles
- Do not put tabs, a second chart or a four-up grid back in the limits card — it is the head, the combined chart, the four limits one line each and two rows; the owner found the layered version "too cluttered to digest"
- Do not scale a shared-morph box pair about its left edge — place each copy by where its content starts (`contentOffsetOf`), and crossfade a text that wraps on one side only (`linesOf`)
- Do not hang a card's content from the surface's LEFT when its tile is on the right — it hangs from the side the tile is on (`fromRight` in `WidgetSheet`: the face, the card and the copies' layer), or the card slides in from past the screen's edge
- Do not close a Flight Deck card because the page was left — set it aside (`active`) and show it again on return; and do not draw the flights tile's crew as a panel down its right again (`CrewStrip` across the foot)
- Do not inset a `Pager`'s window from its tile or card — it runs to the edge (`EDGE_BLEED`) and each page, the dots' row and `below` carry the 12px back (`EDGE_PAD`), so a swiped page moves ACROSS the padding rather than under it (the owner, Dec 2026)
- Do not SCALE the dashboard's card onto its tile, or show the tile under it — one surface grows from the tile's box to the card's (`WidgetSheet`), revealing a card laid out once at its final size, and the tile is hidden for the card's whole life; and do not let anything in the card navigate without closing it first (`render(dismiss)`)
- Do not show a card without its tile's edge — the sheet keeps `TONE_BORDER` open and closed alike
- Do not drop the deck's hold on a flight opened from a card when the page is left — the flight stays open in the deck's detail panel, and dropped, the card was drawn over it on the way back
- Do not close and re-grow a card for a flight opened from it — the sheet is `suspended` under the flight and shown again as it was, and only once the flight is on screen (`behind.seen`), never on the tap
- Do not set the Flight Deck's card aside under a flight on a timer — wait for the overlay's slide to END (`useDetailOverlayCovers`); and draw the card's tile whenever the card is set aside (`tileUnderCard`), or an empty place shows in the grid
- Do not navigate from a Flight Deck card without `markDeckReturn` (`ctx.go` does it) — the page it leads to needs the Back an installed iOS app does not have
- Do not fly a shared element as its element BOX when it is a line of plain text — `runSharedMorph` boxes it to its glyphs (`textBoxIn`) so the tile's and the card's copies coincide through the crossfade, and an INLINE element's copy gets one line exactly its box's height. Measured: every copy lands within 0.05px of its original at both ends, and the pairs coincide mid-flight; before, copies of inline text landed 1–2px off and the swap to the original snapped. A text with a background or border (the crew's initials) still flies as its box
- Do not give a flight-page card a title bar, a close button, sections, a disclosure or circles under it, or say in it what its face says — it is the tile lifted: face, a hairline, figures and one-line rows, its actions in the title bar
- Do not start a lifted card moving before it is measured — its rest depends on its height, so it is measured hidden at rest and only then starts ON the tile (a transform) and travels to rest
- Do not let a drag inside the note being typed turn the Flight Deck card's page (`pager.tsx`), or an Escape there close the card
- Do not repeat in a dashboard card's body what its header (the tile's face) says — the flights card's body is the leg on show's OTHER facts. And do not fly a picture's labels stretched, append a morph copy before placing it, or measure a pair after another pair's copies went in (`runSharedMorph`: read pass, then write pass)
- Do not store a box read with `getBoundingClientRect` for something placed `fixed` while a page transition may be running — read it with `layoutRectOf`, or a resize mid-slide leaves it a tenth of the screen out (the Flight Deck's open card); and do not let a re-measure that finds nothing set the card's region to null (it becomes a floating dialog)
- Do not fade the Flight Deck's open card in place while its page moves — the card is portalled (fixed) and the page under it slides back in from a tenth of the screen on a Back (`.page-pop-in`), across on a tab, out from under a flight (`.behind-pop`); faded on its own over 90ms (`.deck-card-back`, gone) it stood still while the timeline slid, and the tiles under it showed through it for a moment — the owner's "expanded card still flashes when navigating back" (23 Dec 2026). It RIDES the page (`WidgetSheet`'s ride): each frame of the move it is put where the grid is DRAWN and at the page's own opacity (every ancestor's, multiplied — rising only on the way in, falling only on the way out, and left at nothing when it has gone, as the page's classes come off when it hides), the part of the grid UNDER the card clipped away for the ride (`clip-path` with a hole in the grid's own coordinates — on a phone the whole veil, on a wide grid only the capped card's box, so the tiles beside it still show veiled). It rides OUT too as a flight slides in over it on a phone (`under`), and is shown again under the flight when that ride ends, so a flight that never arrives cannot leave it unseen. Only a card set aside under a flight, or one mounted away from its page, is simply `invisible`
- Do not let the Flight Deck card take an Escape that is not its own — one already handled (`defaultPrevented`), or pressed inside another layer (the sidebar's `nav`, a dialog, menu or listbox) or a field outside the card (a flight's form beside it on an iPad): the window listeners each closed their layer AND the card under it. The card marks the Escape it takes
- Do not scroll the deck to open a card, or let the page scroll under an open one (the scroller is held while a card is up)
- Do not put a flight card action that belongs to ONE leg in the card's title bar — on the leg (`DivertLeg`, `OooiNow`, Open); the title gives way to it on a 360px phone
- Do not cap an open Flight Deck card's width, or lay its contents out by the screen — by the card's own (`useCardWidth`, `@container/card`)
