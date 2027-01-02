---
paths:
  - "lib/weather/**"
  - "lib/runways/**"
  - "app/api/lookup/weather/**"
  - "app/api/lookup/runways/**"
  - "app/api/lookup/alternates/**"
  - "app/api/reference/**"
  - "hooks/use-airport-weather.ts"
  - "hooks/use-runway*.ts"
  - "components/dashboard/flight/weather.tsx"
  - "components/dashboard/flight/runway-*"
  - "components/dashboard/flight/airport*.tsx"
  - "components/dashboard/flight/alternates.tsx"
  - "components/runway-choice.tsx"
  - "lib/utils/geo.ts"
  - "hooks/use-alternates.ts"
  - "lib/utils/runway-length.ts"
---

# METAR, TAF, SIGMETs, alternates, runways and which is in use

**METAR and TAF come from aviationweather.gov's CACHE FILES, refreshed on
demand** (`lib/weather/`, Nov 2026 — the owner: on demand, inside free
limits, structured for a later feature). The source rewrites
`metars.cache.xml.gz` and `tafs.cache.xml.gz` (every current report in the
world, ~350KB gzipped each) once a minute; its API allows 100 requests a
minute and sends heavy users to those files:

| | Rule |
|---|---|
| stored | ONE snapshot per kind in MongoDB `weatherCache` (`_id: "metar"` / `"taf"`): every station's raw report and its times, ~650KB each, REPLACED whole. The whole world, not the pilot's airports — a later feature (alternates, en-route) wants stations nobody asked for, and it costs one document |
| refreshed | ON DEMAND (`getWeather`): a request that finds a snapshot older than `REFRESH_MS` (10 min) pulls that file — at most two upstream requests per ten minutes, none while nobody looks — after winning a one-minute lock (`lock:metar`); every other request answers from the snapshot. A pull that fails, or that reads fewer than 200 stations (an error page), keeps the old snapshot and the answer says `stale` |
| read | only the asked stations, by PROJECTION (`stations.WSSS`) — a few hundred bytes, never the document |
| route | `GET /api/lookup/weather?ids=WSSS,VTCC[&fresh=1]` — NODE (MongoDB, zlib), a static segment beside the pool, behind a sign-in; up to 24 ids; `no-store` (SWR dedupes). `fresh=1` is the pilot's Refresh: a snapshot over `FRESH_MS` (2 min) is pulled again — it used to revalidate into the browser's 2-minute cache, so Refresh did nothing and said nothing (the owner's report). Callers use `lookup.weather` |
| shown | the Flight Deck's Airport tile and its card (`flight/airport-tile.tsx`, `flight/weather.tsx`): each airport the duty touches, asked while the page is up WHATEVER the duty's distance (the owner: real-time weather, not only near the duty — the periods are lit only where the TAF reaches), again every 10 minutes; the card's title bar carries a re-check ICON with the status beside it ("Updating…", then "Checked 16:52Z", or that it failed) — no "Refresh" button (the owner, Dec 2026: not apt) |
| read | `lib/weather/brief.ts` (tested on the real fixtures): the TAF split into periods (base, FM, BECMG, TEMPO, Australia's INTER, PROB30/40, PROB TEMPO), each read for what it STILL brings over the time asked about (`broughtBy`, below); FAA categories; hazards (TS, CB, FZ, FG, heavy / frozen precipitation, SQ, FC, VA, DS, TCU, gust or wind ≥ 25kt, LIFR visibility / ceiling). Each airport's window is the duty's time there ± 1 hour — departure the actual OUT else when it is now EXPECTED; arrival the actual IN, else OUT + the PLANNED block (the owner's rule) or a source's estimate once off blocks (`brief.duty.expected`). The periods touching a window are LIT and say which leg ("TR275 arr"), amber when they bring a hazard or IFR; the METAR is read for its body only (not its trend) |

**A forecast that does not reach the flight says when the next is due**
(`forecastDue`, `lib/briefing/flight-wx.ts`, Jan 2027): the night before, "TAF
does not cover" had no answer to when to look again. Read off the TAFs in force
at the owner's airports on 31 Dec 2026 (24 and 30 hour ones from 00, 06, 12 and
18Z, out an hour before or more; short ones every three hours). ICAO Annex 3
could not be read, so it is an observation: "due", never "will be". Already
past due, nothing is said of when.

**Every word of a TAF is shown** (29 Dec 2026): its temperatures (TX06/2907Z
TNM06/2923Z) were read past and DROPPED from the text. Kept (`ParsedTaf.temps`;
all 2,915 in force that day come back word for word), and where it is at or below
zero over the flight's time at either end the brief says "Below freezing · low −6°
at 2300Z" (`freezingOver`): in ink, a fact to plan de-icing by, not a warning.

**One source per fact** (the owner, 27 Dec 2026: "I don't want to cross
supplement so much … I need to know which is accurate"). Measured at 0909Z on
eight airports against the live flight source's own METAR: it had the same
report at three, one 30 minutes to two hours old at four (Bali's 0700Z, before
the thunderstorm of 0805Z and the CB of 0900Z) and none at Ho Chi Minh City; and
it has no TAF. So weather is this source's alone, on every page.

| Fact | Source |
|---|---|
| METAR, TAF, alternates' weather | aviationweather.gov |
| which runways there are, how long | the live flight source |
| where the thresholds are (the diagram, the runway in use) | OurAirports: the live source gives no positions |

This source's own airport data (`/api/data/airport`) is NOT read any more: its
runway list was missing or different at 13 of the owner's 70 airports (Xi'an's
two of old, two of Bangkok's three, none at Bhogapuram), and every one of the 70
has its runways without it.

**Alternates from the same source**:

| | Rule |
|---|---|
| alternates | the TAF aerodromes — an aerodrome with a forecast is one a planner can name — from the TAF snapshot, which now stores their positions apart as one index (`geo`, `splitPositions`, read by projection and kept 30 min in the process). `GET /api/lookup/alternates?path=&dests=&exclude=` (Node) picks the 3 nearest each destination within 150nm and, along each leg longer than 300nm, the one nearest the track in each third of its middle within 150nm (`pickAlternates`, `lib/utils/geo.ts` for the great circle) — each LEG its own, only the duty's airports and the near lists kept out, so a turnaround's two ways list the same aerodromes (one leg "taking" the best used to hand the way back the next best); the weather is asked once per aerodrome, and answers their METAR / TAF from the same snapshot — it makes NO request to the source of its own. Asked only while a card that lists them is open (`useDutyAlternates`); each read over the time it matters (`alternateWindows`). Where a leg's BRIEFING is imported, the alternates its OFP PLANS lead — the airport card's **Altn** row, their live weather over the arrival — and the guessed ones follow under **Near** without repeating them (`useBriefingsByIds`, by derived id, never the whole table) |

**Runway GEOMETRY — OurAirports' `runways.csv`** (`lib/runways/`; the owner,
Nov 2026: "this gives coordinates for the runways … for calculation of runway
in use together with the FR24 API"; "the csv updates time to time"):

| | Rule |
|---|---|
| kept | ICAO airports (four letters) and their OPEN runways: each end's THRESHOLD, true heading (the great circle between the two thresholds where both are placed — exact; else the file's `heading_degT`; else the designator, marked `approx`), elevation and displaced threshold; length, width, surface. An airport with no placed threshold is kept only with a runway ≥ 3,000ft (`MIN_LENGTH_FT`). Nov 2026: 10.6k airports, 14k runways, 7.4k airports placed, ~3.6MB of JSON (`parseRunwaysCsv`, ~200ms) |
| stored | MongoDB `runways`, ONE document per airport (`_id` the ICAO, `h` its fingerprint, `runways`) — a lookup is a primary-key `$in` of the few airports a duty touches, never the dataset. `~meta` holds the file's ETag / Last-Modified, `checkedAt`, `loadedAt` and every airport's fingerprint (read by projection WITHOUT them on a lookup — they are ~300KB); `~lock` holds a refresh |
| refreshed | at most weekly (`REFRESH_MS`) by a CONDITIONAL GET (`If-None-Match`): unchanged is a 304 and nothing else; changed rewrites only the airports whose fingerprint moved and deletes the ones gone (`refreshRunways`). Started by the weekly cron (`GET /api/reference/runways`, `CRON_SECRET`, `?force=1` to read the file regardless) and, failing that, by the first lookup that finds the state a week old and wins the lock — AFTER its answer (`after()`). A file under `MIN_AIRPORTS` (5,000) changes nothing; the state is written LAST, so an interrupted import is simply redone |
| served | `GET /api/lookup/runways?ids=` (Node, up to 24, behind a sign-in) → `{ loaded, data }`; the device asks about each airport again after a week and otherwise keeps what it has however old, offline above all (`useRunways`), but never an answer from a store not `loaded` yet |
| WHICH there are | `settleRunways` (`lib/runways/settle.ts`, 27 Dec 2026; the owner: "find reliable runway source"). The live flight source's airport record (`airport/details`) says which runways an airport has and how long: 23 airports looked at, none found wrong against the company's NOTAMs, Thailand's AIP and the news (Pudong's 15/33 it does not list). OurAirports places them. Alone it had a fourth runway at Xi'an (still being built: a row with NO thresholds), Clark's 02/20 as 02R/20L, Coimbatore 1,330 ft short. A strip off the list is kept only if it is placed; one renumbered is followed only where nothing else has the old number. Settled on the server as it is read; the list is kept 30 days beside the airport (`~listed:WSSS`), asked after the answer that lacked it, through the Edge door, and that airport is `pending` until it is in (the device asks again in 5 s, and keeps only a whole answer) |
| the code it has NOW | the runway file files an airport under the code (or number) it was added with: Semarang WARS, Belitung WIOD, Western Sydney "AU-0539". The refresh reads `airports.csv` with it (`parseCurrentCodes`): 277 more airports have runways, under both codes. `READ_BY` is bumped when the reading changes, or an unchanged file is never read again |
| no better source | the AIPs are each state's own (Thailand's eAIP can be read by a program; Hong Kong's, India's, the Philippines' and Singapore's cannot), the worldwide sets kept to the AIRAC cycle are sold (ICAO, Boeing), and X-Plane's agreed at 106 of the 116 airports compared and was the older one at the rest |
| the one list | `airportRunways` (`lib/runways/ends.ts`), through `useRunwayLists`: the settled runways and nothing else, on the Airports page, the Flight Deck, the brief's airports and "only 02L open" alike |

**The runways in USE — landing AND departing — from the traffic on the real
thresholds** (`lib/runways/in-use.ts`, tested on Changi's three parallels; the
owner: "not just telling what runway they have but which is in use"). The
door's `live` feed in a box round the airport (`boundsAround`, 18nm) puts each
aeroplane in each runway end's frame — nm ALONG its centreline from the
threshold and ACROSS it:

| | where | how |
|---|---|---|
| landing | before the threshold, to 14nm, inside a cone 0.25nm wide widening 1:16 | on the runway's track (±15°), not climbing, no higher than 400ft + 450ft/nm |
| departing | from the threshold to 8nm past the far end, a cone widening 1:8 past it | on the track (±20°), climbing — or rolling, or lined up at the threshold |
| on the runway | the centreline, half its width and a margin | rolling ≥ 40kt: a landing if the feed says bound here, a take-off if it says from here |

Parallels need no guess: the aeroplane belongs to the end whose centreline it
is NEAREST. A flight the feed says is bound elsewhere is never a landing here,
one from elsewhere never a departure. One look is a snapshot, so observations
are KEPT by aeroplane for 20 minutes (`addObservations`, `summarise`, a module
store shared by the tile and the card) and the answer is the most-used end
each way. Read every 90s while the page is on screen, WHATEVER the duty's
distance (it is now, like the METAR), for the airport page on show only;
never stored. An airport with no placed thresholds falls back to arrivals
against its reference point (`lib/weather/runway-in-use.ts` `runwaysInUse`).
`runwayShown` gives the landing and departing runways each with the wind's
components on them, and the wind's favoured runway only when the traffic has
said nothing — of parallels, the one the OFP plans (`plannedRunwaysAt`), else
their DIRECTION alone (`FavouredRunway.ident`: "02", "23/24", an approach drawn
to each): a wind cannot choose between them, and the first was 23R at Xi'an the
night it was shut (29 Dec 2026). The TILE shows them in one line ("✈↓ 25L ✈↑ 25R", a tailwind
amber; the wind's runway with a wind icon); the CARD a row each with head /
cross components and how many aeroplanes over the 20 minutes, beside the
runways drawn to scale off their thresholds (landing in the accent,
departing in ink).

NOT a Cloudflare Worker: a free Worker has 10ms of CPU, and unzipping and
reading 9MB of XML takes ~80ms. NOT a Vercel cron: the free plan runs one a
day. Parsing both full files takes ~40ms each (`parse.ts`, pinned on real
entries in `lib/weather/__tests__/fixtures/`).

## Checked against outside sources (25 Dec 2026)

What the app says about the world, held up against somebody else's reading of
it: every METAR and TAF in force that morning (4,968 and 2,754) against the
source's own decoding, 144 SIGMETs, 500 random flights' night against an
astronomical ephemeris, the airports against OurAirports. The METARs, the
SIGMET areas and the night arithmetic were right. These were not:

| Was | Is |
|---|---|
| a TAF line counted until the next FM, whatever a BECMG had changed since: fog cleared at 02Z was still flagged at 10Z (162 TAFs) | `broughtBy` (`lib/weather/brief.ts`): what a line states, less what a BECMG COMPLETE by the start of the window has restated. A line with nothing left is not lit |
| a second BECMG ended the first, so storms it brought were dropped by a later change of wind alone: "nothing significant" (101 TAFs) | the same: a base, FM or BECMG runs to the next FM, element by element |
| `INTER` (Sydney, Perth, Melbourne) was run into the line before it | a period of its own (`inter`, `periodTag`) |
| "TSSN" was a duststorm, ice pellets "GR" | weather is read in pairs of letters |
| a SIGMET's area counted only with a WAYPOINT inside it | measured against the track every 10 NM, where drawn and where it will have DRIFTED to when the flight is there; within 30 NM is said ("20 NM off DOLOX"), beyond left out |
| the FIR a flight departs in is on no line of the nav log, so nothing of it counted (57 minutes of TR125) | `firsOf` (`lib/briefing/firs.ts`) |
| Sun & Night and the import's sun line said "sunset" at the end of civil twilight, some 21 minutes after the AIP's | "Night From" / "Day From" |
| the bundled airports were years old: Medan at Polonia, Kunming at Wujiaba, Shantou, Phu Quoc; no WAHS, WAHQ, YBSU, VANM, YSWS | `scripts/update-airports.mjs` (what it does and leaves alone is in its header). 136 added, 43 moved. An old ICAO code keeps its row for the flights logged on it, without the IATA code, named "(now WAHS)" |
| "johor", "okinawa", "saigon" found no airport, "bali" one in Cameroon — the search a diversion is chosen with | `searchAirports`: the names pilots use (`otherNames`), apostrophes and hyphens aside, an airport with an IATA code first |
| ", CH" under an airport with no city | `placeLine` |

Night is civil twilight, geometric (6°). CAAS's own definition (SASP-D, or the
First Schedule to ANR-91) could NOT be read: its site refuses automated reads.

## Things to avoid

- Do not ask aviationweather.gov per station, on a timer, or from the browser — weather is the two cache files, pulled on demand by the one request that wins the lock, into one snapshot per kind (`lib/weather/server.ts`). Read a snapshot by projection, never whole; and do not move it to a free Worker (10ms of CPU) or a free-plan cron (daily)
- Do not print a runway's length by hand — `formatRunwayLength` with the pilot's `display.runwayLength` (feet by default)
- Do not name one of several parallels off the wind (`favouredRunway().ident`), nor read a pilot's note for it
- Do not call a runway "in use" from the wind alone where traffic can be read — `classifyTraffic` on the thresholds is the rule (the reference-point `runwaysInUse` only where none are placed), observations kept 20 minutes, the feed asked only while the page is on screen and for the airport on show. And do not guess a parallel from the side of the airport: the nearest centreline decides
- Do not list or count an airport's runways but through `useRunwayLists` / `airportRunways`, nor off OurAirports' rows unsettled (`settleRunways`): a row with no thresholds is a runway being built
- Do not take a METAR from the live flight source (up to two hours old, none at some airports), or a runway from the weather source: one source per fact, and no fallback that has been measured wrong
- Do not hang a retry on SWR's `refreshInterval` where the component renders often: each render starts it over (`useRunways` has its own timer)
- Do not load the runway dataset into a page or the device, or ask OurAirports per lookup — it is one MongoDB document per airport, read by `_id`; the file is fetched only by a weekly conditional GET (`refreshRunways`), and a refresh rewrites only the airports whose fingerprint changed. Keep `lib/runways/parse.ts` browser-safe (no `node:` imports — the hash lives in `server.ts`)
- Do not ask aviationweather.gov for alternates: they come from the TAF snapshot's own position index
- Do not read a TAF without the duty's times — highlight the periods within an hour of each leg's time at that airport (`stationWindows`), and lay a change group over what prevails rather than reading it alone
- Do not let a Flight Deck read keyed by the duty answer NOTHING while a duty it has shown before is chosen again — answer from what was read (`peekAirport` / `readAirportsByIcao`, the weather's per-station `seen`, airport info and runways from the device in the same render, the near list per destination `nearSeen`, briefings and aircraft records per id), and let the read only fill what was never read. Waiting on the read blanked every city, name, local time and Near row for a frame or two per duty crossed (the owner, Dec 2026). And never fall back to the PREVIOUS key's answer (`keepPreviousData`): it belongs to other airports. A row whose answer is still out holds its place (`nearPending`)
- Do not read a TAF line's `conditions` or `stated` for a time later than its start without `broughtBy` — a BECMG since may have cleared it, or left it standing
- Do not call the end of civil twilight "sunset" — "night from"
- Do not draw a runway with no thresholds while the live list is still out (`settleRunways` leaves it out where the airport has others)
- Do not drop a token of a METAR or TAF because the app does not read it: it is the pilot's to read (`Raw.said`)
- Do not offer or list a runway without `useRunwaysShut`, or say one is OPEN: the register is as old as its last bulletin
- Do not say the ceiling or the lowest layer and leave out the TCU or CB: `skyOf` names that layer itself ("FEW020TCU") and gives the lowest one under it (`under`), and the Departure and Arrival pages judge the report they SHOW (`hazardsOf`), not the station's brief (Jan 2027: a TCU over Changi was "SCT018")
