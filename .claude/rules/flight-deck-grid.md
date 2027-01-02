---
paths:
  - "components/dashboard/flight/bento.tsx"
  - "components/dashboard/dashboard-actions.tsx"
  - "lib/utils/dashboard/bento.ts"
  - "hooks/use-dashboard-layout.ts"
---

# The Flight Deck's home-screen grid and arranging it

**A HOME SCREEN of fixed cells** (the owner, Nov 2026: "6 column by 6 row
on the Google Pixel 10 … behave like a mobile phone where you can add widget
and then change their size … it doesn't have to fit to the bottom and there
can be spaces between widgets … a fixed number of grids and it's free and easy
to be placed within the grids"; it was an ORDER of sizes packed edge to edge).
The screen is a grid of cells of ONE SIZE ON EVERY DEVICE, the device holding
as many as fit (the owner, Dec 2026: "just like native iphone and ipad. Each
grid are of the same size just that ipad has more grids … ipad on portrait has
more rows and landscape has more columns … slight row and column height
difference is fine so that we don't have ugly white space"; see "One cell
size" below). The timeline takes two rows of cells (`timelineRowsFor`; one
where a cell is 84px or more) — and every
tile has a PLACE in it, its top-left cell and its size (`TilePos`). Nothing is
packed or grown to fill: an empty cell stays empty. THE DECK SCROLLS (the
owner, Dec 2026: "we can now scroll flight deck meaning we can accommodate
more widgets. But I want the timeline to stay at the top and widgets to
scroll underneath"): a tile may be placed in `DECK_SCREENS` (2) screens of
rows (`deckCapacity` — clamping, arranging, a free place and a refused push
all read it), while the arrangement is still stored and scaled by ONE
screen's cells; the grid is a screen tall at least and as tall as its tiles
reach, the page scrolls it (the grid has no scroller of its own — it took
every pan over a tile and had nothing to scroll: the owner's "only
recognizes outside of widget"), and the timeline is STICKY
(`[data-deck-head]`) where it rests with the title docked, the band over it
covered once docked (`[data-sheet-docked] [data-deck-head]::before`). One
screen is measured off the page's scroller less the probe
(`[data-deck-probe]`: the bar, the page gap, `--deck-bottom`), never off the
deck's own height, which grows with its tiles. A card takes the grid's
visible place under the timeline (`gridBoxNow`); opening one scrolls nothing.
A tile carried (or an edge pulled) near the
screen's foot or the timeline scrolls the page (`edgeScroll`, up to 14px a
frame), the drop read against the scroll since. A LONG PRESS on any tile
(450ms held still — the owner: "similar to how Android and Apple do it"; there
is no Arrange button) enters Arrange with THAT tile picked up under the finger
(`beginArrangeFrom`; a `touchmove` is cancelled while dragging so the page
cannot pan and cancel the pointer); a right-click or the keyboard's
context-menu key enters it too; so does a long press (or a right-click) on an
EMPTY part of the grid (the owner, Dec 2026: "long hold on empty spaces aka
part of the grid"), with no tile in hand. Done or Escape ends it. ADD WIDGET
and DONE are in the TIMELINE's place while arranging (`ArrangeBar`, over the
timeline, which stays mounted under it; the owner: "adding widget doesn't
require the timeline space … it will also prevent blocking of placement of
widget") — they floated over the foot of the grid, on cells a tile could go
to. Arrange
DRAWS THE CELLS, and the tile in hand lands on the cell its top-left corner is
nearest (its own faded slot shows where); arrow keys move it a cell. The tile
last picked up, pressed or focused is the ACTIVE one and wears a frame whose
EVERY EDGE is a grip (round 51; the owner: "any part of the edges … to
resize"): a band along each side, half in and half out of the tile and short
of the corners, with a small 10px dot at its middle to show it
(`data-edge` t / r / b / l). There is no move badge — the whole tile is the
handle for a move. An edge pulled out grows it that way, pushed in shrinks it, the far edge staying put
when the near one moves (`resizeFrom`; Shift + arrows move the right and
bottom edges). A tile is never smaller than its face can use (`TILE_MIN_PX`,
read in cells at the screen's own cell by `minSizeOf` — the owner: "a 1x1
now would likely not have enough space for information"): 104 × 84px, the
flights and the briefing 160 × 84 — 2 × 2 (3 × 2) on every phone from 360px,
2 × 1 on an iPad's ~90px cells; `resizeFrom`, `clampPos`, `findFreePlace` and
`placeTile` all take the least rows as well as the least columns. Tiles a move or a resize
lands on are BUMPED DOWN, the way a phone's home screen does it (round 50: a
tile enlarged over the one below sent it to the foot of the screen):
`pushTilesDown` places the tile in hand first, then every other tile in
reading order, each moved down only as far as it must to clear what is
already placed — so the tile below moves down a row, the ones under it a row
each, and nothing else moves. Only when that cascade would run off the foot
does `placeTile` fall back to the nearest place each fits (`arrangeTiles`);
tested in `bento.test.ts`. All of it is worked out from the layout as it
was when the gesture BEGAN, so a tile carried past another and away leaves it
where it was. A place that would push a tile past the deck's room (`deckCapacity`) is
REFUSED, as a home screen refuses a drop it has no room for
(`placeTileOnScreen`): the tile in hand keeps the last place that fitted. The places are per device and per grid
(`ooo:dashboard-places:v9`, `-wide:v9`, `-tall:v9`, `use-dashboard-layout.ts`),
each kept WITH the cells it was made on (`{ dims, places }`) and SCALED to the
screen it is shown on (`rescalePlaces`: every edge by the ratio, rounded, so
tiles that met still meet) — an iPad mini and an iPad Air, a window resized.
A v8 arrangement is read as made on its grid's old columns (6 / 12) and the
rows it used, and scaled to fill the screen. Stored places that overlap are
pushed apart on load (`normaliseTilePositions`). The defaults are GENERATED
for the screen's own cells (`defaultPlaces`, bands split by `splitRows`) and
fill every one of them: a phone's flight across the top, the duty beside the
currency, the airport beside the limits (rows 3 / 2.5 / 3.5 — nine rows
3 / 3 / 3, ten 3 / 3 / 4, eleven 4 / 3 / 4); landscape the flight two-thirds
wide beside the duty over the airport, currency and limits (rows 4 : 5);
upright the flight and the duty over the airport beside the currency over the
limits (rows 1 : 2). An enabled extra tile goes at the first place it fits —
with the defaults filling the screen, Add Widget asks the pilot to make room
first (a toast). On a
standby the flight tile is not drawn, and the tiles round its place grow into
it (`fillLayout`, below).

**Tiles are ADDED and REMOVED in Arrange** (the owner, round 49: "the ability
to add and remove widget … more relevant widgets"). Arrange gives each tile a
− at its corner (`removeTile`) and the Add Widget chip a menu of the tiles not on the
deck (`AddWidget`, each with a one-line hint); an added tile takes the first
place it fits (`findFreePlace`: its default size, else fewer rows, else fewer
columns), and with no room the + refuses with a toast rather than push a tile
off the screen. Which tiles are on is per device (`ooo:dashboard-widgets:v2`,
`useEnabledTiles`; a v1 list gets the duty tile inserted after the flight's);
a removed tile keeps no place, an added one takes the first place it fits. Four tiles join them (`extra-widgets.tsx`, models in
`lib/utils/dashboard/deck-widgets.ts`, tested), each about the duty the
timeline has chosen and worked out only while it is ON:

| Tile | Face | Card |
|---|---|---|
| Sun & Night | each leg's take-off and landing by day or night, its night minutes; when night next begins or ends where it goes (civil twilight, never called sunset) — "No airport positions yet" where no end of any leg is placed, not rows of dashes | per leg "Day ↑ · Night ↓", "0:40 of 1:55 at night" (civil twilight along the great circle, as the logbook counts night — `legSun`); the next two sun events at each airport (`sunEvents`) |
| Days Off | the run since the last day off (para 5(4)(a)'s seven dates), the next day off, days off in 14 / 28 | the same against para 5 and its findings within four weeks (`daysOffAt` over `analyseDaysOff`) — amber on a caution or the seventh date, RED on a violation or past the seventh |
| Briefing | each leg's OFP: cruise, trip time, block fuel, the alternate, NOTAMs — "No OFP" where none is imported | the same per leg, TOW against its maximum (amber within 1% — `towTight` —, RED over it — `towOver`; warning amber, exceedance red, the owner, Dec 2026), Open the briefing (`ofpBrief` via `journalOf`) |
| Logbook | the month AT THE TIMELINE'S POINTER, counted to its UTC day (`logbookMonth`'s `uptoDay`, live as it scrolls — the owner, Dec 2026 — read in the TILE, `briefAtDay`), else the duty's month: the block FLOWN large with the span it covers on a line of its own under it ("flown · 1–16 Dec", `logbookSpan` — to today in the current month; it sat in the label, "to 16 D…", and was cut at 2 × 2, the owner), then the month as a BAR — flown in ink against flown + what is still ROSTERED (`rosteredMinutes`, the rostered sectors' scheduled block) — with "+25:40 rostered" under it so the bar has words (the owner: the bar "doesn't tell user anything"); sectors · landings · night only from a tile three cells tall; "N not logged" in the label (amber; "N to log" narrow) | Block Flown (and its span), sectors, landings, night, Still Rostered "+7:00" with its sectors and what the month comes to, and every past sector not logged (amber) with Open |

**One cell size, the screen's own count, stretched to the edges** (the owner,
Dec 2026, after iOS's home screen; it was six columns on a phone and twelve
everywhere else, square rows floored, which left up to a row of empty screen
over the nav and gave an iPad on its side 90px cells and upright 59px ones).
The deck's box (measured in a ResizeObserver) decides everything at once —
`deckMetrics`, tested on nine devices in `bento.test.ts`:

| | Rule |
|---|---|
| columns | a PHONE six whatever its width (360–430px: 49–63px cells — an iPhone keeps four icons across on every model); past a phone as many `TARGET_CELL_PX` (60) cells as the width holds, ROUNDED (`columnsFor`): iPad mini upright 11, iPad Air upright 12 and on its side 17, iPad Pro on its side 20, a desktop 18–21. Each column `(width − gaps) / columns`, so the last meets the edge |
| rows | the timeline's two and the tiles' together, as many cells about a column's width as the box's height holds, ROUNDED, then each row stretched (or squeezed) so they end on the box's foot to under a pixel — a row within ±10% of a column, so N × N is still square to the eye. The tiles' rows take what the timeline's rounding left, floored to a hundredth so their sum never runs a hair past the foot. Fewer than four rows of tiles (a phone on its side): square cells, and the grid scrolls |
| kind | `narrow` (six columns), else `wide` (landscape) or `tall` (upright) — each keeps its own arrangement |
| foot | the deck ends ONE grid gap over the nav (`--deck-bottom`: the bar's 60px over `--nav-bottom-offset` and 8px; at 1120px and up the gutter or the home indicator) — `--chrome-bottom`'s 20px breathing band is for a scroller's last row, which the deck has none of |

The dashboard hands the measured columns, rows and both cell sides to the
layout store (`setCurrentGrid`, in the ResizeObserver callback before the
render that uses them), so a size's minimum (`minSizeOf`: width against the
column, height against the row) and the screen's foot are read against the
screen in use. A face
reads its rows off its real height in QUARTERS of the old 164px rows
(`faceSizeOn`: a phone's 2, 3, 4 cells are 0.75, 1.25, 1.5 — halves made 2
and 3 alike) and its columns in THIRDS of a phone's row; the currency's dots
and the limits' list needs a face row and a half (shorter, one limit a
page — `rows < 1` takes the compact variant — two square cells did not hold them). A stored order puts
the airport tile where the weather or the destination tile was
(`normaliseTileOrder`'s `RENAMED`). The
grid does not scroll at all — the page does (`data-bento-scroll` only marks
its box). The grid places
each tile by explicit row and column, so the DOM never moves and a move
remounts nothing; `layout` animation runs only while arranging; the tile being
dragged is a copy that follows the finger.

## Things to avoid

- Do not wrap a face in a plain block in Arrange (or anywhere a face is drawn) — the face expects the tile's flex column; the airport station's corners collapsed to nothing in a block ("blank" while sorting)
- Do not fix the bento's columns past a phone, floor its rows, or size its rows by their content or as a share of the height — one target cell (`TARGET_CELL_PX`) on every device, the screen's own count of columns and rows ROUNDED, each stretched to meet the edge and the foot (`deckMetrics`), so there is no band of empty screen and N × N stays square to the eye. A phone keeps six columns. Store an arrangement with the cells it was made on and SCALE it to the screen (`rescalePlaces`), never clamp a different screen's places to it; generate the defaults for the screen (`defaultPlaces`), never a table for one size; and end the deck one grid gap over the nav (`--deck-bottom`), not `--chrome-bottom`. And do not let a tile go below `TILE_MIN_PX` (`minSizeOf` in cells at the screen's cell): pass the least rows as well as the least columns to every placement call. And do not pack the tiles or grow one into an empty cell: a tile has a PLACE (`TilePos`) and an empty cell stays empty, as on a home screen
- Do not size dashboard tiles in twelfths or tap through width chips again — a phone is six columns by five tile rows, a tile placed and sized in them by the active tile's edge handles (`resizeFrom`, `placeTile`, `setTilePositions`); and hand every face its placed SIZE in thirds (`faceSizeOn`) rather than letting it guess from the viewport
- Do not push a tile past the deck's room to make room for a drop or a resize — refuse it (`placeTileOnScreen` with `deckCapacity`); and do not measure the deck's rows off its own height (it grows with its tiles) — off the scroller less `[data-deck-probe]`
- Do not give the Flight Deck's grid a scroller of its own, or float Arrange's controls over the grid — the page scrolls under a sticky timeline (`[data-deck-head]`), and Add Widget / Done are `ArrangeBar` in the timeline's place
- Do not hardcode a tile's place, or bring back an Arrange button — a long press on a tile enters Arrange with it in hand (`beginArrangeFrom`), and the pilot places and sizes it there. Work a push out from the layout the gesture BEGAN on, never from the last step, or a tile carried past others drags them with it. And bump the tiles in the way DOWN a row at a time (`pushTilesDown`), never send one to the nearest free place first — that sent the tile under an enlarged one to the foot of the screen. And do not let the bento GRID scroll at all: the page does
- Do not leave a standby's deck with empty cells, and do not store the standby's layout — `fillLayout` derives it from the pilot's arrangement each time
- Do not compute an added tile's model (sun, days off, OFP, logbook) when the tile is off, and do not place an added tile by pushing others — `findFreePlace`, else refuse
- Do not reorder the bento by moving DOM nodes or give its tiles `layout` outside Arrange — tiles stay in `DASHBOARD_TILES` order and the grid places each by its explicit column and row (`arrangeTiles` over the stored places)
- Do not draw the Flight Deck's first frame from a typical cell when the screen has been measured before — `keptDeckBox` (per `screen.width × height`) seeds the first render; from the guess, the tiles jumped 4px up on a cold start
