---
paths:
  - "lib/briefing/**"
  - "lib/utils/pdf-reader.ts"
  - "hooks/data/use-briefings.ts"
---

# The company's briefing PDF: reading it, NOTAMs, what matters, what is shut

## Briefing Packages — the company's OFP + NOTAM PDF (`lib/briefing/`, Nov 2026)

The owner prepared every flight in a notes app from two company PDFs ("I can
do away with my notes taking app and prepare with my PWA"). The package is ONE
PDF per sector: a running header, then sections each opened by a title line —
Important files, **OFP** (printed twice; the first copy is read),
**OPTIFLIGHT BRIEFING**, Additional Info, **Airport WX List**, **NOTAM**,
**INTAM**, ABD File, Additional Docs — then charts (pictures, no text, ignored).

| | Rule |
|---|---|
| text | `pdfToPages` (`pdf-lines.ts`, the worker-free `unpdf`, on the device, offline): each page as LINES, the gaps as spaces by the page's own character width, so the monospaced OFP keeps its columns |
| weather | NOT kept: the WX list is read for its airports and their roles only (`stations`, `stationsOf` — version 1 called them `weather` and kept the printed METAR / TAF). The page asks LIVE weather for them (`useBriefingWeather` → `useAirportWeather`), newer than any the PDF printed (the owner) |
| NOTAM / INTAM text | REFLOWED for reading (`notam-text.ts`; the owner: "many unnecessary newlines"): a line joins the next unless the next starts an item ("- ", "A)", "II)", "2.1", "1.THE"), a label ("NR:", "RMK:") or a rule, or this one ends a thought (":" / ";", a "." short of the print width, a short line on its own = a heading); a lone number numbers the line after it. The bulletin also wraps text already wrapped a little wider, leaving a full line's last word alone ("… TWY W/TWY" / "V5" / "AND TWY …"): such a remnant ends nothing (`isRemnant`). The TITLE is the writer's first PARAGRAPH, never the printer's first line (the owner, Dec 2026: a sentence ran from the title into the body with a gap in it, and collapsed it did not say CLSD) — a long one's first sentence. The body skips the title and the HEADER alone (`headerLength`: the number line, the aerodrome and VALIDITY under it) — `notamBody`, empty when the title is all of it, and then the row does not expand. "DVOR/DME VKB … U/S" and "TAKE-OFF." were once taken for an aerodrome's line and dropped. Facilities with their designators (RWY 02R/20L, RWY34L, TWY N2, TWY W, ACFT STAND 604, ILS) are bold, what closes them (CLSD, U/S, NOT AVBL, WITHDRAWN…) bold in the caution colour (`highlightSpans`), in the collapsed title too |
| the plan | a REVISED package holds a whole package PER PLAN, oldest first, under a cover carrying the newest OFP (TR125, 23 Dec 26: the fuel was plan 2's, the NOTAMs, the INTAMs and "OFP 1" plan 1's). `splitSections` marks each section's plan (the page header's `OFP:n`, else its own `PLAN n`, else its neighbour's) and `latestOf` answers a section from the newest; OptiClimb only when it is that plan's own |
| a revision | the owner, 23 Dec 26, TR124 OFP 3 → 4: "the PWA does not seem to register changes … so i naturally assumed that everything did not change. that includes an aircraft change". The import compares the new plan with the one HELD for the flight (`reviseBriefing`, `revision.ts`): against that older plan as the new PDF itself prints it (`plansOf`, `parseBriefing(pages, plan)`) — both read by one parser, so a copy an earlier build mis-read cannot hide a change — and against the stored copy only when the PDF no longer holds it. Compared (`revisionChanges`): aeroplane, schedule, route, runways, SID / STAR, levels and steps, INIT A / B figures, weights, RTOW and flaps, alternates, NOTAMs (new, gone, and the same words on new dates), INTAMs. Kept IN the brief (`Briefing.revision`: the plan and aeroplane before, the changes), so every device says it; the same plan read again keeps it; `prepBriefing` drops it. An OLDER plan than the one held is not taken. The page leads with **Revised · OFP 3 → OFP 4** → **What Changed** (`RevisionSection`; the row amber when the aeroplane changed), which a tablet opens on; the toast always names the OFP now held (`importMessage` / `importsMessage`) |
| parse | `parseBriefing` (`parse.ts`, pure): sections by title (`splitSections`), every figure by a LABELLED regex with `\s+` between words (the spacing differs between prints — "STAR: WBGG/25  MOXUN1A"), never by position; the ATC ROUTE joined over the lines it wraps onto (`readRoute` — TR552's "… L637 ANBOV" / "ANBOV5E VVTS/07L": read as one line it gave no departure or arrival, and the import refused the package); the cruise levels as a PROFILE (`readLevels`: "CSX/246/IDAXI/311/…" — `route.levels`, the first of them `cruiseFl`, INIT A's CRZ FL; the F-PLN route card lists them), else the filed level (`F320`, China's `S0750` metres); the nav log as two-line records read from both ends of the line, a navaid's frequency after its name allowed (every VOR and NDB was missing — the test sums the legs against GND MILES on all four packages); NOTAMs by `====` section banners, a location line over a dashed rule, `++++ CAT ++++`, items `ID VALID: dd-MON-yy hhmm - to\|PERM\|UFN`, schedules folded (multi-line, DAILY, spaced dashes), F)/G) limits on ONE line |
| the journal | `journalOf` (`journal.ts`) — the owner's card: INIT A (ALTN, TO, FLT NBR, TIME ZONE from "UTC VAR", DIST, CRZ FL, CRZ TEMP = the mean OAT at cruise, TROPO = the lowest TROP), INIT B (TAXI, TRIP, RTE RSV, ALTN, FINAL, MDF = alternate + ALTN HOLD, BLOCK, ZFW/TOW/LW against their max, AVG WIND), OFF/ON = the schedule, OPTI CLB. Tested against the owner's own card: TR439 matches it exactly; on TR438 the owner had copied two rows one line out (MDF 3159 confirms the OFP's) |
| ids | DERIVED (`ids.ts`): a briefing `brief:<flight digits>:<UTC date of ETD>:<dep>` — the flight form finds it without a link, and the date is the one a flight is keyed on; a NOTAM `notam:<key>`; a note `note:route:WSSS-WBGG` / `note:airport:WBGG`. Written as UPDATE patches from base 0 when not held (the settings record's pattern), and recreatable on the server, so two devices importing one PDF merge |
| the aeroplane | the OFP's registration and type are the flight's AIRCRAFT IN USE (the owner, Nov 2026: a briefing uploaded and the Flight Deck still read "Aircraft TBA"). They FILL A BLANK, at the import (`applyBriefingAircraft`, `apply-aircraft.ts`) and at each launch for the briefings ±3 days (`applyRecentBriefingAircraft` — a roster imported after the PDF, a briefing from another device), through `updateFlight` (`briefingAircraftPatch`, tested): spelled and typed as the aircraft database has it, else `icaoTypeOfOfp` ("A320-271N" → A20N). An aeroplane the flight ALREADY names is never replaced unasked, whoever put it there (the owner, 23 Dec 26: 9V-NCA chosen in the form went back to a held OFP's 9V-NCH at every launch, on every device, and the Flight Deck went on asking after 9V-NCH — "it is important to not silently change info"): the import ASKS, once for all its flights ("Change Aircraft in Logbook?" — `aircraftQuestion`, `confirmAircraftChanges`), flown or not; a signed or locked one is never asked about. Until the leg is on blocks a difference is SAID: on the Flight Deck the leg's aeroplane reads "9V-NCH · OFP 4 9V-NCA" in amber (`legAircraft`'s `other`, `otherAircraft` — the OFP, else a live source's "Live 9V-…"), the tile's edge and dot amber; in the card, where Open would cut that line, it is an Aircraft row ("OFP 4 names 9V-NCA"); in the flight form a line under Aircraft with Use (`OfpAircraftNote`). The Flight Deck reads the leg's briefing directly too (`FlightBrief.planned`, after the logbook's own and the live sources). A flight finds its briefing by `flightBriefingId` — the SCHEDULED OUT's date, as the OFP dates it, so a red-eye's actual OUT past midnight still finds it |
| collections | `briefings` (one per sector, replaced whole by a newer OFP, ~65KB), `notams` (the register), `briefingNotes` (route and airport notes) — synced, Dexie version 6 |

**The NOTAM register** (`notams.ts`; the owner: flagged ones "remain" through
a new PDF, "if there's an update of validity or period while info remains the
same, it continues to be checked"; the rest "stowed away"; new ones
"highlighted"; an airport flown TO may be another flight's ALTERNATE):

| | Rule |
|---|---|
| identity | `notamKey` = the location + a hash of its WORDS without the NOTAM number, the VALIDITY line or the schedule — a re-issue under a new number or new dates is the SAME NOTAM, so its flag holds |
| import | `registerChanges` creates what was never seen and patches only number, dates, schedule, limits and (daily) last-seen on what was; it NEVER writes the flag; a record a week past its validity is purged (`purge`) — judged by the dates the import LEAVES it with, and never one the bulletin carries (Dec 2026: a NOTAM re-issued in the same words after its last issue had lapsed a week was patched, then purged in the same import, and read NEW with a bookmark that did nothing). An OLDER bulletin (issued more than a day before the NOTAM was last seen — an old PDF read again) changes no number, date or schedule (`issued`) |
| read already | on a brief another flight is only PREPARED from, a NOTAM that brief itself brought is not NEW: it was read for the flight it was for (`readByMs`) |
| flown | three hours after blocks a brief has no Weather answer (`FlightAnswers.over`): the live reports are not that flight's |
| another number | a brief is dated and keyed by the OFP's number, so a logbook leg under another (TR533 for TR553, the owner's video, 26 Dec 2026: saved, and nowhere to be seen) found none. `getFlightBriefing` falls back to the LEG (`leg-brief.ts`: same ends, STD within 3 hours, and only where no flight answers to it by number); the import asks "TR533 or TR553?" (`confirmNumberChanges`; a signature named, a locked flight never asked), and until settled the page says "The OFP is TR553, not TR533 · Use TR553" (`OfpNumberNote`, `components/ofp-note.tsx`). Every reader goes through it: `useBriefing`, `useBriefingsByIds` (a map by the id ASKED for) |
| flag | `setNotamFlag(notam, flagged, briefingId)` WRITES the record, held or not (`upsertDerived` from `registerRecordOf`) and brings a binned one back — it was an update only, and a NOTAM on a briefing with no register record could not be flagged (the owner, Dec 2026: "some new notams cannot be flagged, while some can") |
| status | per briefing (`statusOf`): flagged, else NEW (not in the register, or first seen with THIS briefing), else seen. The page shows flagged and new in full (new with an accent stripe), folds "N seen before" per location, and a Flagged tab |

**The brief ANSWERS FOUR QUESTIONS** (`components/briefing/answers.tsx`, Dec
2026; the owner: "I still find brief hard to digest. I do not just want a
parser only. I want the brief to answer important questions"): Aircraft,
Weather, NOTAMs, Fuel. `useFlightAnswers` works them out once, and the BRIEF
page says them (below):

| | Answers | Rule |
|---|---|---|
| Aircraft (`aeroplane.ts`) | which one, is it here, how long will its engines have been off at our STD (what the FCOM's warm-up turns on), its defects | our own sector before it on the same tail (its IN, a held tracked one included), else `aircraft/whereabouts`, asked from a day before STD until off blocks. "About" off a landing, exact off our own IN. What the manual asks for then is said under it and edited there (`warm-up.ts`, Settings › Company Rules); a note per TYPE (`note:aircraft:A21N`, shown where one was written) and DEFECTS per registration (`note:aircraft:9V-NCA`, dated, "verify against the tech log"). The logbook's aeroplane is the one asked about; an OFP naming another is said. A flight with no brief has the row too |
| Weather (`flight-wx.ts`, `sigmet.ts`) | what is forecast over the flight's time at the destination, departure, each alternate (against its minima) and en route (diverts), the reports a tap under each; the package's SIGMETs in force that the TRACK meets (`routeSigmets`, below), or over a FIR of the route where it draws no area | a TAF that does not reach that time is "does not cover", NEVER "nothing significant". Wind or gusts from 25kt are a concern as well. The app has no live SIGMETs: they are said to be the package's |
| NOTAMs (`significant.ts`) | the handful that matter, by where they bear, over the whole bulletin | WHERE × WHEN (validity and schedule against the flight's time there) × WHAT: stop — the aerodrome or the PLANNED runway closed, the planned SID / STAR out; caution — any of those that begins after the flight is due there or ends before it, with its hour ("Runway 18L/36R closes 1900Z · planned", `partly`), ONE runway left open (`useRunwayLists`), a NOTAM over a FIR of the route that names one of its AIRWAYS (Bangkok's other frequency on B346), the planned runway's ILS, lights or length, fire cover, fuel, hours, a navaid of the nav log, a CTOT, a planned level; note — another runway closed, the planned runway's approach flown on another aid, or works that say they affect the runway planned ("CRANE ERECTION AFFECTING OPERATIONS OF RWY 07L THR"). A closure is also "RWY 10R/28L, TWYS … WILL BE UNAVAILABLE" and "CLSD AREAS: - RWY 17L/35R" (TR536's two alternates, 27 Dec 2026: unsaid), never "ONLY WHEN RWY 10L/28R IS UNAVAILABLE" nor an aid's ("ILS RWY 02L NOT AVBL"). Changi's weekly programme is read off its AIP supplement ("BTN 1730-2130UTC ON EVERY SUN AND WED"), a superseded annex skipped. Every runway shut at once, on however many NOTAMs, is "All runways closed" (Changsha's two, each of which read as if the other were open). An airport ALONG THE WAY is read over the hour either side of passing it (`enrouteWindow`), its weather too. A schedule it cannot read is "check its times", never clear. Taxiways, stands, cranes and exercise areas stay in the bulletin. INTAMs that name an airport, FIR, country or type of the flight are listed with them. Past 12 new ones the bulletin's sections start folded |
| Fuel (`fuel.ts`) | how much, what it covers ("Covers WSAP with 0:09 of holding first"), what was found above that bears on it, and the pilot's own block | EXTRA = BLOCK − TAXI − TRIP − RTE RSV − ALTN − FINAL, checked on the owner's photo; its time is the final reserve's holding rate, rounded down. A planned alternate below minima is priced against the next usable one on the OFP. The pilot's block and ZFW (typed in kg or tonnes, or +15 / 30 / 60 min) are kept per flight (`note:flight:<briefing id>`, `blockKg` / `zfwKg`, schema 9) and INIT B follows them, saying so beside the OFP's. It says what the block REACHES, never what the law or the company requires |

**Read against the owner's real TR135 package** (29 Dec 2026, ZLXY–WSSS at three in
the morning; every figure, all 119 NOTAMs). The figures were right; what the pick
passed over was not:

| Was | Is |
|---|---|
| WSAP, the PLANNED alternate, said nothing: its NOTAM opens on trees, and in its seventh line raises runway 20's decision altitude by 200 ft and bars RNP and VOR | `approachChange`: "Runway 20 minima up 200 ft · planned", "RNP approach runway 02 not allowed · planned" (TR439's own alternate, 23 Nov) — by the runway and the KIND of approach the OFP plans. Whether the OFP's minima already hold the 200 ft is not known, so they are not changed |
| "20 en route · nothing significant" with five of them shut | **Closed as you pass** in Weather (`shutEnRoute`): the aerodrome closed or outside its hours, or every runway it has, at the minute it is passed, and until when. In ink: a fact for a divert. Only where its runways are known; the fold says "no significant WEATHER" |
| Chiang Rai's three months of closures, "MONDAY 1500 - 2200" a row a day, read as shut throughout | `weekTable`; "CLOSURE CHG TO 1700-2200" is every day |
| "ALL ACFT VIA RTE B346 … PRI FREQ" cut on a phone just before the frequency | `contactOn`: "B346: Bangkok ACC 126.5, secondary 122.0" |
| JTG and BHS in amber for limits by radial | left to the bulletin: a plan on RNAV overflies them. A navaid OUT is still said |
| not said: which exit, works by the planned runway | notes: "Vacate 02L via W5", "Works near runway 06L/24R · planned" |
| Singapore on no line of the Route page: its FIR, Jakarta's corner and SANAT within three minutes | `frequencyPlan`: clipped between two waypoints on the way home, the waypoint is home's |
| no "Below freezing" at −1°, once the newer TAF had dropped the high already past | `freezingOver` takes the METAR as well |

**Another day's packages, taken to prepare one's own** (30 Dec 2026: the owner put
in that day's TR982 and TR983, another captain's, for theirs of the 31st).

| Was | Is |
|---|---|
| the import opened the package's own flight, which is in nobody's logbook: no way to the pilot's own, no sectors in the header | `afterImport` (`import-files.ts`) goes to the pilot's flight on that route (`flightAhead`, `leg-brief.ts`: the same number first, a week ahead at most) and says so, "TR982, TR983 of 30 Dec saved · yours is 31 Dec". On such a brief, "Yours is TR982, 31 Dec 26"; under Preparing From, Open TR982's Brief for its fuel and MCDU |
| three circulars on how the ILS 25R may be flown, and a company bulletin that changes a waypoint in the FMS for it, only in the ninety rows: the OFP had 07R | **On 25R** (`aboutRunway`, `significant.ts`) on Dep and Arr: the NOTAMs of the runway shown or an approach to it, and the INTAMs that name it, whichever runway the pilot takes. `relevantIntams` knows an end by its IATA code too ("IN HKG") |
| the wind on the runway NOW, the evening before | "Forecast 1235Z: 320° 10kt · Head 4", or "favours 25" with none picked (`windAt`, the TAF's prevailing wind; from an hour ahead) |
| top of descent at 3:10, at 17,000 ft: the plan's TOD after two filed steps down | `topOfDescent` (`profile.ts`): where those steps begin, SUKER at 2:53. A step under 4,000 ft is a change of level |
| After take-off blank, with 120.3 kept on two routes out of Changi | `firstContactElsewhere`: what most routes out of the same airport have |
| "DUE TO TRAFFIC, FLIGHTS TRANSITING HONG KONG FIR," in amber, for airways not flown; a chart's correction ("NOTE 1 SHOULD READ") | neither is picked (`othersFlow`) |
| an approach drawn onto Changi's 02R on a wind alone, shut since October | `runwayShown`'s `open` |

**Read against the owner's real TR982 / TR983** (31 Dec 2026, an A320ceo to Hong Kong
and back, with the notes written for it the night before; every figure, all 194 NOTAMs).

| Was | Is |
|---|---|
| Macau, the planned alternate, "Nothing significant" with 1800 m REPORTED against its 3700 m minima: the forecast for the evening was good, and older than the mist | `StationVerdict.reported` (`belowMinima`, `flight-wx.ts`): "1800m, minima 3700m · reported 0400Z", in ink; amber once the report is within two hours of being there. Alternates alone have minima on the OFP; the only word there is where there is no TAF |
| its ILS out as three amber lines (localiser, glide path, DME), under a plan already on the RNAV | one: "ILS 34 out · RNAV GPS planned", a note (`ils`, `significant.ts`). "Partly out" where the localiser is not among them; a single NOTAM is the part it names, "ILS 04 glide path out" (`ilsOut`) |
| MCDU › Step Alts listed the descent (FL260 / SUKER, FL170 / CYBER) | `cruiseSteps` (`profile.ts`): it stops at `topOfDescent` |
| the slot over Sanya amber on the picture, the Route page and the fuel all the way to Hong Kong | a CTOT is a take-off time: gone from the brief once the flight has left (`SignificantNotam.slot`, `left` on `useFlightAnswers`); it stays in the bulletin |
| the Flight Deck's leg said "Report 0700Z" in the cruise | "Lands 1154Z" (`landingOf`, `landsAt`: the IN as now expected less the taxi, "about" off an OUT alone), before the turn and the report, after the flight that takes the aeroplane on; in the card a Landing row with the clock and day there, in the Report row's place |

**Deciphered, not only picked** (31 Dec 2026; the owner: "a smart PWA that is able to
decipher briefs well to inform user well"). The NOTAMs of 19 airports and the 13
bulletins of all thirty packages held, read line by line against what the brief said:

| Was | Is |
|---|---|
| what a NOTAM or bulletin ASKS stood under its title: "POTENTIAL FOR MISSED ALTITUDE CONSTRAINTS DURING ILS 25R APPROACH", and nine lines down, VH515 to be set to 4500 ft | `notamAsks` and `intamAsks` (`plain.ts`, drawn by `AskLine`): the one sentence that asks something of THIS crew, under the line, "· 4 more" where there are others. Not what is said to operators, wide-bodies, another runway or only of the paper. A "DO NOT USE …:" is kept over its list, always |
| headlines in the bulletin's own code ("ILS/GP RWY 04 FREQ 334.4MHZ U/S") | `plainWords`: ICAO's abbreviations spelled out, codes, waypoints and figures as printed, a name it does not know left in capitals. The text as issued is under it, and the whole bulletin untouched |
| "CTOT applies" on every flight to Kuala Lumpur, off a trial for departures from Kota Kinabalu's FIR, and on alternates | `slotForOthers`; never on an alternate |
| Subang's jet hours (2200–1400) amber at 0230Z; Lombok, an alternate, shut from 1300Z and unsaid | an airport's hours read against the flight's (`HOURS_THERE`): nothing, "closed until 2200Z", or "Aerodrome closed, opens 2300Z". Not the fuel's or the customs' |
| "Runway 05/23 closed · planned" for TR560, due at Davao five minutes before it opened | when it opens, within half a day (`opens`): "closed, opens 2100Z" |
| Davao's crane ("EXER EXTREME CTN DRG LDG/TKOF RWY 05/23") under a title of coordinates: unsaid. Ho Chi Minh City's cranes, close-in obstacles off the 25s, the same | "Crane by runway 05/23 · planned"; "Crane off runway 25R · climb gradient" |
| Batam's worn pavement amber on nearly every flight, as the alternate | a note there, with what to do on it; amber where the runway is ours |
| a bulletin of taking off from Hong Kong's 07L on the flight ARRIVING there | the end it is about (`relevantIntams`) |
| all of it only while the brief is open | the Flight Deck's airport tile: "25R shut", and the line in its card, at the time the leg is now EXPECTED (`fieldsShut`, `brief.shut`). Red with nowhere to use there, amber where another runway is open |

**When a runway is shut** (30 Dec 2026, every closure in the owner's register read
at known hours). `scheduleTouches` never moved into the next year ("DEC 31
1300-1700, JAN 01-31 1300-2300": U-Tapao OPEN on New Year's night) and could not
read "EXC SAT"; and hours in the TEXT were passed over, so Hong Kong ("RWY 07L/25R:
MAINT 1800-2359 EV TUE AND THU"), Kuching and Penang were "closed, check its times"
at every hour, and Surabaya, Palembang, Macau and Zhengzhou shut all day for a
closure of a night. Read only where the hours stand beside the closure (`DAILY_AFTER`,
`DAYS_BEFORE`) or in a "RUNWAY CLOSURE" programme (`PROGRAMME`, `WEEKLY`).

**A runway that is shut says so wherever one is picked or listed**
(`runwaysShut`, `lib/briefing/runways-shut.ts`; `useRunwaysShut`): struck through on
Dep and Arr's chips and the Flight Deck's airport card, "Closed until 15 Apr 27" /
"2200Z" once picked and on the Airports page. Changi's 02R/20L, shut since October,
was offered like the others. At the time the flight is there; off its own bulletin,
else off the last one over that airport in the REGISTER (`lastBulletin`: what it no
longer carried is cancelled), so a flight with no brief has it too. Never says a
runway is open.

**The OFP's schedule against the logbook's** (`otherSchedule`, `OfpNote`): a
retime the plan has first is SAID over the brief ("The OFP lands 1505Z, your
logbook 1446Z · Use OFP's", Undo), as its aeroplane and number are; the report
and the later sectors are then the form's `RetimeNote`'s.

**Any number of briefing PDFs at once**, from the brief page and the Import page
alike (`importBriefingFiles`, `import-files.ts`: a turnaround's two arrive
together, and the brief page took one). It opens the sector flown NEXT
(`nextToFly`), not the last file read.

**"DCT" is no procedure** (`lib/briefing/procedure.ts`): where no STAR is filed
the OFP prints it for the name (TR308 into Jakarta, TR699 into Changi). Shown as
"No STAR"; read as a name, any arrival NOTAM with "DCT" in it was "DCT not
available · planned" in red.

**INIT B's EXTRA was always 0.0**: it read the OFP's "EXTRA FUEL" line, which is
what the CAPTAIN adds (dots until then), so the dispatcher's additional fuel and
the 60-minute top-up were shown as nothing.

## Things to avoid

- Do not date a flight's briefing by the flight's own date — `flightBriefingId`: the OFP dates it by its scheduled OUT, which a red-eye's actual OUT has moved a day on
- Do not write an aeroplane over one a flight already names without asking — not from an OFP, a lookup or a launch pass (it undid the pilot's own edit at every launch). Fill a blank, ask at the import (`confirmAircraftChanges`), say the difference where the flight is shown (`otherAircraft`, `OfpAircraftNote`); and keep the launch pass (`applyRecentBriefingAircraft`) out of `lib/briefing/import.ts`, which pulls in the PDF reader
- Do not read an OFP's SID or STAR name raw — `procedureNamed` to match by, `procedureText` to show ("DCT" is none filed)
- Do not call shut what is open as the flight is due there, or read an en-route airport over the whole flight (`partly`, `enrouteWindow`); and do not say a runway at an airport is shut without asking whether any is left
- Do not read a nav log line by how many digits its MSA has
- Do not take a new way of writing a runway's closure without reading, in the real packages, every line it adds: a condition ("WHEN RWY … UNAVAILABLE") reads like one
- Do not take a briefing's section by the first title found — the PDF can hold two plans; `latestOf` (and never an older plan's OptiClimb)
- Do not import a briefing over one already held without saying what changed (`reviseBriefing`) and which OFP is now held, or let an older plan replace a newer one — silence reads as "nothing changed", an aircraft change included. 
- Do not drop a NOTAM line for looking like a header anywhere but directly under its number line (`headerLength`), and do not cut its title at a printed line — `notam-text.test.ts` checks every word of four packages is shown
- Do not strip "RWY04/22" out of a NOTAM's key as if it were a NOTAM number — two runways' closures became one
- Do not print INIT B's RTE RSV percentage off the OFP's "5% CONT" where the 200kg minimum applied (`reservePct`)
- Do not take INIT B's EXTRA from the OFP's "EXTRA FUEL" line (the captain's, blank until ordered) — `fuelPlan` works it out as the FMS does
- Do not key a NOTAM by its number or its dates, or let an import write its flag — the register is keyed on what it SAYS where (`notamKey`), so a re-issue keeps its flag, and `registerChanges` never touches `flagged`
- Do not read a briefing figure by column or line position — every one is labelled with `\s+` between its words; the spacing moves between prints
- Do not keep a briefing's printed METAR / TAF or show them — its airports' weather is asked live; and do not give the MCDU pages any order or format but the MCDU's (tonnes to one decimal, HHMM, HD/TL)
- Do not build a `RegExp` out of a word of the OFP without splitting off what is not a letter or digit: "CAT1DME+VOR" broke TR698's whole brief
- Do not read the OFP's MAX FUEL AVAIL without adding its additional fuel
- Do not show a NOTAM's or INTAM's text with the printer's line breaks — `reflowLines` / `notamBody` join them; and do not mark keywords by hand: `highlightSpans` is the one list (facilities bold, what closes them in the caution colour)
- Do not draw a computed MCDU field (INIT B's TRIP, TOW / LW, EXTRA) in the keyed cyan — it is green (`ref`); and keep an alternate's weather judged over ITS window and against ITS minima (`alternateConcerns`), never the destination's
- Do not match a SIGMET's area against the plan's waypoints alone, or gate one that draws an area by its FIR; and take a flight's FIRs from `firsOf`, never the nav log's boundaries by themselves
- Do not look a brief up by its id alone — `getFlightBriefing`: the OFP and the logbook can number one leg differently; and never save one without saying where it can be seen
- Do not read where a level changes off the nav log's level column — a point is printed at the level it is reached at (`cruise[].at`); and do not convert an FL to metres: they are said as filed
- Do not call an alternate's weather nothing where its own report is below its minima (`reported`), or show a take-off slot on a flight that has left (`slot`)
- Do not give one ILS a line for each part of it, or light it where the plan is on another aid; and do not list the way down under Step Alts (`cruiseSteps`)
- Do not judge a NOTAM by its title alone where it names the runway and approach planned (`approachChange`), or take a bulletin's three months for its hours (`weekTable`)
- Do not say "nothing significant" of airports along the way whose NOTAMs were not read (`shutEnRoute`), nor call one shut where its runways are not known
- Do not read a closure's hours off its text unless they stand beside it, or call one shut all day whose hours are there; and run a new wording over every closure in the register, at an hour it is shut and one it is not
- Do not cut a NOTAM's headline before the thing to do in it: a frequency, an exit (`contactOn`)
- Do not show what a NOTAM asks without its NOT, reword it beyond its abbreviations, or show one ask as if it were all of them (`more`); run a change to `plain.ts` over the real packages and read every line it makes
- Do not raise a slot for an alternate or for another FIR's departures, or an airport's hours without reading them against the flight's
- Do not say what is shut when the flight is due without when it opens, where that is within half a day
