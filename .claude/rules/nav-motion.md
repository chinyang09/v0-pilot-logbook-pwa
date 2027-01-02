---
paths:
  - "components/nav-*.tsx"
  - "components/nav/**"
  - "components/tab-slide-sheet.tsx"
  - "lib/motion.ts"
  - "lib/utils/nav-tabs.ts"
  - "hooks/use-sidebar-context.tsx"
  - "hooks/use-push-shift.ts"
  - "components/ui/border-glide.tsx"
  - "components/sortable-nav-list.tsx"
  - "components/push-sidebar.tsx"
  - "hooks/use-exit-presence.ts"
---

# The tab bar, the sidebar, and the rules of motion

## Motion Primitives & Navigation Animation

**The motion rules** (the owner, Dec 2026 — "natural, flash-free,
low-resource"), one table in `lib/motion.ts` and the same values as CSS
variables on `:root` (`--panel-ease`/`--panel-ms`, `--tap-ease`/`--tap-ms`,
`--exit-ms`):

| | Curve | Length |
|---|---|---|
| a drawer, a panel, a card, a page | `PANEL_EASE` cubic-bezier(0.22, 1, 0.36, 1) | `PANEL_MS` 240 (220–280) |
| a tap, a highlight, a micro-shift | `TAP_EASE` cubic-bezier(0.2, 0, 0, 1) | `TAP_MS` 140 |
| an exit | the panel curve | `EXIT_MS` 180 — the outgoing view clears first |

- **No spring loops.** framer's `SPRING` / `EXIT` / `POP_SPRING` are TWEENS on
  those curves (the names stayed so every caller changed at once); nothing
  ticks a JS physics loop. The header's motion is the panel curve at 260ms
  (`HEADER_MOTION_MS`).
- **Only `transform` and `opacity` animate.** A bar fills by `scaleX`
  (`origin-left`), never `width`; the calendar slides on a transform while its
  box takes its height at once; the deck card's lift is a sibling shadow
  layer that FADES, not an animated `box-shadow`; a pager's height is set at
  once; no control transitions its `box-shadow` or `border-radius`. The
  desktop sidebar's PUSH is a transform (Dec 2026, `usePushShift`,
  `hooks/use-push-shift.ts`): the spacer takes its width ONCE and the content
  area slides from where it stood, in its new layout from the first frame both
  ways. The sidebar, the content it pushes and the detail expanding move
  through ONE `slide()` (`lib/layout/slide.ts`, 28 Dec 2026): held on its first
  keyframe until the commit is drawn, a commit's slides let go in the same
  frame. Started inside the commit, most of the 200ms was gone before anything
  was drawn on an iPad, and the sidebar (then a CSS transition) set off frames
  after the content, which ran well ahead of it. What sits on the SCREEN over
  a pushed box rides the push too: each push is announced (`onPushShift`),
  and the Flight Deck's open card, portalled to the body and placed from the
  grid's LAYOUT box, is moved for the slide by how far the grid is DRAWN from
  where it was read, until the grid is read again at its new place (it stood
  still for the slide and then jumped — the owner's iPad recording, Dec
  2026: "card moves later"). No blank strip either way
  (filmed), laid out twice instead of every frame. The nav highlight's size
  no longer eases (the tabs are equal columns). The exceptions left are
  SHAPE reveals a transform cannot draw without a visible change — a scaled
  box stretches its corners, its hairline and its text: the nav pill ↔
  sidebar morph (left / width / height on one fixed box), the deck card's
  surface (a fixed, self-contained box) and a menu's / the header search's
  `clip-path`. Measured at 4× (Dec 2026): a menu or the search opens with 3–4
  layouts in all (~5ms), the deck card ~20 small layouts (~16ms over the whole
  open), the morph ~25 (~1–2ms each, 10–20 dirty objects). What the sidebar
  toggle DID cost was a whole-app restyle — see "Things to Avoid" on
  `data-pill-top`: closing it went 205 → 56ms of style.
- **Nothing animates in on a cold boot or a resume.** An entrance runs only
  when its state CHANGES after mount, decided during render (the
  "adjust state while rendering" pattern, never an effect that adds a class a
  frame late): the phone's detail overlay (`overlayArrived`), a `Disclosure`
  (`opened`), the calendar (`phase`), the login card (none at all —
  `AnimatePresence initial={false}`), the first-sync splash (none). A keyframe
  entrance carries `backwards` fill so its first frame is its start.
- **`will-change` only while moving** — the flying title sets it while it
  travels and clears it at rest, the scroll indicator while its thumb shows.
  None is left in a stylesheet for an element at rest.
- **Reduced motion** is a fade or nothing everywhere; a keyframe that must
  still END (the calendar) runs for 1ms so its `animationend` fires.
- Ambient motion (the sync sweep, a spinner) runs only while it means
  something and is skipped off screen (`content-visibility` on a hidden page).

- **`components/ui/border-glide.tsx`** (`BorderGlide`) — a glowing segment that
  **glides around** the rounded border (a "border beam"), used on the TOTP login
  OTP group while verifying. The full-border "confirmed" glow stays via the
  `.totp-success` box-shadow.
- **Nav highlight** (`GravityIndicator`, `components/nav/gravity-indicator.tsx`) — the
  SIDEBAR's highlight, placed instantly (below). The tab BAR has its own,
  `BarHighlight` — two capsules that never slide between tabs ("A TAP …" and
  "Hold and slide on the bar", below). What follows is the move
  `GravityIndicator` keeps for a non-instant caller. It SLIDES to
  its tab: one eased move (`slideTrack`, the tap curve over `SLIDE_MS` = `TAP_MS` 140), sampled
  into WAAPI `transform` keyframes with linear easing, and no shape at all. It
  was a soft body — two damped oscillators, one for the travel and one for a
  stretch-and-squash that rang down after landing — and the owner read it on
  device as springy rather than as a tab bar's light highlight (Nov 2026).
  The shape child, its oscillator and the squash are gone.

  In the SIDEBAR it is placed **instantly**. The list is a scroller whose
  metrics re-measure as a route settles and as the panel finishes morphing,
  and every re-measure was another chance for a move to re-fire and read as a
  double flash; a vertical list also gives the travel nothing to say.

  The effect **re-fires only for a new destination** (`animatedToRef`) and, if
  it interrupts a move in flight, resumes from where the highlight IS —
  computed from the move's own samples and the animation's `currentTime`,
  never read back with `getComputedStyle` (that was a whole-page style
  recalculation on a navigation's commit). `rects` is re-measured by a
  ResizeObserver as a route settles, so without the first guard a second move
  to the same place started mid-flight, and without the second a tap during a
  move snapped it back to the previous tab first. `transform` is deliberately
  absent from the box's CSS `transition` list — the WAAPI move owns it — and
  only `width`/`height` ease, on the slide's own clock. `instant` places it
  with NO animation while the sidebar is still morphing and under the drag
  lens, where it tracks the tab UNDER THE LENS so it is already there when the
  lens fades. Tab metrics are measured in **content coordinates** (correct
  inside the scrollable sidebar). Do not move it with a JS-ticked spring: it
  hitches when a heavy page mounts.
- **Nav morph** (`useMorphPhase` + `DesktopPillMorph`/`MobilePillMorph` +
  `morphTransition`) — the pill ↔ sidebar morph is a single `opening`/`closing`
  transition whose two geometry groups (**position+width** and **height**)
  **overlap** via per-property CSS `transition-delay` (no phase stall, no
  "stuck"). ONE lead for both directions (`MORPH_DUR` / `MORPH_LEAD`), so the
  two are exact mirrors and the top pill and the bottom pill perform the same
  motion:
  - **closing** (sidebar→pill) collapses height first (delay 0) — the top pill
    upward, the bottom pill downward, since one is top-anchored and the other
    bottom-anchored — then, at **~80% collapsed** (still visibly a panel),
    moves position+width into the pill, finishing the last fifth of the
    collapse on the way.
  - **opening** (pill→sidebar) is that played backwards: position+width first
    (delay 0), then height.
  The lead is sized so the second group starts while the first still has ~20%
  to run — with `MORPH_EASE`, 80% of the travel is done at ~50% of the
  duration, hence **LEAD ≈ 0.5 × DUR**. The whole morph takes **~300ms**
  (200 + 100). Note that the ORIGINAL was also ~375ms and felt wrong: the lead
  there was near-full, so the collapse was over before anything moved and the
  morph read as two snaps back to back. It is the overlap, not the length, that
  makes it fluid — a full second was fluid but slow to sit through. (The leads
  used to differ too — 160 opening / 185 closing — which made the two
  directions feel like different animations.)
  `MORPH_EASE` was retuned with them: the old fast-launch curve put the
  collapse 94% home in the first HALF of its duration, which is a snap followed
  by a crawl at any of these lengths.

  **The mobile backdrop is a PROGRESSIVE DARKEN, in one element.** It rides the
  morph's clock (`TOTAL`, `MORPH_EASE`) so the veil arrives with the panel, and
  it is a single layer: the flat scrim is its `background-color` (from
  `MODAL_SCRIM`) and `SIDEBAR_BACKDROP_RAMP` is its `background-image`, heaviest
  against the sidebar's edge and gone by 58% of the screen. It also takes the
  dismissing tap.

  It used to be three stacked `backdrop-filter` layers (4 / 10 / 20px, each
  narrower than the last) forming a real ramp of radii — optically the right
  construction, and unaffordable. A backdrop-filter is a readback plus a blur,
  re-rasterised whenever the backdrop or the geometry changes, and these fired
  during the one 300ms window where the panel beside them is animating `left`,
  `width` and `height`. A gradient is one paint and a composited opacity. The
  depth cue moves from "how blurred" to "how dark" — which is what the bottom
  edge treatment has always used, and what most native apps use during an
  active transition. Desktop has no backdrop at all — its sidebar sits
  alongside the content rather than over it.

  **The phone's bottom bar is 12px inside a flight card's edges, up to
  25rem** — `MOBILE_PILL_WIDTH`, `min(calc(100% - 2 * var(--panel-gutter) -
  1.5rem), 25rem)`, 60px tall (`MOBILE_PILL_HEIGHT`, a 56px tab inside —
  2px of bar round the highlight; the bar was raised
  from 52 on the owner's read on device, Nov 2026), so it keeps one
  proportion to the screen on every phone (it used to hug its tabs, ~330px
  whatever the width; then edge to edge at 56px, which the owner read as too
  big: 342×60 on a 390 phone now) without becoming a slab across an
  iPad in portrait (400px there). A
  `min()`/`calc` interpolates against the sidebar's px width, so the morph
  needs no measurement there.

  **The DESKTOP pill's width is MEASURED (`usePillWidth`), never `auto`.** `width` rides
  in the position group so the pill resizes *while* it moves, and CSS cannot
  interpolate a length to `auto` — with `width: auto` as the pill endpoint the
  width snapped on the morph's first frame, so the pill visibly resized to its
  final size before it had moved anywhere ("collapse and resize, then move").
  A px value at BOTH ends is the whole fix. It is taken off the element itself
  while it is still `auto`, in the ResizeObserver's first callback (no
  `setState` in an effect body), and only while the nav is settled as a pill —
  measuring in sidebar shape stores 191 as the pill width. The stored value is
  released back to `auto` for a frame when the tab set or the viewport changes.

  `useMorphPhase` advances on a timer (`DUR + max(lead)` fallback) **and** on the
  *delayed* property's `transitionEnd` (keyed to `propertyName` so the delayed
  group isn't cut) — the latter settles the phase the instant the morph finishes
  so the nav is interactive immediately. The **pill** content (horizontal tabs)
  is hidden until fully settled (it squishes mid-morph); the **sidebar** content
  (vertical list) rides `isSidebarShape`, stays **visible + interactive for the
  whole open span** (it merely clips like a drawer — no dead window that drops
  taps), and its **opacity is timed to the height** (`contentTransition` mirrors
  the height group's delay/duration) so the reveal and the growth are **one
  motion** — not the list fading in while the glass is still resizing (which read
  as two separate motions, "opens up while the glass expands down").
- **Sync status lives in the bar's EDGE, not a slot** (`components/sync-status.tsx`;
  the owner, Nov 2026). The bar used to end in a cloud button — 32px of every
  phone's tab width, to show a state that is "fine" nearly always. Now:

  | | the bar's bottom edge (`NavSyncRim`) | the drawer button (`SyncBadge`) — the header's top-left on a phone, the desktop pill's |
  |---|---|---|
  | synced | nothing | nothing |
  | changes waiting | nothing | their count, amber |
  | syncing | a light sweeping along the edge | the count while it drains |
  | failed | a solid amber hairline | "!", amber |
  | offline | a dashed grey hairline | a grey dot |

  The rim is a 1.5px line in the 2px between the tab highlight and the bar's
  edge, inset past the rounded ends; the sweep is a transform, and runs only
  while a cycle really syncs. The words and the manual sync (`SyncStatus`,
  through `ensureValidSession`) are in the sidebar's top strip — "Synced",
  "3 to Sync", "Offline", "Failed · Retry" (the strip cut "Sync Failed · R…", Dec 2026) — and the sidebar button's
  accessible name carries the state ("Open sidebar · Offline"). The queue
  count is ONE module store for every reader (both bars are mounted).
- **The sidebar's sections** (`components/nav-sections.tsx`, the owner's
  structure, Nov 2026): Flight Deck, Summary and Logbook at the top as
  rows of their own under no heading (the owner: "each its own" — they were
  under DASHBOARD), then DATABASE (Aircraft, Airports, Crew, Notes), DUTY &
  COMPLIANCE (Currencies, FDP, Discrepancies) and SYSTEM (Settings, Import & Export, Bin,
  Feedback). Account has no row of its own
  (`PAGE_PARENT`, 25 Dec 2026): a row in Settings. DISCREPANCIES has its row back
  in Duty & Compliance, and is a tab choice again (27 Dec 2026, the owner two
  days after it went under Import & Export: "I don't see any discrepancies
  navigation anymore"), with what waits there counted on it in amber
  (`useDiscrepanciesAsking`: flights to check and open import notes, the one
  count). A section whose one row
  carries its own name draws no heading (`heading: false`) — LOGBOOK over
  Logbook is one word twice, with a chevron hiding one row. A row's
  A row carries no description (25 Dec 2026). Headings are ONE
  line (11px caps, tight tracking): at 12px wide-tracked caps "Duty &
  Compliance" wrapped onto two centred lines in the 191px panel. Every nav
  destination is `navHrefs`, which the idle prefetch walks.
- **Sidebar list** (`SidebarNav`, `components/nav/sidebar-nav.tsx`) — the toggle +
  sync strip **floats over** the nav (`pointer-events-none` on the bar, the two
  controls re-enabled) so the list scrolls underneath it; the nav reserves the
  strip's height as `paddingTop` and masks its content out over that band, so
  the list dissolves under the icons. A **mask**, not a painted scrim — the
  panel is translucent glass. The scroller is `overflow-y-scroll` with its
  content one pixel taller (`min-h-[calc(100%+1px)]`), so even a short list has
  somewhere to go and the rubber-band gesture is always available; without it a
  full-but-not-overflowing nav is inert to a drag, which reads as stuck.

  The strip is ONE component (`SidebarTopStrip`) used by both morphs, and it
  **captures taps**: it used to be `pointer-events-none` so only the two
  controls were hit-testable, which meant a nav item dissolving underneath the
  icons could still be tapped — you aimed at nothing and landed on Airports.
  `.SidebarTopBlur` frosts whatever passes under it, masked so the blur is
  strongest at the top and gone by the bottom of the band. One element, one
  filter list — a true multi-stop progressive blur means stacking several
  masked blur layers, and over the glass panel that is the construct that made
  the material render differently on iOS and Android. (The sidebar's BACKDROP
  does stack — see `SIDEBAR_BACKDROP_BLUR` below — but that stack is pure
  blur over the page, with no material underneath to diverge.)

  **Both morphs use this arrangement** — `DesktopPillMorph` AND
  `MobilePillMorph`. The mobile one used to lay the strip out as an ordinary
  flex row above the nav, so the scroll-under existed only on desktop; on a
  phone the list simply stopped at the icons. If you touch one, touch both.

  The mask is a plain ramp (`transparent 0 → black topInset`), and the gravity
  blob sits INSIDE the scroller so this one mask covers it too. The blob used
  to live in a separate non-scrolling overlay translated by `-scrollTop` from a
  scroll listener — which is a main-thread reaction to a scroll that already
  happened, so the blob visibly trailed the items by a frame. Inside the
  scroller it moves on the compositor, 1:1 and in the same frame. Do not put it
  back in an overlay to protect the overshoot spring from clipping: the top
  band is masked out anyway, so there is nothing there to see. The ramp also
  has no dead zone at the top — holding fully transparent for the first third
  made the band under the icons simply blank, which reads as the list stopping
  rather than running beneath.
- **No long-press link menu on the nav.** Every `[data-nav-link]` (pill tabs and
  sidebar items alike) cancels `contextmenu`, which is the gate both Chrome and
  modern Safari check before showing "Open in new tab / Copy link address" or
  the iOS link preview. On the pill the press-and-hold IS the drag lens's
  gesture, so the menu interrupted it outright. `-webkit-touch-callout: none`
  in `globals.css` stays for older WebKit, which suppresses the callout without
  firing the event at all — a prefixed property that is inert elsewhere, not a
  platform branch.
- **Hold and slide on the bar** (`PillBarContent`, `components/nav/pill-bar.tsx`;
  the owner, Dec 2026, after the Claude app's bar: "when long hold and
  sliding between tabs, I want video 2's behaviour") — press on the bar and
  slide: a second capsule, the LENS, FOLLOWS THE FINGER, a little behind it
  (eased toward it each frame, `1 − e^(−dt/70ms)` — `LENS_LAG_MS`, measured
off the owner's recording: 49px behind at 600px/s —, kept between the first
  and last tab), written straight onto its box (`BarHighlight`'s `follow`,
  no render per move), while the tab the slide began on KEEPS ITS CAPSULE
  with its icon UNFILLED once the lens has left it (the owner, Dec 2026,
  video 3: "active tab is still highlighted while icon is unfilled"; the
  icons fill by the lens's distance). Their OPACITIES are the reference's,
  read in grey levels off the owner's fourth video (dark bar 25, resting
  capsule 41): the held capsule DIMS to `HELD_DIM` (0.55 — 41 → ~34) over
  `HELD_DIM_MS`; the lens is LIGHTER than the resting capsule (51, ≈1.6× its
  contrast) and TRANSLUCENT (`.nav-lens-fill`, half the accent and half
  clear, against the rest fill's 32% mixed opaque), so over the dimmed
  capsule the two ADD UP (58–61); a white LABEL over the finger names the tab under it (a phone's
  bar, `.nav-slide-label`, portalled — the bar clips); a `tick` and the
  icon's motion as each tab is crossed into. The SHEET is a CAROUSEL
  (`TabSlideSheet`, `components/tab-slide-sheet.tsx`; the owner's videos of
  the Claude app, Dec 2026, measured frame by frame, the second round "I
  want it exactly the same"): DRIVEN BY THE LENS, not the finger; each tab
  ONE item — the tab the slide began on is the PAGE ITSELF (its sheet's
  content, `[data-tab-slide]`, or its whole box where it is all sheet, moved
  in place on the compositor), every other tab its FILLED icon (`NavGlyph`,
  52px — ~43px drawn —, 16% of the way from the sheet to the ink, its cuts in
  the sheet's colour: `.tab-slide-icon`); only the tab whose stretch of the
  bar the lens is over shows, moving AGAINST the lens at 1.5× its travel
  (`TRAVEL`) with its opacity a BELL over the lens's distance from its middle
  (`exp(-(o/0.33)²)` in tab widths — 0.9 a tenth off, half at 0.28, a fifth
  at the edge). The page trails the lens a little (`PAGE_LAG_MS` 55) as it
  leaves and comes back the same way when the lens returns over its tab. The
  first round faded the page under a blank sheet at once, overlapped two
  outlined icons at 1× and lit them linearly — what the owner saw as "looks
  different". On release what is on show settles to the middle (120ms): over
  the slide's own tab the page comes back and nothing navigates; over another
  a blank sheet takes the page's place under the icon, the chosen tab opens
  (`router.push`) under it, and it fades off (200ms) once the route has
  arrived. NOTHING navigates while the finger is down, and `KeepAlivePages`
  draws no route transition under it (`[data-tab-slide-sheet]`). The first
  round opened each tab as it was crossed — a heavy mount under a moving
  finger, and the arriving pages' state churned. The sheet mounts once; the
  bar's frame loop writes its opacity and the icons' transforms
  (`moveTabSlide`). The sheet STARTS WHERE THE PAGE'S OWN SHEET IS (the
  owner: "either lower due to the title or higher due to header" — the
  visible `.page-sheet`'s top when it stands below the bar, else under the
  bar), and the bar's title and the page's large title (`[data-large-title]`
  where it stands, not one the bar's copy stands in for) fade with the page
  and come back as the sheet goes. Let go and the lens LANDS on that tab
  (`LAND_MS` 260 on the panel curve) and FADES INTO the rest fill there —
  51 → 47 → 44 → 41 in the reference, about 200ms — the rest capsule coming
  up under it while a GHOST box carries the old capsule out from its dimmed
  strength; a lighter capsule is never swapped for a darker one at the end.
  A tap's change does the same in place (the lens grows in, then turns into
  the rest fill). `heldIndex` holds the
  chosen tab until the route has caught up (1.5s at most), so it never goes
  back to the page being left. A TOUCH lifted over the tab it pressed opens
  that tab from the `pointerup` (its click swallowed): a press held still past
  the long-press time gets no click on Android (the links cancel its context
  menu), so holding a tab and letting go did nothing (the owner's video, Dec
  2026). A plain tap never starts the slide (10px slop), and
  a capture-phase guard swallows the drag's synthesised click.
  **What slides is what is ON SCREEN** (1 Jan 2027, the owner's video: with a
  flight open the form stood still, the icons drawn over it, while the list
  under it moved, and on release the form came back over the next page): the
  phone's open detail (`[data-detail-item]` in `[data-detail-overlay]`), else
  the page, with the Flight Deck's open card beside it (`[data-deck-card]`, the
  tiles under it hidden). A page on no tab of the bar goes as the slide begins.
  The blank sheet is the ground it began on (`data-slide-flat`): a menu or a
  form has no sheet, and flashed a lighter one.
- **A TAP crossfades the highlight, IN PLACE, from the PRESS** (`BarHighlight`,
  measured off the owner's video, Dec 2026): on the press a faint capsule
  grows in on the pressed tab at 70% of it (`PRESS_SCALE`, 110ms; on the tab
  already chosen its own capsule shrinks to that size); on the lift the old
  capsule goes (`FADE_MS` 80) while the pressed one grows to full strength
  (`GROW_MS` 200). It never slides between tabs. A route change with no
  press (a key, Back, the sidebar) runs the same crossfade. All of it is
  WAAPI on the two fills and transforms written onto their boxes — React
  never owns their transforms, so a render mid-gesture moves nothing — and
  it starts on the press itself, before the route: it set off ~370ms after
  the page arrived when the move waited in a passive effect.
- **The tab icons are OUTLINED, and FILLED when chosen** (`NavGlyph`,
  `components/nav-glyph.tsx`; the owner: "when selected vs not selected, I
  want it in the same effect as video 2"). Each glyph is drawn twice from
  Lucide's own geometry — the outline, and a filled version: its body filled,
  its details stroked in the highlight's colour (`--nav-cut`) so they read
  as cut out of it (a heavier stroke where there is no shape to fill —
  Summary, Import). The two crossfade by `--sel` (0..1) on the tab, and the
  ink follows it, muted to the active ink (`[data-nav-tab-item]`,
  globals.css): 1 on the chosen tab at rest (a tap crossfades on the tap
  curve), and under a finger by how near the HIGHLIGHT is to each tab —
  half over an icon, half filled — with the transitions off
  (`data-nav-dragging`). A render during the drag writes React's 1 / 0 back,
  so a layout effect puts the finger's values back before that frame paints
  (it flashed the icons once per crossing). Settings › Navigation draws the
  same glyphs; the "Add a Tab" chips keep Lucide's.
- **The nav's icons MOVE** (`playNavGlyph`, nav-glyph.tsx; the owner, Dec
  2026: "https://lucide-animated.com/ … for nav bar and side nav as well. If
  there no appropriate one then … create one in similar fashion"). A one-shot
  as an icon is CHOSEN — a tab tapped, a tab crossed into while sliding, a
  sidebar row tapped — and on a mouse as the pointer comes over it. The
  gauge, chart, book, plane, users, map-pin, gear, clock and
  message-square-plus motions are lucide-animated's (MIT, pqoqubbw/icons),
  turned from hover states into a there-and-back; award, user, alert, the
  import arrows, bin and calendar are written the same way. They are WAAPI
  animations of transform, opacity and a stroke drawn on (`pathLength` 1)
  on parts tagged `data-a` (and the icon's root, `Glyph.root`) — not the
  library's framer controls and springs (the motion rules: an overshoot is a
  keyframe). None runs under reduced motion. The sidebar draws the same
  glyphs, outlined (`NavGlyph outline`, `NavItem.glyph`), so one icon set
  serves the bar, the sidebar, Settings › Navigation and the slide's sheet.

## Things to avoid

- Do not move the sidebar's gravity blob back into a non-scrolling overlay translated from a scroll listener — that is a main-thread reaction to a scroll that already happened, so the blob trails the items by a frame. It belongs inside the scroller, where it moves on the compositor; the top band is masked anyway, so there is no overshoot clipping to protect it from
- Do not give the morph different open and close leads — one `MORPH_LEAD` keeps the two directions exact mirrors, which is what makes the top pill and the bottom pill read as the same animation
- Do not put `width: auto` back on the nav pill — `width` animates alongside `left`/`transform`, and CSS can't interpolate to `auto`, so it snaps on the morph's first frame and the pill resizes before it moves. Keep the measured px endpoint from `usePillWidth` (measured only while settled as a pill, in a ResizeObserver callback)
- Do not open a page per tab crossed while sliding along the bar, or snap its held highlight tab to tab — the LENS follows the finger while the origin tab keeps its capsule (icon unfilled), a tap crossfades from the press, and nothing in the bar slides between tabs (`BarHighlight`); the sheet starts at the origin page's sheet top and fades the titles; the sheet is the carousel (`TabSlideSheet`), the chosen tab opens on release under that sheet, and `heldIndex` keeps the highlight off the tab being left until the route arrives. And draw a nav icon through `NavGlyph` (outline / filled by `--sel`, moved by `playNavGlyph`), never a bare Lucide icon in the bar or the sidebar
- Do not start the tab highlight's change in a passive effect, or only once the route has committed — it starts on the PRESS (`BarHighlight.press`), and a route change with no press in a layout effect
- Do not animate a nav icon with framer controls or a spring — `playNavGlyph` (WAAPI keyframes on `data-a` parts)
- Do not put a spring or a shape back on the nav highlight — the bar's crossfades and its lens follows the finger (`BarHighlight`), the sidebar's is placed instantly; the stretch-and-squash soft body read as springy on device. And do not move it with a Framer/JS spring: a main-thread tick hitches when a heavy page mounts. For the nav morph, keep the overlapping per-property delays (`morphTransition`) with the **asymmetric** open/close leads (closing collapses height almost fully before it moves — do not make it symmetric or simultaneous), and keep the phase advancing on **both** the fallback timer **and** the *delayed* property's `transitionEnd` (keyed to `propertyName` so the delayed group is never cut). The **pill** content stays hidden until settled (it squishes mid-morph), but the **sidebar** content is intentionally visible + interactive for the whole open span with its opacity timed to the height (reveal + growth = one motion) — do not gate it back on the settled phase (drops taps) or fade it on its own timeline (reads as two motions)
- Do not move the page under an open detail or card when a slide along the bar begins: move what is on screen, and let nothing that left with the slide be drawn again as the route changes
- Do not take a lit tab for the page on screen: compare the path (`atHome`)
- Do not navigate a tab of the bar on the CLICK alone for a touch — a held press gets no click on Android; it opens on the `pointerup` over its tab. And do not drive the slide's carousel by the finger, show two placeholders at once, or fade the page under a blank sheet — the lens drives it, one item a time at 1.5× on a bell, the page itself the origin's item
- Do not derive the sidebar's open height from `window.innerHeight` — use `calc(100% - …)`, which for a fixed element resolves against `body` (its containing block, via the transform above), the compensated shell. The measured version came out taller than the visible page on iPad Safari in portrait and overshot both ends. Subtract BOTH safe-area insets: one morph is top-anchored and the other bottom-anchored, and each still has to clear the other end
- Do not leave the cloned pill's `backdrop-filter`s (or `mix-blend-mode` anywhere in the lens subtree) in place during a drag or landing — they re-sample every frame and block layerisation, which is what made the release jank
- Do not add the sidebar's floating-strip treatment to only one morph — `DesktopPillMorph` and `MobilePillMorph` must both float the toggle/sync strip over the nav with `topInset`, or the scroll-under silently works on desktop and not on a phone. And keep the dissolve mask on the blob overlay as well as the nav (on the OUTER, untranslated element), or the blob stays solid in a band where its own row has faded out
- Do not fix the tab bar at four tabs, or edit it as a list — it carries TWO to FOUR (`normaliseNavTabs`, `MIN_NAV_TABS`/`MAX_NAV_TABS`; a stored Roster tab still hands its slot on so an old bar keeps its size), chosen from the sidebar's destinations (`NAV_TAB_CHOICES` — FDP and Bin included) in `components/nav-tab-config.ts`, the one table the nav and Settings both read. Settings › Navigation (`NavBarEditor`) is a COPY of the bar the device shows — the bottom bar on a phone, the top pill where the nav sits at the top (`useDesktopPill`) — whose tabs are dragged sideways to reorder, with a × each (down to two) and the rest as chips to add (up to four)
- Do not size the phone's bottom bar to its tabs, or let it run the full width of a tablet — it is `MOBILE_PILL_WIDTH`, the screen less the panel gutter and 12px more each side (the same proportion of every phone), capped at 25rem so an iPad in portrait keeps a bar rather than a slab. The tabs are EQUAL columns (`grid-flow-col`: `minmax(0, 1fr)` in the fixed-width bar, `1fr` — the widest label — in the desktop pill, whose width is its content), so every tab and the highlight that slides between them is one width and the labels are evenly spaced; sized to their labels, "Dashboard" carried a wider highlight than "Crew". A label too long for its column truncates (an iPad Split View window of 320). The bar's HEIGHT is not scaled: an iPad window at "iPhone size" draws CSS px at ~132 px/inch against a phone's ~150–160, so everything there is physically ~20% larger — that is the device, and sizing per platform would break the one-look rule
- Do not put a sync button or cloud back in the tab bar — it cost every phone a tab's width. Sync state is the bar's edge (`NavSyncRim`), the sidebar button's badge (`SyncBadge`) and the sidebar strip's words (`SyncStatus`)
- Do not hide a nav layer (the pill's tab row in sidebar shape, the sidebar list in pill shape) with inline `visibility`/`pointer-events` — both INHERIT, so each flip restyled the layer's whole subtree (~170 elements, 53–93ms at 4× on every sidebar open AND close). It takes `.nav-stowed` (`content-visibility: hidden`, with a `visibility` fallback under `@supports not`), which is skipped: not restyled, painted, hit-tested or focusable. Opening still styles the list it reveals; closing costs nothing
- Do not let the nav re-render with the shell — `NavPill`, `SidebarNav`, `SidebarNavItem` and `PillBarContent` are `memo`ized, and the props handed to them must stay stable (the mobile morph's open-sidebar callback is a `useCallback`). The shell re-renders on every selection change and the morph on every phase; unmemoised, opening the sidebar re-rendered all eleven sidebar links per phase (measured: 48 fibers for the whole open, from several hundred)
- Do not let the bottom nav hide on scroll — it is the app's primary navigation on a phone, and it disappeared exactly when a long read made you want it, with a scroll UP as the only way back. The machinery for it is GONE, not merely switched off, and that is the point: `ScrollNavbarProvider` sat at the very top of the app tree and flipped a `hideNavbar` state on every scroll direction change past a 10px threshold, so a single flick re-rendered the whole tree — six mounted keep-alive pages, the shell, the virtualised logbook — to compute a value the nav had already stopped reading. Do not reintroduce a scroll handler that writes state anywhere above a page
- Do not let a navigation link scroll — every nav navigation passes `scroll: false`. Next's scroll-into-view after a route change is a forced layout of all six kept-alive pages to scroll a document that cannot scroll
- Do not let a `<Link>` that only becomes visible during an animation prefetch on visibility — Next's viewport prefetch downloads AND evaluates the route's chunks, and the sidebar's links all came into view on the morph's first frame (~40 requests, ~650ms of long tasks at 4×, on the first open of every session). Sidebar links pass `prefetch={false}` and `prefetchNavRoutesWhenIdle` warms the same routes when nothing is moving. A new nav item goes in `nav-sections.tsx` and is warmed with the rest
- Do not leave a control above an overlay's backdrop taking taps while the overlay is up — the shell's header sits above the phone sidebar's backdrop and is `inert` while the sidebar is open (`useIsOverlaySidebarOpen`). And do not hide the calendar's date selector when the month/year picker opens: the picker REPLACES the grid in the same box, under the same selector, so the panel's height does not move
- Do not size the mobile bottom pill from `PILL_HEIGHT` — it is `MOBILE_PILL_HEIGHT` (60 against the desktop 44; `--chrome-bottom` clears it with 20px to spare). They are not the same control: one is a row of text tabs in a dense header, the other is the phone's only navigation, aimed at with a thumb
- Do not give the bottom bar a squarer corner than a stadium — `MOBILE_PILL_RADIUS` is half its own height, the same rule the 44px controls follow; it is a separate constant only because the bar is a different height. A third-of-the-height radius was tried (the proportion the reference tab bars use) and rejected on the look: what reads as a squircle there is CONTINUOUS CURVATURE, not a smaller radius, and a circular arc at that radius is just a rounded rectangle. Drawing the real thing needs `corner-shape`, and a corner shape one engine falls back from would leave iOS and Android with different bars
- Do not give the gravity blob a colour of its own — it is `--on-surface-active`, THE selected-thing fill, shared with an action button's active state so the nav and the header say "this is the one you are on" the same way. It must stay a mix of two OPAQUE colours: any translucency shows up as the blob letting the page through, which is the one thing it must not do
- Do not animate the gravity blob in the SIDEBAR — it is placed instantly there. The list's metrics re-measure as a route settles and as the panel morphs, and each re-measure was a chance for the spring to re-fire (the "flashes twice" report)
- Do not start an entrance animation from an effect after mount, or run one on a cold boot or a resume — decide it during render from a CHANGE of state (`overlayArrived`, `Disclosure`'s `opened`, the calendar's `phase`), and give a keyframe entrance `backwards` fill
- Do not leave `will-change` on an element at rest — set it when the motion starts, clear it when it ends
- Do not give a page used once a month a sidebar row — a row on the page it belongs to, `PAGE_PARENT`, `useParentBack`
- Do not leave a page's checks or notes without a way to them in the sidebar, or call them "Notes": that is the page of route notes
- Do not start a rAF tween from the frame's own timestamp without clamping it at 0: that stamp can be BEFORE the tap, and the deck's timeline stepped the wrong way first
