---
paths:
  - "cloudflare-worker/**"
  - "lib/lookup/**"
  - "lib/fr24/**"
  - "lib/airlines/**"
  - "app/api/lookup/**"
  - "app/api/lookup-test/**"
  - "hooks/use-flight-suggestion.ts"
  - "hooks/use-duty-lookups.ts"
  - "lib/utils/flight-seed.ts"
  - "components/flight-form/use-form-lookup.ts"
  - "components/flight-form/lookup-words.ts"
  - "components/aircraft-new-form.tsx"
  - "components/airline-fleet-section.tsx"
  - "hooks/use-aircraft-whereabouts.ts"
  - "hooks/use-airline-code.ts"
  - "hooks/use-airlines.ts"
  - "hooks/use-airport-delays.ts"
  - "hooks/use-gate-changes.ts"
  - "lib/utils/seed-derived-leg.ts"
  - "lib/enrichment/**"
---

# Online lookups: the gateway Worker, the one door, flights, gates, airlines, fleets

**Data Sources:**
- **Aircraft Database** (IndexedDB `referenceDb.aircraftDatabase`): there is **no** bulk CDN download. The table is populated on demand from FR24 search results, custom user entries, and the shared MongoDB enriched pool synced via `/api/sync/aircraft-reference` (per-user cursor)
- **Airport Database**: Loaded from `public/airports.min.json` into IndexedDB; brought up to date with OurAirports by `scripts/update-airports.mjs` (then bump `AIRPORT_DATA_VERSION`)
- **ICAO DOC 8643 Aircraft Types**: Loaded from `public/aircraft-types.json` with memory + IndexedDB two-level caching
- **FR24 APIs** (live), all through ONE Cloudflare Worker — the FR24 gateway
  (`cloudflare-worker/worker.js`, README there). Calling FR24 directly from Node or
  Edge is 403'd by its Cloudflare challenge; through the Worker it depends on
  who calls the Worker (below). It
  answers in the APP's shapes (`lib/fr24/types.ts`), and every lookup the app
  depends on is a CHAIN, because FR24 changes what it challenges without
  notice — `traffic-stats`, the airport source for months, stopped answering:

  | Worker route | Chain |
  |---|---|
  | `/airport` | `airport.json` + `traffic-stats` → the airport's page (all three carry the timezone) + search (position only) |
  | `/aircraft` | search → the registration's flight history → live feed |
  | `/aircraft/flights`, `/flight` | `common/v1/flight/list.json` by registration / flight number → the same list off its page (another host; the first page only) |
  | `/airport/details`, `/airport/schedule` | `airport.json` plugins (runways, weather, boards) |
  | `/airport/delays` | `airport.json` details — the last hours' arrivals and departures: average delay, how many, cancelled |
  | `/airlines`, `/airline/fleet`, `/airline/timetable` | the data their pages carry (`pageData`) |
  | `/search`, `/live`, `/flight/details` | search grouped by kind, the live feed, one live flight |

  `GET /probe` on the deployed Worker reports which upstreams answer from
  Cloudflare today — run it before concluding a lookup is broken in the app;
  `explore=1` adds sources no route reads yet and the SHAPE of what each
  answers (and of what the in-use normalizers drop), for deciding what to add;
  `page=/data/…&at=a.b` and `source=details&code=` show one of them.
  **FR24 scores whoever CALLS the Worker, not the Worker.** For a Worker's
  subrequest Cloudflare carries the original caller's bot signals through,
  so the same Worker, headers and endpoints pass from a pilot's browser and
  from Vercel's EDGE runtime and are challenged from the NODE runtime
  (measured 29 Oct 2026: every Edge call passed, every Node call failed,
  same region). That is why every app route that calls the Worker must run
  on Edge — the old airport search route was moved to Node on 2 Jun 2026 to
  read MongoDB and stopped finding airports. A NODE route that needs a lookup
  (the aircraft enrichment on submit and the daily cron) HANDS IT to the Edge
  door with `lookupFromEdge` (`lib/lookup/handoff.ts`): on the user's own
  deployment with their cookies (which is what gets a preview's call past
  Vercel's deployment protection), or on the production domain for the cron,
  with `x-lookup-secret`. Enrichment has THREE outcomes (`found` /
  `not_found` / `unavailable`) and only `not_found` costs a retry: counting
  a challenged lookup as "unknown aircraft" is what marked submissions
  `failed` while every Node lookup was challenged. A `/probe` run from a server
  measures that server, not the app — which is why `/api/lookup-test/probe`
  exists (EDGE, no sign-in, previews only by default): it is the one place the
  probe measures the caller the app actually is. Run 30 Oct 2026 from `iad1`,
  every in-use source answered; of the candidates, an airline's FLEET page
  (`/data/airlines/<iata>-<icao>/fleet`, HTML, ~63 Scoot registrations), the
  live feed by airline, flight playback (the track and photos), the second
  search host (`common/v1/search.json`), airport disruptions and airline logos
  answer; the live click handler carries gate/terminal/baggage, which the
  flight history does not; `/api/v1/airlines/<icao>/fleet` exists but answers
  401 (an FR24 account — not to be worked round). The keyed official API
  (`fr24api.flightradar24.com`) is the route that does not depend on how
  FR24 scores a caller; do not work
  round the challenge (impersonated clients, FR24's web gRPC headers). The
  Worker's secret binding is `PROXY_SECRET` — the dashboard one was
  `" PROXY_SECRET"` with a leading space, so the secret was never enforced.
  Keep it a SECRET (encrypted), not a plain-text variable: `wrangler deploy`
  replaces the Worker's configuration with `wrangler.toml`'s, and a deploy
  without `keep_vars = true` (now set) deleted the plain-text one on 29 Oct
  2026 and left the Worker open — after a deploy, `/probe` without the header
  must answer 401.
  404 means a source answered and has no such thing (manual entry); 502 means
  every source failed (try later) — callers must not treat them alike. Every
  hop reads that envelope through ONE function, `readEnvelope`
  (`lib/fr24/envelope.ts`) — the Worker client, the Node → Edge hand-off and
  the browser each parsed it by hand, and the browser read an answer that was
  not the envelope (a deploy's HTML 404, a sign-in page) as "not found". It is
  502. The door lets the browser keep an answer for a minute, except the ones
  that move by the minute (`LIVE_ROUTES`: gates, whereabouts, boards, airport
  details, the live feed) — kept, the duty band's refresh read the same gate
  back from the HTTP cache. The shared pool answers a MongoDB failure 503,
  which `lookup.pool*` turns into `null` ("not asked"), not `{}` ("nobody has
  it"). The
  Worker's legacy passthroughs (`/v1/search/web/find`,
  `/airports/traffic-stats/`) stay so the app and the Worker can deploy in
  either order. Server code calls it through `callFr24Worker`
  (`lib/fr24/worker-client.ts`, reads `FR24_PROXY_URL`/`FR24_PROXY_SECRET`);
  the PWA through `/api/lookup/[...path]` (EDGE; `lib/lookup/client.ts`),
  which never exposes `/raw` or `/probe`. **The door is the app's ONE online
  lookup surface**: it passes the Worker's normalized routes through and
  COMPOSES the ones the app needs from several of them
  (`lib/lookup/composite.ts` — `aircraft/candidates`, `airport/candidates`),
  in one envelope, behind one sign-in rule; the shared MongoDB pool is the two
  Node routes beside it, `/api/lookup/pool/{aircraft,airport}` (a static
  segment routes before the catch-all; not behind the sign-in rule, because it
  spends no lookup quota). `/api/search/*`, the per-kind routes all of this
  grew out of, is GONE — nothing fetches a lookup URL by hand, every caller
  goes through `lookup.*`, and a new route is a key in `LookupRoutes`
  (`lib/lookup/types.ts`). The door admits server code with
  `x-lookup-secret` and a browser only with a session the Node
  `/api/auth/session` confirms (Edge cannot read MongoDB, so it forwards the
  cookies there; a failed check is a 503, not a sign-out). The path does not
  name the source, on purpose
- **Server Enrichment DB** (MongoDB): User-submitted aircraft/airports enriched and shared across users

**A lookup is waited for 10 seconds in all, 3 once the app knows it is offline**
(`lookupPatience`, `lib/lookup/patience.ts`, 27 Dec 2026): each step had its own
timeout, and with a server that never answered an airport's fields came up after
half a minute. Then "Couldn't be looked up", never "Not found online"
(`findAirportOnline`'s `asked`). A timezone that cannot be asked for is the
nearest airport's on the device (`zoneAt`, `nearestZone`: the right offset for 98
in 100 of the bundled ones, left out one at a time), where it was kept as UTC.
What the pilot is watching (signing in, a passkey, the account) goes through
`askServer` (`lib/utils/ask-server.ts`): 20 seconds, then words.

The add-airport form also LISTS what a partial code could be
(the door's `airport/candidates`, EDGE, `airportCandidates` — the codes read
off the search hit's label, name matched when the text is no code); choosing
one looks it up in full like a typed code.

**Smart seeding — what a flight number, a date and an airline already say**
(30 Oct 2026; every source measured from Edge through `/api/lookup-test`):

| | Source | Rule |
|---|---|---|
| a flight from its number + date (`flight/suggest`, `lib/lookup/flight-suggest.ts`) | the number's list (`/flight`): a week ahead SCHEDULED, a week back flown; the registration appears only as the flight goes (27 Dec 2026: TR698 three minutes past its STD had none) | `basis: "scheduled"` is that UTC date's row; past the list, `"usual"` moves the nearest day's times onto the date and NEVER carries its registration |
| filling the form (`lib/utils/flight-seed.ts` `lookupPatch`, `useFlightLookup`) | — | asked ONLY on the form's Lookup button (or Enter in Flight #) — it used to ask by itself once the number settled, a lookup per pause while typing. An answer is applied only while the form still holds the number and date it was asked for (`sameFlightNumber`) — one landing after the pilot moved on is dropped, and the status line hides once either changes. Writes BLANK fields and whatever the PREVIOUS lookup wrote that the pilot has not touched since (`ownedAfter`), so 288 then 289 moves the route and times with the number and clears 288's aeroplane; anything the pilot entered is kept, and "Replace" writes over it. Replace is offered only where the pilot's OWN non-blank value differs — a blank is filled, and a value that merely completes theirs (the IATA of their ICAO, the type of their registration) is filled too; "9VTNF" and "wsss" are not differences. It is read off the form AS IT STANDS (`lookupDiffers`), not stored when the answer came, so it follows edits; the line names the rows ("Kept yours: Aircraft, To") under the summary, never beside it A `usual` answer fills route and times (the pilot asked; the status line says "Usual times (6 Nov)") but never the aeroplane; never OOOI, never a simulator, signed or locked entry. The status line wraps between its parts (`whitespace-nowrap` per part), never inside a registration |
| gates (`flight/gates`, `useDutyLookups`) | the flight's OWN RECORD first, at every airport (`lib/lookup/flightview.ts`, below); then the tracked flight's `info`, else the departures board at the origin and the arrivals board at the destination, from an hour before | NOT in the flight form (it is for logging): drawn on the dashboard's sector chain, under each stop, asked ONLY while the page is on screen and the duty within 18h of now (no SWR key otherwise, so coming back asks about the duty as it now stands — deduplicated to 5 min — instead of showing a stale "nothing yet"), every 15 min while it stays up, with a refresh. The ANSWER is not stored, but every published gate the deck sees is kept per leg end (`ooo:gates-seen:v1`, `gate-changes.ts`, 120 days, the newest 1000) and stands in wherever the lookups leave an end blank — offline in the air, or a flown duty the sources no longer answer for (`describeDuty`'s `seen`; the owner, 22 Dec 2026: the gate went when offline in the air, and old flights' gates were gone). The duty's legs end at the first 8h on the ground (`dutyFlights` — 18h can reach the next duty's first sector). A gate missing at one end of a SHORT TURN is taken from the other side of it (`acrossTurns`; the owner, Nov 2026: "if 698 goes into 699 and 699 is B14 we can safely assume that 698 will go into B14"): the arrival of a leg whose next leg leaves the same airport within `SAME_STAND_TURN_MIN` (180) on the same or an unnamed aeroplane takes that departure's gate, and the other way round — drawn as a DASHED "expected" chip and said in the card ("Expected · TR699 leaves from it"), never over a published gate. Where the record has none, the gates come from the airport's departures / arrivals board (B14 at VTCC was its departures board). The aeroplane NIGHT-STOPS when its next flight leaves `NIGHT_STOP_GAP_MIN` (6h) or more after our last leg arrives (`nightStopAfter`, off the registration's list, else the record's onward): the last line says "Night stop · Next TR290 · …". It was Changi's terminal "0", until that record went |
| a fleet (`airline/fleet`, `AirlineFleetSection`, the add-aircraft form's **By fleet** mode) | the airline's fleet page, by type | By registration is the default; By fleet asks for the pilot's airline when it opens, and otherwise only on Find / Enter — never per keystroke. Add writes a whole type in one `bulkPut` (`addFleetAircraftToDatabase`); a registration already held is left as it is |
| a route's flights (`airline/timetable`, `flightsInside`) | the airline's routes page asked with `from=` and `to=` | Add to Roster's **Find Flights**: every flight number on the route and the instant each leaves, about a week ahead (UTC; the page's own day key is not read) |
| how late an airport is running (`airport/delays`, `useAirportDelays`, `DelayFigures`) | the airport's details | "Late · Arr 14m Dep 45m" on the Flight Deck's airport card (while the duty is within 18h) and the Airports page (Now); amber from 30 minutes or one in ten cancelled; nothing where nothing has moved lately. The source measures to the take-off and the landing, so it is brought back to the stand (`lateAtStand`: Changi's "Dep 41m" is 26) |
| where the aeroplane is (`aircraft/whereabouts`, `lib/lookup/aircraft-whereabouts.ts`) | the registration's list: the last flight it DEPARTS on before `at` (our departure, or now) — landed / airborne / not yet left — and the one after; the inbound's ARRIVAL gate from the live flight, else the arrivals board | the Flight Deck's line for the next aeroplane the pilot TAKES OVER (`inboundLeg`, `legLine`), and the aircraft panel's **Now** section (on a tap); "9V-NCA · TR289 from DPS · Gate D41 · STD 00:10Z · Landed 03:00Z · 30m ago" (the gate alone — no terminal anywhere on the Flight Deck, the owner: "gate number is good enough") — the inbound FLIGHT first, its gate and STD beside it (a gate apart from its flight meant little, the owner); the inbound's arrival gate is said only while the leg's OWN departure gate is not yet published (it is drawn under the stop; saying it twice was the owner's report); no belt; never stored; counted from OUR flight where the list has it (`before=TR288` / `after=TR289`; by the clock alone a leg three hours late was "next" after itself), else a departure within 20 min of `at` is ours pushing back; a cancelled flight moves no aeroplane |
| the missing sector (`seedDerivedLeg`, `seedFromNextFlight`) | what the aeroplane flies after the leg a Next Leg / Return was made from (`aircraft/whereabouts` at that leg's arrival) | fills the new leg's blanks — number, far end, scheduled times — only when that flight leaves from this leg's departure airport; may move the DERIVED leg's date a day on (an overnight return), only while it records no times |
| the pilot's airline (`useAirlineCode`: Settings › Logging › Airline, `logging_airline`, else the SELF card's company through the airline list) | the airline list (`lib/airlines/airlines.ts`, `public/airlines.min.json`, ships with the app) | an EMPTY Flight # starts with it on focus (`DraftInput`'s `prefill`, committed only once something is typed — clearing it leaves the field empty; not on a simulator). A LETTER typed first replaces it and a digit is added to it (`afterPrefill`), so typing "TR288" out of habit or pasting it is not "TRTR288"; Lookup prefixes a digits-only number (`withAirlinePrefix`); By fleet starts with it. A crew card's company field lists airlines as it is typed and a pick writes the standard name |
| gates from the dashboard | the flight page's This / Next Duty tile | gates under each stop and the inbound line; the tile opens each leg's Gates, the Inbound and Open Flight on the SAME cache (`lookup:duty:` key), so either refreshes both |
| the import cross-check (`aircraft-cross-check.ts`) | `flight/suggest` per touched flight, a week back to a day ahead, ≤ 24, nearest today first | a flight logged on another aeroplane than that day's SCHEDULED one gets an `aircraft_mismatch` NOTE (`aircraft-check:<flight>`, once; resolves itself when they agree) — never a change |

**The airline list SHIPS WITH THE APP, the online one laid over it** (25 Dec
2026): `public/airlines.min.json`, 1,713 airlines off Wikidata (CC0), written by
`scripts/update-airlines.mjs` (then bump `AIRLINES_VERSION`). It was read live
alone, and the source's list went away unsaid (`_json/airlines.php`,
`airports.php`: 404), taking with it the designator tracked times are asked by.
The new list (2,245, `lookup.airlines`) is asked once a month in the background
and kept on the device (`ooo:airlines:v1`): `mergeAirlines` gives an IATA code to
the one airline flying under it NOW (MY is AirBorneo, not MASwings) and adds
those the bundle lacks (Air Peace, FlyArystan); offline, the bundle stands.

**The source's pages carry their data as JSON** (`pageData`, `readPage`): one
`data-page` attribute holding `{component, props}`. The pages were rebuilt in Dec
2026 and the parsers that read their markup found nothing, which is what broke
By Fleet. Nothing reads markup now. A page without the attribute is a 502 ("the
page carries no data") and a FAIL line in `/probe`, never "no such airline". An
airline's pages are found by its ICAO designator; `airlineCodes` sends both, so
the 5MB list page is read only for a code the app does not know. Serial numbers,
ages, runways used and hourly movements are for its subscribers: not read.

The flight number's list, the boards and the per-airport timetable all reach
only a few days ahead: a date further out gets usual times, not a schedule.

**The flight's own record answers at every airport** (`lib/lookup/flightview.ts`,
Dec 2026). It replaced Changi's flight enquiry (`icargo.net`), which stopped
answering ("Invalid path") — the owner: "the objective is to replace AND
improve on what we have existing with icargo", by its data API rather than
scraping where there is one. A flight-status service's JSON API:
`GET /v2/flight/<airline>/<number>?departureDate=<LOCAL date at the
origin>[&departureAirport=SIN]`, no session — but it answers only what its own
flight page asks with that page's headers (`FLIGHTVIEW_HEADERS`; a bare
request is 403), which the owner cleared in Dec 2026.

| | |
|---|---|
| reach | ten days back (measured), weeks ahead on the schedule; gates appear on the day |
| gives | status; gate, terminal at EACH end and the belt; scheduled and estimated; ONE actual per end, the latest (OUT, then OFF in its place; ON, then "IN"); the type ("32N" → A20N, `normalizeAircraftType`); and `previousFlight` — the aeroplane's INBOUND, at any airport (TR288's TR135 from XIY; TR289's TR288) |
| its offset | "-00:00" (or no date-time at an end) on a flight it holds only the schedule of — a return leg, any flight days ahead — with LOCAL digits: "not known", never UTC (TR537's 0905 at Ho Chi Minh City was 0905Z, seven hours out). The caller's offset (`KnownOffsets`: the list's zone, the logbook's `tz=`), else worked out from the other end and the block |
| its times | against the status page's four recorded times (14–15 Dec 2026): OFF and ON to the minute; once airborne its departure is the OFF alone; its arrival "at gate" time is the IN at CGK, BKK and HKG and the LANDING at DPS, DAD and MNL (26 Dec 2026) — so `flightViewTimes` writes OUT / IN as ESTIMATES (`derived`: the OFF less `TAXI_OUT_MIN`, the ON and `TAXI_IN_MIN`, `taxi.ts`), OFF / ON as recorded |
| lacks | the registration, the stand, the onward flight |
| the onward | WORKED OUT (`onwardFlight` in `composite.ts`): the departure from our arrival airport whose record names OURS — number, origin and local date — as its inbound (`isOnwardOf`). Asked of the return an outbound pairs with (TR288 → TR289, on the day it lands and the next); with `onward=1` (the client sends it for the duty's LAST leg only) also of the airline's departures there 20 min – 6 h after we arrive, off the departures board, at most 6 |
| BEFORE anything names them (`lib/lookup/gate-turn.ts`, 27 Dec 2026) | the record names an inbound, and the registration's list the next flight, only once that flight is GOING: ninety minutes after TR537 parked, neither knew who had 9V-NCE. The GATE does, about six hours ahead: `nextFromGate` (the departure next off the gate ours arrives at) and `lastIntoGate` (the last arrival onto our departure gate). Against a day of Changi's boards and the registrations flown: 165 right of 174 going on (Scoot 26 of 28), 178 of 186 coming in. So it is EXPECTED: "Next off D32 TR698 · crew 0435Z", "Expected, next off D32". Nothing where another aeroplane is on the gate between, or the next off it is another airline's or type; still in the air, not on a turn under 30 minutes. At an outstation the paired return leaving on a turn's time, its record naming nobody, is expected as well ("Next TR135", "Expected, the return"): a layover's aeroplane goes home with another crew. `FlightGates.onwardExpected` / `inboundByGate` (`onward=1` / `inbound=1`) |
| the aeroplane at OUR gate | names the leg's where nothing else does ("9V-NCH · expected", "TR249 is at C17"); where it is ANOTHER than the one named, the card's Aircraft row says so, unlit ("TR249 at C17 is 9V-NCH"): the first sign of a change, but one in twenty is wrong |
| the way home from a LAYOVER (`pairedInbound`, 29 Dec 2026, TR135 out of Xi'an) | the crew wait all day for an aeroplane nothing names until it has left Singapore. The outbound theirs pairs with (`outboundOf`: TR134, landing there on a turn's time before) is asked for its own gates: on time or late hours before it goes, on the aeroplane parked at ITS gate (TR289 onto D35: 9V-TNH). `inboundByGate` with `gate` "": "Expected, the outbound", "9V-TNH · expected"; late, it moves our OUT as any inbound does. The brief says the same (`useComingAircraft`), not "Not assigned yet" |
| where it IS (`standingOf`, `aircraft-whereabouts.ts`) | the last flight on the list is not always the one that brings it: 9V-TNC down at Subang read "On the ground · landed 0506Z" to a crew at Changi, and the day before TR134 9V-NCH's engines were "off about 29:46" with a day's sectors still to fly. `away`: "At WMSA, landed 0506Z". `maybe`: here, with four hours or more before ours (`ROUND_TRIP_MS`, KUL and back) and not on our gate — "may fly again before yours", nothing on the tile, no engines-off time and no warm-up remark. `ours`: the rest. The flight coming onto our gate takes the place of the last on the list where it is the same aeroplane (`withGateInbound`) |
| used by | `flight/gates`: asked ALONGSIDE the trackers for every leg — its gate, terminal and belt win, and its times lead `FlightGates.times` (`source: "airport"`); `inboundFlight` / `onwardFlight` / `onwardDeparture`; and the typecode where the list had none. When the trackers' list FAILS or lists no such flight that day, the record answers by itself (`recordOnlyGates`, keyed on the scheduled OUT the client sends). `flight/times`: within its reach, between the status page and the tracking page, merged so a recorded time still beats an estimate |
| refused | asked directly from the door, and through the gateway Worker's `/flight/view` on a refusal (as Vercel's servers were refused the tracking page); the Worker builds the URL from validated parts and passes nothing else through |
| fails | an answer that is not the record REJECTS — never read as "no flight"; `flight/gates` then answers from the trackers as before |

Lost with Changi's enquiry: the STAND (the leg card's "Stand 512" row is
gone), the registration ahead of the trackers (`flight/suggest` no longer has
it), and its "terminal 0" night stop (now worked out from the onward's
departure). Server-side only (no CORS for another origin); a live check from
this container runs the real composite with `NODE_USE_ENV_PROXY=1` (Node's
fetch ignores the proxy otherwise), where the FR24 list is challenged — which
exercises the record-only answer.

## Things to avoid

- Do not move the lookup door (`/api/lookup`, `/api/lookup-test`) off the Edge runtime because the build calls it deprecated — the live flight source refuses the same calls from Node. When Edge goes, the door needs another home first
- Do not ask the flight record without the departure's LOCAL date and, where known, its origin — a number flying two legs that day answers a list, and the UTC date of a red-eye is the wrong day. And do not write its OUT / IN as recorded: its arrival "at gate" time is the landing where an airport has no gate times (`flightViewTimes` marks both `derived`)
- Do not read the last flight on an aeroplane's list as the one that brings it to us, or its engines as off since, without `standingOf`: the list holds a flight only once it is going
- Do not say as KNOWN a flight is our onward but where a record names OURS (number, origin, local date) as its inbound (`isOnwardOf`) or the aeroplane's own list has it; off the gate, or the paired return, it is expected and says so (`onwardExpected`), and never against an aeroplane something else names (`atGate` is said, not lit). Do not scan the departures board for it on every leg: only the duty's last leg asks `onward=1`
- Do not let the flight record's Worker route become a passthrough — `/flight/view` builds its one URL from a validated number, date and origin
- Do not take the flight-tracking page's gate times as recorded — its OUT is the take-off less 30 minutes and its "actual" gate departure the take-off copied; they are written only as ESTIMATES (`derived`, `trackedTimes.estimated`), and a recorded time from the status page always beats them (`mergeFlightTimes`). And do not ask its history permalinks: they answer a script challenge
- Do not call FR24 from the app except through the gateway Worker (`callFr24Worker` from an Edge route, `lookupFromEdge` from a Node one, `lib/lookup/client.ts` in the browser), and do not let an airport with a BLANK timezone reach the client — the Worker's position-only tiers return `""`, `lookupAirportOnline` / `deriveTimezone` derive the zone from the coordinates, and the client would otherwise store it as UTC. And run every route that calls the Worker on the EDGE runtime: FR24 scores the Worker's caller, and challenges the Node runtime's calls on every endpoint. A route that needs MongoDB keeps that in a separate Node route, as the shared pool (`/api/lookup/pool/*`) does. And do not add an online-lookup route outside `/api/lookup`, or fetch one by hand: a Worker route goes in `LOOKUP_ROUTES` and `LookupRoutes`, one that combines several in `lib/lookup/composite.ts`, and every caller uses `lookup.*` Never hand the Worker's secret to a browser, never expose its `/raw` (an FR24 passthrough) through the app, and expose `/probe` only through `/api/lookup-test` — which stays off in production unless `LOOKUP_TEST_ROUTE=1` is set there on purpose. Both doors answer through `lib/lookup/door.ts`; do not give the test door routing of its own
- Do not read a source's "actual" departure as an OUT, or its landing as an IN — `liveTimes` says which each is; and do not offer NOW, "not going?" or a delay on a flight a source has seen go
- Do not say a flight is cancelled on one source where another has it going (`saysCancelled`), and never record it unasked
- Do not read "-00:00" on the flight record as UTC, and do not take a live schedule over the logbook's unasked (`retimedTo` offers it)
- Do not ask an online lookup per keystroke or by itself on a form — a flight is looked up on the Lookup button (or Enter), a fleet on opening By fleet or on Find. And do not put Gates or Inbound back in the flight form: the form is for logging; they live on the dashboard's duty band and its panel (`useDutyLookups`, one cache). A lookup over an earlier one replaces what the EARLIER LOOKUP wrote (`lookupPatch`'s `previous`), never what the pilot entered — that is "Replace"
- Do not compare two flights' types as the lists spell them — `normalizeAircraftType`: a day ahead one says "32N", another "A20N"
- Do not read an airline off the online list alone — the bundled one is the base, the online one laid over it (`mergeAirlines`)
- Do not read the source's page MARKUP — `pageData`; and do not let a page that lost its data answer 404
- Do not list a route's flights by the timetable's day key — by the instant beside it: 0650 at Changi is the UTC day before
- Do not show an average delay without saying which way, or where nothing has moved — "0m" there is not on time
