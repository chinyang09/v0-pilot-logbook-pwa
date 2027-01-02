---
paths:
  - "components/briefing/**"
  - "app/?app?/briefing/**"
  - "app/?app?/notes/**"
  - "lib/briefing/*note*.ts"
  - "lib/briefing/frequencies.ts"
  - "lib/briefing/prep.ts"
  - "lib/briefing/profile.ts"
  - "lib/briefing/taxi.ts"
  - "components/ofp-note.tsx"
  - "components/ofp-aircraft-note.tsx"
  - "hooks/use-expected-times.ts"
  - "hooks/data/use-briefings.ts"
---

# The brief's five pages, preparing ahead, frequencies and the pilot's notes

**Frequencies sit at the PLAN's waypoints** (`frequencies.ts`; the owner, Dec
2026: "we already have the waypoint from flight plan"): the first waypoint past
each FIR boundary (a change expected) and every one with a frequency, in the
order flown with its time; "All Waypoints" opens the rest. Kept per ROUTE; one
whose waypoint is not on today's plan is listed under it, never dropped. The
free, draggable FIR · WP · Freq rows (`frequencies.tsx`) remain only for a flight
with no brief to lay them along, and on the Notes page.

**A frequency is the one of the sector flown INTO at its waypoint**
(`frequencyElsewhere`, 29 Dec 2026, off the thirteen the owner wrote on the way up
to Xi'an). So a route flown the OTHER way offers what was written BEFORE it:
125.75 at SAGAG and 124.55 at SGM going up is 125.75 at SGM coming home. It
offered 124.55, the one being left. Which way is told by the ends (`sameWay`), one
flown the same way first; a departure's own (no waypoint) is never offered as the
arrival's. A row with an offer is shown, not folded under All Waypoints; three or
more have **Use All**, with Undo. A waypoint in the FIR departed from, which the
plan never prints, has that FIR for the offer and for what is saved.

**MAX FUEL AVAIL is without what the OFP has added itself** (26 Dec 2026):
tankering or company-policy fuel is in the block and not in that figure (on all 21
packages kept, EXCESS is that much more). Read bare, five tankering flights
were thousands of kilograms "over tanks", in red (`fuelPlan`).

**A NOTAM row says from AND to** (`validity`, `parts.tsx`): "23 Dec 26
1730–2130Z", "22 Nov 26 1600 – 27 Nov 26 1559Z" (the owner, Dec 2026). INIT A's
CRZ FL stays the FIRST level of a stepped flight (the owner).

**The brief is FIVE PAGES** (the owner, 26 Dec 2026: "functionality it is good
for now … the UI requires work", then on the drawing "build it as drawn", with
no Next buttons at the foot, and "imagine you're a user, can you use it as a
briefing tool … and then subsequently use it in the air for a quick reference").
It was a list of twelve sections in DIFSRIP order, each a panel.

| | Page (`brief-pages.tsx`) | Holds |
|---|---|---|
| Brief | `brief-page.tsx` | the flight's card as the logbook draws it; what is new (Revised, Since TR308, the OFP's number); the flight as a PICTURE (`flight-picture.tsx`, `profile.ts`: climb, levels, descent over its FIRs, an FIR amber where something there asks for attention; a finger along it gives the point, time, level, contact and fuel); then a card each for **Aircraft**, **Weather** (a row an airport, its reports a tap under), **NOTAMs** (the picked ones, the bulletin a tile under) and **Fuel** (`fuel-card.tsx`: the verdict in a sentence — is it enough —, block and extra, the block as its pieces, the pilot's own block and ZFW, ZFW / TOW / LW against their limits) |
| Dep, Arr | `end-page.tsx` | the runway huge with its SID or STAR, where it is from said (OFP, your pick, "TR552 had"), the airport's ends as chips, the wind on it now; then each STEP as it is flown: Taxi (the pilot's route as chips, the taxiways closed at that hour, `taxi.ts`), Take-Off, **Climb · OptiFlight** (VERT REV, what is selected at each level, the TOW past which FMS speeds are used — `opti-climb.ts`; "standard procedure" where the package gives none), SID, First Contact / Top of Descent, STAR, Approach, **Landing** (OFF and the plan's time, or how long after take-off and when due; the clock and day THERE — the PA's; LW against its limit), Taxi In; the NOTAMs there; the airport's notes; on arrival **If Not**, the alternates by time, fuel and weather |
| Route | `route-page.tsx` | who to call where and when: FIR by FIR, the pilot's frequencies large, level changes, a slot or a SIGMET on its FIR |
| MCDU | `mcdu-page.tsx` | INIT A and INIT B slot for slot (`mcdu.ts`; the owner: "mimic the layout so it is easy to compare and key into the MCDU"; cyan keyed, green computed, dashes what the OFP cannot give), Perf, the VERT REV entry, the OFP's fuel table folded |

- **A step is taken up where the plan FILES it** (26 Dec 2026): the nav log
  prints the level a point is REACHED at, so the new one was read a waypoint
  late (TR124's climb at YIN shown at BUBDA, 13 minutes on). `flightProfile`'s
  `cruise` carries `at`, `from` that waypoint, checked against the filed route
  on 21 packages; said "Climb FL321 · 9,800 m", the metres AS FILED in China
  (`filedMetres`, S0980), never converted. On Route, the picture, the nav log,
  and **Step Alts** on MCDU.
- **A point whose MSA is 10,000 ft or more lost its MSA, its distance and its
  level** (28 Dec 2026, TR134 over Sichuan: the descent to 10,700 m at BIDRU and
  the climb back at VEDPO were on no page; Davao's too). `readNavlog` reads the
  line by where the distance and level stand, whatever marks the MSA (how the
  print marks it has not been seen: none of the PDFs held has one), and
  `withCruiseLevels` gives a brief already saved the level its route files.
- **The FIR it departs in** is on no line of the plan: `firOfAirport`
  (`firs.ts`, by ICAO region, checked on every leg held). Its **After
  take-off** row is always there to write in, on Route (`withFirstContact`: no
  waypoint, written first); First Contact on Dep is one within 15 minutes. India's VO is Chennai's
  (VOMF); Yogyakarta (WAHI) is Jakarta's, by the line its SIGMETs are cut along.
- **A taxi route is read with the words in it** (`taxiSteps`, 27 Dec 2026, the
  owner's video: 07L as chips beside 25R in plain text, for one "std taxi
  route"). The words stay words between the chips; brackets that hold a route are
  read ("(S8, S, S6, V)"), "Q or P" and "B/H/(G,C)" are one chip, one taxiway under
  its runway is a chip; "Pushback face E/W" and "Stand: P1, P3" are no routes. Run
  over all 17 of the owner's taxi notes.
- **A step climb is drawn as the few minutes it takes** (`FlightProfile.line`):
  sloped to the next point, TR537's thousand feet at ESPOB was a climb of 39.
- **A taxiway of the pilot's own route that is closed at the flight's time** is
  amber on its chip ("B1 closed", `stepClosed`); the stands a route is for stay
  beside it ("(9-15)").
- **On a phone** they are tabs that stay at the top (`PageTabs`, `[data-page-tabs]`)
  and turn under a sideways finger (`SwipePages`; not from `data-no-swipe` — the
  picture —, nor in a note being typed). Each page keeps its place.
  **On a tablet** the brief keeps the main panel, the others stand beside it.
- **It opens on the page wanted now** (`progress.ts`): the brief on the ground, the
  departure off blocks, the route in the air, the arrival from 45 minutes out.
  Decided once as the flight is opened, never turned under the pilot's eyes; a
  page chosen is kept for that stretch of the flight (`useBriefPage`). Seen down by
  a source with no ON logged (`ExpectedTimes.landed`), it is the arrival, with no top
  of descent still to come; beside the brief on a tablet, a flight that is in has
  Arrival, not Departure: its notes are what is left to write. Off blocks
  the route's times are the clock's (OFF, else OUT and a taxi, "about"; with
  nothing logged, the OUT a source has seen, `useExpectedTimes`' `goneMs`), the
  contact in use says Now and the next point Next, and it opens scrolled there.
- **Looked up** (`reference-panel.tsx`, by `?selected=`): the bulletin (by `====`
  section, airport, category; the bookmark beside each row; seen ones folded),
  INTAMs, Airports (flight, alternates, en route; the outstation first), Nav Log
  with the route as filed, What Changed, Changes. A detail over the page on a
  phone; beside the brief on a tablet, the tabs still over it.
- **`note-well`** (globals.css) is a tint of the accent under everything the PILOT
  wrote, and nothing else: what is in one is theirs, and a tap changes it.
- An alternate's weather is judged over ITS window and against ITS minima
  (`alternateConcerns`): amber a caution, red below minima.
- Free-row frequencies are moved by their grip (framer's `Reorder`,
  `dragListener={false}`, `touch-action: none` on the grip) or ↑ / ↓.

**Preparing before the brief** (`prep.ts`, Dec 2026; the owner: "there are
many areas where corporate knowledge is required for preparation before the
actual brief is received … reference the last flown flight to the same
destination … or if user could upload another flight's briefing so
preparation could start early and only 'top up' with changes when actual
latest is uploaded"):

| | Rule |
|---|---|
| starting point | a flight with no brief shows **Prepare from** as one row, open for the rest: the briefs kept for its ROUTE (`getRouteBriefings`, off the `dep` index, newest first), the newest dated BEFORE the flight ticked by default and marked "Last flown" (`latestOnRoute` — never its own, never a later one unless picked), **Another Flight's Briefing** (imports a PDF as THAT flight's record, NOTAMs into the register, and stays on this flight), or **Nothing**. The pick is per DEVICE, in localStorage by the flight's briefing id (`useStartingPick`, `ooo:brief-from:<id>`); unpicked follows the newest |
| what carries | `prepBriefing`: the starting brief dressed as THIS flight's — its number, date, schedule and aeroplane from the logbook, so the live weather is read over this flight's times — with the NOTAMs that ended before its scheduled OUT dropped. The same pages, less the MCDU's and the fuel, take-off and climb, which wait for this flight's brief (its aeroplane and load). The notes written there are the ROUTE's and AIRPORT's, and a NOTAM flagged there is flagged in the register, so all of it is there when the brief comes |
| said as that flight's | everything borrowed names its owner ("TR552 had 02C · VMR6A", "From TR552's bulletin", "Route · as TR552"): it read "OFP VMR6A" and, worse, "Nothing that affects this flight" off a month-old bulletin. An old bulletin can warn, never clear: with nothing found the answer is "Not in yet" (`from` on `BriefInput`) |
| the bulletin | the NEWEST by an hour or more held over the same two airports, either way round, dated the two days before (`freshBulletin`, 29 Dec 2026): a layover's return has none, and TR134's said 05L/23R at Xi'an was shut until after TR135 left. With a brief to start from it takes that one's place at the airports it covers (`withBulletin`, `BriefInput.bulletin`); with nothing, `BulletinCard` on Brief says it alone: the runways and taxiways at the flight's times, nothing "planned" (`bulletinFor`), named as that flight's, a way to its brief beside Airports |
| nothing to start from | the same pages from the pilot's notes alone (`NotesPage`), the weather at each end live, and on Brief its forecast at the flight's times (`EndsWeather`): the night before is when it is asked |
| top up | once the flight's brief is in, a row leads the page: "Since TR438 · 22 Nov • …" (`changesSummary`), its Changes section (`briefingChanges`) listing what differs from the starting point — route, runways, SID / STAR, cruise level, alternates, NOTAMs (by key) and INTAMs new, changed or gone. The aeroplane, fuel, weights and winds are not compared. NOTAMs the register first saw with the new brief already read NEW in its NOTAM list |

Every note is `NoteText` — a draft while focused, committed on blur and after
a pause. **A flight with NO briefing still has its Airports** (the owner, Nov 2026:
"to be made available even without briefing upload. since it is user
entered"): the page finds the logbook flight its id names
(`flightOfBriefingId`) and its pages hold the route's and the airports' own
notes, so a note written before the PDF is there once it is. Reached by SWIPING THE FLIGHT CARD RIGHT in the logbook
(`SwipeableCard`'s `leadingActions` — every operated flight with a number; a
flight with no briefing opens the page that imports one), from the FLIGHT
DECK — the flights card's title bar and the Briefing tile (the deck has no header since Dec 2026), each for
the leg the flights tile is swiped to (`pageOf`), else the leg the duty is on
(the owner, Nov 2026: "navigate to specific briefing based on the flight duty
selected") —, from the Import & Export page's picker (`import-flow.tsx` tells
a briefing apart by its first ten pages BEFORE the status dialog opens, saves it
and opens the page; SEVERAL at once are each saved on their own — one that
fails is named in the dialog and the rest still saved, and a toast names what
was: "TR438 OFP 4, TR439 OFP 2 saved" (or "· aircraft changed"). One failure used to reject them all), and by the page's own import. Not from the flight form
(the owner).

**The duty's other sectors** (the owner, Dec 2026: "flights are usually
turnaround, so it'll be ideal and useful to be able to access two flight
brief") are in the HEADER: two as joined toggles named by their numbers, more as
a menu, by `dutySectorsOf` (a positioning sector holds the chain but is not
listed), each by its briefing id, so one with no brief opens to be prepared, on
the page wanted for IT. A switch REPLACES `id` with the History API (no server
round trip, no history entry — Back to the deck still pops one entry).

## The pilot's notes, read by RUNWAY (25 Dec 2026)

What the owner has put the most work into is the sector info: 25 route and
airport notes, nearly all of them written per runway ("VMR / 02: 6A / 20: 9B").
The app knew the runway and never put the two together
(`lib/briefing/runway-notes.ts`, tested on those notes as written).

| | Rule |
|---|---|
| read | `noteParts`: a runway's part starts at its label ("25R:", "07L: 2A / 25R: 2D" on one line, "02" for any of 02L / C / R) and holds the indented lines under it; every other line is every runway's. The parts joined ARE the note: nothing is rewritten, a frequency or a time is no label |
| in the brief | Departure and Arrival are each read for ONE runway: the OFP's, or the one the pilot picks (ATIS changed, no brief yet; `useRunwayPick`, per flight, per device). Only that runway's lines, and those that are every runway's, are shown (the owner approved it on the drawing, 26 Dec 2026); a note that does not name it is shown whole, and all of a note is there to edit. A brief it was only PREPARED from says nothing of the runway |
| against the OFP | "OFP has VMR6A" in amber where the note names the same fix with another designator for the planned runway (`staleProcedure`): designators move with each AIRAC cycle, notes do not. Silent where the note is about another fix or another runway |
| a runway the note lacks | "Add 32L: 1E" (`addForRunway`): the OFP's own designator for the runway it plans, written as the pilot writes that airport's runways ("02", not "02C"); offered, one tap. Checked with the rest of these rules on the 17 routes of the owner's 21 packages: every note that covers the planned runway agrees |
| from another route | a blank SID or STAR offers the note kept for the same fix on another route of that airport ("Use WSSS–VVTS's", `noteFromAnotherRoute`); one tap copies it, nothing is copied unasked |
| on the airport card | under the reports (`airport-notes.tsx`): STAR / APP / Taxi for the next landing there, Taxi / SID for the next departure, each read for ONE runway (`noteForRunway`) and saying which: your pick, in use, OFP, by wind, in that order. A note that names runways but not this one is shown whole. The airport's Company / Community notes fold under them. A leg flown is not listed; nothing kept, nothing drawn |
| passed on | Share on a route's Procedures and on an airport's Your Notes (`share-notes.ts`), as text |

**Reading and editing them** (24 Dec 2026; the owner: "make notes pleasant to
edit, easy to use, easy to read and use"): a note is READ until it is tapped
(`NoteText`: `NoteRead`, laid out by `lib/briefing/note-layout.ts`).

| | |
|---|---|
| read | a list hangs on its number, each runway stands in the margin with its words beside it (read for one runway, its label is dropped and a short fix joined to its designator: "VMR 6A"), a taxi route is chips, a line's subject and its frequencies are bold. The words are the text's own slices, each knowing its place in it (`data-at`); nothing stored changes |
| tapped | it opens as LINES (`note-lines.ts`, every one of the owner's 25 notes back to the character): the runway, number or bullet in the margin, the words beside it at 16px with the caret at the word tapped (`caretAt`), × to take a line off (Undo), "+ 36R" and "+ Line" under them, and Done. The line stays over the keyboard (`reveal`). Focus is taken INSIDE the tap (`flushSync`, then `focus()`): iOS raises its keyboard only then |
| left | it closes 200ms after the blur (`CLOSE_AFTER_MS`) — closed on the press, everything under it moved up and the tap on the next note landed on nothing — and stays open while the app is in the background (`document.activeElement`), to copy something from another |
| browsed | **Notes** (`/notes`, sidebar › Database, a tab choice; `note-places.ts`): by the place away from home, where the roster goes next first, noted or not; out, back and airport in the panel, a route on the brief's own Dep / Route / Arr pages; the header's search over places, runways and frequencies, and an airport's four letters start new ones |

**Typing them** (24 Dec 2026; the owner: "if you were to type notes in as a
pilot, how would you rate the current setup"). Read off the 25 notes kept:

| Was | Is |
|---|---|
| an OFP column to type in, used in none of them, and the notes in the other half of a phone's width | the note has the row; the OFP's SID or STAR is a line over it ("OFP VMR6A", amber "OFP has VMR6A" where the note differs). What an older note typed in that column still shows |
| "07L: " typed by hand on every other line | the airport's runways as chips under the field while it is typed in (`runwayLabels`: "02" first, then each end, less those written); a tap starts that runway's line under the last runway and keeps the keyboard (`onMouseDown` prevented) |
| lists numbered by hand | Enter goes on with "1)", "1." or "-", moves the numbers after it up, and ends the list on an empty item (`breakLine`, off the text change, never a key code: a phone's keyboard sends none) |
| text pasted from a chat with zero-width characters and padded columns | taken off as it is pasted (`cleanPaste`); a stored note is never rewritten |
| WSSS–VTCC's VMR kept the wrong way round, beside two routes that had it right | "WSSS–ZGHA has 02: 6A, 20: 9B" under it (`differsElsewhere`), until the OFP settles it (`againstPlan`) |
| HOSBA's 134.4 on one route and blank on two others over it | "Use 134.4", the same waypoint into the same FIR (`frequencyElsewhere`) |
| a note emptied by a slip was gone: it is in no Bin | "SID note cleared · Undo"; the same for a frequency row taken off |
| "TWY C closed due WIP" reading as true for ever | "Edited 23 Nov 26. Still so? TWY C closed due WIP", once unedited for 28 days (`EditedLine`, `passingLines`) |
| the airport's notes were read on the Flight Deck's card and written elsewhere | written there too: Your Notes is always on the card ("Add" when empty) |

An import that ADDS a passport warns 210 days ahead (`warningDaysFor`), not 30:
many places want six months left on it. One already held keeps the pilot's own.

## Things to avoid

- Do not rewrite or shorten any of a pilot's note because of its runway, or hide a line where it cannot be told whose it is — read for one runway a note shows that runway's lines and every runway's, WHOLE where the runway is not in it, and all of it opens to edit
- Do not offer a waypoint's own frequency to a route flown the other way: it is the sector being left (`frequencyElsewhere`)
- Do not read a flight with no brief yet off an old bulletin where a newer one covers both its airports (`freshBulletin`), or show one without whose it is
- Do not copy a note from another route, or put its designator right against the OFP, by yourself — offer it, and say what the OFP has
- Do not put a column to type the OFP's procedures in back beside the pilot's notes, or put the notes in half a row
- Do not show a borrowed brief's runway, SID, route or bulletin without the flight it is from, or say "nothing" off a bulletin that is not this flight's
- Do not put a flight's end back on several pages, or its procedures back under F-PLN — Departure and Arrival hold them
- Do not colour a whole answer by its worst part: the headline and each part have a tone of their own
- Do not show a note as a text box until it is tapped, focus it outside the tap, or close it on the press that leaves it; and do not draw a note's words from anything but slices of its text
- Do not take an emptied note's Undo off the record alone — the field shows it again too
- Do not empty a note (or take a frequency off) without an Undo, and do not fill a frequency or a designator from another route unasked — offer it, and name the route
- Do not rewrite a stored note to tidy it; `cleanPaste` is for what is being pasted
- Do not say an airport's weather is clear when its TAF does not cover the flight's time there, a NOTAM clear when its schedule was not read, or the fuel weighed against a forecast that is not in — each says which it is
- Do not tell the pilot how long to idle beyond their manual's remark as it stands in Settings, or that the fuel is legal — the app gives how long the engines have been off, which side of the pilot's line that is, and what the block reaches; the numbers that decide are the FCOM's and the company's
- Do not let the picked NOTAMs stand in for the bulletin — it is under them, whole; and do not add a kind to the pick without running it over the real packages (taxiways and cranes made it another bulletin)
- Do not put the pilot's own block or ZFW on INIT B without saying so beside the OFP's
- Do not put the briefing back on one long page or in a list of sections, add a Next button at a page's foot (the owner: "unnecessary"), or put a way to it back in the flight form — it is five pages, reached from the flight card's right swipe
- Do not turn the brief's page by itself while it is open, or let the picture's scrub turn it (`data-no-swipe`)
- Do not tint anything the pilot did not write with `note-well`, or anything they did without it
- Do not size a textarea by itself in a row: its own width is twenty letters (`NoteField`: absolute, over the words that size it)
- Do not write a second airport-notes or defects field — `own-notes.tsx` is the one the briefing and both pages use
- Do not draw a row that opens without words in it: a brief's wind row after the flight, with no report held, was an arrow alone (`forecast`, `end-page.tsx`)
- Do not place a frequency with no waypoint by its FIR alone — by where the pilot wrote it; and never drop one because another was changed
- Do not show the brief's times in Zulu to a pilot on Local (`formatInstant`), or its date on another clock than them; a NOTAM's validity stays Zulu, beside its own UTC schedule
- Do not show the first frequency on the plan as the first contact, or the Route page without its After take-off row
- Do not give the brief page an import of its own — `importBriefingFiles`; and do not open the last PDF read
- Do not say an aeroplane is "Not assigned yet" on one page where another has it expected (`useComingAircraft`); and do not read the weather of a flight with no brief at its schedule where it is known to be late (`FlightHead.expected`)
- Do not leave a pilot on a flight that is not theirs after an import where theirs is ahead on that route (`afterImport`); and do not open a brief's own flight from an import by hand
- Do not hold what a NOTAM or INTAM says of a runway to the one the OFP plans — `aboutRunway` for the one shown; and do not let the wind favour a runway that is shut
- Do not take the plan's "TOD" as the start of the descent without `topOfDescent`
- Do not read a note's "9.25L DEP" as a figure: it is item 9, about 25L (`NUMBER` in `note-lines.ts`)
