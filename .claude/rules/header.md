---
paths:
  - "components/header-*.tsx"
  - "components/ui/header-*.tsx"
  - "lib/layout/header-*"
  - "hooks/use-collapsing-title.ts*"
  - "hooks/use-page-actions.tsx"
  - "components/page-container.tsx"
---

# The header: its leading button, controls, search, and the large title that docks into it

## Header controls — flat, and JOINED (`header-controls.tsx`)

The owner, Dec 2026, after the Claude app: "Action buttons — when alone, it'll
be a circle, when there are 2 … [joined], when there's 3 or more … with
addition buttons between the two buttons but like a squircle. Also no
requirement to have glass buttons and surface anymore."

| Controls in the actions row | Shape |
|---|---|
| one | a CIRCLE (a stadium for a text button) |
| two | joined: each round on its OUTER side (22px), 10px on the inner, 2px apart (the owner, Dec 2026: "smaller gap") |
| three or more | the same two ends, every one between them a 10px squircle |

- **The shape is the ROW's, not the page's.** Every control is a
  `HeaderControl` (`data-hc`, `.header-control`: `--control`, 44px, no glass,
  no rim, no shadow); `[data-header-actions]` (the main region's actions, the
  desktop detail region's, the phone overlay's) shapes them with
  `:nth-child(1 of [data-hc])` / `:nth-last-child(1 of [data-hc])`, so an
  open search field (not a `data-hc`) does not end the row. A page lists its
  actions in order and says nothing of how they look: `HeaderIconButton`,
  `HeaderTextButton`, `HeaderToggleButton` (lit while on), or a
  `HeaderControl` round a menu trigger with `HEADER_BUTTON` (the +, the
  period, the bell). The leading button (drawer, Back, ←) stands alone, a
  circle. There are no groups any more (`GlassButtonGroup` is gone).
- **Order** is still the header rule: SEARCH first, then VIEW (calendar,
  period), TOOLS (import, Legality Check, alerts, read-from-photo), CREATE (+)
  last. There is no Refresh on any page (see Things to Avoid).
- **A menu grows out of the SURFACE** (`controlBox`: the `[data-hc]`, its four
  corners and its fill), so a joined button's menu starts with its one round
  side.

- **The header is the Claude app's bar** (Dec 2026; `HeaderLeading`,
  `lib/layout/header-chrome.ts`, `.header-bar-grid-main`): ONE leading button
  at the top LEFT, the title from the start of what is left, the page's
  actions flush RIGHT. The leading button is, in order: ← while the search is
  typed in; a page's own Back (`useRegisterHeaderBack`); Back to Flight Deck;
  else the DRAWER (`openOverlaySidebar` opens the bottom bar's morph, which
  keeps no drawer of its own, on any page). From 720px the drawer toggles the tablet's sidebar beside the page
  (`TabletSidebar`). (With the top nav, retired in Dec 2026 — `TOP_NAV` —
  the nav pill in the header carried the drawer at 1120px and up, and the
  slot held only a Back.)
- **The header SEARCH** (`HeaderSearch`; the logbook, aircraft, airports,
  crew — it grows by a skin of transforms since Dec 2026, not the clip
  described below: see "Wide screens and the iPad"): the LEFT-MOST action, joined with the rest while idle. Tapped, the
  field takes the whole bar 8px from the leading button, the drawer turns into
  ←, the other actions and the title step aside
  (`[data-search-mode="editing"]`); it filters as it is typed; Enter (or the
  keyboard going away) leaves editing — with text the field shrinks with its
  × and the drawer and actions come back (`applied`), empty it closes; ←
  clears and closes (it keeps the focus on press, so the blur cannot close it
  under the finger and turn ← into the drawer); × CLEARS AND STAYS OPEN,
  editing, the keyboard up (the owner's video of the Claude app, Dec 2026). A
  press anywhere on the field but the input — its magnifier, its padding —
  keeps the input's focus (`onFieldPress`, preventDefault on the press) and
  the click puts the caret in it (`onFieldClick`): on the magnifier the press
  blurred the input and an empty search closed (the owner's report). The motion is the Claude
  app's, measured off the owner's video (Dec 2026), all on ONE clock
  (`HEADER_MOTION_MS` 260ms, `HEADER_EASE` the panel curve — the motion
  rules, Dec 2026; it was the Claude app's 300ms on 0.2 0 0 1 — `lib/motion.ts`):
  opening, the field grows out of its OWN BUTTON on both sides — its left
  edge out to 8px from the leading button, its right edge out to the row's,
  over the other actions as they fade (~60ms, copies left where they stood:
  `fadeBesideOut`), the icon carried by the left edge and the placeholder
  fading in from a quarter to a half of the way — while the panel
  scrolls (`animateScrollTop`, never the browser's smooth scroll, which has a
  clock of its own) so the large title rises into the bar UNDER the field
  (the field is z-3 over the title's copy; the title cell is not hidden);
  closing, the reverse: a GHOST of the field closes both edges back onto the
  button, its text gone in the first quarter, its icon riding the left edge,
  the other actions fading back in from 40% to 70% (`fadeBesideIn`), the
  ghost fading over its last quarter onto the button under it, while the
  title comes back down out of the
  bar — only if the pilot has not scrolled since. Editing, the field runs to
  the row's edge (no margin); applied it is 4px short of the actions beside
  it. The layout changes once; what moves is a CLIP (and a transform on the
  contents). ← and × act on the PRESS (`pressAction`) — one tap closes a
  focused search; and `close` runs once per opening (`closingRef`) — its blur
  closed it a second time with a stale `isOpen`, which RE-OPENED a search
  closed by a mouse click on ←. The search never LIGHTS UP under a press
  (`.header-control[data-search]:active`): it is where the finger rests while
  typing, and the Claude app's field stays white.

## Things to avoid

- Do not put a second Back in the header of a page that draws its own — list its path in `OWN_BACK_PATHS` and send its Back through `goBackToDeck` when `useDeckReturn()` names it
- Do not put a Back among a page's actions, or the drawer anywhere but the header's top left on a phone — a Back goes in the leading slot (`useRegisterHeaderBack`), one button there at a time; the bottom bar keeps no drawer on a phone, and no page goes without the header (a drawer that came and went with the deck changed the bar's tab widths and threw the highlight off its tab). And do not let a search control blur before ← or × acts (`keepFocus`, `holdFocus`): the blur closes an empty search and the click then lands on the drawer
- Do not leave the header's title in place under an open search where the leading slot holds no drawer (`data-no-drawer`, the sidebar open): the ‹ comes where the title starts, and the field does not reach that far
- Do not leave a page without a title (the logbook aside, whose calendar hangs from the bar) — a page passes `title` to `PageContainer` — one laid out to the height (the Flight Deck) with `fill` too, so its title still slides into the bar like every other page's (a title standing in the bar alone, `useBarTitle`, is gone). And anything that hangs from the bar over a large title (the Summary's calendar) holds the title docked while it is open (`holdTitleDocked`), as the header search does
- Do not snap a panel's title while a finger is on the panel, and do not move it on its own clock — it FOLLOWS THE SCROLL (`components/header-title.tsx`, the owner, Dec 2026: "when touch not end yet I should not snap … When still scrolling it should follow path normally"): a copy over the heading (which goes transparent, so a screen reader still reads it) is tied to the scroll (`flyOnScroll`) along `pathAt` — measured off the owner's videos of the Claude app: UP evenly with the scroll, ACROSS on an ease-out cubic of the same progress (`across`), SMALLER on an ease-out square, behind it (`shrunk`), so it goes out to the right first and then up into the bar — shrinking to 17px at the start of the bar's title cell, scaled about its top-left. Only at REST (no finger, no scroll for `SETTLE_IDLE_MS`) does a title left part of the way settle, by SCROLLING the panel (`animateScrollTop`, `SETTLE_MS`): into the bar when MORE THAN HALF of it is in the header area (`overHalfIn` — its middle above the bar's foot; the owner's rule), else back into the page. Its progress runs over the scroll at which the SHEET meets the band (`.page-sheet`), not the title's own rise. Measure from LAYOUT offsets (`offsetIn`), never a rect. Keep the copy above the leading button (`z-[2]`), and give the content exactly the room for the title to dock (`data-title-room`, `fitRoom`: the panel plus the dock distance) — no free play past it. The flight form's route row keeps the old "fade" mode
- Do not shape or group header controls page by page, or put glass behind one — every action is a flat `HeaderControl` and the ROW decides its shape (`[data-header-actions]`: alone a circle, two joined, more with squircles between); a page lists them in order, VIEW (search, calendar, period) → TOOLS (import, Legality Check, alerts, read-from-photo) → CREATE (+, last) (`header-controls.tsx`). And do not add a Refresh button: every list follows every write and every sync, so it re-reads the same rows, and it reads as "sync" — which is the sidebar strip's job
- Do not blur or veil the header — it is the solid `ChromeBand` (`--chrome`, a palette token) and the page a rounded sheet under it: `SheetCorners` in every panel at `--chrome-top`, and a large-title page's scroller `.chrome-ground` with its content in a `.page-sheet`. A new panel or overlay with the header over it gets its own `SheetCorners` (its box `relative`), and a new large-title container takes `.chrome-ground` and `.page-sheet` the same way. `--chrome` is the status bar's colour too (`groundHex`, the boot script's `theme-color`)
- Do not animate the header search's WIDTH — it grows and shrinks by a CLIP (`header-search.tsx`: the real field clipped from the old box on a grow, a ghost of the old field clipped onto the new box on a shrink), its contents carried by a transform with the travelling edge, idle measured as the search BUTTON's own box (`readBox`) so it opens out of its button on both sides and closes back into it, the other actions fading (`fadeBesideOut` from boxes read on the tap — the open hides them in the same commit — and `fadeBesideIn`), on `HEADER_MOTION_MS`, with no reflow per frame. Do not give the search a pressed state (`[data-search]`). Do not set `applied` false in `close()` (a page whose toggle lands a render later read applied → editing for a commit), and do not let `close` run twice for one opening (`closingRef`: its blur's `finishEditing` toggled the page again and re-opened the search). And do not hide the flying title while the search is open — the field covers it, and it must be there to rise under the field
- Do not act on the CLICK for a control that acts on a field being typed in (the search's ← and ×) — `pressAction` acts on the press and swallows that press's click (released by the next press, never past it); on the click a focused search took two taps to close
- Do not move the flying title along an arc, or settle it at half the SCROLL — it rises with the scroll and goes across on an ease-out cubic (`pathAt`, as the reference does), and settles by where it IS: into the bar with more than half of it in the header area (`overHalfIn`). And do not scroll a panel for the header with the browser's smooth scroll — `animateScrollTop`, on the header's one clock
- Do not set an inherited custom property (or toggle an attribute a rule turns into one) on an element that holds the pages — `.header-regions`, the app shell, `<html>` — when only the header reads it: it restyles every element of every kept-alive page. `--main-panel-w`, `--header-main-w` and `--detail-pill-clear` live on the shell header (`.header-regions > [data-shell-header]`); on the area, the sidebar toggle restyled ~1,370 elements twice
- Do not draw the sheet's fillets while a large title stands over the sheet (`data-title-open-*` hides them), and do not put the shell header's fillets above its row — they covered the sheet's corners as it docked and crossed the flying title
- Do not lay a square cover over the top of a `.page-sheet` before its title has docked — the brief's tabs' strip (`[data-page-tabs]::before`) hid the rounded corners on the way up; it is drawn only once the scroller is `data-sheet-docked`
- Do not start the detail's header region on the divider (`pl-7`: the main region stops 12px short, so 28 is 16px past it): a title with no button beside it lands where it stood in the page and goes STRAIGHT UP, never out to the panel's edge (the owner's iPad, 27 Dec 2026)
- Do not spread a title's rise over a dock longer than the rise itself (`LINE_UNDER_PX`, `pathAt`) — "A21N" lagged its page and "Last flown …" ran into it
- Do not let the sheet's edge go when the title docks, or draw it two ways — docked it is the mouth's `.sheet-corners::after` (the `.page-sheet`'s own inset shadow, same box and radius, dropped under `[data-sheet-docked]`), undocked the sheet's own; and read the dock distance off the boxes, never `offsetTop`
- Do not let a press on the search field's magnifier or padding blur the input (`onFieldPress`), and do not make × close the search — it clears and stays open, editing; ← closes
