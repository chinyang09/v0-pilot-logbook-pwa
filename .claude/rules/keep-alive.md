---
paths:
  - "components/keep-alive-*"
  - "components/lazy-panels.tsx"
  - "lib/utils/ready-lazy.ts"
  - "hooks/use-page-*.ts*"
  - "hooks/use-detail-panel.tsx"
  - "hooks/use-back-dismiss.ts*"
  - "hooks/use-scroll-restoration.ts*"
  - "lib/utils/history-markers.ts"
  - "lib/layout/page-transition.ts"
  - "app/?app?/layout.tsx"
  - "hooks/use-parent-back.ts"
  - "hooks/use-open-beside.ts"
  - "lib/utils/scroll.ts"
---

# Pages kept mounted, the detail panel, Back, page transitions, first load

## KeepAlive Navigation

Four heavy pages are kept mounted across navigations for instant tab-switching and scroll preservation:

**Persistent pages** (`components/keep-alive-pages.tsx`):
- `/` (dashboard), `/logbook`, `/aircraft`, `/airports`, `/crew` — the primary tabs (the roster is the logbook with its duties on), lazy-imported via `React.lazy()`, mounted on first visit, never unmounted. The one list lives in `components/keep-alive-routes.ts`; `PERSISTENT_PAGES` is typed against it
- All other pages (currencies, discrepancies, settings, account, …) unmount normally via Next.js `children`

**How it works:**
- `KeepAlivePages` wraps `children` in `app/(app)/layout.tsx`
- Persistent pages are stacked with `position: absolute; inset: 0` inside a relative container
- Active page: `visibility: visible`, `pointer-events: auto`, `z-index: 1`
- Inactive pages: `visibility: hidden`, `pointer-events: none`, `z-index: 0`
- `bg-background` on each container prevents one-frame overlap flash during transitions
- Focus management: blurs any focused element inside a hidden page on route change

**Why `visibility:hidden` not `display:none`:**
`display:none` removes elements from layout, resetting `scrollTop` to 0 and breaking `@tanstack/react-virtual` measurements. `visibility:hidden` keeps elements in the layout tree, preserving scroll positions and container dimensions.

**Why not cache Next.js `children`:**
Next.js wraps pages in internal `LayoutRouter` components that unmount contents on navigation — caching the element tree doesn't prevent remounting.

**`usePageActive(routeKey, onActivated?)` hook** (`hooks/use-page-active.tsx`):
- Each persistent page calls this to detect when it becomes the active route
- Returns `isActive` boolean
- Fires `onActivated()` callback only on inactive→active transitions (not initial mount)
- Used to re-sync detail panel content when returning to a page
- **The active route is a STORE read through `useSyncExternalStore`, not a value
  in context.** As a context value it re-rendered every consumer on every
  navigation — six permanently mounted pages, of which at most two have an
  answer that changed. The snapshot is the BOOLEAN `isActive`, so the
  comparison happens inside the subscription and React skips the four pages
  still answering `false`. Same shape as `useDBReady`/`useIsDesktop`. The
  provider publishes on COMMIT (an effect), because a store read during render
  must return what React last rendered with or `useSyncExternalStore` tears
- The two together are also what makes the SIDEBAR toggle cheap. `AppShellContent`
  reads `useSidebar()` and renders `KeepAlivePages` as its children, so opening
  the sidebar re-rendered the shell and, through it, all six pages — Recharts
  trees and the virtualised logbook included — on the first frames of the 300ms
  pill↔sidebar morph. That is now the shell, `KeepAlivePages` and six wrapper
  `div`s.
- **A page shown again after a THEME change takes its new colours at once** (`data-theme-settle`, set in a layout effect for its first two frames only when the mode or palette changed while it was hidden — `themeSignature`). Its subtree was skipped while hidden, so its styles were brought up to date only on the reveal, and every colour transition in it ran from the old theme to the new one: the Flight Deck's tiles and dots faded across (the owner's "flash"; measured 38 transitions on return, 3 now). An ordinary tab switch pays nothing.
- **`KeepAlivePage` is `memo`ized on its route key.** The stack recreated
  `<PageComponent />` on every navigation, and a new element is a re-render
  however unchanged the props are — so the context fix alone would not have
  helped. The wrapper `div` still re-renders (its visibility and z-index really
  do change); the page inside it does not
- **A hidden page HOLDS its data** (`useHeldWhileHidden`, inside
  `KeepAlivePageScope`). `useFlights`, `useScheduleEntries`, `useCurrencies`,
  `useAircraft` and `usePersonnel` return the value they had when their page
  was LEFT while it sits behind another tab, and the live value again the
  moment it is shown. Every retained page reads the same hooks, so adding a
  flight on the logbook used to re-run the hidden dashboard's whole legality
  model — FDP pipeline, duty status, recency — inside the tap (measured at 4×
  on 1,200 flights: ~2.07s of main-thread work → ~0.86s). Outside a keep-alive
  page (the detail panel, the shell, ordinary routes) it is the identity. Hold
  SWR's RAW `data`, never `data ?? []`: a fresh default per render never equals
  the held value and the render-phase update loops — the hooks return a shared
  `NONE` for "no data yet" for the same reason

**Detail panel integration** (`hooks/use-detail-panel.tsx`):
- The keep-alive route set lives in ONE registry — `components/keep-alive-routes.ts`
  (`KEEPALIVE_ROUTES`, with a `hasDetailPanel` flag per route). `keep-alive-pages.tsx`
  types its `PERSISTENT_PAGES` map against it (compile-checked) and
  `use-detail-panel.tsx` derives `KEEPALIVE_DETAIL_ROUTES` from it — do not
  reintroduce parallel hand-maintained route lists (they drifted once already)
- **The provider's route-change reset never clears the ARRIVING page's
  content.** It is a PARENT effect, so it runs after the arriving page's own
  mount effect has set that page's panel — and used to wipe it: re-entering
  Settings showed "Select an item to view details" over a remembered section.
  `setDetailContent` records which base set the content (`contentOwnerRef`,
  read from a ref the provider updates in a layout effect, so it is current
  before any passive effect), and the reset skips content the new route owns
- **Leaving a page that is NOT kept alive demotes its selection** to a
  remembered one (`explicitBases[prev] = false`). It unmounts, so nothing
  re-syncs `?selected=` for it on return; an overlay reopened from the
  explicit flag alone had no history entry, and on a phone the next back
  gesture left the page instead of closing the section. Desktop still fills
  its panel from the remembered selection; the phone opens on the list
- `DetailPanelProvider` does NOT clear `detailContent` when navigating between two
  keep-alive routes that own detail content; routes without a detail panel
  (the dashboard) always clear it
- Each persistent page re-syncs its detail panel via its `usePageActive` callback (`syncDetailPanel`)
- Selections stored in `sessionStorage` for restoration across full page reloads
- `setSelectedId` and `backFromDetail` are STABLE for the life of the app —
  the route is read through `routeRef` (written in an insertion effect, so a
  child's layout effect in the same commit sees the new route). Do not put the
  route back in their dependencies: every kept-alive list passes them to its
  memoised rows, and each navigation re-rendered all of them
- `setSelectedId(id, { explicit: false })` is for **programmatic** selections
  (e.g. settings auto-selecting a section to fill the desktop panel): it skips
  the `?selected=` URL write and the explicit-selection flag, both of which
  would auto-open the full-screen mobile overlay when the viewport crosses
  below 720px (iPad Split View / resize). Only real user taps use the default
  explicit path
- **The phone's detail overlay is PUSHED and POPPED** (`.detail-push` /
  `.detail-pop`, `desktop-layout.tsx`; Dec 2026 — it appeared and vanished in
  one frame): it comes in from 10% to the right, crossfading, on the open and
  goes back out that way on any close — Back, the system back, a delete — on
  the compositor (the route's own push and pop, below), a fade under reduced
  motion. A close the BROWSER animated (a predictive back gesture) draws
  nothing (`peekUAVisualTransition`). Leaving,
  it stays mounted for the slide, `inert`, holding the record it showed
  (`FreezeDetailPanel` keeps the panel's two contexts as they were, because
  the selection is already cleared by then). One that comes or goes WITH a
  route change (a picker opened from the flight form, the Back from it, a
  tab back to a flight left open, a link to a record) IS the screen that
  arrives or leaves: `KeepAlivePages` draws the route's own move ON the
  overlay (`[data-overlay-route-enter]`, marked by desktop-layout for the
  commit it arrives in, used once) and hides the page under it for the
  length of it; leaving on a push or a pop, the overlay is the leaving
  screen and the list it covered is not drawn at all. It used to fade in
  60ms late (`.detail-fade-enter`, now only for one that opens while a
  transition is already running, with no delay) over the list already
  sliding in, so the list showed first, and on a push the list slid out
  visible through the overlay fading off: the owner's "flash" (Dec 2026,
  coming back to the logbook on a phone with a flight open). A page arrived
  at WITH `?selected=` takes the selection in the render that changes the
  route (`arrivalBase` in the provider), so its overlay arrives in that same
  commit. LEAVING with a
  route change (a tab tapped over a Settings section or a flight) it is what
  was on screen, so it is what fades: `.detail-route-leave` (`--nav-cross-ms`)
  at z-100, over the shell's header too, the arriving page and header SOLID
  under it — `KeepAlivePages` sees `[data-overlay-route-leave]` and draws no
  leaving page and, on a tab, no fade of the arriving one. It holds the ROUTE
  it showed as well as its selection (`DetailPanelContent`'s `held`): read
  live, a flight leaving for FDP re-read `/fdp` and faded out as FDP's empty
  detail. Before, the leaving page's copy (Settings' list) was drawn over the
  overlay, then the overlay reappeared fading over the next page — three
  transitions (the owner's "flashes", Dec 2026).
- **Route changes TRANSITION** (`KeepAlivePages`, `lib/layout/page-transition.ts`;
  the owner, Dec 2026: "other navigations do not have page transition", after
  the Claude app on Android). A page reached FROM another (`push` — a Flight
  Deck card's section, the briefing from a flight, a picker, `/crew/new`)
  slides in from the right over the one it came from, which drifts a quarter
  left and dims; going back to it (`pop`) is the reverse; between top-level
  destinations (the tabs, the sidebar) a 220ms fade-through. Decided by what
  the caller SAID (`setNextPageTransition` just before navigating —
  `markDeckReturn` says push, `goBackToDeck` pop), else a return to the page
  the last push came from (the system back included), else the paths' depth,
  else a fade. Run in a layout effect, before the first paint of the new
  route, transform and opacity only: a kept-alive page leaving is held
  visible (and `inert`) for the length of it; any other page leaves as a COPY
  (`LeavingSnapshot` clones it in a layout-effect cleanup, which runs before
  React removes its nodes, noting its scroll offsets — a copy starts at the
  top). A second navigation settles the first at once. Reduced motion: fades.
  The MOTION is the Claude app's, measured frame by frame off the owner's
  120Hz screen recording with touches shown (Dec 2026), and it is FAST: a
  push is a SHARED AXIS — the page arriving comes in from 10% to the right
  and the page leaving goes 10% left on one curve (`--nav-axis-ease`, the
  panel curve: 240ms arriving, the leaving page on the 180ms exit — the
  motion rules, Dec 2026; it was Material's emphasized decelerate at 300ms
  both ways) while they CROSSFADE in ~90ms
  (`--nav-cross-ms`); a pop the mirror (in from the left, out to the right);
  a tab a ~60ms crossfade in place with the header still (`--nav-tab-in-ms` / `-out-ms`). No
  scale, no stage, no corners — the first round's 400ms full-width slide and
  shrinking pop were read off a slower recording. A back the BROWSER already
  animated (Android's predictive back gesture: `PopStateEvent.
  hasUAVisualTransition`, noted in a capture listener before the router's)
  draws nothing of ours (`consumeUAVisualTransition`) — the system shows the
  page under the gesture, and ours after it made the swipe and the Back
  button look different (the owner's report). On
  a PHONE the HEADER goes with its page, as the reference moves the whole
  screen: `HeaderSnapshot` (the shell header's FIRST child) copies the header
  in a layout-effect cleanup of the route-changing commit — before the
  header's own children change — and the copy rides in the leaving page
  (`takeLeavingHeader`); the shell's header (`[data-shell-header]`) takes the
  arriving page's animation on a push or a pop. On a TAB's fade the header
  does not move at all, as the owner's second recording shows (Dec 2026):
  the band, the drawer and the buttons' surfaces stay, and the old header's
  copy is held WHOLE over the new one for the first half of the crossfade
  (`.header-swap-out`, a step at half `--nav-tab-out-ms`, beside the header
  with `data-header-copy` so it keeps the header's layout variables) and then
  dropped — a changed icon swaps at the middle of the fade. Faded in under a
  copy fading out, each header was half there mid-fade and the band and the
  buttons dipped (the owner's "flash"). The page under it crossfades in
  place, ~60ms in and ~55ms out — and between two TABS OF THE BAR (the
  owner's third recording, Dec 2026, measured frame by frame) the sheet's
  CONTENT comes in from the side of the tab chosen: from the right for a tab
  to the right, from the left for one to the left (`tabDirection`, off the
  bar's `a[data-nav-tab]` hrefs in order — attributes, never layout), ~18px
  out and decaying like a spring with no overshoot (`--nav-tab-ease`, a
  `linear()` of e^(−t/20ms) over `--nav-tab-slide-ms` 200: 11px left after
  10ms, 3px after 35ms), fading in over 60ms; the content left behind goes
  4px the same way as it fades in 40ms (`--nav-tab-leave-ms`). The SHEET
  never moves — its edge and corners stay, as in the reference — and the
  title only crossfades: a page with a large title slides its
  `[data-tab-slide]` (PageContainer's wrapper round the sheet's children,
  `.page-tab-sheet`), a page that is all sheet slides whole
  (`.page-tab-box`; its edge is the header's mouth). The arriving page's box
  is SOLID under the leaving one, so two sheets never dip through each other.
  Direction is a CLASS (`page-tab-l`), never a custom property on the page:
  that inherits and restyles the page's whole subtree on the tap. A sidebar
  destination, or reduced motion, keeps the plain crossfade.
  On a pop or a fade the leaving page is raised to z-99 so it stays over the
  arriving header. Beside a detail panel the header spans both panels and
  stays put. The phone's DETAIL overlay moves the same way (it carries its
  own header), and so does the page UNDER it (`.behind-push` /
  `.behind-pop` on the content area, desktop-layout.tsx), except when the
  overlay comes or goes with a route change.

- **A detail opened FROM ANOTHER PAGE goes back to that page** (`backFromDetail`,
  the phone overlay's Back). The crew card's "Seat and logged role" opens
  `/settings?selected=logging`, a note's Open flight `/logbook?selected=<id>`;
  Back used to close the detail onto THAT page's list — Settings, the logbook —
  a parent the pilot never visited. The provider marks a base arrived at with
  `?selected=` already in the URL from a top-level page (`arrivedBaseRef`; a
  redirect route like `/flights/<id>` is not one, and may be the session's
  first entry), and its Back is `router.back()`, clearing that page's
  selection so a kept-alive tab does not reopen the record later. Only the
  Back button: a programmatic close (a delete, a cancel) stays on the page
- **System back undoes the last move.** OPENING a detail — meaning `?selected=`
  is not already in the URL — PUSHES it (`history.pushState`, see below); the param going away again is
  what closes it. "Is a detail open" must be read off the URL, NOT off the
  stored selection: a section remembers its last selection in state and
  sessionStorage while the detail is closed, so keying off that made the first
  tap after a reload look like switching items. And the re-sync effect below
  must stand down while a write is in flight (`pendingUrlWriteRef`) — it runs
  on the state change from the same tap, before the router has updated the
  params, so it wrote `?selected=` again with `replace` and landed on top of
  the `push`, erasing the entry.
  That is what makes Android's edge-swipe (and the browser Back button) return
  from an open flight to the logbook instead of skipping the section entirely —
  it used to `replace`, which writes no history entry at all. Switching between
  items still `replace`s (a push per tap would turn Back into a tour of
  everything you looked at), and the in-app close calls `router.back()` when we
  own the current entry, so it is consumed rather than left as a dead press.
  Two guards make it safe: leaving the section is not treated as a close (it
  drops `?selected=` too, and acting on that wiped the section just arrived
  at), and the "re-sync `?selected=` into the URL" effect bails while a
  back-clear is in flight — it runs in the same commit and would otherwise put
  the param straight back and refuse to close

**Provider hierarchy:**
```
AppLayout → PreferencesProvider → SidebarProvider → DetailPanelProvider
  → PageActionsProvider → DashboardPeriodProvider → AppShell → KeepAlivePages
    ├── /, /logbook, /aircraft, /airports, /crew (lazy, persistent)
    └── children (other routes, normal unmount)
```

**Every provider above `KeepAlivePages` must give a MEMOIZED value**, because
its subtree is all six keep-alive pages at once — a fresh `{...}` per render
re-renders every one of them. `PageActionsProvider` goes further and is **two**
contexts: the registered action nodes (which change on every tab switch, and
are read only by the shell's header) and the SETTERS (which never change, and
are all the register hooks need). Held together, one page registering its
buttons re-rendered the other five. `DetailPanelProvider` is two as well: the
selection and its setters (`useDetailPanel`, read by every kept-alive page) and
the CONTENT (`useDetailContent`, read by the shell alone) — in one value, every
`setDetailContent` re-rendered the hidden logbook and Flight Deck (closing a
Settings section: 306ms of long tasks at 4× → none, Dec 2026 audit).

## Files that matter most here

- `components/keep-alive-pages.tsx` — Persistent page shell (changes affect all four main pages)
- `hooks/use-page-active.tsx` — Active route context and `usePageActive` hook
- `hooks/use-detail-panel.tsx` — Detail panel provider (keep-alive route awareness)
- `components/desktop-layout.tsx` — Responsive app shell (sidebar + detail panel)
- `components/nav-pill.tsx` + `components/nav/` — which nav a screen has; the bar and its sliding finger (`pill-bar.tsx`), its highlight (`bar-highlight.tsx`), the sidebar's list (`sidebar-nav.tsx`), the morph (`morph.ts`)
- `components/tab-slide-sheet.tsx` — the sheet's carousel while a finger slides along the tab bar
- `components/nav-glyph.tsx` — the nav's icons (outlined / filled) and their motions (`playNavGlyph`)
- `lib/layout/panel-widths.ts` — the one panel-width budget (single/dual month, detail minimum, split minimum)

## Things to avoid

- Do not mount the sync engine (`SyncProvider`) or the OCR preloader at the root again — they are the signed-in `(app)` layout's, so the sign-in page does not load them
- Do not choose the row a tablet opens on before everything the choice is made from has been read (Notes opened on a kept place, not the next one flown)
- Do not let a hidden keep-alive page recompute on a data change — read data through the hooks that hold it (`useHeldWhileHidden`), and add a new list hook the same way. And never default SWR's `data` to a fresh `[]` per render: it breaks every downstream memo, and under the hold it loops
- Do not put the active route back into context as a plain value, and do not render a keep-alive page's element inline in the stack — either one re-renders all six retained pages on every tab switch. The route is a store whose SNAPSHOT is the per-page boolean (`useSyncExternalStore`), and each page is `memo`ized on its route key
- Do not add pages to `PERSISTENT_PAGES` in `keep-alive-pages.tsx` without considering memory impact — only heavy virtualized pages should be persistent
- Do not use `display:none` for hiding keep-alive pages — `visibility:hidden` is required to preserve scroll positions and virtualizer measurements
- Do not restore a page's scroll once at mount and give up — the page may not be tall enough yet (its content, or the title's room to dock); `useScrollRestoration` lends the title room and re-applies the position as the page grows (`keepRestoring`) until it lands or the pilot touches the page
- Do not open what is behind a row in a sheet, a dialog or an in-list expansion on a page with a detail panel — it opens IN the detail panel (see "Main / Detail on every page"). The discrepancy resolution was a sheet over the list it was chosen from; account was one long scroll with accordions
- Do not let `useBackDismiss` pop an entry by its URL alone — a page visited and come back to by a tab is a NEW entry at the same URL, and the marker under it is not the one showing (`showingOwnEntry`); and keep the Flight Deck card's marker tied to the deck's route (`active`)
- Do not reveal a kept-alive page after a theme change without `data-theme-settle` — its skipped styles catch up on the reveal and every colour transition runs
- Do not unmount the phone's detail overlay the frame its selection clears — it pops out (`.detail-pop`), mounted and `inert`, with its contexts held (`FreezeDetailPanel`); and animate it by transform only
- Do not navigate to a page that is "reached from" another without `setNextPageTransition("push")` where depth cannot tell (two top-level paths), and do not animate a route change with anything but transform and opacity — `KeepAlivePages` holds the leaving kept-alive page visible for the slide, or slides a COPY of any other page (`LeavingSnapshot`); never cache Next's `children` for it
- Do not write `?selected=` through the ROUTER (`router.push`/`router.replace`) — use `window.history.pushState`/`replaceState`, which Next keeps `useSearchParams` in step with. A router navigation for a query change asks the server for the route's payload and commits the history entry only when it returns: measured ~1.5s after the tap on the dev server, so a back gesture in that window had nothing to pop and left the section, every flight opened was a server request, and opening a detail needed the network in an offline-first app. A change of PATHNAME still goes through the router
- Do not wire a detail's Back to `setSelectedId(null)` — that closes onto the CURRENT page's list, and a detail opened from another page (a link carrying `?selected=`) must go back to the page it came from. The overlay's Back is `backFromDetail`; a link that opens another page's detail needs nothing more than its `?selected=`
- Do not open a detail with a REPLACE — an explicit open must PUSH, or the system back gesture skips the whole section instead of closing the detail. Decide "is it already open" from the URL, not the stored selection (a section keeps its selection while closed). And do not make the "re-sync `?selected=`" effect unconditional: it runs in the same commit as both the open and the back-clear, and will replace the pushed entry / put the param straight back
- Do not slow the route or overlay transitions back down, scale them or put a stage behind them — a push / pop is a 10% shared axis (`--nav-axis-shift`, `--nav-axis-ease`, 240ms arriving and 180ms leaving — the motion rules) under a ~90ms crossfade, a tab a ~60ms crossfade with the header still; keep the overlay's `DETAIL_POP_MS`, its behind-page timer and the keep-alive `TRANSITION_MS` a little over the CSS durations. Do not draw ours after a back the browser animated (`consumeUAVisualTransition` / `peekUAVisualTransition`). And on a phone do not leave the header behind: it travels with its page (`HeaderSnapshot` first in the header, `takeLeavingHeader`, `[data-shell-header]` animated with the page); a new header child that must not be copied goes AFTER `HeaderSnapshot`
- Do not let a keep-alive page listen to a background process's progress while it is hidden — the airports page re-rendered on every 250-row chunk of the seed it had started, while the pilot was on another page. Gate the listener on `usePageActive` as well as on there being something to wait for
- Do not let a `useBackDismiss` overlay close on a popstate that was not its own — every listener hears every pop, so a date picker opened OVER a form sheet closed the sheet too when it saved. Each marker entry carries `__overlayId`, and a listener whose entry is still the current one ignores the pop
- Do not clear the header's action buttons unconditionally on cleanup — `useRegisterActions` clears only what THIS page put there (`current === own ? null : current`). A keep-alive page learns it is inactive from the route store AFTER the commit that mounted the next page, whose layout effect has already registered its own buttons, so an unconditional `set(null)` wiped them: currencies, discrepancies and FDP came up with an empty header when arrived at from the logbook (once their code was prefetched), and with a full one from any ordinary page
- Do not show "Something went wrong" for a chunk that will not load — that is the previous deploy's HTML asking for code the new deploy no longer serves (navigations are cache-first). `ErrorScreen` (every error boundary) recognises it (`isChunkLoadError`), drops the route's stale page from the worker's cache (`PAGE_CACHE_PREFIX` — the worker's own name, pinned by a test: after the caches were renamed it dropped nothing) and reloads ONCE, guarded by `sessionStorage` so a genuinely missing chunk cannot loop. `app/global-error.tsx`, the root's own, does the same
- Do not close a dialog and navigate in the same step — the dialog's `useBackDismiss` marker release pops the new page. A briefing import skips the status dialog altogether
- Do not drop `content-visibility: hidden` from a hidden kept-alive page. `visibility` alone is inherited, so the tab switch restyled BOTH pages' whole subtrees (~1,400 elements, 155–171ms at 4×); `content-visibility` skips the hidden one entirely and keeps its scroll offsets. `visibility` stays beside it for an engine without `content-visibility` — the result on screen is the same either way
- Do not refresh a kept-alive page's data synchronously in its `usePageActive` callback — wrap the re-read in `whenIdle`. Every write path already updates the shared cache, so the re-read is a safety net, and inside the callback it ran in the tab switch itself. Detail-panel re-syncs and clock updates (`setNow`) stay immediate; only the data re-read waits
- Do not release a `useBackDismiss` marker synchronously in the effect cleanup — `history.back()` lands in a later task, so a teardown immediately followed by a re-run (React StrictMode double-invokes every effect in development, and any fast `active` toggle does the same) issued the `back()` after the new effect had already pushed a fresh marker and attached its listener, and the overlay dismissed ITSELF a few hundred ms after opening. The release is deferred by a task and cancelled if the effect comes straight back, which also stops the stack growing an entry per remount
- Do not write `?selected=` to history INSIDE the tap — Next applies the write as a router transition, but one made inside a click renders synchronously, in the click, and takes the selection's own transition with it (the whole flight form rendered before the tap could paint: INP 656ms at 4×, 96ms deferred). `writeUrlAfterTap` defers it one task, `pendingUrlWriteRef` covers the gap, and the selection itself commits as a transition. Keep `pushedBaseRef` in the "is it already open" test, or a second tap inside that task pushes a second entry The deferred write is ONE at a time (a second inside the task supersedes the first but keeps its push), is dropped if the pathname changed before it fires (it would put the old page's URL on top of the new route), and a close inside that task cancels the pending push instead of calling `router.back()` — there is no entry to go back over yet, and the back would pop the page before it
- Do not close `setSelectedId` / `backFromDetail` over the route — read it through `routeRef`; a new identity per navigation re-rendered every kept-alive list's rows
- Do not read `usePathname()`, `useSearchParams()` or the current route's selection inside a kept-alive page — `useRouteShown`, `usePageSearchParams` and the scoped `useDetailPanel` (`KeepAliveDetailPanel`) answer for that page alone, or every navigation re-renders every hidden page
- Do not give a lookup a null key while its page is hidden — pause it (`useHiddenPause`, spread into the SWR options) and ask again on return only when stale (`useRevalidateOnReturn`); and do not put a page's visibility, or a `now` finer than the minute, into a model every tile reads
- Do not read a kept-alive page's visibility with a rendering hook (`usePageActive`, `useRouteShown`, `useSyncExternalStore` on the store) where all it does is start, stop or pause something — `usePageHiddenRef`, `usePageTick`, `useHiddenPause`; render on visibility only what is DRAWN differently off the page
- Do not read `usePathname()` in a component every kept-alive page renders (`PageContainer`) — inside a kept-alive page the route is `useKeepAlivePageKey()`; and do not register a kept-alive page's header Back or actions on `usePageActive()`'s boolean — `useRegisterHeaderBackWhileShown` / `useRegisterMainActionsWhileShown`
- Do not record which route a detail content belongs to in a LAYOUT effect of the provider — a page sets its panel from the route store's callback, a child layout effect that runs first; `baseRef` is an insertion effect
- Do not decide a `useBackDismiss` release is safe at the moment it is SCHEDULED — check at the moment it FIRES, against the shared marker stack (`lib/utils/history-markers.ts`). The release is deferred by a task precisely so other things can happen in between, and one of them is another overlay pushing its own marker: `history.back()` takes whatever is on TOP, so the outgoing dialog popped the incoming one's entry and the incoming one dismissed itself. That is what made a LogTen import report itself cancelled a moment after its review dialog opened. Two dialogs handing off in one commit is the ordinary case, not an exotic one — the import status dialog does it to every review modal it opens
- Do not release a `useBackDismiss` marker without checking the URL is still the one it was pushed at. `history.back()` only takes the marker back while the marker is the TOP of the stack; if something navigated in the meantime — the sidebar's close-on-`pathname` effect is exactly that shape, a route change tears the overlay down — the marker is buried one entry below the new page and the `back()` undoes the navigation. A buried marker is left alone: it is a duplicate entry for a page the user was already on, which is invisible, where undoing a navigation is not
- Do not let an overlay rely on Escape alone — on Android the back gesture is the other half of the same intent, and without `useBackDismiss` the router navigates and the overlay (portalled to `document.body`) is left over whatever page arrives. Every dismissal must go through the hook's `dismiss()`, and an action that navigates has to run as its FOLLOW-UP: closing first and popping the marker entry on the way out issues the `router.push` while our own `back()` is still queued, and the back then undoes it
- Do not put the detail CONTENT back into `useDetailPanel`'s value — only the shell renders it (`useDetailContent`), and every kept-alive page reads `useDetailPanel`, so content in that value re-renders all of them on each `setDetailContent`
- Do not slide the SHEET on a tab switch, or fade the arriving page's box under a page with a large title — only its content slides (`[data-tab-slide]`, `.page-tab-*`), from the side of the tab chosen (`tabDirection`), and a new tab-bar link keeps `data-nav-tab`
- Do not fade either header on a tab's fade — the new one is solid at once and the old one's copy is held whole for half the crossfade, then dropped (`.header-swap-out`); two half-transparent headers dipped the band and the buttons
- Do not let the phone's detail overlay re-read the route while it leaves (`DetailPanelContent`'s `held`), or animate a page under it when it leaves with a route change — it fades on top (`detail-route-leave`, z-100) and `KeepAlivePages` stands down
- Do not leave the lists the non-kept-alive pages read (the logbook, roster, currencies, notes) unread until such a page mounts — they are warmed at idle (`warm*Cache`, from nav-pill's idle prefetch), or FDP arrives empty and then fills
- Do not select a row for a tablet by an effect of your own — `useOpenBeside`: once per visit, never over a pick, never explicit
- Do not render the open record in the panel and the overlay as two copies, or anywhere but the one portal (`detailHost`); a turn of the phone loses whatever is half done on it. Its slots come before it in the tree
- Do not wait for a selection to CHANGE to make room for the detail panel — `onRecordOpened`, on the tap; and a page whose + puts a form in the panel with nothing selected calls `showDetailPanel()`. On an iPad held upright with the sidebar open a tapped row lit and nothing opened, and every New form was out of sight (27 Dec 2026)
- Do not ask for a selection beside a logbook or a summary with nothing in it, or leave half an iPad empty for a column with nothing in it (`/import`)
- Do not import the flight form, a flight's detail or a duty's panel straight into the shell or a page — `lazy-panels.tsx`; and do not take their imports off the Logbook page, which is what keeps them for offline
