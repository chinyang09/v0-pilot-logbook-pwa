# What was measured to make it smooth, pass by pass (Oct – Dec 2026)

Read this before performance work: what each change bought, and what was tried and rejected.

## Smoothness — the Oct 2026 performance pass

Measured with Playwright + CDP on a 390×844 touch viewport at a **4× CPU
throttle** with **1200 flights**: rAF frame gaps, long tasks and event timing
(INP) per interaction, CPU profiles mapped through source maps
(`PROFILE_BUILD=1 pnpm build` ships them), and a React commit hook to see which
commits land inside an event.

| | Before | After |
|---|---|---|
| idle on the logbook | 29 frames in 3s, every frame ~106ms | 60fps |
| fling the logbook (4 flings) | 52/52 frames over 50ms | 1 |
| swipe a card open | every frame over 50ms | 0 |
| cold load → first card | 3.8s | 2.8s |
| open a flight (tap → paint) | INP 1568ms | 96ms |
| Dashboard, first open | the page froze ~38s | ~0.5s longest task |
| Summary ⇄ Legal toggle (now two routes) | 2.0–2.4s task, INP ~2.9s | ~140ms task |
| calendar open / close | INP 790 / 580ms | ~350 / 310ms |
| tab switches | INP 750–830ms | 130–250ms |

What it took, in order of size:

- **The glass's specular drift is gone.** A registered `@property` animated on
  every `.GlassContainer` restyled each glass surface's whole subtree every
  frame, forever — and it never moved the glint (`--glass-rim` resolves its
  `var()` on `:root`). The rim is now static at the angle it always showed.
- **Whole-timeline calculations are single passes**: the dashboard's plan/record overlap
  (`indexWindows`), acclimatisation (`acclimatisedOffsetsAtEachDuty`). Each is
  pinned to the old per-item definition by a randomized equivalence test.
- **No day-by-day FDP timeline is built at all** — the FDP page's timeline reads the rolling limits at an instant over what it draws (`rolling-at.ts`).
- **`SwipeableCard` rows arm on first contact** — no drag feature, no action
  panel, no `dragControls` until a pointer or focus reaches the row.
- **Opening a detail renders as a transition**, with the `?selected=` history
  write moved one task out of the tap (`writeUrlAfterTap`).
- **No forced layouts in commits or mount effects** (keep-alive stack, scroll
  indicator, remarks textarea, glass ripple), and nav links pass
  `scroll: false`.
- **Formatters are hoisted** out of per-cell and per-row loops.

A second round measured the interactions the first one had not:

| | Before | After |
|---|---|---|
| sidebar open / close (first of a session) | 637 / 698ms of long tasks, 12 janky frames | 230 / 240ms |
| add a flight (new install) | 829ms of long tasks, a 643ms frame | ~480ms, ~200–300ms frame |
| airports page load / fling during the seed | 874ms / 16 janky frames | 447ms / 1 |
| Dashboard first open | 1503ms of long tasks | ~730ms |
| Roster first visit | 923ms | ~450–700ms |

- **The sidebar no longer prefetches as it opens.** Its links pass
  `prefetch={false}`; every nav route is warmed once at idle instead
  (`prefetchNavRoutesWhenIdle`, one route per idle period, 4s after boot).
  Opening the sidebar used to fire ~40 requests and evaluate every section's
  page chunk during the 300ms morph.
- **The flight form looks up its two airports by key** (`useAirportByIcao`)
  instead of loading all ~29k rows (`useAirportDatabase`) on the first open of
  every cold start. `primeFlightCache` starts the lookups on the tap.
- **The airport seed runs in a worker** (`airport-seed.worker.ts`): fetch,
  the 5.7MB `JSON.parse`, the mapping and every chunked write. The page only
  hears progress and the end. `writeAirportRows` is the one implementation both
  sides call; with no worker it runs on the page as before.
- **`hhmmToMinutes` reads `H:MM` off the character codes** — it runs inside
  every flight sort and duty loop, and `split` allocated per call.
- **No Radix Accordion/Collapsible for content that mounts OPEN** — it measures
  with `getBoundingClientRect` in a layout effect. A section that folds is a
  `Disclosure` (`components/ui/disclosure.tsx`): its rows take their height at
  once (0fr → 1fr, no transition — nothing to measure, no layout per frame) and
  its content fades and rises in, only when it OPENS after mount.

A third round counted COMMITS per navigation (a commit hook that only descends
into subtrees whose children changed — a bailed-out fiber keeps the flags of
the last commit that rendered it, so counting flags alone over-reports), which
found the work that RECURS rather than the work that is merely large:

| | Before | After |
|---|---|---|
| FDP page, first 3s | ~120 commits, one per frame, 430–520 components each | ~37, none per frame |
| a sidebar tap that lands on a page mid-move | 312ms forced style recalc in the blob's effect | none |
| Dashboard first open (same machine, A/B) | 1734ms of long tasks | 1141ms |
| Airports first open (A/B) | 2306ms | 1795ms |
| a hidden airports page during a new install's seed | a re-render per 250-row chunk | none |

- **Recharts did not animate** the FDP chart's series (`isAnimationActive={false}`):
  its animation is a JS rAF loop committing through React every frame, on
  mount and on every zoom or pan step. (The chart has since been replaced by
  the hand-drawn timeline and the dependency removed, Nov 2026.)
- **The gravity blob never reads style back** — an interrupted move's position
  is computed from its own samples and the animation's `currentTime`.
- **The legal page reads recency with `ninetyDayRecency`**, not the period
  aggregate (since gone), which built a totals breakdown and a detail row per flight ever
  logged to supply that one figure. `usePilotStatus` memoises the duty and
  legality halves SEPARATELY, so currencies landing do not rebuild the duty model.
- **A calibrated row height is remembered per list** (`useCalibratedRowHeight`'s
  key, localStorage), so a visit after the first needs no re-measure — on the
  airports list that is a pass over ~29k rows. The height is still PUBLISHED
  when the remembered guess was exact (`rowHeight`, with `heightChanged`
  false, and `useRemeasureOnCalibration` skips the pass): returning early
  left `rowHeight` at 0 for the session, and the logbook — which waits for a
  known height before opening at now — opened at the top of the roster on
  every launch after the first (Dec 2026 audit; the calendar then opened on
  the newest month).

A fourth round traced STYLE work (Chrome's invalidation tracking says WHY each
element was restyled) and the forced layouts hidden in libraries:

| | Before | After |
|---|---|---|
| a tap on a nav tab | ~170-element restyle ×2 (45–60ms each at 4×), INP 160–200ms | none, INP 56–88ms |
| a kept-alive tab switch | ~1,400-element restyle (155–171ms) | only the arriving page's |
| opening the sidebar | 239–408ms of long tasks | 118–188ms |
| opening a flight | 1533ms busy (210ms of it framer's `measureScroll`) | 1090ms |
| a key in the flight form | ~140ms per key, a forced layout per key | INP 56–104ms |

- **Glass writes its press properties on the SPOTLIGHT, not the root**
  (`.GlassSpotlight`, `glassSpotlight()`). Custom properties inherit: written on
  the root, each tap and each frame of a finger moving over the glass restyled
  the whole nav.
- **Kept-alive pages are `content-visibility: hidden` when hidden**, as well as
  `visibility: hidden`. `visibility` is inherited, so flipping it restyled both
  pages' entire subtrees; a skipped subtree is not restyled at all, and its
  scroll offsets are kept (measured: the logbook returns at the same
  `scrollTop` with the same rows).
- **No `transition-all` anywhere.** It includes `visibility`, so every element
  carrying it inside a kept-alive page started a transition — and was
  restyled every frame — on each tab switch; it also makes every style change
  check every animatable property, Tailwind's ~87 registered ones included.
- **A swipe row arms on a sideways move**, not on pointerdown or on focus, and
  disarms once settled shut (`SwipeableCard`). Armed, it carries framer's drag
  feature and the projection node that comes with it, whose every render reads
  the document's scroll.
- **Virtualisers size themselves from a ResizeObserver**
  (`observeRectAfterLayout`, `viewportRect`): TanStack's default reads
  `offsetWidth`/`offsetHeight` in the layout phase of the commit that mounts the
  list.
- **The flight form's text fields answer the key** (`useDraftText`,
  `DraftInput`, `RemarksField`): a local draft, committed to the form in a
  transition. Remarks grow by a CSS mirror, not a `scrollHeight` read.

A fifth round (Dec 2026) took the FLIGHT DECK's timeline scroll — 90 frames
of a programmatic fling at 4×, with the Limits card open: 24 long tasks / 1.58s
→ 4 / 0.26s.

- **A chart that follows the pointer redraws its line per GRID STEP, not per
  minute.** `HeadroomSpark` (and the per-limit chart since removed) inserted the instant read into
  the line, so every minute a scroll crossed rewrote the SVG paths (and
  repainted the gradient that references them). The line is the clock-fixed
  grid alone, memoised; the instant is a dot placed ON it by interpolation
  (`onLine`), the readout exact.
- **`contain` on a flex or grid ITEM is not a layout boundary in Chrome.** The
  timeline's scroller and each tile sit in an ABSOLUTE wrapper carrying the
  containment (`absolute inset-0 [contain:…]`); the region card, sized by its
  style, takes `contain: strict` itself.

A sixth pass (the Dec 2026 audit, 180 frames of a programmatic scroll at 4×,
traced): the timeline's OVERLAYS — the pointer's label, the Now chip, the
< / > — sat outside the scroller's boundary, in the strip's flex-item box, and
the label's rolling digits add and remove spans on every frame of a scroll
(~4 slots a frame). Each frame laid out the whole page, tiles included: ~670
layout objects, 2.16s of layout over the scroll. Everything on the strip now
sits in ONE absolute `[contain:strict]` wrapper: ~270 objects, 0.68s, and a
frame ~10% cheaper overall. What a frame still costs is the tiles re-reading
the pointer (the duty and limits faces each minute crossed — at a fling's
speed, every frame), the label's roll, and the chart stepping its grid.

A seventh pass (Dec 2026, the owner: "navigating between pages at times causes
delay and lag. Especially on first open and after prolong use or prolong
background") measured what the earlier passes could not: a real network, a
deploy between launches, and a page left for hours (a skewed `Date`, the page
frozen with `Page.setWebLifecycleState`). 4×, 600 flights, 390×844:

| | Before | After |
|---|---|---|
| a tab switch after 5+ minutes away, 300ms link, no worker cache | waited on the server: ~350ms (seconds on a phone whose radio slept) | 40–70ms, no request |
| first launch after two deploys | BLANK: five core chunks 404, nothing on screen | the cached build, then moved to the new one in its first second |
| first tab tap after a deploy | a full page reload | 60–120ms |
| cold start, long tasks until settled | 1066ms (worst 457) | 552ms (worst 187) |
| leaving the logbook | every visible card re-rendered twice (~490 components a pass) | ~150 components |

- **The router keeps every page's payload for the life of the page**
  (`experimental.staleTimes` in `next.config.mjs`). At the defaults (5 min
  static, 0 dynamic) the first tab switch after a few minutes away asked the
  server for the page's payload and waited for it — and fired a prefetch storm
  (ten requests on one tap). Every page here is a client shell whose payload
  never changes within a build.
- **The worker's page cache is COHERENT** (see "PWA Details").
- **`setSelectedId` and `backFromDetail` keep one identity**
  (`use-detail-panel.tsx`, the route read through a ref set in an insertion
  effect). Closed over the route, they changed on every navigation, and the
  lists hand them to their memoised rows through `onEdit` / `onDelete`.
- **A stored date's day number is read off its digits** (`utcMidnightMs`,
  `lib/utils/date.ts`): `dateToDays` in the FDP calculator and the limits
  detail parsed an ISO string inside loops over the whole roster — ~130ms of a
  cold start at 4×; the cold start's busy time went 2.3s → 1.4s.
- **A launch refreshes the caches only when it wrote something** — the
  initial sync's pull refreshes them itself (`onDataChanged`); the
  unconditional pass after the repairs re-read every table in the seconds the
  pilot taps their first tab.

A resume after six hours costs ~300–400ms of long tasks spread over ~7s (one
coalesced sync, the session check, the lookups re-asked) — no burst worth
staggering.

An eighth pass (Dec 2026, the owner: "as fast as native", "reduce memory
bloat to the minimum and remove unnecessary re-renders") counted renders PER
KEPT-ALIVE PAGE on every switch and while idle (a devtools-hook harness that
attributes each rendered fiber to the page it sits in). 4×, 600 flights,
390×844, production build:

| | Before | After |
|---|---|---|
| a hidden page during a switch between two OTHER pages | the deck ~34 components, the logbook ~13 | none |
| the deck hiding / returning | 108 / 256–372 components | 60 / ~245 |
| every switch | a whole-document style recalc (~2,000 elements) on some | none |
| → Flight Deck, → logbook, → FDP (long tasks) | 152–160, 115–134, 94ms | 90–114, 81–89, 57ms |
| heap with the airport list loaded | +10.7MB | +8.6MB |

- **A kept-alive page reads the route through its SCOPE**
  (`KeepAlivePageScope`): `useRouteShown()` instead of `usePathname() === key`,
  `usePageSearchParams()` instead of `useSearchParams()` (its own query string,
  held while hidden), and `useDetailPanel()` answers with the page's OWN
  selection (`KeepAliveDetailPanel`). The pathname, the search params and the
  current route's selection are contexts every navigation changes, so the
  hidden deck and logbook re-rendered their roots on every switch the pilot
  made anywhere else.
- **A lookup behind another tab is PAUSED, not switched off**
  (`useHiddenPause`, `useRevalidateOnReturn`): its key went null while hidden,
  so the deck's weather, runways, airport info and gates emptied as it hid
  (every tile redrew with nothing) and came back on return as fresh mounts —
  validating, then answering, the deck rendering itself several times over.
  Paused it keeps its answer; on return it asks again only when the answer is
  older than its own refresh interval (a failure counts as an answer: SWR
  retries it by itself while the page is up), so what is shown is as fresh
  as before.
- **The deck's model does not change with the page's visibility**: the
  traffic gate is the runway hook's own pause (`useRunwayInUse`), not carried
  on `brief`; `useTick` writes a new `now` only when the MINUTE moves (coming
  back within the minute wrote a fresh millisecond stamp); `brief.clock` /
  `brief.day` are stable callbacks and `DeckTimeline` is memoised, so a lookup
  answering no longer redraws the strip and its rolling digits.
- **No `<meta name="color-scheme">`** (`viewport.colorScheme` is gone): Next
  re-inserts metadata tags on client navigations, and Chrome takes a
  re-inserted color-scheme meta as a PLATFORM COLOUR change — a style
  recalculation of the whole document, hidden pages included. next-themes
  sets `color-scheme` on <html>; globals.css has the fallback.
- **The airports list shares its repeated strings** (`toAirportListRow`'s
  `seen`): each row read from IndexedDB is a fresh copy of its city and
  country — ~29k copies of a few thousand values.

Measured and LEFT: the heap is ~16MB with the main tabs visited, and
two-thirds of it is compiled JavaScript, not data. Returning to the
deck still restyles ~1,600 elements (both pages are on screen for the
crossfade) — `content-visibility: auto` on the tiles would not help, they are
all on screen. Vercel's Skew Protection is not available on the project's
plan (Hobby), and even where it is it keeps an old deployment for a limited
window while a PWA can sit unopened for days — the worker's coherent cache
and the launch-time move to the new build stay either way.

A ninth pass (Dec 2026, the owner: lazy-load more, trim the airports list,
cut the hide render, keep a days-long session from growing). 4×, 600 flights,
390×844, production build:

| | Before | After |
|---|---|---|
| heap with the airports list loaded | +8.7MB | +6.4MB |
| the Flight Deck hiding / returning | 60 / 109–182 components | 10 / 11 |

- **The airports list holds SLIM rows** (`AirportListRow`, `getAirportList`):
  the codes it is searched by and the two lines its card shows, as fresh
  literals (one hidden class, properties in the object — a row from
  IndexedDB keeps them in a separate backing store) with no key for "not a
  favourite". It held the whole stored row — id, state, coordinates,
  elevation, zone — ~5MB for ~29k airports, to draw cards that read five
  fields; measured 5.0 → 3.2MB. Everything that needs an airport's position
  or zone asks the table by key (the detail panel, the flight form's
  `useAirportByIcao` — which no longer answers from the list). The recent
  airports are found in ONE pass over the list, not through a 29k-entry
  code index kept for its life (~0.5MB) to answer ten lookups.
- **Visibility is read WITHOUT rendering wherever all it does is start, stop
  or pause** (`usePageHiddenRef`: a ref and a callback off the active-route
  store). `usePageTick` stops the deck's clock behind another tab,
  `useHiddenPause` / `useRevalidateOnReturn` pause and re-ask its lookups,
  `useHeldWhileHidden` reads the store without subscribing (and takes a
  value that moved while away on return, rendering only then), the runway
  traffic and the alternates pause as the other lookups do, the timeline
  follows the clock only because the clock stands still while hidden, and
  `FlightDashboard` is memoised. As `usePageActive` / `useRouteShown` /
  `useSyncExternalStore` each of those flipped the deck's root as it hid, and
  the grid, every tile and the timeline rendered once more for nothing on
  screen. Only an open card is drawn differently off the page (set aside,
  its tile drawn): `away` changes only while one is open.
- **SWR forgets the answers nobody is reading** (`trimIdleSWRCache`,
  `CacheJanitor`, every 5 minutes and when the app goes to the background).
  The deck's lookups are keyed by the duty's airports and a briefing by its
  id (~65KB each), so a session spent scrolling the timeline through duties,
  or opening briefings, kept every answer it had ever had. Only keys made
  from what is on screen (`lookup:`, `idb:briefing:`,
  `idb:aircraft-records:`) and read by NO mounted hook are dropped (a paused
  hook behind another tab is mounted), keeping the 24 most recently asked.
- **The worker's asset cache holds about three builds, never dropping a file
  a cached page names** (`trimAssetCache`, `ASSET_CACHE_MAX_ENTRIES` 600 —
  a build is ~160 files). At 1200 it kept seven builds of stale chunks, and
  plain FIFO would have dropped first the very files that did NOT change
  between deploys (a hashed file keeps its first entry).

Measured and LEFT this pass:

- **Prefetching every nav route at idle costs ~0.13MB** (blocked in an A/B:
  14.9 → 14.8MB) and is what makes a first visit instant: kept.
- **Rounding a list's row height to keep the virtualizer's numbers small**
  saves nothing: its per-row `{start, size, end}` objects share ONE shape
  across every list, and once any list (the logbook) holds a fractional
  height V8 boxes the numbers of all of them.
- **The logbook still renders ~19 components as it hides** — since done
  (tenth pass: 5).
- **~120 navigations with a 3-hour background between every six** (60
  simulated hours): DOM nodes and listeners flat (2,719 / 663); the heap
  16.5 → 20.8MB, levelling off (+0.4MB over the last 15 hours), and between
  hour 15 and hour 60 its growth is compiled code (+1.05MB — V8 optimising
  what has become hot, which it bounds and flushes) and one FDP result's
  worth of duties for the days the clock moved through. No leak.

A tenth pass (Dec 2026, the owner: offline durability, off-main-thread work,
battery, the last hide render, a launch screen). 4×, 600 flights, 390×844,
production build; a sync from "another device" mocked at `/api/sync`:

| | Before | After |
|---|---|---|
| a pull of ONE changed flight, idle on the logbook | 277ms of long tasks; logbook 696 / hidden deck 87 / shell 55 components | 60–68ms; 26 / 9 / 26 |
| the same during a logbook fling | 218ms, worst frame 133ms | 81ms, 83ms |
| the logbook hiding | 19 components | 5 (its keep-alive wrappers) |
| a signed-in launch, offline pages | 15 pages + the shells fetched every launch | only the missing or older-build ones |
| a service-worker update, OCR models | ~16MB re-downloaded | a 304 per file unless it changed |

- **A list read back keeps every unchanged row's OBJECT**
  (`keepUnchangedRows` → `shareUnchanged`, `lib/utils/structural-share.ts`,
  in every list fetcher of `hooks/data/`). IndexedDB hands back new objects
  each read, so one remote edit redrew every visible flight card; now a
  row's identity changes exactly when its content does, and an unchanged
  list is the same array.
- **A sync says WHAT it wrote** (`onDataChanged((changed, ids) => …)`: the
  collections, and up to 100 ids each). `refreshChangedData` re-reads only
  the lists of those collections (`keyNeedsRefresh`,
  `lib/utils/refresh-keys.ts` — a key not mapped to one collection is
  re-read after every sync, as before) and PATCHES the flight list with the
  rows it names (`patchFlightList`) instead of reading ~600 flights to find
  one — that read's deserialising and garbage were most of what was left.
  Another tab hears the same through the BroadcastChannel.
- **The preferences reload only on a settings change, and keep their object
  when equal.** Every sync of anything set a new preferences object, which
  re-renders everything reading them — the hidden deck included.
- **The logbook reads its visibility without rendering** (`usePageHiddenRef`
  for the refresh on return, the reveal and the keys;
  `useRegisterMainActionsWhileShown` for its header buttons, registered from
  the route store's subscription in the same layout phase). The aircraft,
  airports and crew pages too (eleventh pass, below).
- **No timer wakes the app while it is hidden** (`everyWhileVisible`,
  `lib/utils/visible-interval.ts`: the session check, the tracked-times
  check, the worker's update check, the cache trim), and the Flight Deck's
  minute clock stops while the app is hidden (`startMinuteTicks`): a hidden
  installed app keeps its timers at about one a minute, which was the
  deck's own pace — it redrew every minute nobody was looking. SWR's
  refresh intervals already pause while hidden.
- **The idle sync poll no longer lights the indicator.** "First pull" was
  `knownSeq === 0`, which an account with nothing on the server keeps for
  ever — the nav redrew twice on every 15-second poll. It is now no seq AND
  no completed sync (`since === 0`).
- **The OCR warm-up's worker stops once it has fetched the engine's code**
  (`{ loaded: true }` from `ocr.worker.ts`; `warmOnly` in `device.ts`): it
  was left idle for the whole session with ONNX Runtime's JavaScript in its
  own heap. The camera starts a new one, from the worker's cache.

Measured and LEFT this pass:

- **Moving the sync or the FDP pipeline into a Web Worker.** With the above,
  a background pull costs 60–80ms at 4× and touches one card; the pipeline
  is ~25ms at 1× for 1,500 flights (~100ms at 4×) and now runs only when a
  flight actually changed. In a worker its answer would arrive a turn late
  (a frame of the deck without its duties) and every flight would be
  structured-cloned across; Dexie would hold a second connection to every
  table. Not worth it at these numbers — re-measure if a logbook grows past
  several thousand flights.
- **`DecompressionStream`** — nothing the client downloads is gzip it has to
  unpack itself: HTTP compression already carries the airport file, which is
  parsed in its own worker.
- **GPU**: three `will-change` uses, all moving layers; every rAF loop ends
  with its gesture or animation; the one infinite CSS animation is the sync
  sweep, only while syncing. Nothing to cut.

An eleventh pass (Dec 2026) finished the hide render on the other three
list pages. 4×, 600 flights, 390×844, production build:

| | Before | After |
|---|---|---|
| leaving Crew / Airports / Aircraft | 10 / 12 / 18 components | 6 each (the keep-alive wrappers) |
| a navigation anywhere, per hidden list page | 2 (`PageContainer`, `ScrollIndicator`) | 0 |

- **Their visibility is read without rendering**: the detail panel's sync
  bails while hidden (`hiddenRef`) and is run again from the route store's
  callback when the page is shown (`syncRef`); the header actions are
  `useRegisterMainActionsWhileShown`, a picker's "Back to the flight"
  `useRegisterHeaderBackWhileShown` (`header-chrome.ts`), and the airport
  seed's progress holds its reports while the page is hidden
  (`useAirportSeedProgress` catches up on return).
- **The detail panel learns a content's route in an INSERTION effect**
  (`baseRef` in `DetailPanelProvider`): a page now sets its panel from the
  store's callback, a child layout effect that runs before the provider's
  layout effects, and tagged with the route being left the content was
  cleared by the provider's route-change reset.
- **`PageContainer` takes its route from the keep-alive scope**
  (`useKeepAlivePageKey`); `usePathname()` there, read only for a mount-time
  key, re-rendered every hidden list page and its scroll indicator on every
  navigation.

A twelfth pass (Dec 2026, the owner: "fix the opening-a-flight lag too")
took OPENING A FLIGHT. 4×, 390×844, production build, settled flights (their
derived figures as the form computes them), against origin/main on the same
harness (`openflight.cjs`, eight opens, two runs each):

| | Before | After |
|---|---|---|
| a flight opened (not the first), long tasks | 50–111ms each, mean 60–71ms | 0 on most opens, mean 17–26ms |
| tap → the form painted | 129–176ms | 86–156ms |
| the first flight of a session | 185–228ms | 178–203ms |

- **The sections under the first screen mount after it** (`lowerStage`,
  `flight-form.tsx`). On a phone everything under the FLIGHT section is below
  the screen; it mounts in three commits a task apart (duty, approaches and
  signature; crew and time; the rest), as transitions — one commit of all of them was a
  ~55ms task, and a commit cannot be sliced. The check runs after EVERY
  commit until they are in, not once on mount: a form opened on a flight its
  query had not answered renders nothing first, and a check made only then
  never came again — the lower half stayed placeholders until the form was
  reopened (the owner's iPad, Dec 2026). Decided in the first frame's
  animation callback, BEFORE that frame paints: where the screen already
  shows where they start (a tall tablet panel) they render synchronously
  there, so nothing ever pops in on screen. Not deferred when the depth to
  restore is past the first screen (`LOWER_DEFER_MAX_DEPTH_PX`, 400 — the
  depth carries from flight to flight), which needs the whole form to scroll
  to. A placeholder a screen tall keeps the scroller as tall as a restore
  within the first screen needs. The night-time calculation waits for the
  first group (`calculatedFields` is `null` before it — its only shown figures
  are in the TIME section), ~9ms of a first open.
- **The live query answers with the CACHED copy when it is the same write**
  (`sameWrite`: id, `updatedAt`, `serverSeq`, `syncStatus`, `deletedAt`), and
  starts from it (`useLiveQuery`'s default). Dexie's hook re-renders only when
  its answer is a different object, and the equal copy it read re-rendered the
  whole form on every open — and again on every re-run of the query that
  changed nothing. The re-seed effect skips an equal copy too: replacing the
  list's copy with the query's re-rendered the form twice more.
- **The logbook's calendar is memoised** (`CalendarPanel`, its handlers
  `useCallback`): the page re-renders on every selection, and the month grid
  redrew for each flight opened (~5ms at 4×).

The first open of a session is mostly the form's code running for the first
time (compiled on first use) — left. The first Dashboard visit
runs the FDP pipeline (~250ms of that 4× figure is `createDutyPeriodsFromFlights`
and the pilot-status model). Back-from-flight is a `popstate`, which React
renders synchronously by design.

A FLASH audit (Dec 2026, the owner: "audit their PWA for instances of
flashes and layout flashes"), production build, 412×915: every frame sampled
for layout shifts (with the node that moved) and for frames where the
visible text dips and comes back, over a cold load of fourteen pages, tab
switches, opening and scrolling a flight, Back, the search, a logbook fling,
four Settings sections, the FDP timeline and the Flight Deck stepping duties
with each card open. What it found, and what was done:

| | Found | Done |
|---|---|---|
| Flight Deck cards across duties | the cities, the airport's name and local time, the Near row blank for 1–2 frames per duty (the owner's video) | per-duty reads answer from what was read (Things to Avoid) |
| Flight Deck cold start | the grid 4px lower for its first frame (the timeline from a typical cell) | the box last measured on this screen (`keptDeckBox`) |
| the tab bar | the highlight back at the old tab on release; the icons' fill reset once per crossing | "Hold and slide on the bar", below |
| every other page and interaction | no blank frame; shifts only where content really changes width (the header's action row between pages, a route's text) | — |

The FDP timeline's chart is reported as shifting on every wheel step — it
re-windows what it draws as the axis scrolls — with nothing moving on
screen; left.

A thirteenth pass (2 Jan 2027) took the FIRST LOAD. The shell imported the flight
form, so every page carried it with its wheels, signature pad and photo reader,
Account's included. What a flight or duty opens is in chunks of its own
(`lazy-panels.tsx`), fetched at idle and then rendered in the tap's own commit
(`readyLazy`, which the kept-alive pages use too):

| compressed | Before | After |
|---|---|---|
| Flight Deck | 689 KB | 606 KB |
| Briefing | 654 KB | 548 KB |
| FDP, Settings | 595, 599 KB | 523, 504 KB |
| Account | 580 KB | 475 KB |

The Logbook page imports them by name ON PURPOSE: the worker keeps a page with the
files it names, and named nowhere they would be missing with no signal. (39 KB of
every figure is polyfills no current browser fetches.)

## Performance work surveyed but NOT actioned (audit trail)

Each of these was measured or read closely during a performance pass and left
alone on purpose. The reason is recorded so the next pass doesn't re-derive it
— and so that anyone who *does* action one knows what they are trading.

- **(History — the glass is gone since Dec 2026.) The glass rim's edge blurs —
  ACTIONED 9 Nov 2026.** Each glass surface carried five
  `backdrop-filter`s: the face (`.GlassBlur`) and four edge layers
  (`.GlassEdgeReflection`, `.GlassEmbossReflection`, `.GlassRefraction`,
  `.Highlight`) masked to a ~2px ring but filtering the whole box. A/B on the
  owner's logbook at 4× (390×844, frames over 33ms):

  | | now (22 blurs) | edge blurs off (6) | no blur at all (0) |
  |---|---|---|---|
  | scroll logbook / roster / airports | 60fps | 60fps | 60fps |
  | sidebar open / close | 16 / 6 | 8 / 2 | 9 / 2 |
  | calendar open / close | 13 / 10 | 6 / 1 | 4 / 1 |

  The edge layers were nearly all of the cost; darken-only bought almost
  nothing more and let the cards read through the bottom bar. So ONE rule at
  the end of the glass block in `globals.css` ("RIM BLURS OFF") hides the
  four layers — they draw nothing but their filter. The painted hairline
  (`.GlassMaterial::before`, the conic) stays; what goes is the 1–2px of
  refracted backdrop inside it. **To revert: delete that rule** (or
  `git revert` the commit "Glass keeps one blur per surface"). Moot since the
  glass itself was removed. (The specular DRIFT that used to sit beside this in
  the list was actioned — see "Smoothness" — because it turned out to move
  nothing.)
- **`dedupingInterval: 0` on every data hook** means the five keep-alive pages
  reading `useFlights()` each fire their own full IndexedDB read on first
  mount. Raising it is safe *in principle* — SWR only consults the interval for
  `revalidateOnMount`/focus/polling, and an explicit `mutate()` always sets
  `shouldStartNewRequest`, so a post-write refresh is never swallowed (verified
  against the SWR source). What it does open is a window where a page mounting
  shortly after another reuses the earlier request's result. Needs testing
  against the running app before changing.
- **`useFDPData`'s airport-timezone effect runs once per consumer** — three on
  the dashboard — each resolving the same IATA set from IndexedDB. A module
  cache would collapse them, but a cached offset would pin a PLACEHOLDER
  timezone if a custom airport were enriched later, and that feeds the FDP
  legality math. Do not cache it without invalidation tied to enrichment.
- **The Google Fonts stylesheet was render-blocking** — DONE (Dec 2026, Muse
  audit): Inter is served by the app (see Fonts).
- **Root-level setup docs — DELETED (Dec 2026)**, with the July UI audit
  (`docs/UI_UX_AUDIT.md`): they described finished work (the old roster
  page, the OCR packages since replaced) and one told the reader to run npm
  install. This file is the living record.

- **The Nov 2026 resource audit (owner kept these for later).** Baseline,
  production build, 390×844, real logbook (344 flights), 4× CPU unless noted:
  cold load 57 scripts / 1,635KB raw / 541KB gzip; first card 1.42s on a
  repeat launch; idle 20–45ms of main thread per 4–5s, no running animations;
  heap 12–15MB after GC with every kept-alive tab visited, 2,238 nodes, 703
  listeners. Waiting:
  - DONE (Nov 2026): **the import pipeline is its own chunk** (141KB raw /
    44KB gzip), out of the logbook's first load. `UnifiedImportButton` is the
    button and the file picker only (iOS opens a picker only inside the tap);
    `ImportFlow` (`import-flow.tsx`, `React.lazy`) takes the files once
    chosen, and is fetched when the page is idle so the service worker holds
    it for an offline import. Measured: a real schedule PDF reviews in 4.6s
    warm, 9.3s on a fresh profile still seeding its airports.
  - **Opening a flight** is ~380ms of React reconciliation at 4× (four long
    tasks, worst 185ms). App code in it is small (the form 19ms, swipe rows
    28ms). Mounting the lower sections after the first paint would shorten the
    first task — done since (the twelfth pass, above).
  - **Heap creeps ~0.3–0.5MB per ~25 interactions** after GC while nodes and
    listeners stay flat — probably caches. Diff two heap snapshots before
    changing anything.
  - **The one-off data repairs write one transaction per flight** (~500ms at
    4× on the launch that repairs 160 flights; later launches write nothing).
    Batching them is a change to the sync write path.
- **Measured and REJECTED (Nov 2026) — do not re-try without new evidence:**
  - Predicting the deck timeline's `scrollLeft` instead of reading it back
    after a write (Dec 2026): the WRITE is what forces the layout — measured
    46–68ms for the write against a dirty page and 0ms for the read after it.
    What returning to the Flight Deck costs there (~70ms at 4×) is the
    revealed page's own layout, which has to happen before it paints anyway.
  - Profiling with Playwright's `getByRole` locators in the page: their ARIA
    computation (`isElementHiddenForAria`, `computeAccessibleName…`) runs on
    the page's main thread and showed as 50–170ms of "jank" on the sidebar's
    open. Use CSS locators when measuring.
  - `.GlassMaterial`'s `will-change: transform` + `translate3d` costs 5–6
    layers and up to 0.7MB per screen, and dropping it is pixel-identical at
    rest — but it is what keeps the morph and the press composited: without
    it the sidebar open went from 2–4 frames over 33ms to 6–8, close 0 → 3,
    a glass press 2–3 → 5.
  - `scroll: false` on the remaining in-app `router.push`es: no measurable
    difference (289 vs 327ms, noise).
  - Dropping `visibility` from hidden kept-alive pages (content-visibility
    alone): the arriving page is restyled on unskip either way (95–109ms).
  - The scroll indicator's per-frame reads: its layouts are the frame's own,
    taken earlier, not extra ones (6 layouts in four flings, 4 of them there).
  - Fewer overscan rows or a slimmer card: 40 elements a row is already lean,
    and less overscan risks blank rows on a fast fling.
  - A sweep of `getComputedStyle` over every element STARTS pending
    transitions inside the stowed sidebar (`content-visibility: hidden`) that
    then never finish — it reads as "two animations running forever" and is
    an artefact of measuring that way, not of the app.
